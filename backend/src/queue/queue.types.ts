import { CrawlTargetType, CrawlJobType } from '@prisma/client';

export type CrawlJobMessage = {
  jobId: string;
  publicId: string;
  marketplaceCode: string;
  type: CrawlJobType;
  targetType: CrawlTargetType;
  targetKey: string;
  sourceUrl: string;
  parserVersion: string | null;
};

export type CrawlJobPacket = {
  pattern: string;
  data: CrawlJobMessage;
};

export type CrawlJobDeadLetterReason =
  | 'NON_RETRIABLE_ERROR'
  | 'MAX_RETRIES_EXCEEDED'
  | 'FAILURE_HANDLING_ERROR';

export type CrawlJobDeadLetterMessage = {
  failedAt: string;
  job: CrawlJobMessage;
  attempt: number;
  maxRetries: number;
  delayMs: number | null;
  retryable: boolean;
  failureCode: string;
  errorMessage: string;
  deadLetterReason: CrawlJobDeadLetterReason;
};

export type CrawlJobDeadLetterPacket = {
  pattern: string;
  data: CrawlJobDeadLetterMessage;
};
