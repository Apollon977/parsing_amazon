import { IsIn, IsOptional } from 'class-validator';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import type { CrawlJobStatusGroup } from '../crawl-job.constants';

export class ListCrawlJobsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @IsIn(['all', 'active', 'completed', 'finished'])
  statusGroup?: CrawlJobStatusGroup;
}
