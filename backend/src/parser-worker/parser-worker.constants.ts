import { CrawlJobType, RawPageType } from '@prisma/client';

export const DEFAULT_RAW_PAGE_STORAGE_DIR = 'storage/raw-pages';
export const DEFAULT_RABBITMQ_PREFETCH_COUNT = 2;

export const RAW_PAGE_TYPE_BY_JOB_TYPE: Record<CrawlJobType, RawPageType> = {
  PRODUCT_PAGE: RawPageType.PRODUCT_PAGE,
  PRODUCT_REVIEWS_PAGE: RawPageType.PRODUCT_REVIEWS_PAGE,
  OFFER_LISTING_PAGE: RawPageType.OFFER_LISTING_PAGE,
  SEARCH_RESULTS_PAGE: RawPageType.SEARCH_RESULTS_PAGE,
  CATEGORY_PAGE: RawPageType.CATEGORY_PAGE,
  SELLER_PAGE: RawPageType.SELLER_PAGE,
};
