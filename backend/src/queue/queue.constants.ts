import { CrawlJobType } from '@prisma/client';

type ParserQueueOptions = {
  durable: boolean;
  arguments?: Record<string, string>;
};

export const DEFAULT_PARSER_QUEUE = 'amazon.parser.jobs';
export const DEFAULT_PARSER_RETRY_QUEUE_SUFFIX = '.retry';
export const DEFAULT_PARSER_DEAD_LETTER_QUEUE_SUFFIX = '.dead';

export const CRAWL_JOB_PATTERN_BY_TYPE: Record<CrawlJobType, string> = {
  PRODUCT_PAGE: 'amazon.crawl.product-page',
  PRODUCT_REVIEWS_PAGE: 'amazon.crawl.product-reviews-page',
  OFFER_LISTING_PAGE: 'amazon.crawl.offer-listing-page',
  SEARCH_RESULTS_PAGE: 'amazon.crawl.search-results-page',
  CATEGORY_PAGE: 'amazon.crawl.category-page',
  SELLER_PAGE: 'amazon.crawl.seller-page',
};

export function getParserRetryQueueName(queueName: string): string {
  return `${queueName}${DEFAULT_PARSER_RETRY_QUEUE_SUFFIX}`;
}

export function getParserDeadLetterQueueName(queueName: string): string {
  return `${queueName}${DEFAULT_PARSER_DEAD_LETTER_QUEUE_SUFFIX}`;
}

export function buildParserMainQueueOptions(): ParserQueueOptions {
  return {
    durable: true,
  };
}

export function buildParserRetryQueueOptions(
  queueName: string,
): ParserQueueOptions {
  return {
    durable: true,
    arguments: {
      'x-dead-letter-exchange': '',
      'x-dead-letter-routing-key': queueName,
    },
  };
}
