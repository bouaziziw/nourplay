import {
  Controller, Get, Post, Patch, Delete, Body, Param, Query,
  ParseUUIDPipe, UseGuards, HttpCode, HttpStatus, Res,
} from '@nestjs/common'
import type { Response } from 'express'
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger'
import { IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator'
import { Type } from 'class-transformer'
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard'
import { CurrentUser, JwtPayload } from '../../common/decorators/current-user.decorator'
import { PlaylistService } from './playlist.service'
import { PlaylistImportService } from './playlist-import.service'
import { CreatePlaylistDto } from './dto/create-playlist.dto'
import { UpdatePlaylistDto } from './dto/update-playlist.dto'
import { AddVideoDto } from './dto/add-video.dto'
import { ReorderVideosDto } from './dto/reorder-videos.dto'
import { SharePlaylistDto } from './dto/share-playlist.dto'
import { SchedulePlaylistDto } from './dto/schedule-playlist.dto'

class StartImportDto {
  @IsString()
  @Length(1, 2048)
  externalPlaylistUrl!: string

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(50)
  batchSize?: number
}

@ApiTags('Playlists')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({ path: 'playlists', version: '1' })
export class PlaylistController {
  constructor(
    private readonly playlistService: PlaylistService,
    private readonly playlistImportService: PlaylistImportService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Liste des playlists du compte (filtrée si profileId enfant fourni)' })
  findAll(
    @CurrentUser() user: JwtPayload,
    @Query('profileId') profileId?: string,
    @Query('q') q?: string,
    @Query('visibility') visibility?: string,
    @Query('createdFrom') createdFrom?: string,
    @Query('createdTo') createdTo?: string,
  ) {
    return this.playlistService.findAll(user.sub, profileId, { q, visibility, createdFrom, createdTo })
  }

  @Post()
  @ApiOperation({ summary: 'Créer une playlist' })
  create(@CurrentUser() user: JwtPayload, @Body() dto: CreatePlaylistDto) {
    return this.playlistService.create(user.sub, dto, user.role)
  }

  @Get('child-home')
  @ApiOperation({ summary: 'Accueil enfant (TV/mobile) : playlists visibles + premières vidéos de chacune, en une requête' })
  findChildHome(
    @CurrentUser() user: JwtPayload,
    @Query('profileId', ParseUUIDPipe) profileId: string,
    @Query('perPlaylist') perPlaylist?: string,
  ) {
    return this.playlistService.findChildHome(user.sub, profileId, perPlaylist ? Number(perPlaylist) : undefined)
  }

  @Get('scheduled')
  @ApiOperation({ summary: 'Calendrier de publication (admin/modérateur)' })
  findScheduled(@CurrentUser() user: JwtPayload) {
    return this.playlistService.findScheduled(user.role)
  }

  @Get('import-jobs/:jobId')
  @ApiOperation({ summary: 'Statut et progression d’un import de playlist' })
  getImportJobStatus(
    @CurrentUser() user: JwtPayload,
    @Param('jobId', ParseUUIDPipe) jobId: string,
  ) {
    return this.playlistImportService.getJobStatus(user.sub, jobId)
  }

  @Post('import-jobs/:jobId/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Annuler un import de playlist en cours' })
  cancelImportJob(
    @CurrentUser() user: JwtPayload,
    @Param('jobId', ParseUUIDPipe) jobId: string,
  ) {
    return this.playlistImportService.cancelJob(user.sub, jobId)
  }

  @Post('import-jobs/:jobId/pause')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mettre en pause un import de playlist' })
  pauseImportJob(
    @CurrentUser() user: JwtPayload,
    @Param('jobId', ParseUUIDPipe) jobId: string,
  ) {
    return this.playlistImportService.pauseJob(user.sub, jobId)
  }

  @Post('import-jobs/:jobId/resume')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reprendre un import de playlist' })
  resumeImportJob(
    @CurrentUser() user: JwtPayload,
    @Param('jobId', ParseUUIDPipe) jobId: string,
  ) {
    return this.playlistImportService.resumeJob(user.sub, jobId)
  }

  @Patch(':id/schedule')
  @ApiOperation({ summary: 'Planifier la publication automatique d\'une playlist' })
  schedule(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SchedulePlaylistDto,
  ) {
    return this.playlistService.schedule(user.sub, id, dto)
  }

  @Post(':id/import')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Lancer un import asynchrone par lots dans cette playlist' })
  startImport(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StartImportDto,
  ) {
    return this.playlistImportService.startImportJob(
      user.sub,
      id,
      dto.externalPlaylistUrl,
      dto.batchSize ?? 25,
    )
  }

  @Get(':id/import-jobs')
  @ApiOperation({ summary: 'Historique des tâches d’import de cette playlist' })
  listImportJobs(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.playlistImportService.listJobsForPlaylist(user.sub, id)
  }

  @Get(':id/videos')
  @ApiOperation({ summary: 'Liste paginée des vidéos d’une playlist' })
  findVideos(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('q') q?: string,
    @Query('profileId') profileId?: string,
  ) {
    return this.playlistService.findVideosPaginated(user.sub, id, {
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 30,
      q,
      profileId,
    })
  }

  @Get(':id')
  @ApiOperation({ summary: 'Détail d\'une playlist avec ses vidéos (pagination optionnelle)' })
  findOne(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('profileId') profileId?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('q') q?: string,
  ) {
    const parsedLimit = limit ? Number(limit) : undefined
    const parsedPage = page ? Number(page) : undefined
    return this.playlistService.findOne(
      user.sub,
      id,
      profileId,
      parsedLimit || q
        ? { page: parsedPage, limit: parsedLimit, q }
        : undefined,
    )
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Mettre à jour une playlist' })
  update(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePlaylistDto,
  ) {
    return this.playlistService.update(user.sub, id, dto)
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Supprimer une playlist' })
  remove(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.playlistService.remove(user.sub, id)
  }

  @Post(':id/videos')
  @ApiOperation({ summary: 'Ajouter une vidéo à la playlist' })
  addVideo(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddVideoDto,
  ) {
    return this.playlistService.addVideo(user.sub, id, dto)
  }

  @Delete(':id/videos/:videoId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Retirer une vidéo de la playlist' })
  removeVideo(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('videoId', ParseUUIDPipe) videoId: string,
  ) {
    return this.playlistService.removeVideo(user.sub, id, videoId)
  }

  @Patch(':id/videos/reorder')
  @ApiOperation({ summary: 'Réordonner les vidéos de la playlist' })
  reorder(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReorderVideosDto,
  ) {
    return this.playlistService.reorderVideos(user.sub, id, dto)
  }

  @Get(':id/export')
  @ApiOperation({ summary: 'Exporter la playlist en CSV' })
  async exportCsv(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const csv = await this.playlistService.exportCsv(user.sub, id)
    const date = new Date().toISOString().slice(0, 10)
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="playlist-${id}-${date}.csv"`)
    res.send(csv)
  }

  @Post(':id/duplicate')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Dupliquer une playlist' })
  duplicate(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.playlistService.duplicatePlaylist(user.sub, id, user.role)
  }

  @Post(':id/share')
  @ApiOperation({ summary: 'Partager la playlist avec un utilisateur' })
  share(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SharePlaylistDto,
  ) {
    return this.playlistService.share(user.sub, id, dto)
  }

  @Delete(':id/share/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Révoquer l\'accès d\'un utilisateur' })
  revokeShare(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) targetUserId: string,
  ) {
    return this.playlistService.revokeShare(user.sub, id, targetUserId)
  }

  @Post(':id/share-link')
  @ApiOperation({ summary: 'Générer un lien de partage public' })
  generateShareLink(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.playlistService.generateShareLink(user.sub, id)
  }
}
