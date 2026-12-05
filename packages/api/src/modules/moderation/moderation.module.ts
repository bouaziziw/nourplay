import { Module } from '@nestjs/common'
import { ModerationController } from './moderation.controller'
import { ModerationService } from './moderation.service'
import { VideoModule } from '../video/video.module'
import { NotificationModule } from '../notification/notification.module'

@Module({
  imports: [VideoModule, NotificationModule],
  controllers: [ModerationController],
  providers: [ModerationService],
  exports: [ModerationService],
})
export class ModerationModule {}
