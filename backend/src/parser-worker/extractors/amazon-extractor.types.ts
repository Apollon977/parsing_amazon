import { FulfillmentChannel, OfferCondition } from '@prisma/client';

export type AmazonCategoryExtraction = {
  categoryKey: string;
  browseNodeId: string | null;
  name: string;
  slug: string | null;
  path: string | null;
  depth: number | null;
  url: string | null;
  isPrimary: boolean;
};

export type AmazonListingProductExtraction = {
  asin: string;
  productUrl: string;
  title: string | null;
  position: number;
};

export type AmazonListingPageExtraction = {
  kind: 'category' | 'search';
  title: string;
  canonicalUrl: string;
  currentPageNumber: number;
  nextPageUrl: string | null;
  categoryKey: string;
  browseNodeId: string | null;
  products: AmazonListingProductExtraction[];
};

export type AmazonOfferExtraction = {
  sellerKey: string;
  sellerName: string;
  sellerUrl: string | null;
  listingUrl: string | null;
  conditionType: OfferCondition;
  fulfillmentChannel: FulfillmentChannel;
  currencyCode: string | null;
  priceAmount: string | null;
  shippingAmount: string | null;
  availabilityText: string | null;
  shipsFromText: string | null;
  soldByText: string | null;
  sellerRatingPercent: string | null;
  sellerRatingsCount: number | null;
  isBuyBox: boolean;
};

export type AmazonProductPageExtraction = {
  asin: string;
  title: string;
  brand: string | null;
  description: string | null;
  productUrl: string;
  mainImageUrl: string | null;
  averageRating: string | null;
  ratingsCount: number | null;
  reviewsCount: number | null;
  categories: AmazonCategoryExtraction[];
  buyBoxOffer: AmazonOfferExtraction | null;
};

export type AmazonReviewAuthorExtraction = {
  authorKey: string;
  displayName: string;
  profileUrl: string | null;
};

export type AmazonReviewExtraction = {
  externalId: string;
  author: AmazonReviewAuthorExtraction | null;
  rating: string;
  title: string | null;
  body: string | null;
  reviewedAt: Date | null;
  verifiedPurchase: boolean;
  vineVoice: boolean;
  helpfulVotes: number;
};

export type AmazonReviewsPageExtraction = {
  asin: string;
  canonicalUrl: string | null;
  productUrl: string | null;
  averageRating: string | null;
  reviewsCount: number | null;
  currentPageNumber: number;
  nextPageUrl: string | null;
  reviews: AmazonReviewExtraction[];
};

export type AmazonOfferListingPageExtraction = {
  asin: string;
  productUrl: string | null;
  offers: AmazonOfferExtraction[];
};
