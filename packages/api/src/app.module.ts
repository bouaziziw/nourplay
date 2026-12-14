import { resolve } from 'node:path'
import { Module } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import { ConfigModule, ConfigService } from '@nestjs/config'
import { ThrottlerModule } from '@nestjs/throttler'
import { AppThrottlerGuard } from './common/guards/app-throttler.guard'
import { RedisThrottlerStorage } from './common/guards/redis-throttler.storage'
import { REDIS_CLIENT } from './common/bull/bull.module'
import type { Redis } from 'ioredis'
import { ScheduleModule } from '@nestjs/schedule'
import { PrismaModule } from './common/prisma/prisma.module'
import { BullModule } from './common/bull/bull.module'
import { EmailModule } from './common/email/email.module'
import { RedisTokenModule } from './common/redis/redis-token.module'
import { CacheModule } from './common/cache/cache.module'
import { AuditModule } from './common/audit/audit.module'
import { GdprModule } from './modules/gdpr/gdpr.module'
import { AuthModule } from './modules/auth/auth.module'
import { UserModule } from './modules/user/user.module'
import { PlaylistModule } from './modules/playlist/playlist.module'
import { VideoModule } from './modules/video/video.module'
import { ConsentModule } from './modules/consent/consent.module'
import { ModerationModule } from './modules/moderation/moderation.module'
import { AdminModule } from './modules/admin/admin.module'
import { NotificationModule } from './modules/notification/notification.module'
import { LegalModule } from './modules/legal/legal.module'
import { SubscriptionModule } from './modules/subscription/subscription.module'
import { StorageModule } from './modules/storage/storage.module'
import { WatchPartyModule } from './modules/watch-party/watch-party.module'
import { CronModule } from './modules/cron/cron.module'
import { HealthModule } from './modules/health/health.module'
import { SupportModule } from './modules/support/support.module'
import { TvCastModule } from './modules/tv-cast/tv-cast.module'
import { appConfig, validateConfig } from './config/app.config'

@Module({
  imports: [
    // ── Config ──────────────────────────────────────────────────
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: resolve(__dirname, '../../../.env'),
      load: [appConfig],
      validate: validateConfig,
      cache: true,
    }),

    // ── Rate limiting global ─────────────────────────────────────
    ThrottlerModule.forRootAsync({
      inject: [ConfigService, REDIS_CLIENT],
      useFactory: (config: ConfigService, redis: Redis) => ({
        throttlers: [
          {
            ttl: config.get<number>('RATE_LIMIT_TTL', 60) * 1000,
            limit: config.get<number>('RATE_LIMIT_MAX', 100),
          },
        ],
        // Counters shared across instances (serverless / multi-replica), with local fallback.
        storage: new RedisThrottlerStorage(redis),
      }),
    }),

    // ── Tâches planifiées ────────────────────────────────────────
    ...(process.env.VERCEL ? [] : [ScheduleModule.forRoot()]),

    // ── Infra partagée ───────────────────────────────────────────
    PrismaModule,
    BullModule,
    EmailModule,
    RedisTokenModule,
    CacheModule,
    AuditModule,

    // ── Modules fonctionnels ─────────────────────────────────────
    AuthModule,
    UserModule,
    PlaylistModule,
    VideoModule,
    ConsentModule,
    ModerationModule,
    AdminModule,
    NotificationModule,
    GdprModule,
    LegalModule,
    SubscriptionModule,
    StorageModule,
    WatchPartyModule,
    CronModule,
    HealthModule,
    SupportModule,
    TvCastModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AppThrottlerGuard },
  ],
})
export class AppModule {}
