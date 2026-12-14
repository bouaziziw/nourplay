import type { ThrottlerStorage } from '@nestjs/throttler'
import type { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface'
import type { Redis } from 'ioredis'
import { isRedisReady } from '../bull/bull.module'

interface Counter {
  hits: number
  expiresAt: number
  blockedUntil: number
}

/**
 * Rate-limit counters shared by every API instance through Redis.
 *
 * The default throttler storage is per-process memory: on serverless hosts each instance counts
 * separately, so the effective limit is `limit × instances`. Counters here live in Redis; when Redis
 * is unreachable we fall back to local memory instead of failing requests (fail-open, never lock
 * users out because of an infrastructure hiccup).
 */
export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly local = new Map<string, Counter>()

  constructor(private readonly redis: Pick<Redis, 'status' | 'multi' | 'pttl' | 'set'> | null) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const k = `throttle:${throttlerName}:${key}`
    if (this.redis && isRedisReady(this.redis)) {
      try {
        return await this.incrementRedis(k, ttl, limit, blockDuration)
      } catch {
        // fall through to the local counter
      }
    }
    return this.incrementLocal(k, ttl, limit, blockDuration)
  }

  private async incrementRedis(k: string, ttl: number, limit: number, blockDuration: number): Promise<ThrottlerStorageRecord> {
    const redis = this.redis as NonNullable<typeof this.redis>
    const blockKey = `${k}:blocked`
    const blockedFor = await redis.pttl(blockKey)
    if (blockedFor > 0) {
      return { totalHits: limit + 1, timeToExpire: Math.ceil(blockedFor / 1000), isBlocked: true, timeToBlockExpire: Math.ceil(blockedFor / 1000) }
    }

    const results = await redis.multi().incr(k).pttl(k).exec()
    const hits = Number(results?.[0]?.[1] ?? 1)
    let pttl = Number(results?.[1]?.[1] ?? -1)
    if (pttl < 0) {
      await (redis as unknown as Redis).pexpire(k, ttl)
      pttl = ttl
    }

    let isBlocked = false
    let blockTtl = 0
    if (hits > limit && blockDuration > 0) {
      await redis.set(blockKey, '1', 'PX', blockDuration)
      isBlocked = true
      blockTtl = Math.ceil(blockDuration / 1000)
    }
    return {
      totalHits: hits,
      timeToExpire: Math.ceil(pttl / 1000),
      isBlocked: isBlocked || hits > limit,
      timeToBlockExpire: blockTtl || (hits > limit ? Math.ceil(pttl / 1000) : 0),
    }
  }

  private incrementLocal(k: string, ttl: number, limit: number, blockDuration: number): ThrottlerStorageRecord {
    const now = Date.now()
    let c = this.local.get(k)
    if (!c || (c.expiresAt <= now && c.blockedUntil <= now)) {
      c = { hits: 0, expiresAt: now + ttl, blockedUntil: 0 }
      this.local.set(k, c)
      if (this.local.size > 5000) this.prune(now)
    }
    if (c.blockedUntil > now) {
      const s = Math.ceil((c.blockedUntil - now) / 1000)
      return { totalHits: limit + 1, timeToExpire: s, isBlocked: true, timeToBlockExpire: s }
    }
    c.hits += 1
    if (c.hits > limit && blockDuration > 0) c.blockedUntil = now + blockDuration
    const over = c.hits > limit
    return {
      totalHits: c.hits,
      timeToExpire: Math.ceil((c.expiresAt - now) / 1000),
      isBlocked: over,
      timeToBlockExpire: over ? Math.ceil(((c.blockedUntil || c.expiresAt) - now) / 1000) : 0,
    }
  }

  private prune(now: number) {
    for (const [key, c] of this.local) if (c.expiresAt <= now && c.blockedUntil <= now) this.local.delete(key)
  }
}
