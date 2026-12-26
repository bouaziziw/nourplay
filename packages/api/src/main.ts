import { NestFactory } from '@nestjs/core'
import { ValidationPipe, VersioningType, Logger } from '@nestjs/common'
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger'
import { ConfigService } from '@nestjs/config'
import { IoAdapter } from '@nestjs/platform-socket.io'
import cookieParser from 'cookie-parser'
import helmet from 'helmet'
import { AppModule } from './app.module'
import { getConfiguredCorsOrigins, isAllowedCorsOrigin } from './common/http/cors-origins'
import { compressionMiddleware } from './common/http/compression.middleware'
import { parentTokenRenewalMiddleware } from './common/http/parent-token-renewal.middleware'

async function bootstrap() {
  const logger = new Logger('Bootstrap')

  const app = await NestFactory.create(AppModule, {
    logger: process.env.VERCEL ? ['error', 'warn', 'log'] : ['error', 'warn', 'log', 'debug'],
    rawBody: true,
  })

  // Respect X-Forwarded-For / proxy headers on Vercel and reverse proxies
  const httpInstance = app.getHttpAdapter().getInstance() as { set?: (key: string, val: unknown) => void }
  if (typeof httpInstance?.set === 'function') {
    httpInstance.set('trust proxy', 1)
  }

  app.useWebSocketAdapter(new IoAdapter(app))

  const config = app.get(ConfigService)
  const nodeEnv = config.get<string>('NODE_ENV', 'development')
  const port = config.get<number>('PORT', 4000)
  const rawCorsOrigins = config.get<string>('CORS_ORIGINS', 'http://localhost:3000')
  const configuredOrigins = getConfiguredCorsOrigins(rawCorsOrigins)

  // ── Vercel Info ───────────────────────────────────────────────
  if (process.env.VERCEL) {
    logger.log(`🚀 Running on Vercel`)
    logger.log(`📍 Region: ${process.env.VERCEL_REGION || 'unknown'}`)
    logger.log(`🔗 Deployment URL: ${process.env.VERCEL_DEPLOYMENT_URL || 'unknown'}`)
  }

  // ── Sécurité ──────────────────────────────────────────────────
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          frameSrc: [
            "'self'",
            'https://www.youtube.com',
            'https://player.vimeo.com',
            'https://www.dailymotion.com',
          ],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'https:'],
        },
      },
      hsts: { maxAge: 63072000, includeSubDomains: true, preload: true },
    }),
  )
  app.use(cookieParser(config.get<string>('COOKIE_SECRET')))
  app.use(compressionMiddleware)
  app.use(parentTokenRenewalMiddleware(config.get<string>('jwt.accessSecret') ?? ''))

  // ── CORS ──────────────────────────────────────────────────────
  app.enableCors({
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
      // Allow non-browser requests (server-to-server, curl, mobile native app)
      if (!origin) {
        return callback(null, true)
      }
      if (isAllowedCorsOrigin(origin, configuredOrigins)) {
        return callback(null, true)
      }
      logger.warn(`CORS blocked for origin: ${origin}`)
      return callback(null, false)
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Cookie', 'X-Parent-Token', 'X-Parent-Activity'],
    // Lets the browser read the renewed parent token (sliding unlock).
    exposedHeaders: ['X-Parent-Token'],
  })
  logger.log(`CORS configured for: ${configuredOrigins.join(', ')} and *.vercel.app`)

  // ── Validation globale ────────────────────────────────────────
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  )

  // ── Versioning API ────────────────────────────────────────────
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' })
  app.setGlobalPrefix('api')

  // ── Swagger (dev/staging uniquement) ─────────────────────────
  if (nodeEnv !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('NourPlay API')
      .setDescription('API de la plateforme de curation vidéo NourPlay')
      .setVersion('1.0')
      .addBearerAuth()
      .addCookieAuth('refresh_token')
      .build()
    const document = SwaggerModule.createDocument(app, swaggerConfig)
    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: { persistAuthorization: true },
    })
    logger.log(`📚 Swagger docs available at /api/docs`)
  }

  // ── Graceful Shutdown ─────────────────────────────────────────
  process.on('SIGTERM', async () => {
    logger.warn('SIGTERM received, shutting down gracefully...')
    await app.close()
    process.exit(0)
  })

  await app.listen(port)
  logger.log(`✅ NourPlay API running on http://localhost:${port}/api`)
  logger.log(`🔐 Environment: ${nodeEnv}`)
  logger.log(`⏱️  Uptime tracking enabled at /api/v1/health`)
}

bootstrap().catch((error) => {
  // Une seule ligne courte d'abord : les logs Vercel tronquent les messages multi-lignes, et la cause
  // (connexion DB, Redis, config) doit rester lisible. Les identifiants des URL sont masqués.
  const e = error as { name?: string; code?: string; message?: string }
  const summary = `${e?.name ?? 'Error'}${e?.code ? ` [${e.code}]` : ''}: ${String(e?.message ?? error)}`
    .split('\n')
    .filter((l) => l.trim())
    .slice(-2)
    .join(' | ')
    .replace(/:\/\/[^@\s/]*@/g, '://***@')
  console.error(`BOOTSTRAP_FAILED ${summary}`)
  console.error('❌ Failed to bootstrap application:', error)
  process.exit(1)
})
