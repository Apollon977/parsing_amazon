import { AmazonPageParseError } from './parser-worker.errors';
import {
  buildRetryDelayMs,
  isRetryableParserWorkerError,
  resolveParserWorkerFailureCode,
} from './parser-worker.retry';

describe('parser-worker retry helpers', () => {
  it('marks anti-bot and auth errors as retryable', () => {
    expect(
      isRetryableParserWorkerError(
        new AmazonPageParseError('BLOCKED', 'Amazon blocked the request.'),
      ),
    ).toBe(true);
    expect(
      isRetryableParserWorkerError(
        new AmazonPageParseError('AUTH_REQUIRED', 'Sign-in page returned.'),
      ),
    ).toBe(true);
  });

  it('marks invalid pages as non-retryable', () => {
    expect(
      isRetryableParserWorkerError(
        new AmazonPageParseError('INVALID_PAGE', 'Unexpected markup.'),
      ),
    ).toBe(false);
    expect(
      resolveParserWorkerFailureCode(
        new AmazonPageParseError('NOT_FOUND', 'Page not found.'),
      ),
    ).toBe('NOT_FOUND');
  });

  it('detects network-like failures from generic errors', () => {
    expect(
      resolveParserWorkerFailureCode(new Error('CURL error 28: timeout')),
    ).toBe('NETWORK_ERROR');
    expect(
      isRetryableParserWorkerError(new Error('ECONNRESET while reading body')),
    ).toBe(true);
  });

  it('builds linear retry delays from the current attempt', () => {
    expect(buildRetryDelayMs(1, 5000)).toBe(5000);
    expect(buildRetryDelayMs(2, 5000)).toBe(10000);
    expect(buildRetryDelayMs(3, 5000)).toBe(15000);
  });
});
