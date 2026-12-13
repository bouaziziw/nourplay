import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
  forwardRef,
} from '@nestjs/common'
import { Queue, Worker } from 'bullmq'
import { Redis } from 'ioredis'
import { PlaylistImportStatus, Prisma } from '@nourplay/db'
import { PrismaService } from '../../common/prisma/prisma.service'
import { CacheService } from '../../common/cache/cache.service'
import {
  PLAYLIST_IMPORT_QUEUE,
  QUEUE_NAME_PLAYLIST_IMPORT,
  REDIS_CLIENT,
  VIDEO_VALIDATION_QUEUE,
  formatRedisError,
} from '../../common/bull/bull.module'
import { PlaylistService, type ExternalPlaylistItem } from './playlist.service'

export interface PlaylistImportErrorItem {
  externalId: string
  title?: string
  reason: string
}

const IMPORT_JOB_CACHE_TTL = 3600
const MAX_STORED_ERRORS = 100
const INLINE_STEP_LOCK_TTL_SEC = 45
const INLINE_INITIAL_BATCHES = 2
const INLINE_POLL_BATCHES = 2
const INLINE_STEP_BUDGET_MS = 9000

export interface ProcessJobOptions {
  maxBatches?: number
  maxDurationMs?: number
}

@Injectable()
export class PlaylistImportService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PlaylistImportService.name)
  private worker: Worker | null = null
  private workerConnection: Redis | null = null
  private readonly activeLocalJobs = new Set<string>()

  constructor(
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => PlaylistService)) private readonly playlistService: PlaylistService,
    @Inject(VIDEO_VALIDATION_QUEUE) private readonly validationQueue: Queue,
    @Optional() @Inject(PLAYLIST_IMPORT_QUEUE) private readonly importQueue?: Queue,
    @Optional() @Inject(REDIS_CLIENT) private readonly redis?: Redis,
    @Optional() private readonly cache?: CacheService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.VERCEL === '1' || !this.redis) {
      return
    }
    try {
      let hasLoggedWarning = false
      const logWorkerWarning = (err: unknown) => {
        if (!hasLoggedWarning) {
          hasLoggedWarning = true
          this.logger.warn(`PlaylistImport worker waiting for Redis: ${formatRedisError(err)}`)
        }
      }

      // Dedicated non-lazy connection so blocking Worker commands never share REDIS_CLIENT
      const workerConn =
        typeof this.redis.duplicate === 'function'
          ? this.redis.duplicate({ maxRetriesPerRequest: null, lazyConnect: false })
          : this.redis
      if (workerConn !== this.redis) {
        this.workerConnection = workerConn
        workerConn.on('ready', () => {
          if (hasLoggedWarning) {
            hasLoggedWarning = false
            this.logger.log('PlaylistImport worker connected to Redis')
          }
        })
        workerConn.on('error', logWorkerWarning)
      }

      this.worker = new Worker(
        QUEUE_NAME_PLAYLIST_IMPORT,
        async (job) => {
          const data = job.data as { importJobId: string }
          if (data?.importJobId) {
            await this.processJob(data.importJobId)
          }
        },
        {
          connection: workerConn,
          concurrency: 2,
        },
      )
      this.worker.on('error', logWorkerWarning)
    } catch (err) {
      this.logger.warn(`Could not start PlaylistImport worker: ${formatRedisError(err)}`)
    }
  }

  async onModuleDestroy() {
    if (this.worker) {
      await this.worker.close().catch(() => {})
      this.worker = null
    }
    if (this.workerConnection) {
      this.workerConnection.disconnect()
      this.workerConnection = null
    }
  }

  private hasActiveBackgroundWorker(): boolean {
    return Boolean(this.importQueue && this.worker && this.redis?.status === 'ready')
  }

  private shouldProcessInlineInRequest(): boolean {
    return process.env.NODE_ENV !== 'test' && !this.hasActiveBackgroundWorker()
  }

  private async acquireStepLock(jobId: string): Promise<string | null> {
    if (this.activeLocalJobs.has(jobId)) return null
    this.activeLocalJobs.add(jobId)

    const token = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    if (this.redis?.status === 'ready') {
      try {
        const acquired = await this.redis.set(
          `import_job_lock:${jobId}`,
          token,
          'EX',
          INLINE_STEP_LOCK_TTL_SEC,
          'NX',
        )
        if (!acquired) {
          this.activeLocalJobs.delete(jobId)
          return null
        }
      } catch {
        // Fall back to process-local lock if Redis is unreachable
      }
    }
    return token
  }

  private async releaseStepLock(jobId: string, token: string): Promise<void> {
    this.activeLocalJobs.delete(jobId)
    if (this.redis?.status === 'ready') {
      try {
        const current = await this.redis.get(`import_job_lock:${jobId}`)
        if (current === token) {
          await this.redis.del(`import_job_lock:${jobId}`)
        }
      } catch {
        // Best-effort lock release
      }
    }
  }

  async startImportJob(
    userId: string,
    playlistId: string,
    externalUrl: string,
    batchSize = 25,
  ) {
    const { provider } = this.playlistService.parseSupportedExternalUrl(externalUrl)
    await this.assertPlaylistWritable(userId, playlistId)

    const clampedBatch = Math.min(Math.max(batchSize || 25, 10), 50)
    const job = await this.prisma.playlistImportJob.create({
      data: {
        playlistId,
        userId,
        externalUrl: externalUrl.trim(),
        sourceSlug: provider,
        status: PlaylistImportStatus.QUEUED,
        batchSize: clampedBatch,
      },
    })

    await this.cacheJobSnapshot(job)

    // On serverless (Vercel) or when no BullMQ worker is active, advance the first
    // batches inline before flushing the response so execution is never frozen mid-job.
    if (this.shouldProcessInlineInRequest()) {
      const progressed = await this.runLockedStep(job.id, {
        maxBatches: INLINE_INITIAL_BATCHES,
        maxDurationMs: INLINE_STEP_BUDGET_MS,
      })
      return progressed ?? job
    }

    await this.dispatchJob(job.id)
    return job
  }

  private async runLockedStep(jobId: string, options?: ProcessJobOptions) {
    const lockToken = await this.acquireStepLock(jobId)
    if (!lockToken) {
      return this.prisma.playlistImportJob.findUnique({ where: { id: jobId } })
    }
    try {
      return await this.processJob(jobId, options)
    } finally {
      await this.releaseStepLock(jobId, lockToken)
    }
  }

  private async dispatchJob(jobId: string): Promise<void> {
    if (this.hasActiveBackgroundWorker() && this.importQueue) {
      try {
        await this.importQueue.add(
          'import-batch',
          { importJobId: jobId },
          {
            jobId: `playlist-import-${jobId}-${Date.now()}`,
            attempts: 3,
            backoff: { type: 'exponential', delay: 3000 },
            removeOnComplete: 50,
            removeOnFail: 50,
          },
        )
        return
      } catch (err) {
        this.logger.warn(`BullMQ enqueue failed for import ${jobId}, falling back to async runner: ${err instanceof Error ? err.message : err}`)
      }
    }

    if (this.activeLocalJobs.has(jobId)) return
    this.activeLocalJobs.add(jobId)
    setImmediate(() => {
      void this.processJob(jobId).finally(() => {
        this.activeLocalJobs.delete(jobId)
      })
    })
  }

  async processJob(jobId: string, options?: ProcessJobOptions) {
    const startedAt = Date.now()
    const maxBatches = options?.maxBatches ?? Number.POSITIVE_INFINITY
    const maxDurationMs = options?.maxDurationMs ?? Number.POSITIVE_INFINITY

    const job = await this.prisma.playlistImportJob.findUnique({ where: { id: jobId } })
    if (!job) return null
    if (
      job.status === PlaylistImportStatus.CANCELLED
      || job.status === PlaylistImportStatus.PAUSED
      || job.status === PlaylistImportStatus.COMPLETED
      || job.status === PlaylistImportStatus.FAILED
    ) {
      return job
    }

    // Réautorisation avant tout traitement (y compris en arrière-plan) : si le propriétaire de la tâche
    // n'a plus l'écriture sur la playlist (partage révoqué, playlist supprimée), l'import est annulé.
    if (!(await this.canWritePlaylist(job.userId, job.playlistId))) {
      const cancelled = await this.prisma.playlistImportJob.update({
        where: { id: jobId },
        data: { status: PlaylistImportStatus.CANCELLED, lastError: 'Accès à la playlist révoqué' },
      })
      await this.cacheJobSnapshot(cancelled)
      return cancelled
    }

    let currentJob = await this.prisma.playlistImportJob.update({
      where: { id: jobId },
      data: { status: PlaylistImportStatus.PROCESSING, lastError: null },
    })
    await this.cacheJobSnapshot(currentJob)

    let playlistItems: ExternalPlaylistItem[]
    try {
      const rawItems = await this.playlistService.fetchExternalPlaylist(job.externalUrl)
      playlistItems = [...new Map(rawItems.map(item => [`${item.sourceSlug}:${item.externalId}`, item])).values()]
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erreur lors de la récupération de la playlist externe'
      const failed = await this.prisma.playlistImportJob.update({
        where: { id: jobId },
        data: { status: PlaylistImportStatus.FAILED, lastError: message },
      })
      await this.cacheJobSnapshot(failed)
      return failed
    }

    const totalVideos = playlistItems.length
    if (totalVideos === 0) {
      const empty = await this.prisma.playlistImportJob.update({
        where: { id: jobId },
        data: {
          status: PlaylistImportStatus.FAILED,
          lastError: 'Cette playlist ou chaîne ne contient aucune vidéo accessible',
        },
      })
      await this.cacheJobSnapshot(empty)
      return empty
    }

    currentJob = await this.prisma.playlistImportJob.update({
      where: { id: jobId },
      data: { totalVideos },
    })
    await this.cacheJobSnapshot(currentJob)

    const uniqueSlugs = [...new Set(playlistItems.map(item => item.sourceSlug))]
    const sourceMap = await this.playlistService.ensureSourcesForSlugs(uniqueSlugs)

    const startOffset = Math.min(currentJob.processedVideos, totalVideos)
    const batchSize = Math.min(Math.max(currentJob.batchSize || 25, 10), 50)
    const existingErrors: PlaylistImportErrorItem[] = Array.isArray(currentJob.errors)
      ? (currentJob.errors as unknown as PlaylistImportErrorItem[])
      : []

    let processedVideos = startOffset
    let importedVideos = currentJob.importedVideos
    let skippedVideos = currentJob.skippedVideos
    let duplicateVideos = currentJob.duplicateVideos
    let failedVideos = currentJob.failedVideos
    const errors = [...existingErrors]

    // Find current max position in playlist so resume appends cleanly
    const maxPosAgg = await this.prisma.playlistVideo.aggregate({
      where: { playlistId: job.playlistId },
      _max: { position: true },
    })
    let nextPosition = (maxPosAgg._max.position ?? -1) + 1

    let batchesRun = 0
    for (let i = startOffset; i < totalVideos; i += batchSize) {
      if (batchesRun >= maxBatches || (batchesRun > 0 && Date.now() - startedAt >= maxDurationMs)) {
        return currentJob
      }
      batchesRun++

      // Check for pause / cancel before each batch
      const latestState = await this.prisma.playlistImportJob.findUnique({
        where: { id: jobId },
        select: { status: true },
      })
      if (!latestState || latestState.status === PlaylistImportStatus.CANCELLED || latestState.status === PlaylistImportStatus.PAUSED) {
        return this.prisma.playlistImportJob.findUnique({ where: { id: jobId } })
      }

      const batch = playlistItems.slice(i, i + batchSize)
      try {
        const batchResult = await this.ingestBatch({
          userId: job.userId,
          playlistId: job.playlistId,
          batch,
          sourceMap,
          startPosition: nextPosition,
        })
        nextPosition += batchResult.importedCount
        processedVideos += batch.length
        importedVideos += batchResult.importedCount
        duplicateVideos += batchResult.duplicateCount
        skippedVideos += batchResult.skippedCount
        failedVideos += batchResult.failedCount
        if (batchResult.errors.length > 0 && errors.length < MAX_STORED_ERRORS) {
          errors.push(...batchResult.errors.slice(0, MAX_STORED_ERRORS - errors.length))
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : 'Erreur sur le lot'
        failedVideos += batch.length
        processedVideos += batch.length
        if (errors.length < MAX_STORED_ERRORS) {
          errors.push({
            externalId: batch[0]?.externalId ?? 'batch',
            title: `Lot ${Math.floor(i / batchSize) + 1}`,
            reason,
          })
        }
      }

      currentJob = await this.prisma.playlistImportJob.update({
        where: { id: jobId },
        data: {
          processedVideos,
          importedVideos,
          duplicateVideos,
          skippedVideos,
          failedVideos,
          nextCursor: processedVideos < totalVideos ? String(processedVideos) : null,
          errors: errors as unknown as Prisma.InputJsonValue,
        },
      })
      await this.cacheJobSnapshot(currentJob)
    }

    const finalCheck = await this.prisma.playlistImportJob.findUnique({
      where: { id: jobId },
      select: { status: true },
    })
    if (finalCheck?.status === PlaylistImportStatus.CANCELLED || finalCheck?.status === PlaylistImportStatus.PAUSED) {
      return this.prisma.playlistImportJob.findUnique({ where: { id: jobId } })
    }

    const completedJob = await this.prisma.playlistImportJob.update({
      where: { id: jobId },
      data: {
        status: PlaylistImportStatus.COMPLETED,
        completedAt: new Date(),
        nextCursor: null,
      },
    })
    await this.cacheJobSnapshot(completedJob)
    return completedJob
  }

  private async ingestBatch(params: {
    userId: string
    playlistId: string
    batch: ExternalPlaylistItem[]
    sourceMap: Map<string, string>
    startPosition: number
  }): Promise<{
    importedCount: number
    duplicateCount: number
    skippedCount: number
    failedCount: number
    errors: PlaylistImportErrorItem[]
  }> {
    const { userId, playlistId, batch, sourceMap, startPosition } = params
    const errors: PlaylistImportErrorItem[] = []

    const batchResult = await this.prisma.$transaction(async (tx) => {
      await tx.video.createMany({
        data: batch.map(item => ({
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

      const orConditions = batch.map(item => ({
        sourceId: sourceMap.get(item.sourceSlug)!,
        externalId: item.externalId,
      }))
      const videos = await tx.video.findMany({
        where: { OR: orConditions },
        select: {
          id: true,
          sourceId: true,
          externalId: true,
          title: true,
          validationStatus: true,
          submittedById: true,
        },
      })

      const videoByKey = new Map<string, (typeof videos)[number]>()
      for (const v of videos) {
        videoByKey.set(`${v.sourceId}:${v.externalId}`, v)
      }

      const existingLinks = await tx.playlistVideo.findMany({
        where: {
          playlistId,
          videoId: { in: videos.map(v => v.id) },
        },
        select: { videoId: true },
      })
      const existingVideoIds = new Set(existingLinks.map(l => l.videoId))

      const toInsert: Array<{ playlistId: string; videoId: string; position: number; addedById: string }> = []
      const pendingValidationIds: string[] = []
      let duplicateCount = 0
      let skippedCount = 0
      let pos = startPosition

      for (const item of batch) {
        const sourceId = sourceMap.get(item.sourceSlug)!
        const video = videoByKey.get(`${sourceId}:${item.externalId}`)
        if (!video) {
          skippedCount++
          errors.push({ externalId: item.externalId, title: item.title, reason: 'Vidéo introuvable après insertion' })
          continue
        }
        if (video.validationStatus === 'REJECTED' || (video.validationStatus !== 'APPROVED' && video.submittedById !== userId)) {
          skippedCount++
          errors.push({
            externalId: item.externalId,
            title: item.title,
            reason: video.validationStatus === 'REJECTED' ? 'Vidéo refusée par la modération' : 'Vidéo en cours de validation par un autre utilisateur',
          })
          continue
        }
        if (existingVideoIds.has(video.id)) {
          duplicateCount++
          continue
        }
        existingVideoIds.add(video.id)
        toInsert.push({
          playlistId,
          videoId: video.id,
          position: pos++,
          addedById: userId,
        })
        if (video.validationStatus === 'PENDING' && video.submittedById === userId) {
          pendingValidationIds.push(video.id)
        }
      }

      if (toInsert.length > 0) {
        await tx.playlistVideo.createMany({ data: toInsert, skipDuplicates: true })
      }

      return {
        importedCount: toInsert.length,
        duplicateCount,
        skippedCount,
        pendingValidationIds,
      }
    })

    if (batchResult.pendingValidationIds.length > 0) {
      await Promise.allSettled(
        batchResult.pendingValidationIds.map(videoId =>
          this.validationQueue.add(
            'validate',
            { videoId },
            {
              jobId: `video-validation-${videoId}`,
              priority: 1,
              attempts: 3,
              backoff: { type: 'exponential', delay: 5000 },
            },
          ),
        ),
      )
    }

    return {
      importedCount: batchResult.importedCount,
      duplicateCount: batchResult.duplicateCount,
      skippedCount: batchResult.skippedCount,
      failedCount: 0,
      errors,
    }
  }

  async getJobStatus(userId: string, jobId: string) {
    const inlineMode = this.shouldProcessInlineInRequest()
    const cached = await this.cache?.get<Record<string, unknown>>(`import_job:${jobId}`)
    if (cached && cached.userId === userId) {
      const cachedStatus = cached.status as PlaylistImportStatus | undefined
      if (
        !inlineMode
        || (cachedStatus !== PlaylistImportStatus.QUEUED && cachedStatus !== PlaylistImportStatus.PROCESSING)
      ) {
        return cached
      }
    }
    const job = await this.prisma.playlistImportJob.findUnique({ where: { id: jobId } })
    if (!job) throw new NotFoundException('Tâche d’import introuvable')
    if (job.userId !== userId) throw new ForbiddenException()

    if (
      inlineMode
      && (job.status === PlaylistImportStatus.QUEUED || job.status === PlaylistImportStatus.PROCESSING)
    ) {
      const progressed = await this.runLockedStep(job.id, {
        maxBatches: INLINE_POLL_BATCHES,
        maxDurationMs: INLINE_STEP_BUDGET_MS,
      })
      if (progressed) return progressed
    }

    await this.cacheJobSnapshot(job)
    return job
  }

  async processPendingJobs(maxJobs = 3): Promise<number> {
    if (this.hasActiveBackgroundWorker()) return 0
    const pending = await this.prisma.playlistImportJob.findMany({
      where: {
        status: { in: [PlaylistImportStatus.QUEUED, PlaylistImportStatus.PROCESSING] },
      },
      orderBy: { updatedAt: 'asc' },
      take: maxJobs,
      select: { id: true },
    })
    let advanced = 0
    for (const row of pending) {
      const res = await this.runLockedStep(row.id, {
        maxBatches: INLINE_POLL_BATCHES,
        maxDurationMs: INLINE_STEP_BUDGET_MS,
      })
      if (res) advanced++
    }
    return advanced
  }

  async listJobsForPlaylist(userId: string, playlistId: string) {
    await this.assertPlaylistWritable(userId, playlistId)
    return this.prisma.playlistImportJob.findMany({
      where: { playlistId, userId },
      orderBy: { createdAt: 'desc' },
      take: 10,
    })
  }

  async cancelJob(userId: string, jobId: string) {
    const job = await this.prisma.playlistImportJob.findUnique({ where: { id: jobId } })
    if (!job) throw new NotFoundException('Tâche d’import introuvable')
    if (job.userId !== userId) throw new ForbiddenException()
    if (job.status === PlaylistImportStatus.COMPLETED) {
      throw new BadRequestException('Cet import est déjà terminé')
    }
    const updated = await this.prisma.playlistImportJob.update({
      where: { id: jobId },
      data: { status: PlaylistImportStatus.CANCELLED },
    })
    await this.cacheJobSnapshot(updated)
    return updated
  }

  async pauseJob(userId: string, jobId: string) {
    const job = await this.prisma.playlistImportJob.findUnique({ where: { id: jobId } })
    if (!job) throw new NotFoundException('Tâche d’import introuvable')
    if (job.userId !== userId) throw new ForbiddenException()
    if (job.status !== PlaylistImportStatus.QUEUED && job.status !== PlaylistImportStatus.PROCESSING) {
      throw new BadRequestException('Seul un import en cours peut être mis en pause')
    }
    const updated = await this.prisma.playlistImportJob.update({
      where: { id: jobId },
      data: { status: PlaylistImportStatus.PAUSED },
    })
    await this.cacheJobSnapshot(updated)
    return updated
  }

  async resumeJob(userId: string, jobId: string) {
    const job = await this.prisma.playlistImportJob.findUnique({ where: { id: jobId } })
    if (!job) throw new NotFoundException('Tâche d’import introuvable')
    if (job.userId !== userId) throw new ForbiddenException()
    if (job.status === PlaylistImportStatus.COMPLETED) {
      return job
    }
    // Droit actuel d'écriture (un éditeur révoqué ne peut pas reprendre un import déjà créé).
    await this.assertPlaylistWritable(userId, job.playlistId)
    const updated = await this.prisma.playlistImportJob.update({
      where: { id: jobId },
      data: { status: PlaylistImportStatus.QUEUED, lastError: null },
    })
    await this.cacheJobSnapshot(updated)
    if (this.shouldProcessInlineInRequest()) {
      const progressed = await this.runLockedStep(jobId, {
        maxBatches: INLINE_INITIAL_BATCHES,
        maxDurationMs: INLINE_STEP_BUDGET_MS,
      })
      return progressed ?? updated
    }
    await this.dispatchJob(jobId)
    return updated
  }

  private async canWritePlaylist(userId: string, playlistId: string): Promise<boolean> {
    try {
      await this.assertPlaylistWritable(userId, playlistId)
      return true
    } catch {
      return false
    }
  }

  private async assertPlaylistWritable(userId: string, playlistId: string) {
    const playlist = await this.prisma.playlist.findFirst({
      where: {
        id: playlistId,
        deletedAt: null,
        OR: [
          { ownerId: userId },
          { accesses: { some: { grantedTo: userId, role: 'EDITOR' } } },
        ],
      },
      select: { id: true },
    })
    if (!playlist) throw new ForbiddenException('Accès refusé à cette playlist')
  }

  private async cacheJobSnapshot(job: Record<string, unknown> & { id: string }) {
    await this.cache?.set(`import_job:${job.id}`, job, IMPORT_JOB_CACHE_TTL)
  }
}
