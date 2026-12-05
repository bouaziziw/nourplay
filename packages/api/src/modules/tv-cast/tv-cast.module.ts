import { Global, Module } from '@nestjs/common'
import { JwtModule } from '@nestjs/jwt'
import { ConfigService } from '@nestjs/config'
import { TvCastController } from './tv-cast.controller'
import { TvCastService } from './tv-cast.service'
import { TvCastGateway } from './tv-cast.gateway'
import { PrismaModule } from '../../common/prisma/prisma.module'

@Global()
@Module({
  imports: [
    PrismaModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('jwt.accessSecret'),
      }),
    }),
  ],
  controllers: [TvCastController],
  providers: [TvCastService, TvCastGateway],
  exports: [TvCastService, TvCastGateway],
})
export class TvCastModule {}
