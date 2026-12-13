/**
 * Mobile full-journey E2E contract tests — boots real NestJS controllers + ValidationPipe
 * with mocked services to verify every mobile screen payload, DTO rule, and route.
 */
import { Test } from '@nestjs/testing'
import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common'
import { JwtModule, JwtService } from '@nestjs/jwt'
import { PassportModule } from '@nestjs/passport'
import { ConfigModule } from '@nestjs/config'
import supertest from 'supertest'
import { signParentToken } from '../src/common/parent-token'
import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest'

import { UserController } from '../src/modules/user/user.controller'
import { UserService } from '../src/modules/user/user.service'
import { PlaylistController } from '../src/modules/playlist/playlist.controller'
import { PlaylistService } from '../src/modules/playlist/playlist.service'
import { PlaylistImportService } from '../src/modules/playlist/playlist-import.service'
import { VideoController } from '../src/modules/video/video.controller'
import { VideoService } from '../src/modules/video/video.service'
import { SupportController } from '../src/modules/support/support.controller'
import { SupportService } from '../src/modules/support/support.service'
import { JwtStrategy } from '../src/modules/auth/strategies/jwt.strategy'
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard'
import { RolesGuard } from '../src/common/guards/roles.guard'
import { PrismaService } from '../src/common/prisma/prisma.service'

const TEST_SECRET = 'mobile-journey-e2e-jwt-secret-32chars'
const USER_ID = '11111111-1111-4111-8111-111111111111'
const PROFILE_ID = '22222222-2222-4222-8222-222222222222'
const PLAYLIST_ID = '33333333-3333-4333-8333-333333333333'
const VIDEO_ID = '44444444-4444-4444-8444-444444444444'

