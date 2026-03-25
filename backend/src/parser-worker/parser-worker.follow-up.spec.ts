import {
  buildListingPaginationFollowUpPayload,
  buildOfferListingFollowUpPayload,
  buildOfferListingSourceUrl,
  buildProductReviewsFollowUpPayload,
  buildProductReviewsSourceUrl,
  buildReviewsPaginationFollowUpPayload,
  shouldScheduleProductReviewsFollowUp,
} from './parser-worker.follow-up';

describe('parser-worker follow-up helpers', () => {
  it('builds a reviews URL from the same marketplace origin', () => {
    expect(
      buildProductReviewsSourceUrl({
        asin: 'B0BSVJT9J8',
        sourceUrl: 'https://www.amazon.co.uk/dp/B0BSVJT9J8',
      }),
    ).toBe('https://www.amazon.co.uk/product-reviews/B0BSVJT9J8');
  });

  it('builds an AOD offer listing URL from the same marketplace origin', () => {
    expect(
      buildOfferListingSourceUrl({
        asin: 'B0BSVJT9J8',
        sourceUrl: 'https://www.amazon.co.uk/dp/B0BSVJT9J8',
      }),
    ).toBe(
      'https://www.amazon.co.uk/gp/product/ajax/aodAjaxMain/ref=dp_aod_NEW_mbc?asin=B0BSVJT9J8&m=&qid=&smid=&sourcecustomerorglistid=&sourcecustomerorglistitemid=&sr=&pc=dp',
    );
  });

  it('falls back to amazon.com when the source URL is invalid', () => {
    expect(
      buildProductReviewsSourceUrl({
        asin: 'B0BSVJT9J8',
        sourceUrl: 'not-a-url',
      }),
    ).toBe('https://www.amazon.com/product-reviews/B0BSVJT9J8');
  });

  it('skips follow-up creation when the product has zero reviews', () => {
    expect(shouldScheduleProductReviewsFollowUp(0)).toBe(false);
    expect(shouldScheduleProductReviewsFollowUp(null)).toBe(true);
    expect(shouldScheduleProductReviewsFollowUp(undefined)).toBe(true);
    expect(shouldScheduleProductReviewsFollowUp(12)).toBe(true);
  });

  it('builds a traceable follow-up payload', () => {
    expect(
      buildProductReviewsFollowUpPayload({
        publicId: '123e4567-e89b-12d3-a456-426614174000',
        sourceUrl: 'https://www.amazon.com/dp/B0BSVJT9J8',
        targetKey: 'B0BSVJT9J8',
      }),
    ).toEqual({
      trigger: 'product-page-follow-up',
      parentJobPublicId: '123e4567-e89b-12d3-a456-426614174000',
      parentSourceUrl: 'https://www.amazon.com/dp/B0BSVJT9J8',
      parentTargetKey: 'B0BSVJT9J8',
    });
  });

  it('builds a traceable pagination payload', () => {
    expect(
      buildReviewsPaginationFollowUpPayload({
        publicId: '123e4567-e89b-12d3-a456-426614174000',
        sourceUrl:
          'https://www.amazon.com/product-reviews/B0BSVJT9J8?pageNumber=2',
        targetKey: 'B0BSVJT9J8',
        currentPageNumber: 2,
        nextPageNumber: 3,
        nextPageUrl:
          'https://www.amazon.com/product-reviews/B0BSVJT9J8?pageNumber=3',
      }),
    ).toEqual({
      trigger: 'reviews-pagination-follow-up',
      parentJobPublicId: '123e4567-e89b-12d3-a456-426614174000',
      parentSourceUrl:
        'https://www.amazon.com/product-reviews/B0BSVJT9J8?pageNumber=2',
      parentTargetKey: 'B0BSVJT9J8',
      currentPageNumber: 2,
      nextPageNumber: 3,
      nextPageUrl:
        'https://www.amazon.com/product-reviews/B0BSVJT9J8?pageNumber=3',
    });
  });

  it('builds a traceable offer listing payload', () => {
    expect(
      buildOfferListingFollowUpPayload({
        publicId: '123e4567-e89b-12d3-a456-426614174000',
        sourceUrl: 'https://www.amazon.com/dp/B0BSVJT9J8',
        targetKey: 'B0BSVJT9J8',
      }),
    ).toEqual({
      trigger: 'product-offer-listing-follow-up',
      parentJobPublicId: '123e4567-e89b-12d3-a456-426614174000',
      parentSourceUrl: 'https://www.amazon.com/dp/B0BSVJT9J8',
      parentTargetKey: 'B0BSVJT9J8',
    });
  });

  it('builds a traceable listing pagination payload', () => {
    expect(
      buildListingPaginationFollowUpPayload({
        publicId: '123e4567-e89b-12d3-a456-426614174000',
        sourceUrl: 'https://www.amazon.com/s?k=laptops&page=1',
        targetKey: 'www.amazon.com/s?k=laptops&page=1',
        currentPageNumber: 1,
        nextPageNumber: 2,
        nextPageUrl: 'https://www.amazon.com/s?k=laptops&page=2',
        trigger: 'category-pagination-follow-up',
      }),
    ).toEqual({
      trigger: 'category-pagination-follow-up',
      parentJobPublicId: '123e4567-e89b-12d3-a456-426614174000',
      parentSourceUrl: 'https://www.amazon.com/s?k=laptops&page=1',
      parentTargetKey: 'www.amazon.com/s?k=laptops&page=1',
      currentPageNumber: 1,
      nextPageNumber: 2,
      nextPageUrl: 'https://www.amazon.com/s?k=laptops&page=2',
    });
  });
});
