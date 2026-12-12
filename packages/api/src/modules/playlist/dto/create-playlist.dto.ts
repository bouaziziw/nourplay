import { IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator'
import { ApiProperty } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { AgeGroup, PlaylistVisibility } from '@nourplay/db'

export class CreatePlaylistDto {
  @ApiProperty({ description: 'Profil auquel rattacher la playlist (obligatoire)' })
  @IsUUID()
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
