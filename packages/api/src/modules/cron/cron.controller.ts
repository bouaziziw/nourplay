import { createHash, timingSafeEqual } from 'node:crypto'
import { Controller, Get, Headers, UnauthorizedException, Optional } from '@nestjs/common'
import { SkipThrottle } from '@nestjs/throttler'
import { PlaylistService } from '../playlist/playlist.service'
import { PlaylistImportService } from '../playlist/playlist-import.service'
import { SubscriptionTasksService } from '../subscription/subscription.tasks'
import { UserTasksService } from '../user/user.tasks'
import { VideoService } from '../video/video.service'

@SkipThrottle()
@Controller({ path: 'cron', version: '1' })
export class CronController {
  constructor(
    private readonly playlists: PlaylistService,
    private readonly users: UserTasksService,
    private readonly subscriptions: SubscriptionTasksService,
    @Optional() private readonly videos?: VideoService,
    @Optional() private readonly playlistImport?: PlaylistImportService,
  ) {}

  private assertAuthorized(authorization?: string) {
    const secret = process.env.CRON_SECRET
    if (!secret || !authorization) throw new UnauthorizedException()

    const digest = (value: string) => createHash('sha256').update(value).digest()
    if (!timingSafeEqual(digest(authorization), digest(`Bearer ${secret}`))) {
      throw new UnauthorizedException()
    }
  }

  @Get('validate-pending')
  async validatePending(@Headers('authorization') authorization?: string) {
    this.assertAuthorized(authorization)
    const importsAdvanced = this.playlistImport ? await this.playlistImport.processPendingJobs(3) : 0
    if (this.videos) {
      const validationResult = await this.videos.revalidateAllPending()
      return { ...validationResult, importsAdvanced }
    }
    return { ok: true, importsAdvanced }
  }

  @Get('publish-scheduled')
  async publishScheduled(@Headers('authorization') authorization?: string) {
    this.assertAuthorized(authorization)
    await this.playlists.publishScheduled()
    return { ok: true }
  }

  @Get('weekly-digest')
  async weeklyDigest(@Headers('authorization') authorization?: string) {
    this.assertAuthorized(authorization)
    await this.users.sendWeeklyDigests()
    return { ok: true }
  }

  @Get('subscription-reminders')
  async subscriptionReminders(@Headers('authorization') authorization?: string) {
    this.assertAuthorized(authorization)
    await this.subscriptions.sendExpiryReminders()
    return { ok: true }
  }

  @Get('subscription-cleanup')
  async subscriptionCleanup(@Headers('authorization') authorization?: string) {
    this.assertAuthorized(authorization)
    await this.subscriptions.markExpiredSubscriptions()
    return { ok: true }
  }
}
