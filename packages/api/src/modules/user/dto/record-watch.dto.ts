import { IsUUID, IsInt, IsBoolean, IsOptional, IsString, IsObject, Length, Min } from 'class-validator'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export class RecordWatchDto {
  @ApiProperty()
  @IsUUID()
  videoId!: string

  @ApiPropertyOptional({ default: 0, description: 'Secondes regardées' })
  @IsOptional()
  @IsInt()
  @Min(0)
  durationWatchedSec = 0

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  completed = false

  @ApiPropertyOptional({ example: 'android' })
  @IsOptional()
  @IsString()
  @Length(1, 32)
  deviceType?: string

  @ApiPropertyOptional({ example: 'Tablette Salon' })
  @IsOptional()
  @IsString()
  @Length(1, 80)
  deviceName?: string

  @ApiPropertyOptional({ example: 'WATCH' })
  @IsOptional()
  @IsString()
  @Length(1, 32)
  actionType?: string

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>
}
