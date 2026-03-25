export type CrawlJobType =
  | 'PRODUCT_PAGE'
  | 'PRODUCT_REVIEWS_PAGE'
  | 'OFFER_LISTING_PAGE'
  | 'SEARCH_RESULTS_PAGE'
  | 'CATEGORY_PAGE'
  | 'SELLER_PAGE';

export type CrawlTargetType =
  | 'PRODUCT'
  | 'REVIEWS'
  | 'OFFER_LISTING'
  | 'SEARCH_QUERY'
  | 'CATEGORY'
  | 'SELLER';

export type CrawlJobStatus =
  | 'PENDING'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'FAILED'
  | 'RETRYING'
  | 'CANCELLED';

export type CrawlJobStatusGroup = 'all' | 'active' | 'completed' | 'finished';

export type CrawlJobRuntimeLog = {
  at: string;
  level: 'info' | 'warn' | 'error';
  message: string;
};

export type CrawlJobResultSummary = {
  kind: string;
  title: string | null;
  subtitle: string | null;
  productsDiscovered: number | null;
  categoriesCount: number | null;
  offersCount: number | null;
  sellersCount: number | null;
  reviewsParsed: number | null;
  reviewsCount: number | null;
  rawPagesCount: number | null;
  currentPageNumber: number | null;
  nextPageScheduled: boolean | null;
};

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

export type CreateJobInput = {
  type: CrawlJobType;
  targetType: CrawlTargetType;
  sourceUrl: string;
  targetKey?: string;
  parserVersion?: string;
  priority?: number;
};

export type JobsLoadingState = {
  active: boolean;
  completed: boolean;
  finished: boolean;
  all: boolean;
  single: boolean;
};

export type CrawlJobParsedResultResponse = {
  job: CrawlJobResponse;
  hasData: boolean;
  product: {
    asin: string;
    title: string;
    brand: string | null;
    description: string | null;
    productUrl: string | null;
    mainImageUrl: string | null;
    averageRating: string | null;
    ratingsCount: number | null;
    reviewsCount: number | null;
    lastSeenAt: string | null;
    categories: Array<{
      categoryKey: string;
      name: string;
      path: string | null;
      browseNodeId: string | null;
      isPrimary: boolean;
    }>;
    reviewStats: {
      reviewsCount: number;
      averageRating: string | null;
      rating1Count: number;
      rating2Count: number;
      rating3Count: number;
      rating4Count: number;
      rating5Count: number;
      lastReviewAt: string | null;
    } | null;
  } | null;
  offers: Array<{
    id: string;
    sellerKey: string;
    sellerName: string;
    sellerUrl: string | null;
    isBuyBox: boolean;
    conditionType: string;
    fulfillmentChannel: string;
    priceAmount: string | null;
    shippingAmount: string | null;
    currencyCode: string | null;
    availabilityText: string | null;
    shipsFromText: string | null;
    soldByText: string | null;
    lastSeenAt: string;
  }>;
  reviews: Array<{
    id: string;
    externalId: string;
    rating: string | null;
    title: string | null;
    body: string | null;
    reviewedAt: string | null;
    verifiedPurchase: boolean;
    helpfulVotes: number;
    vineVoice: boolean;
    author: {
      authorKey: string;
      displayName: string;
      profileUrl: string | null;
    } | null;
  }>;
  rawPages: Array<{
    id: string;
    pageType: string;
    sourceUrl: string;
    canonicalUrl: string | null;
    storageKey: string;
    httpStatus: number | null;
    fetchedAt: string;
  }>;
  pipeline: {
    totalJobsCount: number;
    activeJobsCount: number;
    completedJobsCount: number;
    failedJobsCount: number;
    retryingJobsCount: number;
    pendingJobsCount: number;
    progressPercent: number;
    hasActiveJobs: boolean;
    productJobsCount: number;
    reviewJobsCount: number;
    offerJobsCount: number;
    categoryJobsCount: number;
    searchJobsCount: number;
  };
  pipelineJobs: Array<{
    publicId: string;
    type: CrawlJobType;
    status: CrawlJobStatus;
    targetKey: string;
    sourceUrl: string;
    progressPercent: number | null;
    statusMessage: string | null;
    title: string;
    updatedAt: string;
  }>;
  discoveredProducts: Array<{
    publicId: string;
    targetKey: string;
    sourceUrl: string;
    status: CrawlJobStatus;
    progressPercent: number | null;
    statusMessage: string | null;
    title: string;
    position: number | null;
    productUrl: string | null;
    mainImageUrl: string | null;
    brand: string | null;
    averageRating: string | null;
    categoriesCount: number;
    reviewsReportedTotalCount: number | null;
    reviewsAvailableCount: number | null;
    reviewsStoredCount: number;
    offersStoredCount: number;
    reviewJobsCount: number;
    reviewJobsCompletedCount: number;
    reviewJobsActiveCount: number;
    reviewJobsFailedCount: number;
    offerJobsCount: number;
    offerJobsCompletedCount: number;
    offerJobsActiveCount: number;
    offerJobsFailedCount: number;
    updatedAt: string;
  }>;
  summary: {
    rawPagesStoredCount: number;
    rawPagesShownCount: number;
    rawPagesCount?: number;
    offersStoredCount: number;
    offersShownCount: number;
    offersCount?: number;
    reviewsReportedTotalCount: number;
    reviewsAvailableCount: number;
    reviewsStoredCount: number;
    reviewsShownCount: number;
    reviewsCount?: number;
    categoriesCount: number;
  };
};
