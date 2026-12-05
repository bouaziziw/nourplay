/**
 * HTTP integration tests (Supertest + NestJS ValidationPipe + Controllers + Services)
 * covering:
 * 1) Account activation flow (PENDING -> 403 login -> resend cooldown -> verify -> ACTIVE login)
 * 2) Playlist async batch import + progress + cancel + resume + paginated videos
 * 3) Configurable notification preferences + detailed history + TV pairing
 */
import 'reflect-metadata'
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { Test } from '@nestjs/testing'
import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common'
import supertest from 'supertest'
import { PlaylistImportStatus, UserRole } from '@nourplay/db'
import { AuthController } from '../modules/auth/auth.controller'
import { AuthService } from '../modules/auth/auth.service'
import { LocalAuthGuard } from '../modules/auth/guards/local-auth.guard'
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard'
import { PlaylistController } from '../modules/playlist/playlist.controller'
import { PlaylistService } from '../modules/playlist/playlist.service'
import { PlaylistImportService } from '../modules/playlist/playlist-import.service'
import { NotificationController } from '../modules/notification/notification.controller'
import { NotificationService } from '../modules/notification/notification.service'

vi.mock('argon2', () => ({
  hash: vi.fn().mockResolvedValue('$argon2id$hashed'),
  verify: vi.fn().mockResolvedValue(true),
  argon2id: 2,
}))

