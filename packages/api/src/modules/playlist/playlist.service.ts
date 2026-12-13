import { isConfiguredModeratorEmail } from '../../common/privileged-accounts'
import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  BadGatewayException,
  ServiceUnavailableException,
  Inject,
  Logger,
  Optional,
  forwardRef,
} from '@nestjs/common'
import { Queue } from 'bullmq'
import { Cron, CronExpression } from '@nestjs/schedule'
import { createHash, randomBytes } from 'crypto'
import { Prisma, VideoValidationStatus, type PlaylistVisibility } from '@nourplay/db'
import { PrismaService } from '../../common/prisma/prisma.service'
import { CacheService } from '../../common/cache/cache.service'
import { SubscriptionService } from '../subscription/subscription.service'
import { allowedAgeRatings } from '../../common/age-utils'
import { getViewingDenial, startOfLocalDay, VIEWING_DENIAL_MESSAGES } from '../../common/viewing-policy'
import { viewingDenied } from '../../common/viewing-denied.exception'
import { CreatePlaylistDto } from './dto/create-playlist.dto'
import { UpdatePlaylistDto } from './dto/update-playlist.dto'
import { AddVideoDto } from './dto/add-video.dto'
import { ReorderVideosDto } from './dto/reorder-videos.dto'
import { SharePlaylistDto } from './dto/share-playlist.dto'
import { SchedulePlaylistDto } from './dto/schedule-playlist.dto'
import { VIDEO_VALIDATION_QUEUE } from '../../common/bull/bull.module'
import { safeFetchWithRetry, type FetchResult } from '../../common/http/safe-fetch'
import { NotificationService } from '../notification/notification.service'
import type { PlaylistImportService } from './playlist-import.service'

export interface PlaylistListFilters {
  q?: string
  visibility?: string
  createdFrom?: string
  createdTo?: string
}

const PLAYLIST_SELECT = {
  id: true,
  profileId: true,
  name: true,
  description: true,
  visibility: true,
  targetAgeGroup: true,
  languages: true,
  shareToken: true,
  scheduledPublishAt: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { playlistVideos: true } },
  playlistVideos: {
    take: 4,
    orderBy: { position: 'asc' as const },
    select: {
      video: {
        select: {
          id: true,
          title: true,
          thumbnailUrl: true,
        },
      },
    },
  },
}

interface YouTubePlaylistVideo {
  externalId: string
  publishedAt?: string
  title?: string
  description?: string
  defaultLanguage?: string
  defaultAudioLanguage?: string
  thumbnails?: Record<string, { url: string }>
}

export interface ExternalPlaylistItem {
  sourceSlug: 'youtube' | 'vimeo' | 'dailymotion'
  externalId: string
  title: string
  description?: string
  embedUrl: string
  thumbnailUrl?: string
  channelName?: string
  channelId?: string
  language?: string
  publishedAt?: string
}

const SOURCE_CONFIGS = {
  youtube: {
    name: 'YouTube',
    slug: 'youtube',
    baseUrl: 'https://www.youtube.com',
    embedPolicy: {
      embedUrl: 'https://www.youtube.com/embed/{id}',
      allowFullscreen: true,
      requiresConsent: false,
    },
  },
  vimeo: {
    name: 'Vimeo',
    slug: 'vimeo',
    baseUrl: 'https://vimeo.com',
    embedPolicy: {
      embedUrl: 'https://player.vimeo.com/video/{id}',
      allowFullscreen: true,
      requiresConsent: false,
    },
  },
  dailymotion: {
    name: 'Dailymotion',
    slug: 'dailymotion',
    baseUrl: 'https://www.dailymotion.com',
    embedPolicy: {
      embedUrl: 'https://www.dailymotion.com/embed/video/{id}',
      allowFullscreen: true,
      requiresConsent: false,
    },
  },
} as const

@Injectable()
export class PlaylistService {
  private readonly logger = new Logger(PlaylistService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptionService: SubscriptionService,
    @Inject(VIDEO_VALIDATION_QUEUE) private readonly validationQueue: Queue,
    @Optional() private readonly cache?: CacheService,
    @Optional() @Inject(forwardRef(() => 'PLAYLIST_IMPORT_SERVICE_REF')) private readonly importService?: PlaylistImportService,
    @Optional() private readonly notificationService?: NotificationService,
  ) {}

