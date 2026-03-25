import {
  CrawlJob,
  CrawlJobStatus,
  CrawlTargetType,
  CrawlJobType,
} from '@prisma/client';
import {
  buildFallbackRuntimeState,
  readCrawlJobRuntime,
  type CrawlJobResultSummary,
  type CrawlJobRuntimeLog,
} from './crawl-job-runtime';

export type CrawlJobResponse = {
  id: string;
  publicId: string;
  marketplaceCode: string;
  type: CrawlJobType;
  targetType: CrawlTargetType;
  status: CrawlJobStatus;
  sourceUrl: string;
  targetKey: string;
  attempt: number;
  priority: number;
  parserVersion: string | null;
  errorMessage: string | null;
  scheduledAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  progressPercent: number | null;
  statusMessage: string | null;
  resultSummary: CrawlJobResultSummary | null;
  runtimeLogs: CrawlJobRuntimeLog[];
};

export function presentCrawlJob(job: CrawlJob): CrawlJobResponse {
  const runtime = readCrawlJobRuntime(job.payload);
  const fallbackRuntime = buildFallbackRuntimeState({
    status: job.status,
    errorMessage: job.errorMessage,
  });

  return {
    id: job.id.toString(),
    publicId: job.publicId,
    marketplaceCode: job.marketplaceCode,
    type: job.type,
    targetType: job.targetType,
    status: job.status,
    sourceUrl: job.sourceUrl,
    targetKey: job.targetKey,
    attempt: job.attempt,
    priority: job.priority,
    parserVersion: job.parserVersion,
    errorMessage: job.errorMessage,
    scheduledAt: job.scheduledAt.toISOString(),
    startedAt: job.startedAt?.toISOString() ?? null,
    finishedAt: job.finishedAt?.toISOString() ?? null,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
    progressPercent: runtime.progressPercent ?? fallbackRuntime.progressPercent,
    statusMessage: runtime.statusMessage ?? fallbackRuntime.statusMessage,
    resultSummary: runtime.resultSummary ?? fallbackRuntime.resultSummary,
    runtimeLogs: runtime.logs.length > 0 ? runtime.logs : fallbackRuntime.logs,
  };
}
