import { load, type Cheerio, type CheerioAPI } from 'cheerio';
import type { AnyNode } from 'domhandler';
import type {
  AmazonReviewAuthorExtraction,
  AmazonReviewExtraction,
  AmazonReviewsPageExtraction,
} from './amazon-extractor.types';
import {
  assertAmazonPageAvailable,
  cleanReviewTitle,
  extractAsin,
  extractReviewId,
  firstAttr,
  firstText,
  normalizeWhitespace,
  parseAmazonDate,
  parseAmazonDecimal,
  parseAmazonInteger,
  parseHelpfulVotes,
  resolveAmazonUrl,
  stableKey,
  textOrNull,
} from './amazon-html.utils';
import { AmazonPageParseError } from '../parser-worker.errors';

type ReviewsExtractorInput = {
  html: string;
  url: string;
  fallbackAsin?: string | null;
};

export function extractAmazonReviewsPage({
  html,
  url,
  fallbackAsin,
}: ReviewsExtractorInput): AmazonReviewsPageExtraction {
  const $ = load(html);

  assertAmazonPageAvailable(html, url, $);

  const asin = extractAsin(url) ?? textOrNull(fallbackAsin)?.toUpperCase();

  if (!asin) {
    throw new AmazonPageParseError(
      'INVALID_PAGE',
      'Amazon reviews page did not contain a valid ASIN.',
    );
  }

  const filterInfo = firstText($, [
    '[data-hook="cr-filter-info-review-rating-count"]',
    '#filter-info-section',
  ]);
  const currentPageNumber = extractCurrentPageNumber($, url);
  const reviews = $('[data-hook="review"]')
    .toArray()
    .map((element) => extractReview($, element))
    .filter((review): review is AmazonReviewExtraction => review !== null);
  const reviewsCount = parseReviewCount(filterInfo);
  const canonicalUrl =
    resolveAmazonUrl(firstAttr($, ['link[rel="canonical"]'], 'href') ?? undefined) ??
    null;
  const explicitNextPageUrl = extractNextPageUrl($, currentPageNumber);
  const nextPageUrl =
    explicitNextPageUrl ??
    buildFallbackNextReviewsPageUrl({
      url,
      canonicalUrl,
      currentPageNumber,
      reviewsCount,
      reviewsOnPage: reviews.length,
    });

  return {
    asin,
    canonicalUrl,
    productUrl:
      resolveAmazonUrl(
        firstAttr(
          $,
          ['a[data-hook="product-link"]', 'link[rel="canonical"]'],
          'href',
        ) ?? undefined,
      ) ?? null,
    averageRating: parseAmazonDecimal(
      firstText($, [
        '[data-hook="rating-out-of-text"]',
        '#cm_cr-product_info div[data-hook="average-star-rating"]',
      ]),
    ),
    reviewsCount,
    currentPageNumber,
    nextPageUrl,
    reviews,
  };
}

function extractReview(
  $: CheerioAPI,
  element: AnyNode,
): AmazonReviewExtraction | null {
  const reviewNode = $(element);
  const reviewId =
    textOrNull(reviewNode.attr('id')) ??
    extractReviewId(
      reviewNode.find('[data-hook="review-title"]').first().attr('href'),
    ) ??
    extractReviewId(
      reviewNode.find('a[href*="reviewId="]').first().attr('href'),
    );
  const rating = parseAmazonDecimal(
    firstText(
      $,
      [
        '[data-hook="review-star-rating"]',
        '[data-hook="cmps-review-star-rating"]',
      ],
      reviewNode,
    ),
  );

  if (!reviewId || !rating) {
    return null;
  }

  return {
    externalId: reviewId,
    author: extractReviewAuthor(reviewNode, reviewId),
    rating,
    title: cleanReviewTitle(
      firstText($, ['[data-hook="review-title"]'], reviewNode),
    ),
    body: textOrNull(
      normalizeWhitespace(
        reviewNode.find('[data-hook="review-body"]').first().text(),
      ),
    ),
    reviewedAt: parseAmazonDate(
      firstText($, ['[data-hook="review-date"]'], reviewNode),
    ),
    verifiedPurchase: Boolean(
      firstText(
        $,
        ['[data-hook="avp-badge"]', '[data-hook="format-strip"]'],
        reviewNode,
      )?.match(/verified purchase/i),
    ),
    vineVoice: Boolean(
      firstText(
        $,
        ['[data-hook="vine-badge"]', '[data-hook="format-strip"]'],
        reviewNode,
      )?.match(/vine/i),
    ),
    helpfulVotes: parseHelpfulVotes(
      firstText($, ['[data-hook="helpful-vote-statement"]'], reviewNode),
    ),
  };
}

