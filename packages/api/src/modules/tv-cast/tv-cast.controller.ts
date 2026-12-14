import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator'
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard'
import { Public } from '../../common/decorators/public.decorator'
import { CurrentUser, JwtPayload } from '../../common/decorators/current-user.decorator'
import { TvCastService } from './tv-cast.service'
import type { TvRemoteCommandType } from './tv-cast.gateway'

class CreateTvSessionDto {
  @IsOptional() @IsString() @Length(1, 60)
  deviceName?: string
}

class PairTvDto {
  @IsString() @Length(6, 6)
  pairingCode!: string

  @IsOptional() @IsString() @Length(1, 60)
  deviceName?: string
}

class TvCommandDto {
  @IsIn(['PLAY_VIDEO', 'QUEUE_ADD', 'QUEUE_REMOVE', 'QUEUE_NEXT', 'QUEUE_CLEAR', 'PLAY', 'PAUSE', 'SEEK', 'SET_VOLUME', 'MUTE', 'STOP'])
  type!: TvRemoteCommandType

  @IsOptional() @IsUUID()
  videoId?: string

  @IsOptional() @IsInt() @Min(0)
  positionSec?: number

  @IsOptional() @IsInt() @Min(0) @Max(100)
  volume?: number

  @IsOptional() @IsBoolean()
  muted?: boolean
}

@ApiTags('TV Cast')
@Controller({ path: 'tv-cast', version: '1' })
export class TvCastController {
  constructor(private readonly tvCastService: TvCastService) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('sessions')
  @ApiOperation({ summary: 'Créer une session réceptrice TV avec code et QR de jumelage' })
  createSession(@Body() dto: CreateTvSessionDto) {
    return this.tvCastService.createSession(dto.deviceName)
  }

  // The 6-character code is the only secret protecting an unpaired TV: keep guessing expensive.
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Get('sessions/code/:code')
  @ApiOperation({ summary: 'Lire l’état courant d’une session TV par son code de jumelage' })
  getByCode(@Param('code') code: string) {
    return this.tvCastService.getSessionByCode(code)
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('pair')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Jumeler une TV au compte parent via code ou QR' })
  pair(@CurrentUser() user: JwtPayload, @Body() dto: PairTvDto) {
    return this.tvCastService.pairSession(user.sub, dto.pairingCode, dto.deviceName)
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('sessions')
  @ApiOperation({ summary: 'Lister les TV jumelées au compte' })
  listSessions(@CurrentUser() user: JwtPayload) {
    return this.tvCastService.listUserSessions(user.sub)
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('sessions/:id/command')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Envoyer une commande de lecture/volume/file d’attente à la TV' })
  command(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TvCommandDto,
  ) {
    return this.tvCastService.sendCommand(user.sub, id, dto)
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Delete('sessions/:id')
  @ApiOperation({ summary: 'Déconnecter une TV jumelée' })
  unpair(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.tvCastService.unpairSession(user.sub, id)
  }
}
