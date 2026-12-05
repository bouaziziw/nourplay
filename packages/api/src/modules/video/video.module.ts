import { Module } from '@nestjs/common'
import { VideoController } from './video.controller'
import { VideoService } from './video.service'
import { VideoValidationService } from './video-validation.service'
import { NotificationModule } from '../notification/notification.module'

@Module({
  imports: [NotificationModule],
  controllers: [VideoController],
  providers: [VideoService, VideoValidationService],
  exports: [VideoService, VideoValidationService],
})
export class VideoModule {}