  async findAll(userId: string, profileId?: string, filters: PlaylistListFilters = {}) {
    const filterWhere = this.buildListFilters(filters)

    if (!profileId) {
      return this.prisma.playlist.findMany({
        where: { ownerId: userId, deletedAt: null, ...filterWhere },
        select: PLAYLIST_SELECT,
        orderBy: { updatedAt: 'desc' },
      })
    }

    // Une vue de profil ne montre que les playlists rattachées à CE profil, rien d'autre.
    await this.assertProfileOwnedBy(userId, profileId)
    const videoWhere = await this.buildVideoVisibilityWhere(userId, profileId)
    return this.prisma.playlist.findMany({
      where: {
        deletedAt: null,
        ownerId: userId,
        profileId,
        ...filterWhere,
        playlistVideos: { some: { video: videoWhere } },
      },
      select: {
        ...PLAYLIST_SELECT,
        _count: { select: { playlistVideos: { where: { video: videoWhere } } } },
        playlistVideos: {
          where: { video: videoWhere },
          take: 4,
          orderBy: { position: 'asc' as const },
          select: {
            video: {
              select: {
                id: true,
                title: true,
                thumbnailUrl: true,
                durationSec: true,
                validationStatus: true,
              },
            },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    })
  }

  /** Recherche (nom) + filtres (visibilité, date de création) de la liste des playlists. */
  private buildListFilters(f: PlaylistListFilters): Prisma.PlaylistWhereInput {
    const where: Prisma.PlaylistWhereInput = {}
    const q = f.q?.trim()
    if (q) where.name = { contains: q, mode: 'insensitive' }
    if (f.visibility && ['PRIVATE', 'SHARED_LINK', 'SHARED_USERS'].includes(f.visibility)) {
      where.visibility = f.visibility as PlaylistVisibility
    }
    const from = f.createdFrom ? new Date(f.createdFrom) : null
    const to = f.createdTo ? new Date(f.createdTo) : null
    const createdAt: Prisma.DateTimeFilter = {}
    if (from && !Number.isNaN(from.getTime())) createdAt.gte = from
    if (to && !Number.isNaN(to.getTime())) createdAt.lte = to
    if (Object.keys(createdAt).length > 0) where.createdAt = createdAt
    return where
  }

  /** A playlist must always hang off a live profile owned by the caller. */
  private async assertProfileOwnedBy(userId: string, profileId: string | undefined): Promise<void> {
    if (!profileId) {
      throw new BadRequestException({
        message: 'Créez d’abord un profil : une playlist doit être rattachée à un profil.',
        code: 'PROFILE_REQUIRED',
      })
    }
    const profile = await this.prisma.childProfile.findFirst({
      where: { id: profileId, userId, deletedAt: null },
      select: { id: true },
    })
    if (!profile) {
      throw new BadRequestException({
        message: 'Profil introuvable : créez un profil avant d’ajouter une playlist.',
        code: 'PROFILE_REQUIRED',
      })
    }
  }

  /** Per-profile quota (free plan: 5 playlists per profile). */
  private async assertPlaylistQuota(userId: string, profileId: string): Promise<void> {
    const count = await this.prisma.playlist.count({
      where: { profileId, deletedAt: null },
    })
    const { maxPlaylists, planSlug } = await this.subscriptionService.getUserPlanLimits(userId)
    if (count >= maxPlaylists) {
      throw new BadRequestException({
        message:
          planSlug === 'free'
            ? 'Limite atteinte : 5 playlists maximum par profil avec le forfait gratuit. Passez à Premium.'
            : `Maximum de playlists atteint pour ce profil (${maxPlaylists})`,
        code: 'PLAYLIST_LIMIT_REACHED',
      })
    }
  }

  async create(userId: string, dto: CreatePlaylistDto, userRole?: string) {
    let role = userRole
    if (role !== 'MODERATOR' && role !== 'ADMIN') {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { role: true, email: true },
      })
      if (isConfiguredModeratorEmail(user?.email) && user?.role !== 'MODERATOR' && user?.role !== 'ADMIN') {
        await this.prisma.user.update({
          where: { id: userId },
          data: { role: 'MODERATOR' },
        })
        role = 'MODERATOR'
      } else if (user?.role) {
        role = user.role
      }
    }

    const isUnlimited = role === 'MODERATOR' || role === 'ADMIN'

    await this.assertProfileOwnedBy(userId, dto.profileId)

    if (!isUnlimited) {
      await this.assertPlaylistQuota(userId, dto.profileId)
    }

    if (dto.importExternalPlaylist) {
      if (!dto.externalPlaylistUrl) {
        throw new BadRequestException('URL de playlist requise pour l’import')
      }
      if (dto.asyncImport && this.importService) {
        this.parseSupportedExternalUrl(dto.externalPlaylistUrl)
        const playlist = await this.prisma.playlist.create({
          data: {
            ownerId: userId,
            profileId: dto.profileId,
            name: dto.name,
            description: dto.description,
            visibility: dto.visibility,
            targetAgeGroup: dto.targetAgeGroup ?? [],
            languages: dto.languages ?? [],
          },
          select: PLAYLIST_SELECT,
        })
        const importJob = await this.importService.startImportJob(
          userId,
          playlist.id,
          dto.externalPlaylistUrl,
          dto.batchSize ?? 25,
        )
        return { ...playlist, importJob }
      }
      return this.createWithExternalPlaylist(userId, dto, dto.externalPlaylistUrl)
    }

    return this.prisma.playlist.create({
      data: {
        ownerId: userId,
        profileId: dto.profileId,
        name: dto.name,
        description: dto.description,
        visibility: dto.visibility,
        targetAgeGroup: dto.targetAgeGroup ?? [],
        languages: dto.languages ?? [],
      },
      select: PLAYLIST_SELECT,
    })
  }

  private async createWithYouTubePlaylist(userId: string, dto: CreatePlaylistDto, externalPlaylistUrl: string) {
    return this.createWithExternalPlaylist(userId, dto, externalPlaylistUrl)
  }

  async ensureSourcesForSlugs(uniqueSlugs: Array<'youtube' | 'vimeo' | 'dailymotion'>): Promise<Map<string, string>> {
    const sourceMap = new Map<string, string>()

    for (const slug of uniqueSlugs) {
      let source = await this.prisma.videoSource.findFirst({
        where: { slug, embedAllowed: true, isActive: true },
        select: { id: true },
      })
      if (!source) {
        const config = SOURCE_CONFIGS[slug]
        source = await this.prisma.videoSource.upsert({
          where: { slug },
          update: { embedAllowed: true, isActive: true },
          create: {
            name: config.name,
            slug: config.slug,
            baseUrl: config.baseUrl,
            embedAllowed: true,
            cguVersion: '2024-01',
            cguCheckedAt: new Date(),
            embedPolicy: config.embedPolicy,
          },
          select: { id: true },
        })
      }
      sourceMap.set(slug, source.id)
    }
    return sourceMap
  }

  private async createWithExternalPlaylist(userId: string, dto: CreatePlaylistDto, externalPlaylistUrl: string) {
    const rawItems = await this.fetchExternalPlaylist(externalPlaylistUrl)
    if (rawItems.length === 0) {
      throw new BadRequestException('Cette playlist ou chaîne ne contient aucune vidéo accessible')
    }

    const playlistItems = [...new Map(rawItems.map(item => [`${item.sourceSlug}:${item.externalId}`, item])).values()]

    // Upsert any missing video source
    const uniqueSlugs = [...new Set(playlistItems.map(item => item.sourceSlug))]
    const sourceMap = await this.ensureSourcesForSlugs(uniqueSlugs)

    const result = await this.prisma.$transaction(async tx => {
      const playlist = await tx.playlist.create({
        data: {
          ownerId: userId,
          profileId: dto.profileId,
          name: dto.name,
          description: dto.description,
          visibility: dto.visibility,
          targetAgeGroup: dto.targetAgeGroup ?? [],
          languages: dto.languages ?? [],
        },
        select: PLAYLIST_SELECT,
      })

      await tx.video.createMany({
        data: playlistItems.map(item => ({
          sourceId: sourceMap.get(item.sourceSlug)!,
          externalId: item.externalId,
          embedUrl: item.embedUrl,
          title: item.title || `Vidéo ${item.externalId}`,
          description: item.description,
          thumbnailUrl: item.thumbnailUrl,
          ...(item.channelName ? { channelName: item.channelName } : {}),
          ...(item.channelId ? { channelId: item.channelId } : {}),
          language: item.language,
          publishedAt: item.publishedAt ? new Date(item.publishedAt) : undefined,
          submittedById: userId,
          validationStatus: 'PENDING',
        })),
        skipDuplicates: true,
      })

      const importedIds = playlistItems.map(item => item.externalId)
      const orConditions = playlistItems.map(item => ({
        sourceId: sourceMap.get(item.sourceSlug)!,
        externalId: item.externalId,
      }))
      const videos = await tx.video.findMany({
        where: uniqueSlugs.length === 1
          ? { sourceId: sourceMap.get(uniqueSlugs[0])!, externalId: { in: importedIds } }
          : { OR: orConditions },
        select: { id: true, sourceId: true, externalId: true, validationStatus: true, submittedById: true, submitterApprovedAt: true },
      })

      const availableVideos = videos.filter(video =>
        video.validationStatus !== 'REJECTED'
        && (video.validationStatus === 'APPROVED' || video.submittedById === userId),
      )
      const videoIdByKey = new Map<string, string>()
      for (const video of availableVideos) {
        if (video.sourceId) {
          videoIdByKey.set(`${video.sourceId}:${video.externalId}`, video.id)
        }
        videoIdByKey.set(video.externalId, video.id)
      }
      const playlistVideos = playlistItems.flatMap((item, position) => {
        const sourceId = sourceMap.get(item.sourceSlug)!
        const videoId = videoIdByKey.get(`${sourceId}:${item.externalId}`) ?? videoIdByKey.get(item.externalId)
        return videoId ? [{ playlistId: playlist.id, videoId, position, addedById: userId }] : []
      })

      if (playlistVideos.length > 0) {
        await tx.playlistVideo.createMany({ data: playlistVideos, skipDuplicates: true })
      }

      return {
        ...playlist,
        _count: { playlistVideos: playlistVideos.length },
        importedVideoCount: playlistVideos.length,
        pendingValidationVideoIds: videos.filter(video =>
          video.validationStatus === 'PENDING' && video.submittedById === userId,
        ).map(video => video.id),
        skippedVideoCount: playlistItems.length - playlistVideos.length,
      }
    })

    const queueResults = await Promise.allSettled(result.pendingValidationVideoIds.map(async videoId => {
      const jobId = `video-validation-${videoId}`
      const existingJob = await this.validationQueue.getJob(jobId)
      if (existingJob) {
        const state = await existingJob.getState()
        if (
          state === 'completed'
          || state === 'failed'
          || ((state === 'waiting' || state === 'delayed') && existingJob.opts.priority !== 1)
        ) {
          await existingJob.remove()
        }
      }
      return this.validationQueue.add('validate', { videoId }, {
        jobId,
        priority: 1,
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
      })
    }))
    const validationQueueFailedCount = queueResults.filter(queueResult => queueResult.status === 'rejected').length
    if (validationQueueFailedCount > 0) {
      this.logger.error(
        `Failed to enqueue priority validation for ${validationQueueFailedCount} imported playlist video(s)`,
        queueResults
          .filter((queueResult): queueResult is PromiseRejectedResult => queueResult.status === 'rejected')
          .map(queueResult => queueResult.reason instanceof Error ? queueResult.reason.stack : String(queueResult.reason))
          .join('\n'),
      )
    }

    const { pendingValidationVideoIds, ...playlistResult } = result
    return {
      ...playlistResult,
      pendingValidationCount: pendingValidationVideoIds.length,
      validationQueueFailedCount,
    }
  }

  private async fetchYouTubePlaylist(url: string): Promise<YouTubePlaylistVideo[]> {
    const items = await this.fetchExternalPlaylist(url)
    return items.map(item => ({
      externalId: item.externalId,
      title: item.title,
      description: item.description,
      defaultAudioLanguage: item.language,
      defaultLanguage: item.language,
      publishedAt: item.publishedAt,
      thumbnails: item.thumbnailUrl ? { high: { url: item.thumbnailUrl } } : undefined,
    }))
  }

  parseSupportedExternalUrl(url: string): { parsedUrl: URL; provider: 'youtube' | 'vimeo' | 'dailymotion' } {
    let parsedUrl: URL
    try {
      parsedUrl = new URL(url.trim())
    } catch {
      throw new BadRequestException('URL de playlist invalide')
    }

    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      throw new BadRequestException('Seules les URLs sécurisées (https) sont acceptées')
    }

    const hostname = parsedUrl.hostname.toLowerCase()

    if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtu.be'].includes(hostname)) {
      return { parsedUrl, provider: 'youtube' }
    }

