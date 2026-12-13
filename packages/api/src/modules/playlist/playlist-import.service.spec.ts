import { describe, it, expect, beforeEach, vi } from 'vitest'
import { PlaylistImportStatus } from '@nourplay/db'
import { PlaylistImportService } from './playlist-import.service'
import { safeFetchWithRetry } from '../../common/http/safe-fetch'

describe('safeFetchWithRetry', () => {
  it('retries on 429 rate limit with exponential backoff and succeeds', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 429, headers: { get: () => null }, json: async () => ({}), text: async () => '' })
      .mockResolvedValueOnce({ ok: false, status: 503, headers: { get: () => null }, json: async () => ({}), text: async () => '' })
      .mockResolvedValueOnce({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ items: [] }), text: async () => '' })
    vi.stubGlobal('fetch', fetchMock)

    try {
      const res = await safeFetchWithRetry('https://www.googleapis.com/youtube/v3/videos', undefined, {
        maxRetries: 3,
        baseDelayMs: 5,
        maxDelayMs: 20,
      })
      expect(res.ok).toBe(true)
      expect(fetchMock).toHaveBeenCalledTimes(3)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('PlaylistImportService', () => {
  let service: PlaylistImportService
  let prisma: any
  let playlistService: any
  let validationQueue: any
  let jobRow: any

  beforeEach(() => {
    vi.clearAllMocks()
    jobRow = {
      id: 'job-1',
      playlistId: 'pl-1',
      userId: 'user-1',
      externalUrl: 'https://www.youtube.com/playlist?list=PL1234567890',
      sourceSlug: 'youtube',
      status: PlaylistImportStatus.QUEUED,
      totalVideos: 0,
      processedVideos: 0,
      importedVideos: 0,
      skippedVideos: 0,
      duplicateVideos: 0,
      failedVideos: 0,
      batchSize: 25,
      nextCursor: null,
      errors: [],
      lastError: null,
    }

    prisma = {
      playlist: { findFirst: vi.fn().mockResolvedValue({ id: 'pl-1' }) },
      playlistImportJob: {
        create: vi.fn(async ({ data }) => ({ ...jobRow, ...data })),
        findUnique: vi.fn(async () => ({ ...jobRow })),
        update: vi.fn(async ({ data }) => {
          jobRow = { ...jobRow, ...data }
          return { ...jobRow }
        }),
        findMany: vi.fn(async () => [{ ...jobRow }]),
      },
      playlistVideo: {
        aggregate: vi.fn().mockResolvedValue({ _max: { position: -1 } }),
        findMany: vi.fn().mockResolvedValue([]),
        createMany: vi.fn().mockResolvedValue({ count: 25 }),
      },
      video: {
        createMany: vi.fn().mockResolvedValue({ count: 25 }),
        findMany: vi.fn().mockImplementation(async ({ where }) => {
          const conds = where?.OR ?? []
          return conds.map((c: any, idx: number) => ({
            id: `vid-${c.externalId}`,
            sourceId: c.sourceId,
            externalId: c.externalId,
            title: `Video ${idx}`,
            validationStatus: 'PENDING',
            submittedById: 'user-1',
          }))
        }),
      },
      $transaction: vi.fn(async (cb: any) => cb(prisma)),
    }

    const items = Array.from({ length: 60 }, (_, idx) => ({
      sourceSlug: 'youtube' as const,
      externalId: `yt_vid_${String(idx).padStart(5, '0')}`,
      title: `Episode ${idx + 1}`,
      embedUrl: `https://www.youtube.com/embed/yt_vid_${idx}`,
      thumbnailUrl: `https://img.youtube.com/vi/yt_vid_${idx}/hqdefault.jpg`,
      channelName: 'NourKids',
    }))

    playlistService = {
      parseSupportedExternalUrl: vi.fn().mockReturnValue({ provider: 'youtube', parsedUrl: new URL(jobRow.externalUrl) }),
      fetchExternalPlaylist: vi.fn().mockResolvedValue(items),
      ensureSourcesForSlugs: vi.fn().mockResolvedValue(new Map([['youtube', 'src-yt']])),
    }

    validationQueue = {
      add: vi.fn().mockResolvedValue(undefined),
    }

    service = new PlaylistImportService(
      prisma,
      playlistService,
      validationQueue,
      undefined,
      undefined,
      undefined,
    )
  })

  it('processes a 60-video playlist in batches of 25 and marks COMPLETED', async () => {
    const result = await service.processJob('job-1')

    expect(result?.status).toBe(PlaylistImportStatus.COMPLETED)
    expect(result?.totalVideos).toBe(60)
    expect(result?.processedVideos).toBe(60)
    expect(result?.importedVideos).toBe(60)
    // 3 batches: 25 + 25 + 10
    expect(prisma.$transaction).toHaveBeenCalledTimes(3)
    expect(validationQueue.add).toHaveBeenCalledTimes(60)
  })

  it('detects duplicates and rejected videos while continuing remaining batches', async () => {
    prisma.playlistVideo.findMany.mockResolvedValueOnce([{ videoId: 'vid-yt_vid_00000' }])
    prisma.video.findMany.mockResolvedValueOnce(
      Array.from({ length: 25 }, (_, idx) => ({
        id: `vid-yt_vid_${String(idx).padStart(5, '0')}`,
        sourceId: 'src-yt',
        externalId: `yt_vid_${String(idx).padStart(5, '0')}`,
        title: `Video ${idx}`,
        validationStatus: idx === 1 ? 'REJECTED' : 'PENDING',
        submittedById: 'user-1',
      })),
    )

    const result = await service.processJob('job-1')
    expect(result?.duplicateVideos).toBe(1)
    expect(result?.skippedVideos).toBe(1)
    expect(result?.importedVideos).toBe(58)
    expect(Array.isArray(result?.errors)).toBe(true)
    expect((result?.errors as any[]).length).toBe(1)
  })

  it('stops cleanly when cancelled mid-import and resumes from processedVideos', async () => {
    let batchCall = 0
    prisma.$transaction.mockImplementation(async (cb: any) => {
      batchCall++
      const res = await cb(prisma)
      if (batchCall === 1) {
        // Simulate user cancelling after batch 1
        jobRow.status = PlaylistImportStatus.CANCELLED
      }
      return res
    })

    const pausedOrCancelled = await service.processJob('job-1')
    expect(pausedOrCancelled?.status).toBe(PlaylistImportStatus.CANCELLED)
    expect(pausedOrCancelled?.processedVideos).toBe(25)
    expect(pausedOrCancelled?.importedVideos).toBe(25)

    // Resume job
    const resumed = await service.resumeJob('user-1', 'job-1')
    expect(resumed.status).toBe(PlaylistImportStatus.QUEUED)

    // Process remaining 35 items (25 + 10 = 2 batches)
    const completed = await service.processJob('job-1')
    expect(completed?.status).toBe(PlaylistImportStatus.COMPLETED)
    expect(completed?.processedVideos).toBe(60)
    expect(completed?.importedVideos).toBe(60)
  })

  it('refuse de reprendre un import dont l\'utilisateur n\'a plus le droit d\'écriture (éditeur révoqué)', async () => {
    jobRow.status = PlaylistImportStatus.PAUSED
    prisma.playlist.findFirst.mockResolvedValue(null) // accès révoqué
    await expect(service.resumeJob('user-1', 'job-1')).rejects.toThrow()
    expect(prisma.playlistImportJob.update).not.toHaveBeenCalled()
  })

  it('annule en arrière-plan un import dont le propriétaire a perdu l\'accès, sans rien insérer', async () => {
    jobRow.status = PlaylistImportStatus.QUEUED
    prisma.playlist.findFirst.mockResolvedValue(null)
    const result = await service.processJob('job-1')
    expect(result?.status).toBe(PlaylistImportStatus.CANCELLED)
    expect(prisma.playlistVideo.createMany).not.toHaveBeenCalled()
  })

  it('advances serverless inline batches across startImportJob and getJobStatus when no worker is active', async () => {
    const prevNodeEnv = process.env.NODE_ENV
    process.env.NODE_ENV = 'production'
    try {
      const started = await service.startImportJob(
        'user-1',
        'pl-1',
        'https://www.youtube.com/playlist?list=PL1234567890',
        25,
      )
      // Initial step processes 2 batches (50 / 60 videos) inline before flushing response
      expect(started.status).toBe(PlaylistImportStatus.PROCESSING)
      expect(started.processedVideos).toBe(50)
      expect(started.importedVideos).toBe(50)

      // Next poll completes remaining 10 videos
      const polled = await service.getJobStatus('user-1', started.id)
      expect(polled.status).toBe(PlaylistImportStatus.COMPLETED)
      expect(polled.processedVideos).toBe(60)
      expect(polled.importedVideos).toBe(60)
    } finally {
      process.env.NODE_ENV = prevNodeEnv
    }
  })
})
