import { CrawlJobStatus } from '@prisma/client';

export const ACTIVE_CRAWL_JOB_STATUSES = [
  CrawlJobStatus.PENDING,
  CrawlJobStatus.IN_PROGRESS,
  CrawlJobStatus.RETRYING,
] as const;

type ProductReviewsFollowUpUrlArgs = {
  asin: string;
  sourceUrl: string;
  productUrl?: string | null;
};

type OfferListingFollowUpUrlArgs = {
  asin: string;
  sourceUrl: string;
  listingUrl?: string | null;
};

type ParentJobSummary = {
  publicId: string;
  sourceUrl: string;
  targetKey: string;
  rootJobPublicId: string;
  rootJobType: string;
};

type ReviewsPaginationPayloadArgs = ParentJobSummary & {
  currentPageNumber: number;
  nextPageNumber: number | null;
  nextPageUrl: string;
};

type ListingPaginationPayloadArgs = ParentJobSummary & {
  currentPageNumber: number;
  nextPageNumber: number | null;
  nextPageUrl: string;
  trigger: string;
};

export function shouldScheduleProductReviewsFollowUp(
  reviewsCount: number | null | undefined,
): boolean {
  return reviewsCount !== 0;
}

export function buildProductReviewsSourceUrl({
  asin,
  sourceUrl,
  productUrl,
}: ProductReviewsFollowUpUrlArgs): string {
  const fallbackUrl = `https://www.amazon.com/product-reviews/${asin}`;

  try {
    const baseOrigin = new URL(productUrl ?? sourceUrl).origin;
    return new URL(`/product-reviews/${asin}`, baseOrigin).toString();
  } catch {
    return fallbackUrl;
  }
}

export function buildProductReviewsFollowUpPayload(
  parentJob: ParentJobSummary,
) {
  return {
    trigger: 'product-page-follow-up',
    parentJobPublicId: parentJob.publicId,
    parentSourceUrl: parentJob.sourceUrl,
    parentTargetKey: parentJob.targetKey,
    rootJobPublicId: parentJob.rootJobPublicId,
    rootJobType: parentJob.rootJobType,
  };
}

export function buildOfferListingSourceUrl({
  asin,
  sourceUrl,
  listingUrl,
}: OfferListingFollowUpUrlArgs): string {
  const fallbackUrl =
    `https://www.amazon.com/gp/product/ajax/aodAjaxMain/ref=dp_aod_NEW_mbc?asin=${asin}` +
    '&m=&qid=&smid=&sourcecustomerorglistid=&sourcecustomerorglistitemid=&sr=&pc=dp';

  try {
    const baseOrigin = new URL(listingUrl ?? sourceUrl).origin;
    return (
      `${baseOrigin}/gp/product/ajax/aodAjaxMain/ref=dp_aod_NEW_mbc?asin=${asin}` +
      '&m=&qid=&smid=&sourcecustomerorglistid=&sourcecustomerorglistitemid=&sr=&pc=dp'
    );
  } catch {
    return fallbackUrl;
  }
}

export function buildOfferListingFollowUpPayload(parentJob: ParentJobSummary) {
  return {
    trigger: 'product-offer-listing-follow-up',
    parentJobPublicId: parentJob.publicId,
    parentSourceUrl: parentJob.sourceUrl,
    parentTargetKey: parentJob.targetKey,
    rootJobPublicId: parentJob.rootJobPublicId,
    rootJobType: parentJob.rootJobType,
  };
}

export function buildReviewsPaginationFollowUpPayload({
  publicId,
  sourceUrl,
  targetKey,
  rootJobPublicId,
  rootJobType,
  currentPageNumber,
  nextPageNumber,
  nextPageUrl,
}: ReviewsPaginationPayloadArgs) {
  return {
    trigger: 'reviews-pagination-follow-up',
    parentJobPublicId: publicId,
    parentSourceUrl: sourceUrl,
    parentTargetKey: targetKey,
    rootJobPublicId,
    rootJobType,
    currentPageNumber,
    nextPageNumber,
    nextPageUrl,
  };
}

export function buildListingPaginationFollowUpPayload({
  publicId,
  sourceUrl,
  targetKey,
  rootJobPublicId,
  rootJobType,
  currentPageNumber,
  nextPageNumber,
  nextPageUrl,
  trigger,
}: ListingPaginationPayloadArgs) {
  return {
    trigger,
    parentJobPublicId: publicId,
    parentSourceUrl: sourceUrl,
    parentTargetKey: targetKey,
    rootJobPublicId,
    rootJobType,
    currentPageNumber,
    nextPageNumber,
    nextPageUrl,
  };
}
