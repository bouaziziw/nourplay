import { IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator'
import { ApiProperty } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { AgeGroup, PlaylistVisibility } from '@nourplay/db'

export class CreatePlaylistDto {
  @ApiProperty({ description: 'Profil auquel rattacher la playlist (obligatoire)' })
  // Format check only (8-4-4-4-12 hex): ownership is verified server-side, and legacy/seed ids are not RFC-4122 UUIDs.
  @Matches(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, { message: 'profileId must be a UUID' })
  profileId: string

  @ApiProperty({ example: 'Sciences naturelles CE1' })
  @IsString()
  @Length(1, 100)
  name: string

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @Length(0, 500)
  description?: string

  @ApiProperty({ enum: PlaylistVisibility, default: PlaylistVisibility.PRIVATE })
  @IsOptional()
  @IsEnum(PlaylistVisibility)
  visibility?: PlaylistVisibility = PlaylistVisibility.PRIVATE

  @ApiProperty({ enum: AgeGroup, isArray: true, required: false })
  @IsOptional()
  @IsArray()
  @IsEnum(AgeGroup, { each: true })
  targetAgeGroup?: AgeGroup[]

  @ApiProperty({ isArray: true, required: false, example: ['fr', 'en'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  languages?: string[]

  @ApiProperty({ required: false, default: false })
  @IsOptional()
  @IsBoolean()
  importExternalPlaylist?: boolean

  @ApiProperty({ required: false, description: 'URL d’une playlist, chaîne ou vidéo (YouTube, Vimeo, Dailymotion)' })
  @IsOptional()
  @IsString()
  @Length(1, 2048)
  externalPlaylistUrl?: string

  @ApiProperty({ required: false, default: false, description: 'Exécuter l’import en tâche de fond par lots avec progression' })
  @IsOptional()
  @IsBoolean()
  asyncImport?: boolean

  @ApiProperty({ required: false, default: 25, minimum: 10, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(50)
  batchSize?: number
}
