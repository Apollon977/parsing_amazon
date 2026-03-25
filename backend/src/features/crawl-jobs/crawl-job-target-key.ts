import { BadRequestException } from '@nestjs/common';
import { CrawlJobType } from '@prisma/client';

const AMAZON_ASIN_PATTERN =
  /\/(?:dp|gp\/product|product-reviews)\/([A-Z0-9]{10})(?:[/?]|$)/i;

export function resolveTargetKeyOrThrow(params: {
  type: CrawlJobType;
  sourceUrl: string;
  targetKey?: string;
}): string {
  const manualTargetKey = params.targetKey?.trim();

  if (manualTargetKey) {
    return manualTargetKey;
  }

  const derivedTargetKey = deriveTargetKeyFromUrl(
    params.type,
    params.sourceUrl,
  );

  if (derivedTargetKey) {
    return derivedTargetKey;
  }

  throw new BadRequestException(
    `targetKey is required for ${params.type} when it cannot be derived from sourceUrl.`,
  );
}

export function deriveTargetKeyFromUrl(
  type: CrawlJobType,
  sourceUrl: string,
): string | null {
  const trimmedSourceUrl = sourceUrl.trim();

  if (!trimmedSourceUrl) {
    return null;
  }

  let parsedUrl: URL;

  try {
    parsedUrl = new URL(trimmedSourceUrl);
  } catch {
    return null;
  }

  const pathAsin = parsedUrl.pathname.match(AMAZON_ASIN_PATTERN)?.[1];
  const queryAsin = parsedUrl.searchParams.get('asin');

  switch (type) {
    case CrawlJobType.PRODUCT_PAGE:
    case CrawlJobType.PRODUCT_REVIEWS_PAGE:
      return pathAsin?.toUpperCase() ?? null;
    case CrawlJobType.OFFER_LISTING_PAGE:
      return queryAsin?.toUpperCase() ?? pathAsin?.toUpperCase() ?? null;
    case CrawlJobType.SELLER_PAGE:
      return parsedUrl.searchParams.get('seller')?.toUpperCase() ?? null;
    case CrawlJobType.SEARCH_RESULTS_PAGE:
    case CrawlJobType.CATEGORY_PAGE:
      return `${parsedUrl.hostname}${parsedUrl.pathname}${parsedUrl.search}`.slice(
        0,
        255,
      );
    default:
      return null;
  }
}