describe('Mobile Full Journey Contract (E2E)', () => {
  let app: INestApplication
  let jwtService: JwtService
  let token: string
  let parentToken: string

  const mockUserService = {
    findById: vi.fn().mockResolvedValue({ id: USER_ID, email: 'parent@nourplay.app', role: 'PARENT', locale: 'fr', twoFactorEnabled: false, weeklyDigestEnabled: true }),
    getMyLimits: vi.fn().mockResolvedValue({ planSlug: 'free', profiles: { current: 1, max: 2 }, playlists: { current: 1, max: 5, perProfile: true, byProfile: {} } }),
    updateLocale: vi.fn().mockResolvedValue({ id: USER_ID, locale: 'en' }),
    updateDigestPreference: vi.fn().mockResolvedValue({ id: USER_ID, weeklyDigestEnabled: false }),
    changePassword: vi.fn().mockResolvedValue({ success: true, message: 'OK' }),
    getProfiles: vi.fn().mockResolvedValue([{ id: PROFILE_ID, displayName: 'Lila', ageGroup: 'AGE_4_6', dailyLimitMin: 60, sessionLimitMin: 30, isViewingBlocked: false }]),
    createProfile: vi.fn().mockResolvedValue({ id: PROFILE_ID, displayName: 'Lila', ageGroup: 'AGE_4_6' }),
    getProfile: vi.fn().mockResolvedValue({ id: PROFILE_ID, displayName: 'Lila', ageGroup: 'AGE_4_6', dailyLimitMin: 60, sessionLimitMin: 30, isViewingBlocked: false }),
    updateProfile: vi.fn().mockResolvedValue({ id: PROFILE_ID, displayName: 'Lila Updated', ageGroup: 'AGE_7_9' }),
    setViewingBlocked: vi.fn().mockResolvedValue({ id: PROFILE_ID, isViewingBlocked: true }),
    reactivateProfile: vi.fn().mockResolvedValue({ id: PROFILE_ID, isViewingBlocked: false }),
    disableProfileTimer: vi.fn().mockResolvedValue({ id: PROFILE_ID, dailyLimitMin: null, sessionLimitMin: null }),
    changePin: vi.fn().mockResolvedValue({ updated: true }),
    verifyPin: vi.fn().mockResolvedValue(true),
    getWatchHistory: vi.fn().mockResolvedValue([]),
    clearWatchHistory: vi.fn().mockResolvedValue(undefined),
    getFavorites: vi.fn().mockResolvedValue([]),
    addFavorite: vi.fn().mockResolvedValue({ id: 'fav-1', profileId: PROFILE_ID, videoId: VIDEO_ID }),
    removeFavorite: vi.fn().mockResolvedValue(undefined),
    deleteProfile: vi.fn().mockResolvedValue(undefined),
  }

  const mockPlaylistService = {
    findAll: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockResolvedValue({ id: PLAYLIST_ID, name: 'Sciences', visibility: 'PRIVATE', _count: { playlistVideos: 0 } }),
    findOne: vi.fn().mockResolvedValue({ id: PLAYLIST_ID, name: 'Sciences', visibility: 'PRIVATE', targetAgeGroup: [], languages: ['fr'], playlistVideos: [] }),
    update: vi.fn().mockResolvedValue({ id: PLAYLIST_ID, name: 'Sciences 2' }),
    duplicatePlaylist: vi.fn().mockResolvedValue({ id: '55555555-5555-4555-8555-555555555555', name: 'Sciences (copie)' }),
    addVideo: vi.fn().mockResolvedValue({ id: 'pv-1', position: 1 }),
    removeVideo: vi.fn().mockResolvedValue(undefined),
    remove: vi.fn().mockResolvedValue(undefined),
  }

  const mockPlaylistImportService = {
    startImportJob: vi.fn().mockResolvedValue({ id: 'job-1', status: 'QUEUED' }),
    listJobsForPlaylist: vi.fn().mockResolvedValue([]),
    getJobStatus: vi.fn().mockResolvedValue({ id: 'job-1', status: 'COMPLETED' }),
    cancelJob: vi.fn().mockResolvedValue({ id: 'job-1', status: 'CANCELLED' }),
    pauseJob: vi.fn().mockResolvedValue({ id: 'job-1', status: 'PAUSED' }),
    resumeJob: vi.fn().mockResolvedValue({ id: 'job-1', status: 'QUEUED' }),
  }

  const mockVideoService = {
    search: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, pages: 1 }),
    submit: vi.fn().mockResolvedValue({ id: VIDEO_ID, title: 'Test video', validationStatus: 'PENDING' }),
    listMySubmissions: vi.fn().mockResolvedValue([]),
    approveSubmission: vi.fn().mockResolvedValue({ id: VIDEO_ID, validationStatus: 'PENDING' }),
  }

  const mockSupportService = {
    submitContact: vi.fn().mockResolvedValue({ success: true, message: 'Envoyé' }),
  }

  const mockPrisma = {
    user: {
      findUnique: vi.fn().mockResolvedValue({ id: USER_ID, email: 'parent@nourplay.app', role: 'PARENT', deletedAt: null }),
    },
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ jwt: { accessSecret: TEST_SECRET }, JWT_ACCESS_SECRET: TEST_SECRET })],
        }),
        PassportModule,
        JwtModule.register({ secret: TEST_SECRET, signOptions: { expiresIn: '15m' } }),
      ],
      controllers: [UserController, PlaylistController, VideoController, SupportController],
      providers: [
        JwtStrategy,
        JwtAuthGuard,
        RolesGuard,
        { provide: UserService, useValue: mockUserService },
        { provide: PlaylistService, useValue: mockPlaylistService },
        { provide: PlaylistImportService, useValue: mockPlaylistImportService },
        { provide: VideoService, useValue: mockVideoService },
        { provide: SupportService, useValue: mockSupportService },
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile()

    app = moduleRef.createNestApplication()
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' })
    app.setGlobalPrefix('api')
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    )
    await app.init()

    jwtService = moduleRef.get(JwtService)
    token = jwtService.sign({ sub: USER_ID, email: 'parent@nourplay.app', role: 'PARENT' })
    parentToken = signParentToken(USER_ID, TEST_SECRET)
  })

  afterAll(async () => {
    await app?.close()
  })

  it('refuse les contrôles parentaux avec le seul jeton de compte (session enfant)', async () => {
    for (const [method, path, body] of [
      ['patch', `/api/v1/users/me/profiles/${PROFILE_ID}/block-viewing`, { blocked: false }],
      ['post', `/api/v1/users/me/profiles/${PROFILE_ID}/reactivate`, undefined],
      ['delete', `/api/v1/users/me/profiles/${PROFILE_ID}`, undefined],
    ] as const) {
      const res = await (supertest(app.getHttpServer()) as any)[method](`/api/v1${path.replace('/api/v1', '')}`)
        .set('Authorization', `Bearer ${token}`)
        .send(body)
      expect(res.status).toBe(403)
      expect(res.body.code).toBe('PARENT_UNLOCK_REQUIRED')
    }
  })

  it('executes full parent profile CRUD & limits flow matching mobile payloads', async () => {
    await supertest(app.getHttpServer())
      .get('/api/v1/users/me/limits')
      .set('Authorization', `Bearer ${token}`)
      .expect(200)

    await supertest(app.getHttpServer())
      .post('/api/v1/users/me/profiles')
      .set('Authorization', `Bearer ${token}`)
      .send({ displayName: 'Lila', ageGroup: 'AGE_4_6', pin: '1234', dailyLimitMin: 60, sessionLimitMin: 30 })
      .expect(201)

    await supertest(app.getHttpServer())
      .patch(`/api/v1/users/me/profiles/${PROFILE_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .set('X-Parent-Token', parentToken)
      .send({ displayName: 'Lila Updated', ageGroup: 'AGE_7_9', dailyLimitMin: 90, sessionLimitMin: 45 })
      .expect(200)

    await supertest(app.getHttpServer())
      .patch(`/api/v1/users/me/profiles/${PROFILE_ID}/block-viewing`)
      .set('Authorization', `Bearer ${token}`)
      .set('X-Parent-Token', parentToken)
      .send({ blocked: true })
      .expect(200)

    await supertest(app.getHttpServer())
      .post(`/api/v1/users/me/profiles/${PROFILE_ID}/reactivate`)
      .set('Authorization', `Bearer ${token}`)
      .set('X-Parent-Token', parentToken)
      .expect(200)

    await supertest(app.getHttpServer())
      .patch(`/api/v1/users/me/profiles/${PROFILE_ID}/pin`)
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPin: '1234', newPin: '5678' })
      .expect(200)

    await supertest(app.getHttpServer())
      .post(`/api/v1/users/me/profiles/${PROFILE_ID}/pin/verify`)
      .set('Authorization', `Bearer ${token}`)
      .send({ pin: '5678' })
      .expect(200)

    await supertest(app.getHttpServer())
      .delete(`/api/v1/users/me/profiles/${PROFILE_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .set('X-Parent-Token', parentToken)
      .expect(204)
  })

  it('refuses a playlist without a profile at the HTTP boundary (400, never reaches the service)', async () => {
    await supertest(app.getHttpServer())
      .post('/api/v1/playlists')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Orpheline', visibility: 'PRIVATE' })
      .expect(400)
  })

  it('accepts a non-RFC but well-formed profile id (seed/legacy ids)', async () => {
    await supertest(app.getHttpServer())
      .post('/api/v1/playlists')
      .set('Authorization', `Bearer ${token}`)
      .send({ profileId: '00000000-0000-0000-0000-000000000001', name: 'Seed profile', visibility: 'PRIVATE' })
      .expect(201)
  })

  it('executes full playlist CRUD, video submission, favorites, account & support flows', async () => {
    await supertest(app.getHttpServer())
      .post('/api/v1/playlists')
      .set('Authorization', `Bearer ${token}`)
      .send({ profileId: PROFILE_ID, name: 'Sciences', description: 'Éducatif', visibility: 'PRIVATE', targetAgeGroup: ['AGE_4_6'], languages: ['fr'] })
      .expect(201)

    await supertest(app.getHttpServer())
      .patch(`/api/v1/playlists/${PLAYLIST_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Sciences 2', visibility: 'SHARED_LINK' })
      .expect(200)

    await supertest(app.getHttpServer())
      .post(`/api/v1/playlists/${PLAYLIST_ID}/duplicate`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201)

    await supertest(app.getHttpServer())
      .post(`/api/v1/playlists/${PLAYLIST_ID}/videos`)
      .set('Authorization', `Bearer ${token}`)
      .send({ videoId: VIDEO_ID })
      .expect(201)

    await supertest(app.getHttpServer())
      .delete(`/api/v1/playlists/${PLAYLIST_ID}/videos/${VIDEO_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204)

    await supertest(app.getHttpServer())
      .delete(`/api/v1/playlists/${PLAYLIST_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204)

    await supertest(app.getHttpServer())
      .post('/api/v1/videos')
      .set('Authorization', `Bearer ${token}`)
      .send({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', ageRating: 'ALL', language: 'fr' })
      .expect(201)

    await supertest(app.getHttpServer())
      .post(`/api/v1/users/me/profiles/${PROFILE_ID}/favorites/${VIDEO_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201)

    await supertest(app.getHttpServer())
      .patch('/api/v1/users/me/locale')
      .set('Authorization', `Bearer ${token}`)
      .send({ locale: 'en' })
      .expect(200)

    await supertest(app.getHttpServer())
      .patch('/api/v1/users/me/digest')
      .set('Authorization', `Bearer ${token}`)
      .send({ enabled: false })
      .expect(200)

    await supertest(app.getHttpServer())
      .patch('/api/v1/users/me/password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'OldPassword1!', newPassword: 'NewPassword1!' })
      .expect(200)

    await supertest(app.getHttpServer())
      .post('/api/v1/support/contact')
      .set('Authorization', `Bearer ${token}`)
      .send({ category: 'QUESTION_GENERAL', subject: 'Test mobile', message: 'Ceci est un test complet depuis le mobile.' })
      .expect(200)
  })
})
