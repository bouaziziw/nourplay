import { Injectable, Inject, Logger, Optional } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { Redis } from 'ioredis'
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto'
import { REDIS_CLIENT, formatRedisError, isRedisReady } from '../bull/bull.module'
import { PrismaService } from '../prisma/prisma.service'

const TTL = {
  EMAIL_VERIFY: 60 * 60 * 24,      // 24h
  PASSWORD_RESET: 60 * 60,          // 1h
  MAGIC_LINK: 60 * 15,              // 15min
}

@Injectable()
export class RedisTokenService {
  private readonly logger = new Logger(RedisTokenService.name)
  private readonly secret: string

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly config: ConfigService,
    @Optional() private readonly prisma?: PrismaService,
  ) {
    this.secret =
      this.config.get<string>('JWT_ACCESS_SECRET') ||
      this.config.get<string>('COOKIE_SECRET') ||
      'nourplay-fallback-signing-secret-32-chars'
  }

  static hashToken(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex')
  }

  private signFallbackToken(payload: { sub: string; type: string; jti: string; exp: number }): string {
    const data = Buffer.from(JSON.stringify(payload)).toString('base64url')
    const hmac = createHmac('sha256', this.secret).update(data).digest('base64url')
    return `np_${data}_${hmac}`
  }

  private verifyFallbackToken(token: string, expectedType: string): { sub: string; jti: string } | null {
    if (!token.startsWith('np_')) return null
    const parts = token.slice(3).split('_')
    if (parts.length !== 2) return null
    const [data, signature] = parts
    const expectedHmac = createHmac('sha256', this.secret).update(data).digest('base64url')
    try {
      if (signature.length !== expectedHmac.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expectedHmac))) {
        return null
      }
      const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as {
        sub: string
        type: string
        jti: string
        exp: number
      }
      if (parsed.type !== expectedType || typeof parsed.sub !== 'string' || typeof parsed.exp !== 'number') {
        return null
      }
      if (Date.now() > parsed.exp) {
        return null
      }
      return { sub: parsed.sub, jti: parsed.jti }
    } catch {
      return null
    }
  }

  async createEmailVerificationToken(userId: string): Promise<string> {
    const rawToken = randomBytes(32).toString('hex')
    const tokenHash = RedisTokenService.hashToken(rawToken)
    const expiresAt = new Date(Date.now() + TTL.EMAIL_VERIFY * 1000)

    // Invalidate any previous unused verification tokens for this user and store hashed token in DB
    if (this.prisma?.emailVerificationToken) {
      try {
        await this.prisma.emailVerificationToken.updateMany({
          where: { userId, usedAt: null },
          data: { usedAt: new Date() },
        })
        await this.prisma.emailVerificationToken.create({
          data: { userId, tokenHash, expiresAt },
        })
      } catch (err) {
        this.logger.warn(`DB store failed for email verification token: ${(err as Error).message}`)
      }
    }

    if (!isRedisReady(this.redis)) {
      if (this.prisma?.emailVerificationToken) {
        return rawToken
      }
      return this.signFallbackToken({
        sub: userId,
        type: 'email_verify',
        jti: tokenHash,
        exp: expiresAt.getTime(),
      })
    }

    try {
      await this.redis.setex(`email_verify_hash:${tokenHash}`, TTL.EMAIL_VERIFY, userId)
      return rawToken
    } catch (err) {
      this.logger.warn(`Redis indisponible pour createEmailVerificationToken: ${formatRedisError(err)}`)
      if (this.prisma?.emailVerificationToken) {
        return rawToken
      }
      return this.signFallbackToken({
        sub: userId,
        type: 'email_verify',
        jti: tokenHash,
        exp: expiresAt.getTime(),
      })
    }
  }

  /**
   * Explains WHY a verification token could not be consumed, so the UI can show
   * a precise message. Never consumes the token.
   */
  async diagnoseEmailVerificationToken(
    token: string,
  ): Promise<{ reason: 'EXPIRED' | 'USED' | 'INVALID'; userId?: string }> {
    if (!token || typeof token !== 'string' || !this.prisma?.emailVerificationToken) return { reason: 'INVALID' }
    try {
      const tokenHash = token.startsWith('np_')
        ? this.verifyFallbackToken(token, 'email_verify')?.jti
        : RedisTokenService.hashToken(token)
      if (!tokenHash) return { reason: 'INVALID' }
      const record = await this.prisma.emailVerificationToken.findUnique({
        where: { tokenHash },
        select: { userId: true, usedAt: true, expiresAt: true },
      })
      if (!record) return { reason: 'INVALID' }
      if (record.usedAt) return { reason: 'USED', userId: record.userId }
      if (record.expiresAt <= new Date()) return { reason: 'EXPIRED', userId: record.userId }
      return { reason: 'INVALID', userId: record.userId }
    } catch {
      return { reason: 'INVALID' }
    }
  }

  async consumeEmailVerificationToken(token: string): Promise<string | null> {
    if (!token || typeof token !== 'string') return null

    if (token.startsWith('np_')) {
      const parsed = this.verifyFallbackToken(token, 'email_verify')
      if (!parsed) return null
      // Ensure single-use via DB if available
      if (this.prisma?.emailVerificationToken) {
        const res = await this.prisma.emailVerificationToken.updateMany({
          where: { tokenHash: parsed.jti, usedAt: null, expiresAt: { gt: new Date() } },
          data: { usedAt: new Date() },
        })
        if (res.count === 0) return null
      }
      return parsed.sub
    }

    const tokenHash = RedisTokenService.hashToken(token)

    // 1. Prefer atomic single-use check & consumption in PostgreSQL
    if (this.prisma?.emailVerificationToken) {
      try {
        const record = await this.prisma.emailVerificationToken.findUnique({
          where: { tokenHash },
          select: { id: true, userId: true, usedAt: true, expiresAt: true },
        })
        if (record) {
          if (record.usedAt || record.expiresAt <= new Date()) {
            return null
          }
          const updated = await this.prisma.emailVerificationToken.updateMany({
            where: { id: record.id, usedAt: null, expiresAt: { gt: new Date() } },
            data: { usedAt: new Date() },
          })
          if (updated.count === 0) return null
          if (isRedisReady(this.redis)) {
            await this.redis.del(`email_verify_hash:${tokenHash}`).catch(() => {})
          }
          return record.userId
        }
      } catch (err) {
        this.logger.warn(`DB lookup failed for consumeEmailVerificationToken: ${(err as Error).message}`)
      }
    }

    if (!isRedisReady(this.redis)) {
      return null
    }

    // 2. Redis hashed fallback (or legacy unhashed key for backwards compatibility)
    try {
      const hashedKey = `email_verify_hash:${tokenHash}`
      const userId = await this.redis.get(hashedKey)
      if (userId) {
        await this.redis.del(hashedKey)
        return userId
      }
      const legacyKey = `email_verify:${token}`
      const legacyUserId = await this.redis.get(legacyKey)
      if (legacyUserId) {
        await this.redis.del(legacyKey)
        return legacyUserId
      }
      return null
    } catch (err) {
      this.logger.error(`Erreur Redis lors de consumeEmailVerificationToken: ${formatRedisError(err)}`)
      return null
    }
  }

  async createPasswordResetToken(userId: string): Promise<string> {
    const token = randomBytes(32).toString('hex')
    const tokenHash = RedisTokenService.hashToken(token)
    const oldHash = await this.redis.get(`pwd_reset_user:${userId}`)
    if (oldHash) await this.redis.del(`pwd_reset:${oldHash}`)

    await this.redis.setex(`pwd_reset:${tokenHash}`, TTL.PASSWORD_RESET, userId)
    await this.redis.setex(`pwd_reset_user:${userId}`, TTL.PASSWORD_RESET, tokenHash)
    return token
  }

  async consumePasswordResetToken(token: string): Promise<string | null> {
    const tokenHash = RedisTokenService.hashToken(token)
    let userId = await this.redis.get(`pwd_reset:${tokenHash}`)
    if (userId) {
      await this.redis.del(`pwd_reset:${tokenHash}`)
      await this.redis.del(`pwd_reset_user:${userId}`)
      return userId
    }
    userId = await this.redis.get(`pwd_reset:${token}`)
    if (userId) {
      await this.redis.del(`pwd_reset:${token}`)
      await this.redis.del(`pwd_reset_user:${userId}`)
    }
    return userId
  }

  async createMagicLinkToken(email: string): Promise<string> {
    const token = randomBytes(32).toString('hex')
    const tokenHash = RedisTokenService.hashToken(token)
    await this.redis.setex(`magic_link:${tokenHash}`, TTL.MAGIC_LINK, email)
    return token
  }

  async consumeMagicLinkToken(token: string): Promise<string | null> {
    const tokenHash = RedisTokenService.hashToken(token)
    const email = await this.redis.get(`magic_link:${tokenHash}`)
    if (email) {
      await this.redis.del(`magic_link:${tokenHash}`)
      return email
    }
    const legacyEmail = await this.redis.get(`magic_link:${token}`)
    if (legacyEmail) await this.redis.del(`magic_link:${token}`)
    return legacyEmail
  }
}
