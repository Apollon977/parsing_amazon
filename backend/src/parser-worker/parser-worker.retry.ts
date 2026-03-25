import { AmazonPageParseError } from './parser-worker.errors';

export const DEFAULT_CRAWL_JOB_MAX_RETRIES = 2;
export const DEFAULT_CRAWL_JOB_RETRY_DELAY_MS = 5000;

export type ParserWorkerFailureCode =
  | 'AUTH_REQUIRED'
  | 'BLOCKED'
  | 'INVALID_PAGE'
  | 'NOT_FOUND'
  | 'NETWORK_ERROR'
  | 'UNKNOWN_ERROR';

const NETWORK_ERROR_PATTERN =
  /(curl error|timeout|timed out|network|socket|ssl|tls|econn|enotfound|eai_again|connection reset|temporar)/i;

export function resolveParserWorkerFailureCode(
  error: unknown,
): ParserWorkerFailureCode {
  if (error instanceof AmazonPageParseError) {
    return error.code;
  }

  if (error instanceof Error && NETWORK_ERROR_PATTERN.test(error.message)) {
    return 'NETWORK_ERROR';
  }

  return 'UNKNOWN_ERROR';
}

export function isRetryableParserWorkerError(error: unknown): boolean {
  const failureCode = resolveParserWorkerFailureCode(error);

  return (
    failureCode === 'AUTH_REQUIRED' ||
    failureCode === 'BLOCKED' ||
    failureCode === 'NETWORK_ERROR'
  );
}

export function buildRetryDelayMs(
  currentAttempt: number,
  baseDelayMs: number,
): number {
  return Math.max(1, currentAttempt) * Math.max(1, baseDelayMs);
}
