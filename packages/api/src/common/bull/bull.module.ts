import { Global, Logger, Module } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { Queue } from 'bullmq'
import { Redis } from 'ioredis'

export const REDIS_CLIENT = 'REDIS_CLIENT'
export const VIDEO_VALIDATION_QUEUE = 'VIDEO_VALIDATION_QUEUE'
export const PLAYLIST_IMPORT_QUEUE = 'PLAYLIST_IMPORT_QUEUE'
export const QUEUE_NAME_VIDEO_VALIDATION = 'video-validation'
export const QUEUE_NAME_PLAYLIST_IMPORT = 'playlist-import'

export function formatRedisError(err: unknown): string {
  if (!err || typeof err !== 'object') return String(err)
  const e = err as { message?: string; code?: string; address?: string; port?: number; errors?: unknown[] }
  if (e.message) return e.message
  if (Array.isArray(e.errors) && e.errors.length > 0) {
    const details = e.errors.map((sub) => formatRedisError(sub)).filter(Boolean)
    if (details.length > 0) return details.join('; ')
  }
  if (e.code) {
    return e.address ? `${e.code} (${e.address}${e.port ? `:${e.port}` : ''})` : e.code
  }
  return String(err)
}

export function isRedisReady(redis?: { status?: string } | null): boolean {
  if (!redis) return false
  return !redis.status || redis.status === 'ready'
}

@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const logger = new Logger('BullModule')
        const redisUrl = config.get<string>('redis.url', 'redis://localhost:6379')
        const client = new Redis(redisUrl, {
          maxRetriesPerRequest: null,
          lazyConnect: true,
          retryStrategy: (times) => Math.min(times * 1000, 15000),
        })
        let hasLoggedError = false
        client.on('ready', () => {
          if (hasLoggedError) {
            hasLoggedError = false
            logger.log('Redis connection established')
          }
        })
        client.on('error', (err) => {
          if (!hasLoggedError) {
            hasLoggedError = true
            logger.warn(`Redis connection unavailable (retrying in background): ${formatRedisError(err)}`)
          }
        })
        return client
      },
    },
    {
      provide: VIDEO_VALIDATION_QUEUE,
      inject: [REDIS_CLIENT],
      useFactory: (connection: Redis) => {
        const queue = new Queue(QUEUE_NAME_VIDEO_VALIDATION, { connection })
        queue.on('error', () => {
          // Handled via connection
        })
        return queue
      },
    },
    {
      provide: PLAYLIST_IMPORT_QUEUE,
      inject: [REDIS_CLIENT],
      useFactory: (connection: Redis) => {
        const queue = new Queue(QUEUE_NAME_PLAYLIST_IMPORT, { connection })
        queue.on('error', () => {
          // Handled via connection
        })
        return queue
      },
    },
  ],
  exports: [REDIS_CLIENT, VIDEO_VALIDATION_QUEUE, PLAYLIST_IMPORT_QUEUE],
})
export class BullModule {}
