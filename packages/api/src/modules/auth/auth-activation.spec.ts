import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ForbiddenException, HttpException, HttpStatus } from '@nestjs/common'
import { UserRole } from '@nourplay/db'
import { AuthService } from './auth.service'
import { RedisTokenService } from '../../common/redis/redis-token.service'

vi.mock('argon2', () => ({
  hash: vi.fn().mockResolvedValue('$argon2id$hashed'),
  verify: vi.fn().mockResolvedValue(true),
  argon2id: 2,
}))

describe('Account Activation & Hashed Token Flow', () => {
  describe('RedisTokenService (hashed single-use tokens)', () => {
    it('hashes the raw token with SHA-256 and enforces single-use consumption', async () => {
      const dbRecords = new Map<string, any>()
      const redisStore = new Map<string, string>()

      const mockRedis = {
        setex: vi.fn(async (k: string, _ttl: number, v: string) => {
          redisStore.set(k, v)
          return 'OK'
        }),
        get: vi.fn(async (k: string) => redisStore.get(k) ?? null),
        del: vi.fn(async (k: string) => {
          redisStore.delete(k)
          return 1
        }),
      }
      const mockPrisma = {
        emailVerificationToken: {
          updateMany: vi.fn(async ({ where, data }: any) => {
            let count = 0
            for (const rec of dbRecords.values()) {
              const matchesUser = !where.userId || rec.userId === where.userId
              const matchesHash = !where.tokenHash || rec.tokenHash === where.tokenHash
              const matchesId = !where.id || rec.id === where.id
              const matchesUnused = where.usedAt === null ? rec.usedAt === null : true
              const matchesExp = !where.expiresAt?.gt || rec.expiresAt > where.expiresAt.gt
              if (matchesUser && matchesHash && matchesId && matchesUnused && matchesExp) {
                Object.assign(rec, data)
                count++
              }
            }
            return { count }
          }),
          create: vi.fn(async ({ data }: any) => {
            const rec = { id: `tok-${dbRecords.size + 1}`, usedAt: null, ...data }
            dbRecords.set(data.tokenHash, rec)
            return rec
          }),
          findUnique: vi.fn(async ({ where }: any) => dbRecords.get(where.tokenHash) ?? null),
        },
      }
      const mockConfig = { get: vi.fn().mockReturnValue('test-secret-32-chars-minimum-ok') }

      const tokenSvc = new RedisTokenService(mockRedis as never, mockConfig as never, mockPrisma as never)
      const rawToken = await tokenSvc.createEmailVerificationToken('user-123')

      expect(rawToken).toHaveLength(64)
      // Raw token must NOT be stored directly in DB
      expect(dbRecords.has(rawToken)).toBe(false)
      const expectedHash = RedisTokenService.hashToken(rawToken)
      expect(dbRecords.has(expectedHash)).toBe(true)

      // First consumption succeeds
      const consumedUserId = await tokenSvc.consumeEmailVerificationToken(rawToken)
      expect(consumedUserId).toBe('user-123')

      // Second consumption fails (single-use)
      const replayUserId = await tokenSvc.consumeEmailVerificationToken(rawToken)
      expect(replayUserId).toBeNull()
    })

    it('rejects expired verification tokens', async () => {
      const expectedHash = RedisTokenService.hashToken('expired-raw-token')
      const mockPrisma = {
        emailVerificationToken: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'tok-exp',
            userId: 'user-123',
            tokenHash: expectedHash,
            usedAt: null,
            expiresAt: new Date(Date.now() - 1000),
          }),
          updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        },
      }
      const mockRedis = { get: vi.fn().mockResolvedValue(null), del: vi.fn() }
      const mockConfig = { get: vi.fn().mockReturnValue('test-secret-32-chars-minimum-ok') }
      const tokenSvc = new RedisTokenService(mockRedis as never, mockConfig as never, mockPrisma as never)

      expect(await tokenSvc.consumeEmailVerificationToken('expired-raw-token')).toBeNull()
    })
  })

  describe('AuthService pending/active enforcement & resend rate limiting', () => {
    let service: AuthService
    let prisma: any
    let emailService: any
    let tokenService: any
    let redisData: Map<string, string>

    beforeEach(() => {
      vi.clearAllMocks()
      redisData = new Map()
      prisma = {
        user: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
        refreshToken: { create: vi.fn() },
      }
      emailService = { sendVerificationEmail: vi.fn().mockResolvedValue(undefined) }
      tokenService = {
        createEmailVerificationToken: vi.fn().mockResolvedValue('raw-verify-token'),
        consumeEmailVerificationToken: vi.fn(),
        redis: {
          get: vi.fn(async (k: string) => redisData.get(k) ?? null),
          setex: vi.fn(async (k: string, _ttl: number, v: string) => {
            redisData.set(k, v)
            return 'OK'
          }),
          del: vi.fn(async (...keys: string[]) => {
            keys.forEach(k => redisData.delete(k))
            return 1
          }),
          ttl: vi.fn(async (k: string) => (redisData.has(k) ? 45 : -2)),
        },
      }
      service = new AuthService(
        prisma,
        { sign: vi.fn(), verify: vi.fn() } as never,
        { get: vi.fn().mockReturnValue('secret-32-chars-min') } as never,
        emailService,
        tokenService,
      )
    })

    it('creates new user with PENDING status and refuses login until verified', async () => {
      prisma.user.findUnique.mockResolvedValueOnce(null)
      prisma.user.create.mockResolvedValue({
        id: 'u-1',
        email: 'parent@example.com',
        role: UserRole.PARENT,
        status: 'PENDING',
        locale: 'fr',
        createdAt: new Date(),
      })

      const created = await service.register({
        email: 'parent@example.com',
        password: 'StrongPassword1!',
        role: UserRole.PARENT,
        locale: 'fr',
      })
      expect(created.status).toBe('PENDING')
      expect(prisma.user.create.mock.calls[0][0].data.status).toBe('PENDING')

      // Login rejected while PENDING
      prisma.user.findUnique.mockResolvedValueOnce({
        id: 'u-1',
        email: 'parent@example.com',
        role: UserRole.PARENT,
        status: 'PENDING',
        emailVerified: false,
        passwordHash: '$argon2id$hashed',
      })
      await expect(service.validateUser('parent@example.com', 'StrongPassword1!')).rejects.toThrow(ForbiddenException)

      // Verify email transitions to ACTIVE
      tokenService.consumeEmailVerificationToken.mockResolvedValueOnce('u-1')
      prisma.user.update.mockResolvedValueOnce({ id: 'u-1', status: 'ACTIVE', emailVerified: true })
      const verified = await service.verifyEmail('raw-verify-token')
      expect(verified).toEqual({ verified: true })
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u-1' },
        data: expect.objectContaining({ status: 'ACTIVE', emailVerified: true }),
      })

      // Login succeeds once ACTIVE
      prisma.user.findUnique.mockResolvedValueOnce({
        id: 'u-1',
        email: 'parent@example.com',
        role: UserRole.PARENT,
        status: 'ACTIVE',
        emailVerified: true,
        passwordHash: '$argon2id$hashed',
      })
      const user = await service.validateUser('parent@example.com', 'StrongPassword1!')
      expect(user?.email).toBe('parent@example.com')
    })

    it('enforces cooldown rate limiting on resendVerification', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'u-1',
        email: 'pending@example.com',
        locale: 'fr',
        status: 'PENDING',
        emailVerified: false,
      })

      const first = await service.resendVerification({ email: 'pending@example.com' })
      expect(first).toEqual({ sent: true })

      // Immediate second call hits 60s cooldown -> 429 TOO_MANY_REQUESTS
      await expect(service.resendVerification({ email: 'pending@example.com' })).rejects.toMatchObject({
        status: HttpStatus.TOO_MANY_REQUESTS,
      })
      expect(HttpException).toBeDefined()
    })
  })
})
