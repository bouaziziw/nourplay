import {
  Controller, Get, Post, Patch, Delete, Param, Query, Body,
  ParseUUIDPipe, UseGuards, HttpCode, HttpStatus,
} from '@nestjs/common'
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import { NotificationService } from './notification.service'
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard'
import { Public } from '../../common/decorators/public.decorator'
import { CurrentUser, JwtPayload } from '../../common/decorators/current-user.decorator'
import { IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString, IsIn, Min, Max, ValidateNested, MaxLength, Matches } from 'class-validator'
import { Transform, Type } from 'class-transformer'
import { NotificationFrequency } from '@nourplay/db'

class NotificationPreferenceItemDto {
  @IsString()
  eventType!: string

  @IsOptional() @IsBoolean()
  inAppEnabled?: boolean

  @IsOptional() @IsBoolean()
  emailEnabled?: boolean

  @IsOptional() @IsBoolean()
  pushEnabled?: boolean

  @IsOptional() @IsEnum(NotificationFrequency)
  frequency?: NotificationFrequency
}

class UpdatePreferencesDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => NotificationPreferenceItemDto)
  preferences!: NotificationPreferenceItemDto[]
}

class RegisterTokenDto {
  @IsString()
  token!: string

  @IsIn(['ios', 'android'])
  platform!: string
}

class UnregisterTokenDto {
  @IsString()
  token!: string
}

class ReleaseTokenDto {
  @IsString() @MaxLength(200)
  @Matches(/^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]+\]$/, { message: 'Token push invalide' })
  token!: string
}

class WebPushSubscribeDto {
  @IsString()
  endpoint!: string

  @IsString()
  p256dh!: string

  @IsString()
  auth!: string
}

class WebPushUnsubscribeDto {
  @IsString()
  endpoint!: string
}

class QueryNotificationsDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  page = 1

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit = 20

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  unread?: boolean
}

@ApiTags('Notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({ path: 'notifications', version: '1' })
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  @Get()
  @ApiOperation({ summary: 'Mes notifications (paginées)' })
  findAll(@CurrentUser() user: JwtPayload, @Query() query: QueryNotificationsDto) {
    return this.notificationService.findForUser(user.sub, query.page, query.limit, query.unread)
  }

  @Get('preferences')
  @ApiOperation({ summary: 'Préférences de notifications parent par événement et canal' })
  getPreferences(@CurrentUser() user: JwtPayload) {
    return this.notificationService.getPreferences(user.sub)
  }

  @Patch('preferences')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mettre à jour les préférences de notifications parent' })
  updatePreferences(@CurrentUser() user: JwtPayload, @Body() dto: UpdatePreferencesDto) {
    return this.notificationService.updatePreferences(user.sub, dto.preferences)
  }

  @Patch(':id/read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Marquer une notification comme lue' })
  markRead(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.notificationService.markRead(user.sub, id)
  }

  @Patch('read-all')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Marquer toutes les notifications comme lues' })
  markAllRead(@CurrentUser() user: JwtPayload) {
    return this.notificationService.markAllRead(user.sub)
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Supprimer une notification' })
  deleteNotification(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.notificationService.deleteNotification(user.sub, id)
  }

  // ── Device tokens ─────────────────────────────────────────────

  @Post('device-tokens')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Enregistrer un token push Expo' })
  registerToken(@CurrentUser() user: JwtPayload, @Body() dto: RegisterTokenDto) {
    return this.notificationService.registerToken(user.sub, dto.token, dto.platform)
  }

  @Delete('device-tokens/unregister')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Supprimer un token push Expo' })
  unregisterToken(@CurrentUser() user: JwtPayload, @Body() dto: UnregisterTokenDto) {
    return this.notificationService.unregisterToken(user.sub, dto.token)
  }

  /**
   * Retire un appareil sans session. Utilisé à la déconnexion, quand le jeton d'accès a expiré ou que le
   * téléphone était hors ligne. Le jeton push est un secret propre à l'appareil (non devinable) et la
   * suppression ne fait que réduire les notifications : aucune donnée n'est exposée ni modifiée.
   */
  @Public()
  @Post('device-tokens/release')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({ summary: 'Retirer un token push sans session (déconnexion)' })
  async releaseToken(@Body() dto: ReleaseTokenDto) {
    await this.notificationService.releaseToken(dto.token)
  }

  // ── Web Push ──────────────────────────────────────────────────

  @Get('web-push/vapid-key')
  @ApiOperation({ summary: 'Clé publique VAPID pour Web Push' })
  getVapidKey() {
    return this.notificationService.getVapidPublicKey()
  }

  @Post('web-push/subscribe')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Enregistrer une souscription Web Push' })
  subscribeWebPush(@CurrentUser() user: JwtPayload, @Body() dto: WebPushSubscribeDto) {
    return this.notificationService.registerWebPushSubscription(user.sub, dto.endpoint, dto.p256dh, dto.auth)
  }

  @Delete('web-push/unsubscribe')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Supprimer une souscription Web Push' })
  unsubscribeWebPush(@CurrentUser() user: JwtPayload, @Body() dto: WebPushUnsubscribeDto) {
    return this.notificationService.unregisterWebPushSubscription(user.sub, dto.endpoint)
  }
}
