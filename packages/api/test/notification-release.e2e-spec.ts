import 'reflect-metadata'
import { describe, it, expect } from 'vitest'
import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import supertest from 'supertest'
import { NotificationController } from '../src/modules/notification/notification.controller'
import { NotificationService } from '../src/modules/notification/notification.service'
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard'
import { Reflector } from '@nestjs/core'

describe('POST /notifications/device-tokens/release', () => {
  async function boot() {
    const service = { releaseToken: async () => undefined }
    const moduleRef = await Test.createTestingModule({
      controllers: [NotificationController],
      providers: [{ provide: NotificationService, useValue: service }, Reflector],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .compile()
    const app: INestApplication = moduleRef.createNestApplication()
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' })
    app.setGlobalPrefix('api')
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    await app.init()
    return { app, service }
  }

  it('est public : marqué @Public pour le garde JWT', () => {
    const handler = NotificationController.prototype.releaseToken
    const keys = Reflect.getMetadataKeys(handler)
    expect(keys.some((k) => String(k).toLowerCase().includes('public'))).toBe(true)
  })

  it('accepte un jeton Expo valide (204)', async () => {
    const { app } = await boot()
    await supertest(app.getHttpServer())
      .post('/api/v1/notifications/device-tokens/release')
      .send({ token: 'ExponentPushToken[abc-123_X]' })
      .expect(204)
    await app.close()
  })

  it('refuse un jeton mal formé ou des champs en trop (400)', async () => {
    const { app } = await boot()
    for (const body of [{ token: 'not-a-token' }, { token: '' }, { token: 'ExponentPushToken[ok]', userId: 'x' }, {}]) {
      await supertest(app.getHttpServer()).post('/api/v1/notifications/device-tokens/release').send(body).expect(400)
    }
    await app.close()
  })
})
