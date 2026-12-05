import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator'
import { ApiProperty } from '@nestjs/swagger'
import { AgeGroup } from '@nourplay/db'

export class CreateProfileDto {
  @ApiProperty({ example: 'Petit Loup', maxLength: 30 })
  @IsString()
  @Length(1, 30)
  displayName: string

  @ApiProperty({ enum: AgeGroup })
  @IsEnum(AgeGroup)
  ageGroup: AgeGroup

  @ApiProperty({ example: 2019, required: false, description: 'Année de naissance (pas la date exacte)' })
  @IsOptional()
  @IsInt()
  @Min(2000)
  @Max(new Date().getFullYear())
  birthYear?: number

  @ApiProperty({ description: 'PIN 4 chiffres', example: '1234' })
  @IsString()
  @Matches(/^\d{4,6}$/, { message: 'Le PIN doit contenir 4 à 6 chiffres' })
  pin: string

  @ApiProperty({ required: false, description: 'Limite quotidienne en minutes' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(480)
  dailyLimitMin?: number

  @ApiProperty({ required: false, description: 'Limite par session en minutes' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(120)
  sessionLimitMin?: number

  @ApiProperty({ required: false, description: 'Mode sans recherche pour ce profil enfant' })
  @IsOptional()
  @IsBoolean()
  searchDisabled?: boolean

  @ApiProperty({ required: false, example: '20:30' })
  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Format HH:MM attendu' })
  bedtimeStart?: string

  @ApiProperty({ required: false, example: '07:00' })
  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Format HH:MM attendu' })
  bedtimeEnd?: string

  @ApiProperty({ required: false, description: 'Pause obligatoire toutes les X minutes' })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(180)
  breakIntervalMin?: number

  @ApiProperty({ required: false, description: 'Durée de la pause obligatoire en minutes' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(60)
  breakDurationMin?: number
}