    if (['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'].includes(hostname)) {
      return { parsedUrl, provider: 'vimeo' }
    }

    if (['dailymotion.com', 'www.dailymotion.com', 'dai.ly'].includes(hostname)) {
      return { parsedUrl, provider: 'dailymotion' }
    }

    throw new BadRequestException(
      'Fournisseur non pris en charge. Fournisseurs acceptés : YouTube, Vimeo, Dailymotion.',
    )
  }

  async fetchExternalPlaylist(url: string): Promise<ExternalPlaylistItem[]> {
    const { parsedUrl, provider } = this.parseSupportedExternalUrl(url)
    const cacheKey = `ext_playlist:${createHash('sha256').update(parsedUrl.toString()).digest('hex')}`
    const cached = await this.cache?.get<ExternalPlaylistItem[]>(cacheKey)
    if (cached && cached.length > 0) {
      return cached
    }

    let items: ExternalPlaylistItem[]
    if (provider === 'youtube') {
      items = await this.fetchYouTubePlaylistOrVideo(parsedUrl)
    } else if (provider === 'vimeo') {
      items = await this.fetchVimeoPlaylistOrVideo(parsedUrl)
    } else {
      items = await this.fetchDailymotionPlaylistOrVideo(parsedUrl)
    }

    if (items.length > 0) {
      await this.cache?.set(cacheKey, items, 1800)
    }
    return items
  }

  private async fetchYouTubePlaylistOrVideo(parsedUrl: URL): Promise<ExternalPlaylistItem[]> {
    const apiKey = process.env.YOUTUBE_API_KEY
    if (!apiKey) {
      throw new ServiceUnavailableException('L’import YouTube nécessite la configuration de YOUTUBE_API_KEY')
    }

    const rawSegments = parsedUrl.pathname.split('/').filter(Boolean)
    const pathSegments = rawSegments.map(seg => {
      try {
        return decodeURIComponent(seg)
      } catch {
        return seg
      }
    })

    const hostname = parsedUrl.hostname.toLowerCase()
    const hasList = parsedUrl.searchParams.has('list')

    // Single video check if no list parameter is specified
    if (!hasList) {
      let singleVideoId: string | undefined
      if (hostname.endsWith('youtu.be')) {
        singleVideoId = pathSegments[0]
      } else if (parsedUrl.pathname === '/watch') {
        singleVideoId = parsedUrl.searchParams.get('v') || undefined
      } else if (['shorts', 'embed', 'live', 'v'].includes(pathSegments[0] ?? '')) {
        singleVideoId = pathSegments[1]
      }

      if (singleVideoId && /^[a-zA-Z0-9_-]{11}$/.test(singleVideoId)) {
        const apiUrl = new URL('https://www.googleapis.com/youtube/v3/videos')
        apiUrl.searchParams.set('part', 'snippet')
        apiUrl.searchParams.set('id', singleVideoId)
        apiUrl.searchParams.set('key', apiKey)

        let response: FetchResult
        try {
          response = await safeFetchWithRetry(apiUrl)
        } catch {
          throw new BadGatewayException('Impossible de joindre l’API YouTube pour récupérer la vidéo')
        }
        if (!response.ok) {
          throw new BadGatewayException('Vidéo YouTube inaccessible ou inexistante')
        }

        const data = await response.json() as {
          items?: Array<{
            snippet?: {
              title?: string
              description?: string
              channelTitle?: string
              channelId?: string
              thumbnails?: Record<string, { url?: string }>
              defaultAudioLanguage?: string
              defaultLanguage?: string
              publishedAt?: string
            }
          }>
        }
        const item = data.items?.[0]
        if (!item?.snippet) {
          throw new BadRequestException('Vidéo YouTube introuvable ou privée')
        }
        const snippet = item.snippet
        const thumbs = snippet.thumbnails ?? {}
        return [{
          sourceSlug: 'youtube',
          externalId: singleVideoId,
          title: snippet.title || `Vidéo ${singleVideoId}`,
          description: snippet.description,
          embedUrl: `https://www.youtube.com/embed/${singleVideoId}?rel=0&modestbranding=1`,
          thumbnailUrl: thumbs.maxres?.url ?? thumbs.standard?.url ?? thumbs.high?.url ?? thumbs.medium?.url ?? thumbs.default?.url,
          channelName: snippet.channelTitle,
          channelId: snippet.channelId,
          language: snippet.defaultAudioLanguage ?? snippet.defaultLanguage,
          publishedAt: snippet.publishedAt,
        }]
      }
    }

    const playlistId = await this.resolveYouTubePlaylistId(parsedUrl, apiKey)
    const items: ExternalPlaylistItem[] = []
    const pageTokens = new Set<string>()
    let pageToken: string | undefined
    const maxPages = 10

    do {
      const apiUrl = new URL('https://www.googleapis.com/youtube/v3/playlistItems')
      apiUrl.searchParams.set('part', 'snippet')
      apiUrl.searchParams.set('maxResults', '50')
      apiUrl.searchParams.set('playlistId', playlistId)
      apiUrl.searchParams.set('key', apiKey)
      if (pageToken) apiUrl.searchParams.set('pageToken', pageToken)

      let response: FetchResult
      try {
        response = await safeFetchWithRetry(apiUrl)
      } catch {
        throw new BadGatewayException('Impossible de joindre l’API YouTube pour importer cette playlist')
      }
      if (!response.ok) {
        if (response.status === 429 || response.status === 403) {
          throw new ServiceUnavailableException('Quota de l’API YouTube temporairement atteint. Réessayez dans quelques instants.')
        }
        throw new BadGatewayException(
          'Playlist YouTube inaccessible : elle est peut-être privée, supprimée ou indisponible',
        )
      }

      let data: {
        items?: Array<{
          snippet?: {
            title?: string
            description?: string
            channelTitle?: string
            channelId?: string
            videoOwnerChannelTitle?: string
            videoOwnerChannelId?: string
            defaultLanguage?: string
            defaultAudioLanguage?: string
            publishedAt?: string
            resourceId?: { videoId?: string }
            thumbnails?: Record<string, { url?: string }>
          }
        }>
        nextPageToken?: string
      }
      try {
        data = await response.json() as typeof data
      } catch {
        throw new BadGatewayException('Réponse invalide reçue de l’API YouTube')
      }

      items.push(...(data.items ?? []).flatMap(item => {
        const snippet = item.snippet
        const externalId = snippet?.resourceId?.videoId
        if (!snippet || !externalId) return []
        const thumbs = snippet.thumbnails ?? {}
        return [{
          sourceSlug: 'youtube' as const,
          externalId,
          title: snippet.title || `Vidéo ${externalId}`,
          description: snippet.description,
          embedUrl: `https://www.youtube.com/embed/${externalId}?rel=0&modestbranding=1`,
          thumbnailUrl: thumbs.maxres?.url ?? thumbs.standard?.url ?? thumbs.high?.url ?? thumbs.medium?.url ?? thumbs.default?.url,
          channelName: snippet.videoOwnerChannelTitle ?? snippet.channelTitle,
          channelId: snippet.videoOwnerChannelId ?? snippet.channelId,
          language: snippet.defaultAudioLanguage ?? snippet.defaultLanguage,
          publishedAt: snippet.publishedAt,
        }]
      }))
      pageToken = data.nextPageToken
      if (pageToken) {
        if (pageTokens.has(pageToken)) {
          throw new BadGatewayException('La pagination de la playlist YouTube est invalide')
        }
        pageTokens.add(pageToken)
        if (pageTokens.size >= maxPages) {
          break
        }
      }
    } while (pageToken)

    if (items.length === 0) {
      throw new BadRequestException('Cette playlist YouTube est vide ou ne contient aucune vidéo accessible')
    }
    return [...new Map(items.map(item => [item.externalId, item])).values()]
  }

  private async resolveYouTubePlaylistId(url: URL, apiKey: string): Promise<string> {
    const playlistId = url.searchParams.get('list')
    if (playlistId) {
      if (playlistId.startsWith('RD')) {
        throw new BadRequestException(
          'Les playlists Mix automatiques YouTube ne peuvent pas être importées ; utilisez une playlist publique ou une chaîne.',
        )
      }
      if (!/^[a-zA-Z0-9_-]{10,100}$/.test(playlistId)) {
        throw new BadRequestException('Cette URL ne contient pas d’identifiant de playlist YouTube valide')
      }
      return playlistId
    }

    const rawSegments = url.pathname.split('/').filter(Boolean)
    const pathSegments = rawSegments.map(seg => {
      try {
        return decodeURIComponent(seg)
      } catch {
        return seg
      }
    })

    const firstSegment = pathSegments[0] ?? ''
    let handle: string | undefined
    let channelId: string | undefined
    let username: string | undefined

    if (firstSegment.startsWith('@')) {
      handle = firstSegment.slice(1)
    } else if (firstSegment === 'channel' && pathSegments[1]) {
      channelId = pathSegments[1]
    } else if (firstSegment === 'user' && pathSegments[1]) {
      username = pathSegments[1]
    } else if (firstSegment === 'c' && pathSegments[1]) {
      handle = pathSegments[1]
    }

    if (!handle && (!channelId || !/^UC[a-zA-Z0-9_-]{22}$/.test(channelId)) && !username) {
      throw new BadRequestException(
        'Collez une URL de playlist YouTube ou une URL de chaîne comme https://www.youtube.com/@playlistname',
      )
    }

    const apiUrl = new URL('https://www.googleapis.com/youtube/v3/channels')
    apiUrl.searchParams.set('part', 'contentDetails')
    apiUrl.searchParams.set('key', apiKey)
    if (handle) apiUrl.searchParams.set('forHandle', handle)
    else if (channelId) apiUrl.searchParams.set('id', channelId)
    else if (username) apiUrl.searchParams.set('forUsername', username)

    let response: FetchResult
    try {
      response = await safeFetchWithRetry(apiUrl)
    } catch {
      throw new BadGatewayException('Impossible de joindre l’API YouTube pour récupérer la chaîne')
    }
    if (!response.ok) {
      throw new BadGatewayException('Chaîne YouTube inaccessible ou introuvable')
    }

    let data: { items?: Array<{ contentDetails?: { relatedPlaylists?: { uploads?: string } } }> }
    try {
      data = await response.json() as typeof data
    } catch {
      throw new BadGatewayException('Réponse invalide reçue de l’API YouTube')
    }

    // Fallback: If handle without @ returned no items, try with @
    if ((!data.items || data.items.length === 0) && handle) {
      const fallbackUrl = new URL('https://www.googleapis.com/youtube/v3/channels')
      fallbackUrl.searchParams.set('part', 'contentDetails')
      fallbackUrl.searchParams.set('key', apiKey)
      fallbackUrl.searchParams.set('forHandle', `@${handle}`)
      try {
        const fallbackRes = await safeFetchWithRetry(fallbackUrl)
        if (fallbackRes.ok) {
          data = await fallbackRes.json() as typeof data
        }
      } catch {
        // ignore fallback network error
      }
    }

    const uploadsPlaylistId = data.items?.[0]?.contentDetails?.relatedPlaylists?.uploads
    if (!uploadsPlaylistId) {
      throw new BadRequestException('La chaîne YouTube est introuvable ou ne contient aucune vidéo publique')
    }
    return uploadsPlaylistId
  }

  private async fetchVimeoPlaylistOrVideo(url: URL): Promise<ExternalPlaylistItem[]> {
    const pathSegments = url.pathname.split('/').filter(Boolean)
    if (pathSegments.length === 0) {
      throw new BadRequestException('URL Vimeo invalide')
    }

    // 1. Channel
    if (pathSegments[0] === 'channels' && pathSegments[1]) {
      const channelId = pathSegments[1]
      const apiUrl = `https://vimeo.com/api/v2/channel/${encodeURIComponent(channelId)}/videos.json`
      return this.fetchVimeoVideoList(apiUrl, 'la chaîne Vimeo')
    }

    // 2. Showcase / Album
    if ((pathSegments[0] === 'showcase' || pathSegments[0] === 'album') && pathSegments[1]) {
      const albumId = pathSegments[1]
      const apiUrl = `https://vimeo.com/api/v2/album/${encodeURIComponent(albumId)}/videos.json`
      return this.fetchVimeoVideoList(apiUrl, 'l’album Vimeo')
    }

    // 3. User
    if (pathSegments[0] === 'user' && pathSegments[1]) {
      const user = pathSegments[1]
      const apiUrl = `https://vimeo.com/api/v2/${encodeURIComponent(user)}/videos.json`
      return this.fetchVimeoVideoList(apiUrl, 'l’utilisateur Vimeo')
    }

    // 4. Single Video
    const videoId = pathSegments.find(segment => /^\d{5,15}$/.test(segment))
    if (videoId) {
      const oembedUrl = `https://vimeo.com/api/oembed.json?url=https://vimeo.com/${videoId}`
      let res: FetchResult
      try {
        res = await safeFetchWithRetry(oembedUrl)
      } catch {
        throw new BadGatewayException('Impossible de joindre l’API Vimeo pour récupérer la vidéo')
      }
      if (!res.ok) {
        throw new BadGatewayException('Vidéo Vimeo inaccessible ou introuvable')
      }
      const data = await res.json() as {
        title?: string
        description?: string
        thumbnail_url?: string
      }
      return [{
        sourceSlug: 'vimeo',
        externalId: videoId,
        title: data.title || `Vidéo Vimeo ${videoId}`,
        description: data.description,
        embedUrl: `https://player.vimeo.com/video/${videoId}?title=0&byline=0&portrait=0`,
        thumbnailUrl: data.thumbnail_url,
      }]
    }

    // 5. Default username fallback (e.g. vimeo.com/username)
    if (pathSegments.length === 1 && !/^\d+$/.test(pathSegments[0])) {
      const apiUrl = `https://vimeo.com/api/v2/${encodeURIComponent(pathSegments[0])}/videos.json`
      return this.fetchVimeoVideoList(apiUrl, 'l’utilisateur Vimeo')
    }

    throw new BadRequestException('URL Vimeo non reconnue (chaîne, album, showcase ou vidéo)')
  }

  private async fetchVimeoVideoList(apiUrl: string, contextLabel: string): Promise<ExternalPlaylistItem[]> {
    let res: FetchResult
    try {
      res = await safeFetchWithRetry(apiUrl)
    } catch {
      throw new BadGatewayException(`Impossible de joindre l’API Vimeo pour récupérer ${contextLabel}`)
    }
    if (!res.ok) {
      throw new BadGatewayException(`${contextLabel} est inaccessible ou introuvable`)
    }
    const data = await res.json() as Array<{
      id: number | string
      title?: string
      description?: string
      thumbnail_large?: string
      thumbnail_medium?: string
      thumbnail_small?: string
      upload_date?: string
    }>
    if (!Array.isArray(data) || data.length === 0) {
      throw new BadRequestException(`Aucune vidéo trouvée pour ${contextLabel}`)
    }
    return data.map(item => ({
      sourceSlug: 'vimeo',
      externalId: String(item.id),
      title: item.title || `Vidéo ${item.id}`,
      description: item.description,
      embedUrl: `https://player.vimeo.com/video/${item.id}?title=0&byline=0&portrait=0`,
      thumbnailUrl: item.thumbnail_large ?? item.thumbnail_medium ?? item.thumbnail_small,
      publishedAt: item.upload_date,
    }))
  }

  private async fetchDailymotionPlaylistOrVideo(url: URL): Promise<ExternalPlaylistItem[]> {
    const hostname = url.hostname.toLowerCase()
    const pathSegments = url.pathname.split('/').filter(Boolean)

    // Short URL: dai.ly/{id}
    if (hostname.endsWith('dai.ly') && pathSegments[0]) {
      return this.fetchDailymotionSingleVideo(pathSegments[0])
    }

    // Single video: dailymotion.com/video/{id}
    if (pathSegments[0] === 'video' && pathSegments[1]) {
      return this.fetchDailymotionSingleVideo(pathSegments[1])
    }

    // Playlist: dailymotion.com/playlist/{id}
    if (pathSegments[0] === 'playlist' && pathSegments[1]) {
      const playlistId = pathSegments[1]
      const apiUrl = `https://api.dailymotion.com/playlist/${encodeURIComponent(playlistId)}/videos?fields=id,title,description,thumbnail_url,created_time&limit=100`
      return this.fetchDailymotionVideoList(apiUrl, 'la playlist Dailymotion')
    }

    // User / Channel: dailymotion.com/{user} or dailymotion.com/channel/{user}
    const userOrChannel = pathSegments[0] === 'channel' ? pathSegments[1] : pathSegments[0]
    if (userOrChannel) {
      const apiUrl = `https://api.dailymotion.com/user/${encodeURIComponent(userOrChannel)}/videos?fields=id,title,description,thumbnail_url,created_time&limit=100`
      return this.fetchDailymotionVideoList(apiUrl, 'la chaîne Dailymotion')
    }

    throw new BadRequestException('URL Dailymotion non reconnue (playlist, chaîne ou vidéo)')
  }

  private async fetchDailymotionSingleVideo(videoId: string): Promise<ExternalPlaylistItem[]> {
    const apiUrl = `https://api.dailymotion.com/video/${encodeURIComponent(videoId)}?fields=id,title,description,thumbnail_url,created_time`
    let res: FetchResult
    try {
      res = await safeFetchWithRetry(apiUrl)
    } catch {
      throw new BadGatewayException('Impossible de joindre l’API Dailymotion pour récupérer la vidéo')
    }
    if (!res.ok) {
      throw new BadGatewayException('Vidéo Dailymotion inaccessible ou introuvable')
    }
    const data = await res.json() as {
      id?: string
      title?: string
      description?: string
      thumbnail_url?: string
      created_time?: number
    }
    if (!data.id) {
      throw new BadRequestException('Vidéo Dailymotion introuvable')
    }
    return [{
      sourceSlug: 'dailymotion',
      externalId: data.id,
      title: data.title || `Vidéo ${data.id}`,
      description: data.description,
      embedUrl: `https://www.dailymotion.com/embed/video/${data.id}`,
      thumbnailUrl: data.thumbnail_url,
      publishedAt: data.created_time ? new Date(data.created_time * 1000).toISOString() : undefined,
    }]
  }

  private async fetchDailymotionVideoList(apiUrl: string, contextLabel: string): Promise<ExternalPlaylistItem[]> {
    let res: FetchResult
    try {
      res = await safeFetchWithRetry(apiUrl)
    } catch {
      throw new BadGatewayException(`Impossible de joindre l’API Dailymotion pour récupérer ${contextLabel}`)
    }
    if (!res.ok) {
      throw new BadGatewayException(`${contextLabel} est inaccessible ou introuvable`)
    }
    const data = await res.json() as {
      list?: Array<{
        id: string
        title?: string
        description?: string
        thumbnail_url?: string
        created_time?: number
      }>
    }
    if (!Array.isArray(data.list) || data.list.length === 0) {
      throw new BadRequestException(`Aucune vidéo trouvée pour ${contextLabel}`)
    }
    return data.list.map(item => ({
      sourceSlug: 'dailymotion',
      externalId: item.id,
      title: item.title || `Vidéo ${item.id}`,
      description: item.description,
      embedUrl: `https://www.dailymotion.com/embed/video/${item.id}`,
      thumbnailUrl: item.thumbnail_url,
      publishedAt: item.created_time ? new Date(item.created_time * 1000).toISOString() : undefined,
    }))
  }

  /**
   * Server authority over playback for a child profile: block, schedule, bedtime and daily limit.
   * Playlist reads carry the embed URLs, so they must refuse when viewing is not allowed (a client
   * that ignores realtime events or the limit screen gets nothing to play).
   */
  private async assertChildMayWatch(userId: string, profileId: string): Promise<void> {
    const profile = await this.prisma.childProfile.findFirst({
      where: { id: profileId, userId, deletedAt: null },
      select: {
        isViewingBlocked: true,
        viewingSchedule: true,
        bedtimeStart: true,
        bedtimeEnd: true,
        dailyLimitMin: true,
        user: { select: { timezone: true } },
      },
    })
    if (!profile) return
    let watchedTodaySec = 0
    if (profile.dailyLimitMin && profile.dailyLimitMin > 0) {
      const agg = await this.prisma.watchHistory.aggregate({
        where: { profileId, watchedAt: { gte: startOfLocalDay(new Date(), profile.user?.timezone) } },
        _sum: { durationWatchedSec: true },
      })
      watchedTodaySec = agg._sum.durationWatchedSec ?? 0
    }
    const denial = getViewingDenial(
      {
        isViewingBlocked: profile.isViewingBlocked,
        viewingSchedule: profile.viewingSchedule as Record<string, string[]> | null,
        bedtimeStart: profile.bedtimeStart,
        bedtimeEnd: profile.bedtimeEnd,
        dailyLimitMin: profile.dailyLimitMin,
        watchedTodaySec,
      },
      new Date(),
      profile.user?.timezone,
    )
    if (denial) throw viewingDenied(denial)
  }

  private async buildVideoVisibilityWhere(
    userId: string,
    profileId?: string,
    q?: string,
  ): Promise<Prisma.VideoWhereInput> {
    let ageFilter: ReturnType<typeof allowedAgeRatings> | undefined
    const blockConditions: Prisma.VideoWhereInput[] = []

    if (profileId) {
      const [profile, blocks] = await Promise.all([
        this.prisma.childProfile.findFirst({
          where: { id: profileId, userId, deletedAt: null },
          select: { ageGroup: true },
        }),
        this.prisma.userBlock.findMany({
          where: { userId, OR: [{ profileId }, { profileId: null }] },
          select: { type: true, value: true },
        }),
      ])

      if (profile) ageFilter = allowedAgeRatings(profile.ageGroup)

      const keywordBlacklist = blocks.filter(b => b.type === 'KEYWORD_BLACKLIST').map(b => b.value)
      const channelBlacklist = blocks.filter(b => b.type === 'CHANNEL_BLACKLIST').map(b => b.value)
      const keywordWhitelist = blocks.filter(b => b.type === 'KEYWORD_WHITELIST').map(b => b.value)
      const channelWhitelist = blocks.filter(b => b.type === 'CHANNEL_WHITELIST').map(b => b.value)

      for (const keyword of keywordBlacklist) {
        blockConditions.push({ NOT: { title: { contains: keyword, mode: 'insensitive' } } })
      }
      if (channelBlacklist.length > 0) {
        blockConditions.push({ NOT: { source: { slug: { in: channelBlacklist } } } })
      }
      if (keywordWhitelist.length > 0) {
        blockConditions.push({ OR: keywordWhitelist.map(k => ({ title: { contains: k, mode: 'insensitive' } })) })
      }
      if (channelWhitelist.length > 0) {
        blockConditions.push({ source: { slug: { in: channelWhitelist } } })
      }
    }

    if (q?.trim()) {
      blockConditions.push({ title: { contains: q.trim(), mode: 'insensitive' } })
    }

    const visibleVideoStatuses: Prisma.VideoWhereInput[] = [
      { validationStatus: VideoValidationStatus.APPROVED },
      ...(!profileId
        ? [{
            validationStatus: {
              in: [
                VideoValidationStatus.PENDING,
                VideoValidationStatus.NEEDS_REVIEW,
                VideoValidationStatus.REJECTED,
              ],
            },
            submittedById: userId,
          }]
        : []),
    ]

    return {
      OR: visibleVideoStatuses.map(status => ({
        ...status,
        ...(ageFilter ? { ageRating: { in: ageFilter } } : {}),
        // Child views never list videos whose embed is known to be unplayable (parents still see them).
        ...(profileId ? { embedStatus: 'OK' as const } : {}),
        ...(blockConditions.length > 0 ? { AND: blockConditions } : {}),
      })),
    }
  }

  async findOne(
    userId: string,
    playlistId: string,
    profileId?: string,
    options?: { page?: number; limit?: number; q?: string },
  ) {
    if (profileId) await this.assertChildMayWatch(userId, profileId)
    const videoWhere = await this.buildVideoVisibilityWhere(userId, profileId, options?.q)
    const take = options?.limit ? Math.min(Math.max(options.limit, 1), 100) : undefined
    const page = options?.page ? Math.max(options.page, 1) : 1
    const skip = take ? (page - 1) * take : undefined

    const playlist = await this.prisma.playlist.findFirst({
      where: {
        id: playlistId,
        deletedAt: null,
        OR: [
          { ownerId: userId },
          { accesses: { some: { grantedTo: userId } } },
        ],
      },
      include: {
        _count: { select: { playlistVideos: true } },
        playlistVideos: {
          where: { video: videoWhere },
          orderBy: { position: 'asc' },
          ...(skip !== undefined ? { skip } : {}),
          ...(take !== undefined ? { take } : {}),
          include: {
            video: {
              select: {
                id: true,
                title: true,
                thumbnailUrl: true,
                durationSec: true,
                embedUrl: true,
                language: true,
                ageRating: true,
                validationStatus: true,
                embedStatus: true,
                submitterApprovedAt: true,
              },
            },
          },
        },
      },
    })
    if (!playlist) throw new NotFoundException('Playlist introuvable')
    return playlist
  }

  /**
   * One round trip for the child TV/home screen: the child's visible playlists plus the first
   * `perPlaylist` visible videos of each. Replaces one HTTP request per playlist from the client.
   * Visibility, access and unavailable-embed rules are exactly those of findAll/findVideosPaginated.
   */
  async findChildHome(userId: string, profileId: string, perPlaylist = 16) {
    const limit = Math.min(Math.max(Math.trunc(perPlaylist) || 16, 1), 50)
    await this.assertChildMayWatch(userId, profileId)
    const playlists = await this.findAll(userId, profileId)
    const withVideos = playlists.filter((p) => (p._count?.playlistVideos ?? 0) > 0)

    const pages: Array<{ playlistId: string; playlistName: string; items: Awaited<ReturnType<PlaylistService['findVideosPaginated']>>['items'] }> = []
    const CONCURRENCY = 5
    for (let i = 0; i < withVideos.length; i += CONCURRENCY) {
      const batch = withVideos.slice(i, i + CONCURRENCY)
      const settled = await Promise.allSettled(
        batch.map((p) => this.findVideosPaginated(userId, p.id, { page: 1, limit, profileId })),
      )
      settled.forEach((res, idx) => {
        // A playlist that fails to load is skipped, like the per-request client behaviour it replaces.
        if (res.status === 'fulfilled') {
          pages.push({ playlistId: batch[idx].id, playlistName: batch[idx].name, items: res.value.items })
        }
      })
    }
    return { playlists, pages }
  }

  async findVideosPaginated(
    userId: string,
    playlistId: string,
    options: { page?: number; limit?: number; q?: string; profileId?: string },
  ) {
    if (options.profileId) await this.assertChildMayWatch(userId, options.profileId)
    const playlist = await this.prisma.playlist.findFirst({
      where: {
        id: playlistId,
        deletedAt: null,
        OR: [
          { ownerId: userId },
          { accesses: { some: { grantedTo: userId } } },
        ],
      },
      select: { id: true },
    })
    if (!playlist) throw new NotFoundException('Playlist introuvable')

    const page = Math.max(options.page ?? 1, 1)
    const limit = Math.min(Math.max(options.limit ?? 30, 1), 100)
    const skip = (page - 1) * limit
    const videoWhere = await this.buildVideoVisibilityWhere(userId, options.profileId, options.q)
    const where: Prisma.PlaylistVideoWhereInput = { playlistId, video: videoWhere }

    const [items, total] = await this.prisma.$transaction([
      this.prisma.playlistVideo.findMany({
        where,
        orderBy: { position: 'asc' },
        skip,
        take: limit,
        include: {
          video: {
            select: {
              id: true,
              title: true,
              thumbnailUrl: true,
              durationSec: true,
              embedUrl: true,
              language: true,
              ageRating: true,
              validationStatus: true,
              embedStatus: true,
              submitterApprovedAt: true,
            },
          },
        },
      }),
      this.prisma.playlistVideo.count({ where }),
    ])

    return {
      items,
      total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
    }
  }

  async update(userId: string, playlistId: string, dto: UpdatePlaylistDto) {
    const current = await this.assertOwner(userId, playlistId)

    // Une playlist ne peut jamais perdre son profil : on interdit profileId null/vide.
    // (ValidationPipe crée l'objet avec profileId = undefined quand il est absent : on teste la valeur, pas la clé.)
    const explicitlyEmpty = dto.profileId === null || dto.profileId === ''
    if (explicitlyEmpty) {
      throw new BadRequestException({
        message: 'Une playlist doit rester rattachée à un profil.',
        code: 'PROFILE_REQUIRED',
      })
    }

    // Le profil actuel doit exister encore (sinon la sauvegarde est refusée).
    await this.assertPlaylistProfileLive(userId, current.profileId)

    let nextProfileId: string | undefined
    if (dto.profileId && dto.profileId !== current.profileId) {
      await this.assertProfileOwnedBy(userId, dto.profileId)
      await this.assertPlaylistQuota(userId, dto.profileId)
      nextProfileId = dto.profileId
    }

    return this.prisma.playlist.update({
      where: { id: playlistId },
      data: {
        ...(nextProfileId && { profileId: nextProfileId }),
        ...(dto.name && { name: dto.name }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.visibility && { visibility: dto.visibility }),
        ...(dto.targetAgeGroup && { targetAgeGroup: dto.targetAgeGroup }),
        ...(dto.languages && { languages: dto.languages }),
      },
      select: PLAYLIST_SELECT,
    })
  }

  async remove(userId: string, playlistId: string) {
    await this.assertOwner(userId, playlistId)
    await this.prisma.playlist.update({
      where: { id: playlistId },
      data: { deletedAt: new Date() },
    })
  }

  async addVideo(userId: string, playlistId: string, dto: AddVideoDto) {
    const target = await this.assertOwnerOrEditor(userId, playlistId)
    // Une vidéo n'entre que dans une playlist rattachée à un profil existant (celui du propriétaire).
    await this.assertPlaylistProfileLive(target.ownerId ?? userId, target.profileId)

    const video = await this.prisma.video.findFirst({
      where: { id: dto.videoId, validationStatus: 'APPROVED' },
    })
    if (!video) throw new BadRequestException('Vidéo introuvable ou non approuvée')

    const maxPos = await this.prisma.playlistVideo.aggregate({
      where: { playlistId },
      _max: { position: true },
    })
    const position = dto.position ?? (maxPos._max.position ?? -1) + 1

    const created = await this.prisma.playlistVideo.create({
      data: { playlistId, videoId: dto.videoId, position, addedById: userId },
    })

    if (this.notificationService?.notifyParentEvent) {
      const pl = await this.prisma.playlist.findFirst({ where: { id: playlistId }, select: { name: true, ownerId: true } }).catch(() => null)
      if (pl) {
        void this.notificationService.notifyParentEvent(pl.ownerId, 'PLAYLIST_VIDEO_CHANGED', {
          action: 'ADD',
          playlistId,
          playlistName: pl.name,
          videoId: dto.videoId,
          videoTitle: video.title,
        }).catch(() => {})
      }
    }

    return created
  }

  async removeVideo(userId: string, playlistId: string, videoId: string) {
    await this.assertOwnerOrEditor(userId, playlistId)
    const pv = await this.prisma.playlistVideo.findUnique({
      where: { playlistId_videoId: { playlistId, videoId } },
    })
    if (!pv) throw new NotFoundException('Vidéo non trouvée dans cette playlist')
    await this.prisma.playlistVideo.delete({
      where: { playlistId_videoId: { playlistId, videoId } },
    })

    if (this.notificationService?.notifyParentEvent) {
      const pl = await this.prisma.playlist.findFirst({ where: { id: playlistId }, select: { name: true, ownerId: true } }).catch(() => null)
      if (pl) {
        void this.notificationService.notifyParentEvent(pl.ownerId, 'PLAYLIST_VIDEO_CHANGED', {
          action: 'REMOVE',
          playlistId,
          playlistName: pl.name,
          videoId,
        }).catch(() => {})
      }
    }
  }

  async reorderVideos(userId: string, playlistId: string, dto: ReorderVideosDto) {
    await this.assertOwnerOrEditor(userId, playlistId)
    await this.prisma.$transaction(
      dto.videoIds.map((videoId, position) =>
        this.prisma.playlistVideo.updateMany({
          where: { playlistId, videoId },
          data: { position },
        }),
      ),
    )
  }

  async share(userId: string, playlistId: string, dto: SharePlaylistDto) {
    await this.assertOwner(userId, playlistId)
    const target = await this.prisma.user.findUnique({
      where: { email: dto.email, deletedAt: null },
      select: { id: true },
    })
    if (!target) throw new NotFoundException('Utilisateur introuvable')
    return this.prisma.playlistAccess.upsert({
      where: { playlistId_grantedTo: { playlistId, grantedTo: target.id } },
      update: { role: dto.role },
      create: { playlistId, grantedTo: target.id, role: dto.role },
    })
  }

  async revokeShare(userId: string, playlistId: string, targetUserId: string) {
    await this.assertOwner(userId, playlistId)
    await this.prisma.playlistAccess.deleteMany({
      where: { playlistId, grantedTo: targetUserId },
    })
    // Les imports en cours ou en pause de l'éditeur révoqué ne doivent plus écrire dans la playlist.
    await this.prisma.playlistImportJob.updateMany({
      where: { playlistId, userId: targetUserId, status: { in: ['QUEUED', 'PROCESSING', 'PAUSED'] } },
      data: { status: 'CANCELLED', lastError: 'Accès à la playlist révoqué' },
    })
  }

  async generateShareLink(userId: string, playlistId: string) {
    await this.assertOwner(userId, playlistId)
    const shareToken = randomBytes(24).toString('hex')
    const playlist = await this.prisma.playlist.update({
      where: { id: playlistId },
      data: { shareToken, visibility: 'SHARED_LINK' },
      select: { shareToken: true },
    })
    return { shareToken: playlist.shareToken }
  }

  async schedule(userId: string, playlistId: string, dto: SchedulePlaylistDto) {
    await this.assertOwner(userId, playlistId)
    let date: Date | null = null
    if (dto.scheduledPublishAt != null) {
      date = new Date(dto.scheduledPublishAt)
      if (isNaN(date.getTime())) throw new BadRequestException('Date invalide')
      if (date <= new Date()) throw new BadRequestException('La date doit être dans le futur')
    }
    return this.prisma.playlist.update({
      where: { id: playlistId },
      data: { scheduledPublishAt: date },
      select: { id: true, scheduledPublishAt: true },
    })
  }

  async findScheduled(userRole: string) {
    if (userRole !== 'ADMIN' && userRole !== 'MODERATOR') {
      throw new ForbiddenException('Accès réservé aux administrateurs')
    }
    return this.prisma.playlist.findMany({
      where: { scheduledPublishAt: { not: null }, deletedAt: null },
      select: {
        id: true,
        name: true,
        visibility: true,
        scheduledPublishAt: true,
        targetAgeGroup: true,
        _count: { select: { playlistVideos: true } },
        owner: { select: { id: true, email: true } },
      },
      orderBy: { scheduledPublishAt: 'asc' },
    })
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async publishScheduled() {
    const now = new Date()
    const due = await this.prisma.playlist.findMany({
      where: {
        scheduledPublishAt: { lte: now },
        visibility: 'PRIVATE' as never,
        deletedAt: null,
      },
      select: { id: true },
    })
    if (due.length === 0) return
    await Promise.all(
      due.map(({ id }) =>
        this.prisma.playlist.updateMany({
          where: {
            id,
            scheduledPublishAt: { lte: now },
            visibility: 'PRIVATE' as never,
            deletedAt: null,
          },
          data: {
            visibility: 'SHARED_LINK' as never,
            shareToken: randomBytes(24).toString('hex'),
            scheduledPublishAt: null,
          },
        }),
      ),
    )
  }

  async duplicatePlaylist(userId: string, playlistId: string, userRole?: string) {
    const original = await this.prisma.playlist.findFirst({
      where: { id: playlistId, ownerId: userId, deletedAt: null },
      include: {
        playlistVideos: {
          orderBy: { position: 'asc' },
          select: { videoId: true, position: true },
        },
      },
    })
    if (!original) throw new NotFoundException('Playlist introuvable')

    let role = userRole
    if (role !== 'MODERATOR' && role !== 'ADMIN') {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { role: true, email: true },
      })
      if (isConfiguredModeratorEmail(user?.email) && user?.role !== 'MODERATOR' && user?.role !== 'ADMIN') {
        await this.prisma.user.update({
          where: { id: userId },
          data: { role: 'MODERATOR' },
        })
        role = 'MODERATOR'
      } else if (user?.role) {
        role = user.role
      }
    }

    const isUnlimited = role === 'MODERATOR' || role === 'ADMIN'

    if (!isUnlimited) {
      await this.assertPlaylistQuota(userId, original.profileId)
    }

    return this.prisma.$transaction(async (tx) => {
      const copy = await tx.playlist.create({
        data: {
          ownerId: userId,
          profileId: original.profileId,
          name: `Copie de ${original.name}`,
          description: original.description,
          visibility: original.visibility,
          targetAgeGroup: original.targetAgeGroup,
          languages: original.languages,
        },
        select: PLAYLIST_SELECT,
      })
      if (original.playlistVideos.length > 0) {
        await tx.playlistVideo.createMany({
          data: original.playlistVideos.map(pv => ({
            playlistId: copy.id,
            videoId: pv.videoId,
            position: pv.position,
            addedById: userId,
          })),
        })
      }
      return copy
    })
  }

  async findByShareToken(shareToken: string) {
    const playlist = await this.prisma.playlist.findFirst({
      where: { shareToken, visibility: 'SHARED_LINK', deletedAt: null },
      include: {
        playlistVideos: {
          where: { video: { validationStatus: 'APPROVED' } },
          orderBy: { position: 'asc' },
          include: {
            video: {
              select: {
                id: true,
                title: true,
                thumbnailUrl: true,
                durationSec: true,
                embedUrl: true,
                language: true,
                ageRating: true,
              },
            },
          },
        },
      },
    })
    if (!playlist) throw new NotFoundException('Playlist introuvable ou accès non autorisé')
    return playlist
  }

  private async assertOwner(userId: string, playlistId: string) {
    const playlist = await this.prisma.playlist.findFirst({
      where: { id: playlistId, ownerId: userId, deletedAt: null },
    })
    if (!playlist) throw new NotFoundException('Playlist introuvable')
    return playlist
  }

  /** Le profil auquel la playlist est rattachée doit exister (non supprimé) pour toute sauvegarde. */
  private async assertPlaylistProfileLive(ownerId: string, profileId: string | null | undefined): Promise<void> {
    const profile = profileId
      ? await this.prisma.childProfile.findFirst({
          where: { id: profileId, userId: ownerId, deletedAt: null },
          select: { id: true },
        })
      : null
    if (!profile) {
      throw new BadRequestException({
        message: 'Le profil de cette playlist n’existe plus : rattachez-la à un profil existant.',
        code: 'PROFILE_REQUIRED',
      })
    }
  }

  async exportCsv(userId: string, playlistId: string): Promise<string> {
    const playlist = await this.prisma.playlist.findFirst({
      where: {
        id: playlistId,
        deletedAt: null,
        OR: [
          { ownerId: userId },
          { accesses: { some: { grantedTo: userId } } },
        ],
      },
      select: {
        name: true,
        playlistVideos: {
          orderBy: { position: 'asc' },
          select: {
            position: true,
            video: {
              select: {
                title: true,
                embedUrl: true,
                durationSec: true,
                ageRating: true,
                language: true,
              },
            },
          },
        },
      },
    })
    if (!playlist) throw new NotFoundException('Playlist introuvable ou accès non autorisé')

    const header = 'Position,Titre,URL,Durée (sec),Classification,Langue'
    const lines = playlist.playlistVideos.map(pv => {
      const title = this.csvEscape(pv.video.title)
      const url = this.csvEscape(pv.video.embedUrl)
      const dur = pv.video.durationSec ?? ''
      const rating = pv.video.ageRating
      const lang = pv.video.language ?? ''
      return `${pv.position},${title},${url},${dur},${rating},${lang}`
    })
    return '﻿' + header + '\n' + lines.join('\n')
  }

  private async assertOwnerOrEditor(userId: string, playlistId: string) {
    const playlist = await this.prisma.playlist.findFirst({
      where: {
        id: playlistId,
        deletedAt: null,
        OR: [
          { ownerId: userId },
          { accesses: { some: { grantedTo: userId, role: 'EDITOR' } } },
        ],
      },
    })
    if (!playlist) throw new ForbiddenException('Accès refusé à cette playlist')
    return playlist
  }

  private csvEscape(value: string | null | undefined): string {
    if (value == null) return ''
    const str = String(value)
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`
    }
    return str
  }
}