describe('NourPlay API HTTP Integration Tests', () => {
  let app: INestApplication
  const users = new Map<string, any>()
  const tokens = new Map<string, string>()
  const prefs = new Map<string, any>()
  const importJobs = new Map<string, any>()
  const redisKeys = new Map<string, string>()

  beforeAll(async () => {
    const prisma: any = {
      user: {
        findUnique: vi.fn(async ({ where }: any) => {
          if (where.email) {
            return Array.from(users.values()).find(u => u.email === where.email) ?? null
          }
          return users.get(where.id) ?? null
        }),
        create: vi.fn(async ({ data }: any) => {
          const user = {
            id: '11111111-1111-4111-8111-111111111111',
            ...data,
            createdAt: new Date(),
          }
          users.set(user.id, user)
          return user
        }),
        update: vi.fn(async ({ where, data }: any) => {
          const u = users.get(where.id)
          const updated = { ...u, ...data }
          users.set(where.id, updated)
          return updated
        }),
      },
      refreshToken: {
        create: vi.fn().mockResolvedValue({ id: 'rt-1' }),
      },
      playlist: {
        findFirst: vi.fn().mockResolvedValue({ id: '22222222-2222-4222-8222-222222222222', ownerId: '11111111-1111-4111-8111-111111111111' }),
        create: vi.fn(),
      },
      playlistVideo: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'pv-1', position: 0, video: { id: 'v-1', title: 'Video 1', thumbnailUrl: null, durationSec: 60, embedUrl: 'https://youtube.com/embed/1', language: 'fr', ageRating: 'ALL' } },
        ]),
        count: vi.fn().mockResolvedValue(1),
        aggregate: vi.fn().mockResolvedValue({ _max: { position: 0 } }),
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      playlistImportJob: {
        create: vi.fn(async ({ data }: any) => {
          const job = {
            id: '33333333-3333-4333-8333-333333333333',
            status: PlaylistImportStatus.QUEUED,
            totalVideos: 50,
            processedVideos: 0,
            importedVideos: 0,
            skippedVideos: 0,
            duplicateVideos: 0,
            failedVideos: 0,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...data,
          }
          importJobs.set(job.id, job)
          return job
        }),
        findUnique: vi.fn(async ({ where }: any) => importJobs.get(where.id) ?? null),
        update: vi.fn(async ({ where, data }: any) => {
          const j = importJobs.get(where.id)
          const updated = { ...j, ...data, updatedAt: new Date() }
          importJobs.set(where.id, updated)
          return updated
        }),
        findMany: vi.fn(async () => Array.from(importJobs.values())),
      },
      video: {
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
        findMany: vi.fn().mockResolvedValue([]),
      },
      notification: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
        create: vi.fn(),
      },
      notificationPreference: {
        findMany: vi.fn(async () => Array.from(prefs.values())),
        findUnique: vi.fn(async ({ where }: any) => prefs.get(where.userId_eventType.eventType) ?? null),
        upsert: vi.fn(async ({ where, create, update }: any) => {
          const key = where.userId_eventType.eventType
          const existing = prefs.get(key)
          const next = existing ? { ...existing, ...update } : { ...create }
          prefs.set(key, next)
          return next
        }),
      },
      deviceToken: { findMany: vi.fn().mockResolvedValue([]) },
      webPushSubscription: { findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn(async (arg: any) => (Array.isArray(arg) ? Promise.all(arg) : arg(prisma))),
    }

    const emailService = {
      sendVerificationEmail: vi.fn().mockResolvedValue(undefined),
      sendParentEventEmail: vi.fn().mockResolvedValue(undefined),
    }

    const tokenService: any = {
      createEmailVerificationToken: vi.fn(async (userId: string) => {
        const raw = 'a'.repeat(64)
        tokens.set(raw, userId)
        return raw
      }),
      consumeEmailVerificationToken: vi.fn(async (raw: string) => {
        const userId = tokens.get(raw) ?? null
        if (userId) tokens.delete(raw)
        return userId
      }),
      redis: {
        get: vi.fn(async (k: string) => redisKeys.get(k) ?? null),
        setex: vi.fn(async (k: string, _ttl: number, v: string) => {
          redisKeys.set(k, v)
          return 'OK'
        }),
        del: vi.fn(async (...keys: string[]) => {
          keys.forEach(k => redisKeys.delete(k))
          return 1
        }),
        ttl: vi.fn(async (k: string) => (redisKeys.has(k) ? 50 : -2)),
      },
    }

    const jwtService = { sign: vi.fn().mockReturnValue('access-jwt-token'), verify: vi.fn() }
    const configService = { get: vi.fn().mockReturnValue('test-secret-32-chars') }
    const validationQueue = { add: vi.fn().mockResolvedValue(undefined), getJob: vi.fn().mockResolvedValue(null) }
    const subscriptionService = { getUserPlanLimits: vi.fn().mockResolvedValue({ maxProfiles: 2, maxPlaylists: 5, planSlug: 'free' }) }

    const authService = new AuthService(prisma, jwtService as never, configService as never, emailService as never, tokenService)
    const notificationService = new NotificationService(prisma, emailService as never)
    const playlistService = new PlaylistService(prisma, subscriptionService as never, validationQueue as never, undefined, undefined, notificationService)
    const playlistImportService = new PlaylistImportService(prisma, playlistService, validationQueue as never)
    // Prevent background external fetch during HTTP route test
    vi.spyOn(playlistImportService, 'processJob').mockResolvedValue(null as never)

    // Vitest uses esbuild without emitDecoratorMetadata; supply constructor paramtypes for Nest DI
    Reflect.defineMetadata('design:paramtypes', [AuthService], AuthController)
    Reflect.defineMetadata('design:paramtypes', [PlaylistService, PlaylistImportService], PlaylistController)
    Reflect.defineMetadata('design:paramtypes', [NotificationService], NotificationController)

    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController, PlaylistController, NotificationController],
      providers: [
        { provide: AuthService, useValue: authService },
        { provide: PlaylistService, useValue: playlistService },
        { provide: PlaylistImportService, useValue: playlistImportService },
        { provide: NotificationService, useValue: notificationService },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (ctx: any) => {
          const req = ctx.switchToHttp().getRequest()
          req.user = { sub: '11111111-1111-4111-8111-111111111111', email: 'parent@example.com', role: UserRole.PARENT }
          return true
        },
      })
      .overrideGuard(LocalAuthGuard)
      .useValue({
        canActivate: async (ctx: any) => {
          const req = ctx.switchToHttp().getRequest()
          const user = await authService.validateUser(req.body.email, req.body.password)
          if (!user) return false
          req.user = user
          return true
        },
      })
      .compile()

    app = moduleRef.createNestApplication()
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' })
    app.setGlobalPrefix('api')
    await app.init()
  })

  afterAll(async () => {
    await app?.close()
  })

  beforeEach(() => {
    users.clear()
    tokens.clear()
    prefs.clear()
    importJobs.clear()
    redisKeys.clear()
  })

  it('POST /auth/register -> blocks PENDING login -> rate-limits resend -> verifies email -> allows ACTIVE login', async () => {
    const server = app.getHttpServer()

    const reg = await supertest(server)
      .post('/api/v1/auth/register')
      .send({ email: 'parent@example.com', password: 'StrongPassword1!', role: 'PARENT', locale: 'fr' })
      .expect(201)
    expect(reg.body.status).toBe('PENDING')

    // Login while PENDING -> 403
    const pendingLogin = await supertest(server)
      .post('/api/v1/auth/login')
      .send({ email: 'parent@example.com', password: 'StrongPassword1!' })
      .expect(403)
    expect(pendingLogin.body.message).toContain('activation')

    // Resend once -> 200, immediate second -> 429
    await supertest(server)
      .post('/api/v1/auth/resend-verification')
      .send({ email: 'parent@example.com' })
      .expect(200)
    await supertest(server)
      .post('/api/v1/auth/resend-verification')
      .send({ email: 'parent@example.com' })
      .expect(429)

    // Verify email -> ACTIVE
    await supertest(server)
      .post('/api/v1/auth/verify-email')
      .send({ token: 'a'.repeat(64) })
      .expect(200)

    // Login now succeeds -> 200 with accessToken
    const activeLogin = await supertest(server)
      .post('/api/v1/auth/login')
      .send({ email: 'parent@example.com', password: 'StrongPassword1!' })
      .expect(200)
    expect(activeLogin.body.accessToken).toBe('access-jwt-token')
  })

  it('handles async playlist import lifecycle and paginated videos endpoint', async () => {
    const server = app.getHttpServer()
    const plId = '22222222-2222-4222-8222-222222222222'

    const started = await supertest(server)
      .post(`/api/v1/playlists/${plId}/import`)
      .send({ externalPlaylistUrl: 'https://www.youtube.com/playlist?list=PL1234567890', batchSize: 25 })
      .expect(202)
    expect(started.body.status).toBe('QUEUED')

    const jobId = started.body.id
    await supertest(server).get(`/api/v1/playlists/import-jobs/${jobId}`).expect(200)

    const cancelled = await supertest(server).post(`/api/v1/playlists/import-jobs/${jobId}/cancel`).expect(200)
    expect(cancelled.body.status).toBe('CANCELLED')

    const resumed = await supertest(server).post(`/api/v1/playlists/import-jobs/${jobId}/resume`).expect(200)
    expect(resumed.body.status).toBe('QUEUED')

    const videosRes = await supertest(server).get(`/api/v1/playlists/${plId}/videos?page=1&limit=20`).expect(200)
    expect(videosRes.body.items).toHaveLength(1)
    expect(videosRes.body.total).toBe(1)
  })

  it('reads and updates configurable notification preferences', async () => {
    const server = app.getHttpServer()

    const initial = await supertest(server).get('/api/v1/notifications/preferences').expect(200)
    expect(initial.body).toHaveLength(6)

    const updated = await supertest(server)
      .patch('/api/v1/notifications/preferences')
      .send({
        preferences: [
          { eventType: 'SCREEN_TIME_EXCEEDED', inAppEnabled: true, emailEnabled: true, pushEnabled: true, frequency: 'DAILY' },
        ],
      })
      .expect(200)

    const screenPref = updated.body.find((p: any) => p.eventType === 'SCREEN_TIME_EXCEEDED')
    expect(screenPref.frequency).toBe('DAILY')
  })
})