function extractReviewAuthor(
  reviewNode: Cheerio<AnyNode>,
  reviewId: string,
): AmazonReviewAuthorExtraction | null {
  const profileLink = reviewNode.find('a.a-profile').first();
  const profileUrl = resolveAmazonUrl(profileLink.attr('href'));
  const displayName =
    textOrNull(profileLink.find('.a-profile-name').first().text()) ??
    textOrNull(profileLink.text());

  if (!displayName) {
    return null;
  }

  return {
    authorKey:
      extractProfileKey(profileUrl) ??
      stableKey('review-author', `${displayName}:${reviewId}`),
    displayName,
    profileUrl,
  };
}

function extractProfileKey(profileUrl: string | null): string | null {
  if (!profileUrl) {
    return null;
  }

  const matched = profileUrl.match(/\/gp\/profile\/([^/?]+)/i);
  return matched?.[1] ?? null;
}

function parseReviewCount(value: string | null): number | null {
  if (!value) {
    return null;
  }

  const reviewCountText = value.match(
    /(\d[\d,]*)\s+(?:global\s+)?reviews?/i,
  )?.[1];

  if (reviewCountText) {
    return parseAmazonInteger(reviewCountText);
  }

  return parseAmazonInteger(value);
}

function extractCurrentPageNumber($: CheerioAPI, url: string): number {
  const fromUrl = extractPageNumberFromUrl(url);

  if (fromUrl) {
    return fromUrl;
  }

  const selectedPageText = firstText($, [
    'ul.a-pagination li.a-selected',
    'ul.a-pagination li.a-active',
    '#cm_cr-pagination_bar li.a-selected',
  ]);

  return parseAmazonInteger(selectedPageText) ?? 1;
}

function extractNextPageUrl(
  $: CheerioAPI,
  currentPageNumber: number,
): string | null {
  const directNextPageUrl = resolveAmazonUrl(
    firstAttr(
      $,
      [
        'ul.a-pagination li.a-last a',
        '#cm_cr-pagination_bar li.a-last a',
        'a[data-hook="pagination-button-next"]',
      ],
      'href',
    ) ?? undefined,
  );

  if (directNextPageUrl) {
    return directNextPageUrl;
  }

  let bestPageNumber = Number.POSITIVE_INFINITY;
  let nextPageUrl: string | null = null;

  $('a[href*="/product-reviews/"][href*="pageNumber="]').each((_, element) => {
    const href = $(element).attr('href');
    const resolved = resolveAmazonUrl(href);
    const pageNumber = extractPageNumberFromUrl(resolved);

    if (!resolved || !pageNumber || pageNumber <= currentPageNumber) {
      return;
    }

    if (pageNumber < bestPageNumber) {
      bestPageNumber = pageNumber;
      nextPageUrl = resolved;
    }
  });

  return nextPageUrl;
}

function buildSequentialNextPageUrl(
  url: string,
  currentPageNumber: number,
): string | null {
  try {
    const nextUrl = new URL(url);
    nextUrl.searchParams.set('pageNumber', String(currentPageNumber + 1));
    return nextUrl.toString();
  } catch {
    return null;
  }
}

function buildFallbackNextReviewsPageUrl(params: {
  url: string;
  canonicalUrl: string | null;
  currentPageNumber: number;
  reviewsCount: number | null;
  reviewsOnPage: number;
}): string | null {
  if (
    typeof params.reviewsCount !== 'number' ||
    params.reviewsOnPage <= 0 ||
    params.currentPageNumber * params.reviewsOnPage >= params.reviewsCount
  ) {
    return null;
  }

  return (
    buildSequentialNextPageUrl(params.url, params.currentPageNumber) ??
    (params.canonicalUrl
      ? buildSequentialNextPageUrl(params.canonicalUrl, params.currentPageNumber)
      : null)
  );
}

function extractPageNumberFromUrl(
  url: string | null | undefined,
): number | null {
  const value = textOrNull(url);

  if (!value) {
    return null;
  }

  try {
    const parsedUrl = new URL(value);
    return parseAmazonInteger(parsedUrl.searchParams.get('pageNumber'));
  } catch {
    return parseAmazonInteger(value.match(/[?&]pageNumber=(\d+)/i)?.[1]);
  }
}
