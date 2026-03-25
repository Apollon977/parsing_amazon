const ALLOWED_NODE_ENVS = ['development', 'test', 'production'] as const;

export type NodeEnvironment = (typeof ALLOWED_NODE_ENVS)[number];

type EnvironmentConfig = {
  PORT: number;
  DATABASE_URL: string;
  NODE_ENV: NodeEnvironment;
  RABBITMQ_URL: string;
  RABBITMQ_QUEUE: string;
  RABBITMQ_RETRY_QUEUE: string;
  RABBITMQ_DLQ: string;
  RABBITMQ_PREFETCH_COUNT: number;
  CRAWL_JOB_MAX_RETRIES: number;
  CRAWL_JOB_RETRY_DELAY_MS: number;
  DEFAULT_MARKETPLACE_CODE: string;
  RAW_PAGE_STORAGE_DIR: string;
  AMAZON_COOKIE_SNAPSHOT_PATH?: string;
};

function readOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() : undefined;
}

function isNodeEnvironment(value: string): value is NodeEnvironment {
  return (ALLOWED_NODE_ENVS as readonly string[]).includes(value);
}

export function validateEnvironment(
  config: Record<string, unknown>,
): EnvironmentConfig {
  const port = Number(config.PORT ?? 3001);
  const databaseUrl = readOptionalString(config.DATABASE_URL);
  const nodeEnv = readOptionalString(config.NODE_ENV) ?? 'development';
  const rabbitMqUrl =
    readOptionalString(config.RABBITMQ_URL) ?? 'amqp://localhost:5672';
  const rabbitMqQueue =
    readOptionalString(config.RABBITMQ_QUEUE) ?? 'amazon.parser.jobs';
  const rabbitMqRetryQueue =
    readOptionalString(config.RABBITMQ_RETRY_QUEUE) ?? `${rabbitMqQueue}.retry`;
  const rabbitMqDlq =
    readOptionalString(config.RABBITMQ_DLQ) ?? `${rabbitMqQueue}.dead`;
  const rabbitMqPrefetchCount = Number(config.RABBITMQ_PREFETCH_COUNT ?? 2);
  const crawlJobMaxRetries = Number(config.CRAWL_JOB_MAX_RETRIES ?? 2);
  const crawlJobRetryDelayMs = Number(config.CRAWL_JOB_RETRY_DELAY_MS ?? 5000);
  const defaultMarketplaceCode =
    readOptionalString(config.DEFAULT_MARKETPLACE_CODE) ?? 'US';
  const rawPageStorageDir =
    readOptionalString(config.RAW_PAGE_STORAGE_DIR) ?? 'storage/raw-pages';
  const amazonCookieSnapshotPath = readOptionalString(
    config.AMAZON_COOKIE_SNAPSHOT_PATH,
  );

  if (Number.isNaN(port) || port <= 0) {
    throw new Error('Environment variable PORT must be a positive number.');
  }

  if (!databaseUrl) {
    throw new Error('Environment variable DATABASE_URL is required.');
  }

  if (!isNodeEnvironment(nodeEnv)) {
    throw new Error(
      `Environment variable NODE_ENV must be one of: ${ALLOWED_NODE_ENVS.join(', ')}.`,
    );
  }

  if (!rabbitMqUrl) {
    throw new Error('Environment variable RABBITMQ_URL must not be empty.');
  }

  if (!rabbitMqQueue) {
    throw new Error('Environment variable RABBITMQ_QUEUE must not be empty.');
  }

  if (!rabbitMqRetryQueue) {
    throw new Error(
      'Environment variable RABBITMQ_RETRY_QUEUE must not be empty.',
    );
  }

  if (!rabbitMqDlq) {
    throw new Error('Environment variable RABBITMQ_DLQ must not be empty.');
  }

  if (Number.isNaN(rabbitMqPrefetchCount) || rabbitMqPrefetchCount <= 0) {
    throw new Error(
      'Environment variable RABBITMQ_PREFETCH_COUNT must be a positive number.',
    );
  }

  if (Number.isNaN(crawlJobMaxRetries) || crawlJobMaxRetries < 0) {
    throw new Error(
      'Environment variable CRAWL_JOB_MAX_RETRIES must be zero or a positive number.',
    );
  }

  if (Number.isNaN(crawlJobRetryDelayMs) || crawlJobRetryDelayMs <= 0) {
    throw new Error(
      'Environment variable CRAWL_JOB_RETRY_DELAY_MS must be a positive number.',
    );
  }

  if (!defaultMarketplaceCode) {
    throw new Error(
      'Environment variable DEFAULT_MARKETPLACE_CODE must not be empty.',
    );
  }

  if (!rawPageStorageDir) {
    throw new Error(
      'Environment variable RAW_PAGE_STORAGE_DIR must not be empty.',
    );
  }

  return {
    PORT: port,
    DATABASE_URL: databaseUrl,
    NODE_ENV: nodeEnv,
    RABBITMQ_URL: rabbitMqUrl,
    RABBITMQ_QUEUE: rabbitMqQueue,
    RABBITMQ_RETRY_QUEUE: rabbitMqRetryQueue,
    RABBITMQ_DLQ: rabbitMqDlq,
    RABBITMQ_PREFETCH_COUNT: rabbitMqPrefetchCount,
    CRAWL_JOB_MAX_RETRIES: crawlJobMaxRetries,
    CRAWL_JOB_RETRY_DELAY_MS: crawlJobRetryDelayMs,
    DEFAULT_MARKETPLACE_CODE: defaultMarketplaceCode,
    RAW_PAGE_STORAGE_DIR: rawPageStorageDir,
    AMAZON_COOKIE_SNAPSHOT_PATH: amazonCookieSnapshotPath,
  };
}
