import { CrawlJobStatus, Prisma } from '@prisma/client';

const MAX_RUNTIME_LOGS = 20;

export type CrawlJobRuntimeLogLevel = 'info' | 'warn' | 'error';

export type CrawlJobRuntimeLog = {
  at: string;
  level: CrawlJobRuntimeLogLevel;
  message: string;
};

export type CrawlJobResultSummary = {
  kind: string;
  title: string | null;
  subtitle: string | null;
  productsDiscovered?: number | null;
  categoriesCount: number | null;
  offersCount: number | null;
  sellersCount: number | null;
  reviewsParsed: number | null;
  reviewsCount: number | null;
  rawPagesCount: number | null;
  currentPageNumber: number | null;
  nextPageScheduled: boolean | null;
};

export type CrawlJobRuntimeState = {
  progressPercent: number | null;
  statusMessage: string | null;
  resultSummary: CrawlJobResultSummary | null;
  logs: CrawlJobRuntimeLog[];
};

export type CrawlJobRuntimePatch = {
  progressPercent?: number | null;
  statusMessage?: string | null;
  resultSummary?: CrawlJobResultSummary | null;
  appendLog?: CrawlJobRuntimeLog | null;
};

export function readCrawlJobRuntime(
  payload: Prisma.JsonValue | null,
): CrawlJobRuntimeState {
  const payloadObject = asObject(payload);
  const runtimeObject = asObject(payloadObject.runtime);
  const progressPercent = toNumberOrNull(runtimeObject.progressPercent);
  const statusMessage = toStringOrNull(runtimeObject.statusMessage);
  const resultSummary = readResultSummary(runtimeObject.resultSummary);
  const logs = readRuntimeLogs(runtimeObject.logs);

  return {
    progressPercent,
    statusMessage,
    resultSummary,
    logs,
  };
}

export function mergeCrawlJobRuntimePayload(
  payload: Prisma.JsonValue | null,
  patch: CrawlJobRuntimePatch,
): Prisma.InputJsonValue {
  const payloadObject = asObject(payload);
  const runtimeObject = asObject(payloadObject.runtime);
  const nextLogs = readRuntimeLogs(runtimeObject.logs);

  if (Object.prototype.hasOwnProperty.call(patch, 'progressPercent')) {
    runtimeObject.progressPercent =
      typeof patch.progressPercent === 'number'
        ? normalizeProgressPercent(patch.progressPercent)
        : null;
  }

  if (Object.prototype.hasOwnProperty.call(patch, 'statusMessage')) {
    runtimeObject.statusMessage = patch.statusMessage ?? null;
  }

  if (Object.prototype.hasOwnProperty.call(patch, 'resultSummary')) {
    runtimeObject.resultSummary = patch.resultSummary
      ? buildResultSummaryJson(patch.resultSummary)
      : null;
  }

  if (patch.appendLog) {
    runtimeObject.logs = [...nextLogs, patch.appendLog]
      .slice(-MAX_RUNTIME_LOGS)
      .map((entry) => ({
        at: entry.at,
        level: entry.level,
        message: entry.message,
      }));
  } else if (nextLogs.length > 0) {
    runtimeObject.logs = nextLogs.map((entry) => ({
      at: entry.at,
      level: entry.level,
      message: entry.message,
    }));
  }

  payloadObject.runtime = runtimeObject;
  return payloadObject as Prisma.InputJsonValue;
}

export function buildFallbackRuntimeState(params: {
  status: CrawlJobStatus;
  errorMessage: string | null;
}): CrawlJobRuntimeState {
  switch (params.status) {
    case CrawlJobStatus.PENDING:
      return {
        progressPercent: 0,
        statusMessage: 'Задача создана и ожидает очередь.',
        resultSummary: null,
        logs: [],
      };
    case CrawlJobStatus.IN_PROGRESS:
      return {
        progressPercent: 10,
        statusMessage: 'Worker обрабатывает задачу.',
        resultSummary: null,
        logs: [],
      };
    case CrawlJobStatus.RETRYING:
      return {
        progressPercent: 5,
        statusMessage:
          params.errorMessage ?? 'Обработка временно остановлена, назначен повтор.',
        resultSummary: null,
        logs: [],
      };
    case CrawlJobStatus.COMPLETED:
      return {
        progressPercent: 100,
        statusMessage: 'Парсинг завершен.',
        resultSummary: null,
        logs: [],
      };
    case CrawlJobStatus.FAILED:
      return {
        progressPercent: null,
        statusMessage:
          params.errorMessage ?? 'Задача завершилась с ошибкой.',
        resultSummary: null,
        logs: [],
      };
    case CrawlJobStatus.CANCELLED:
      return {
        progressPercent: null,
        statusMessage: 'Задача отменена.',
        resultSummary: null,
        logs: [],
      };
    default:
      return {
        progressPercent: null,
        statusMessage: null,
        resultSummary: null,
        logs: [],
      };
  }
}

function buildResultSummaryJson(
  summary: CrawlJobResultSummary,
): Prisma.InputJsonObject {
  return {
    kind: summary.kind,
    title: summary.title,
    subtitle: summary.subtitle,
    productsDiscovered: summary.productsDiscovered,
    categoriesCount: summary.categoriesCount,
    offersCount: summary.offersCount,
    sellersCount: summary.sellersCount,
    reviewsParsed: summary.reviewsParsed,
    reviewsCount: summary.reviewsCount,
    rawPagesCount: summary.rawPagesCount,
    currentPageNumber: summary.currentPageNumber,
    nextPageScheduled: summary.nextPageScheduled,
  };
}

function readResultSummary(value: unknown): CrawlJobResultSummary | null {
  const objectValue = asObject(value);
  const kind = toStringOrNull(objectValue.kind);

  if (!kind) {
    return null;
  }

  return {
    kind,
    title: toStringOrNull(objectValue.title),
    subtitle: toStringOrNull(objectValue.subtitle),
    productsDiscovered: toNumberOrNull(objectValue.productsDiscovered),
    categoriesCount: toNumberOrNull(objectValue.categoriesCount),
    offersCount: toNumberOrNull(objectValue.offersCount),
    sellersCount: toNumberOrNull(objectValue.sellersCount),
    reviewsParsed: toNumberOrNull(objectValue.reviewsParsed),
    reviewsCount: toNumberOrNull(objectValue.reviewsCount),
    rawPagesCount: toNumberOrNull(objectValue.rawPagesCount),
    currentPageNumber: toNumberOrNull(objectValue.currentPageNumber),
    nextPageScheduled:
      typeof objectValue.nextPageScheduled === 'boolean'
        ? objectValue.nextPageScheduled
        : null,
  };
}

function readRuntimeLogs(value: unknown): CrawlJobRuntimeLog[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((entry) => {
      const objectEntry = asObject(entry);
      const at = toStringOrNull(objectEntry.at);
      const level = toStringOrNull(objectEntry.level);
      const message = toStringOrNull(objectEntry.message);

      if (!at || !message) {
        return null;
      }

      return {
        at,
        level:
          level === 'warn' || level === 'error' || level === 'info'
            ? level
            : 'info',
        message,
      } satisfies CrawlJobRuntimeLog;
    })
    .filter((entry): entry is CrawlJobRuntimeLog => entry !== null);
}

function asObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return { ...(value as Record<string, unknown>) };
  }

  return {};
}

function toStringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function toNumberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizeProgressPercent(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.max(0, Math.min(100, Math.round(value)));
}
