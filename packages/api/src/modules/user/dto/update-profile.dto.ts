import { IsBoolean, IsEnum, IsInt, IsObject, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator'
import { ApiProperty } from '@nestjs/swagger'
import { AgeGroup } from '@nourplay/db'

export class UpdateProfileDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @Length(1, 30)
  displayName?: string

  @ApiProperty({ enum: AgeGroup, required: false })
  @IsOptional()
  @IsEnum(AgeGroup)
  ageGroup?: AgeGroup

  @ApiProperty({ required: false })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(480)
  dailyLimitMin?: number

  @ApiProperty({ required: false })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(120)
  sessionLimitMin?: number

  @ApiProperty({
    required: false,
    description: 'Planning de visionnage { "mon": ["08:00-12:00"], ... }',
  })
  @IsOptional()
  @IsObject()
  viewingSchedule?: Record<string, string[]>

  @ApiProperty({ required: false, description: 'Clé S3 de l\'avatar (ex: avatars/uuid.webp)' })
  @IsOptional()
  @IsString()
  avatarKey?: string | null

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  searchDisabled?: boolean

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Format HH:MM attendu' })
  bedtimeStart?: string | null

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Format HH:MM attendu' })
  bedtimeEnd?: string | null

  @ApiProperty({ required: false })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(180)
  breakIntervalMin?: number | null

  @ApiProperty({ required: false })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(60)
  breakDurationMin?: number | null
}
