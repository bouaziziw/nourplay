import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common'
import { randomInt } from 'crypto'
import { Prisma } from '@nourplay/db'
import { PrismaService } from '../../common/prisma/prisma.service'
import { TvCastGateway, type TvRemoteCommandType } from './tv-cast.gateway'

const PAIRING_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export interface TvQueueItem {
  videoId: string
  title: string
  embedUrl: string
  thumbnailUrl?: string | null
  durationSec?: number | null
}

@Injectable()
export class TvCastService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly gateway?: TvCastGateway,
  ) {}

  private generatePairingCode(): string {
    let code = ''
    for (let i = 0; i < 6; i++) {
      code += PAIRING_ALPHABET[randomInt(0, PAIRING_ALPHABET.length)]
    }
    return code
  }

  async createSession(deviceName = 'TV NourPlay') {
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)
    let pairingCode = this.generatePairingCode()
    for (let attempt = 0; attempt < 5; attempt++) {
      const existing = await this.prisma.tvSession.findUnique({ where: { pairingCode } })
      if (!existing) break
      pairingCode = this.generatePairingCode()
    }

    const session = await this.prisma.tvSession.create({
      data: {
        pairingCode,
        deviceName: deviceName.slice(0, 60) || 'TV NourPlay',
        status: 'WAITING',
        queue: [],
        playbackState: { playing: false, positionSec: 0, volume: 100, muted: false },
        expiresAt,
      },
    })

    return {
      ...session,
      qrPayload: `nourplay://tv-pair?code=${session.pairingCode}`,
    }
  }

  async getSessionByCode(pairingCode: string) {
    const normalized = pairingCode.trim().toUpperCase()
    const session = await this.prisma.tvSession.findUnique({ where: { pairingCode: normalized } })
    if (!session || session.expiresAt < new Date()) {
      throw new NotFoundException('Session TV introuvable ou expirée')
    }
    // Public endpoint: never expose which parent account the TV is paired with.
    const { userId: _userId, ...publicSession } = session
    return publicSession
  }

  async pairSession(userId: string, pairingCode: string, deviceName?: string) {
    const normalized = pairingCode.trim().toUpperCase()
    if (!/^[A-Z0-9]{6}$/.test(normalized)) {
      throw new BadRequestException('Code de jumelage TV invalide (6 caractères)')
    }

    const session = await this.prisma.tvSession.findUnique({ where: { pairingCode: normalized } })
    if (!session || session.expiresAt < new Date()) {
      throw new NotFoundException('Code TV introuvable ou expiré')
    }

    const updated = await this.prisma.tvSession.update({
      where: { id: session.id },
      data: {
        userId,
        status: 'PAIRED',
        lastSeenAt: new Date(),
        ...(deviceName?.trim() ? { deviceName: deviceName.trim().slice(0, 60) } : {}),
      },
    })

    this.gateway?.emitTvPaired(updated.pairingCode, { sessionId: updated.id, userId })
    return updated
  }

  async listUserSessions(userId: string) {
    return this.prisma.tvSession.findMany({
      where: { userId, expiresAt: { gt: new Date() } },
      orderBy: { lastSeenAt: 'desc' },
    })
  }

  async sendCommand(
    userId: string,
    sessionId: string,
    input: {
      type: TvRemoteCommandType
      videoId?: string
      positionSec?: number
      volume?: number
      muted?: boolean
    },
  ) {
    const session = await this.prisma.tvSession.findUnique({ where: { id: sessionId } })
    if (!session || session.expiresAt < new Date()) {
      throw new NotFoundException('Session TV introuvable ou expirée')
    }
    if (session.userId !== userId) throw new ForbiddenException()

    let queue: TvQueueItem[] = Array.isArray(session.queue)
      ? (session.queue as unknown as TvQueueItem[])
      : []
    let currentVideoId = session.currentVideoId
    const state = (session.playbackState && typeof session.playbackState === 'object'
      ? { ...(session.playbackState as Record<string, unknown>) }
      : { playing: false, positionSec: 0, volume: 100, muted: false })
    let status = session.status

    if ((input.type === 'PLAY_VIDEO' || input.type === 'QUEUE_ADD') && input.videoId) {
      const video = await this.prisma.video.findUnique({
        where: { id: input.videoId },
        select: { id: true, title: true, embedUrl: true, thumbnailUrl: true, durationSec: true },
      })
      if (!video) throw new NotFoundException('Vidéo introuvable')

      const item: TvQueueItem = {
        videoId: video.id,
        title: video.title,
        embedUrl: video.embedUrl,
        thumbnailUrl: video.thumbnailUrl,
        durationSec: video.durationSec,
      }

      if (input.type === 'PLAY_VIDEO') {
        currentVideoId = video.id
        if (!queue.some(q => q.videoId === video.id)) {
          queue = [item, ...queue]
        }
        state.playing = true
        state.positionSec = 0
        status = 'PLAYING'
      } else {
        if (!queue.some(q => q.videoId === video.id)) {
          queue = [...queue, item]
        }
        if (!currentVideoId) {
          currentVideoId = video.id
        }
      }
    } else if (input.type === 'QUEUE_REMOVE' && input.videoId) {
      queue = queue.filter(q => q.videoId !== input.videoId)
      if (currentVideoId === input.videoId) {
        currentVideoId = queue[0]?.videoId ?? null
      }
    } else if (input.type === 'QUEUE_NEXT') {
      const idx = queue.findIndex(q => q.videoId === currentVideoId)
      const next = idx >= 0 ? queue[idx + 1] : queue[0]
      if (next) {
        currentVideoId = next.videoId
        state.playing = true
        state.positionSec = 0
        status = 'PLAYING'
      }
    } else if (input.type === 'QUEUE_CLEAR') {
      queue = []
      currentVideoId = null
      state.playing = false
      status = 'PAIRED'
    } else if (input.type === 'PLAY') {
      state.playing = true
      status = 'PLAYING'
    } else if (input.type === 'PAUSE') {
      state.playing = false
      status = 'PAUSED'
    } else if (input.type === 'SEEK' && typeof input.positionSec === 'number') {
      state.positionSec = Math.max(0, Math.round(input.positionSec))
    } else if (input.type === 'SET_VOLUME' && typeof input.volume === 'number') {
      state.volume = Math.min(100, Math.max(0, Math.round(input.volume)))
    } else if (input.type === 'MUTE') {
      state.muted = input.muted ?? !Boolean(state.muted)
    } else if (input.type === 'STOP') {
      state.playing = false
      state.positionSec = 0
      status = 'PAIRED'
    }

    const updated = await this.prisma.tvSession.update({
      where: { id: sessionId },
      data: {
        currentVideoId,
        queue: queue as unknown as Prisma.InputJsonValue,
        playbackState: state as unknown as Prisma.InputJsonValue,
        status,
        lastSeenAt: new Date(),
      },
    })

    this.gateway?.emitTvCommand(updated.pairingCode, userId, {
      type: input.type,
      currentVideoId,
      queue,
      playbackState: state,
      status,
    })

    return updated
  }

  async unpairSession(userId: string, sessionId: string) {
    const session = await this.prisma.tvSession.findUnique({ where: { id: sessionId } })
    if (!session) throw new NotFoundException('Session TV introuvable')
    if (session.userId !== userId) throw new ForbiddenException()

    await this.prisma.tvSession.delete({ where: { id: sessionId } })
    this.gateway?.emitTvDisconnected(session.pairingCode)
    return { unpaired: true }
  }
}
