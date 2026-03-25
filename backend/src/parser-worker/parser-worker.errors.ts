export type AmazonPageParseErrorCode =
  | 'AUTH_REQUIRED'
  | 'BLOCKED'
  | 'INVALID_PAGE'
  | 'NOT_FOUND';

export class AmazonPageParseError extends Error {
  constructor(
    public readonly code: AmazonPageParseErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AmazonPageParseError';
  }
}

export class OrphanedCrawlJobMessageError extends Error {
  constructor(public readonly publicId: string) {
    super(
      `Crawl job ${publicId} was not found in the database. The RabbitMQ message is stale and will be acknowledged without retry.`,
    );
    this.name = 'OrphanedCrawlJobMessageError';
  }
}
