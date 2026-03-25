import { CrawlTargetType, CrawlJobType } from '@prisma/client';
import {
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateCrawlJobDto {
  @IsOptional()
  @IsString()
  @MaxLength(16)
  marketplaceCode?: string;

  @IsEnum(CrawlJobType)
  type!: CrawlJobType;

  @IsEnum(CrawlTargetType)
  targetType!: CrawlTargetType;

  @IsString()
  @MaxLength(2048)
  sourceUrl!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  targetKey?: string;

  @IsOptional()
  @IsObject()
  payload?: Record<string, unknown>;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  priority?: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  parserVersion?: string;
}
