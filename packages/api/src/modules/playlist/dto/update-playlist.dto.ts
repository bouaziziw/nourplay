import { IsArray, IsEnum, IsOptional, IsString, IsUUID, Length } from 'class-validator'
import { ApiProperty } from '@nestjs/swagger'
import { AgeGroup, PlaylistVisibility } from '@nourplay/db'

export class UpdatePlaylistDto {
  @ApiProperty({ required: false, description: 'Déplacer la playlist vers un autre profil existant (jamais null).' })
  @IsOptional()
  @IsUUID()
  profileId?: string

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @Length(1, 100)
  name?: string

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @Length(0, 500)
  description?: string

  @ApiProperty({ enum: PlaylistVisibility, required: false })
  @IsOptional()
  @IsEnum(PlaylistVisibility)
  visibility?: PlaylistVisibility

  @ApiProperty({ enum: AgeGroup, isArray: true, required: false })
  @IsOptional()
  @IsArray()
  @IsEnum(AgeGroup, { each: true })
  targetAgeGroup?: AgeGroup[]

  @ApiProperty({ isArray: true, required: false })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  languages?: string[]
}
