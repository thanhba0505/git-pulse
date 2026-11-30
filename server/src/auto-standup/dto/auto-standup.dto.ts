import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class UpsertAutoStandupJobDto {
  @ApiPropertyOptional({ example: 'Team Frontend Standup', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  @ApiProperty({ example: true })
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty({ example: 'Asia/Ho_Chi_Minh' })
  @IsString()
  @MaxLength(64)
  @Matches(/^[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+){0,2}$/, {
    message: 'timezone must be a valid IANA identifier (e.g. Asia/Ho_Chi_Minh)',
  })
  timezone!: string;

  @ApiProperty({ example: '20:00' })
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'runTime must be in 24-hour HH:mm format (e.g. 20:00)',
  })
  runTime!: string;

  @ApiProperty({ example: [1, 2, 3, 4, 5], type: [Number] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  weekdays!: number[];

  @ApiPropertyOptional({ enum: ['PARABOL'], example: 'PARABOL' })
  @IsOptional()
  @IsIn(['PARABOL'])
  reportPlatform?: 'PARABOL';

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  parabolConnectionId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  parabolMeetingId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  parabolMeetingName?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  parabolPromptId?: string | null;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  shareImmediately?: boolean;
}
