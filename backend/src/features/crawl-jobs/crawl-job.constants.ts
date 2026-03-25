import { CrawlJobStatus } from '@prisma/client';

export const ACTIVE_CRAWL_JOB_STATUSES = [
  CrawlJobStatus.PENDING,
  CrawlJobStatus.IN_PROGRESS,
  CrawlJobStatus.RETRYING,
] as const;

export const COMPLETED_CRAWL_JOB_STATUSES = [CrawlJobStatus.COMPLETED] as const;

export const FINISHED_CRAWL_JOB_STATUSES = [
  CrawlJobStatus.COMPLETED,
  CrawlJobStatus.FAILED,
  CrawlJobStatus.CANCELLED,
] as const;

export type CrawlJobStatusGroup = 'all' | 'active' | 'completed' | 'finished';
