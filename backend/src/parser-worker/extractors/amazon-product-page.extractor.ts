import { FulfillmentChannel, OfferCondition } from '@prisma/client';
import { load, type CheerioAPI } from 'cheerio';
import type {
  AmazonCategoryExtraction,
  AmazonOfferExtraction,
  AmazonProductPageExtraction,
} from './amazon-extractor.types';
import {
  assertAmazonPageAvailable,
  extractAsin,
  extractSellerKey,
  firstAttr,
  firstText,
  inferCurrencyCode,
  normalizeWhitespace,
  parseAmazonDecimal,
  parseAmazonInteger,
  resolveAmazonUrl,
  slugify,
  textOrNull,
} from './amazon-html.utils';
import { AmazonPageParseError } from '../parser-worker.errors';

type ProductExtractorInput = {
  html: string;
  url: string;
  fallbackAsin?: string | null;
};

export function extractAmazonProductPage({
  html,
  url,
  fallbackAsin,
}: ProductExtractorInput): AmazonProductPageExtraction {
  const $ = load(html);

  assertAmazonPageAvailable(html, url, $);

  const asin =
    extractAsin(url) ??
    textOrNull(fallbackAsin)?.toUpperCase() ??
    extractAsin(
      firstAttr($, ['link[rel="canonical"]', '#title a'], 'href') ?? undefined,
    );
  const title = firstText($, [
    '#productTitle',
    '#title span',
    'span#productTitle',
  ]);

  if (!asin || !title) {
    throw new AmazonPageParseError(
      'INVALID_PAGE',
      'Amazon product page did not contain a valid ASIN and title.',
    );
  }

  const reviewsCount = parseAmazonInteger(
    firstText($, [
      '#acrCustomerReviewText',
      'a[data-hook="see-all-reviews-link-foot"]',
      '#reviews-medley-footer a',
    ]),
  );
  const ratingsCount =
    parseAmazonInteger(
      firstText($, [
        '#acrCustomerReviewText',
        '#acrCustomerReviewLink',
        '[data-hook="total-review-count"]',
      ]),
    ) ?? reviewsCount;
  const productUrl =
    resolveAmazonUrl(
      firstAttr($, ['link[rel="canonical"]', '#title a'], 'href') ?? undefined,
    ) ?? url;

  return {
    asin,
    title,
    brand: extractBrand($),
    description: extractDescription($),
    productUrl,
    mainImageUrl:
      resolveAmazonUrl(
        firstAttr(
          $,
          ['#landingImage', '#imgBlkFront', '#imgTagWrapperId img'],
          'src',
        ) ?? undefined,
      ) ?? null,
    averageRating: parseAmazonDecimal(
      firstAttr($, ['#acrPopover'], 'title') ??
        firstText($, [
          '#acrPopover span.a-size-base',
          'span[data-hook="rating-out-of-text"]',
        ]),
    ),
    ratingsCount,
    reviewsCount,
    categories: extractCategories($),
    buyBoxOffer: extractBuyBoxOffer($, asin),
  };
}

function extractBrand($: CheerioAPI): string | null {
  const brand = firstText($, [
    '#bylineInfo',
    '#brand',
    '#brandSnapshot_feature_div',
  ]);

  if (!brand) {
    return null;
  }

  return textOrNull(
    brand
      .replace(/^Brand:\s*/i, '')
      .replace(/^Visit the\s+/i, '')
      .replace(/\s+Store$/i, ''),
  );
}

function extractDescription($: CheerioAPI): string | null {
  const bulletTexts = $(
    '#feature-bullets li .a-list-item, #feature-bullets .a-list-item',
  )
    .toArray()
    .map((element) => normalizeWhitespace($(element).text()))
    .filter((text) => Boolean(text) && text !== 'See more product details');

  if (bulletTexts.length === 0) {
    return null;
  }

  return bulletTexts.join('\n');
}

function extractCategories($: CheerioAPI): AmazonCategoryExtraction[] {
  const breadcrumbLinks = $(
    '#wayfinding-breadcrumbs_feature_div li a',
  ).toArray();
  const categories: AmazonCategoryExtraction[] = [];

  breadcrumbLinks.forEach((element, index) => {
    const name = normalizeWhitespace($(element).text());

    if (!name) {
      return;
    }

    const href = resolveAmazonUrl($(element).attr('href'));
    const browseNodeId = href ? new URL(href).searchParams.get('node') : null;
    const path = breadcrumbLinks
      .slice(0, index + 1)
      .map((entry) => normalizeWhitespace($(entry).text()))
      .filter(Boolean)
      .join(' > ');

    categories.push({
      categoryKey:
        browseNodeId ?? href ?? slugify(name) ?? `category-${index + 1}`,
      browseNodeId,
      name,
      slug: slugify(name),
      path: textOrNull(path),
      depth: index + 1,
      url: href,
      isPrimary: index === breadcrumbLinks.length - 1,
    });
  });

  return categories;
}

function extractBuyBoxOffer(
  $: CheerioAPI,
  asin: string,
): AmazonOfferExtraction | null {
  const sellerName =
    firstText($, [
      '#sellerProfileTriggerId',
      '#tabular-buybox a[href*="seller="]',
      '#merchant-info a[href*="seller="]',
    ]) ??
    extractTabularValue($, /^sold by$/i) ??
    extractMerchantInfoSellerName($);
  const sellerUrl = resolveAmazonUrl(
    firstAttr(
      $,
      [
        '#sellerProfileTriggerId',
        '#tabular-buybox a[href*="seller="]',
        '#merchant-info a[href*="seller="]',
      ],
      'href',
    ) ?? undefined,
  );
  const sellerKey =
    extractSellerKey(sellerUrl) ?? (sellerName ? slugify(sellerName) : null);

  if (!sellerName || !sellerKey) {
    return null;
  }

  const shipsFromText = extractTabularValue($, /^ships from$/i);
  const soldByText = extractTabularValue($, /^sold by$/i) ?? sellerName;
  const priceText = firstText($, [
    '#corePrice_feature_div .a-price .a-offscreen',
    '#corePriceDisplay_desktop_feature_div .a-price .a-offscreen',
    '.apexPriceToPay .a-offscreen',
    '#buybox .a-price .a-offscreen',
  ]);
  const availabilityText = firstText($, [
    '#availability span',
    '#availabilityInsideBuyBox_feature_div span',
    '#outOfStock .a-color-price',
  ]);

  return {
    sellerKey,
    sellerName,
    sellerUrl,
    listingUrl:
      resolveAmazonUrl(
        firstAttr($, ['a[href*="/gp/offer-listing/"]'], 'href') ?? undefined,
      ) ?? `https://www.amazon.com/gp/offer-listing/${asin}`,
    conditionType: inferConditionType($),
    fulfillmentChannel: inferFulfillmentChannel({
      shipsFromText,
      soldByText,
      sellerUrl,
    }),
    currencyCode: inferCurrencyCode(priceText),
    priceAmount: parseAmazonDecimal(priceText),
    shippingAmount: null,
    availabilityText,
    shipsFromText,
    soldByText,
    sellerRatingPercent: null,
    sellerRatingsCount: null,
    isBuyBox: true,
  };
}

function extractTabularValue(
  $: CheerioAPI,
  labelPattern: RegExp,
): string | null {
  const rows = $(
    '#tabular-buybox tr, #shipsFromSoldBy_feature_div tr',
  ).toArray();

  for (const row of rows) {
    const cells = $(row).find('td');

    if (cells.length < 2) {
      continue;
    }

    const label = normalizeWhitespace($(cells[0]).text());

    if (!labelPattern.test(label)) {
      continue;
    }

    const value = normalizeWhitespace($(cells[1]).text());

    if (value) {
      return value;
    }
  }

  return null;
}

function extractMerchantInfoSellerName($: CheerioAPI): string | null {
  const merchantInfo = firstText($, ['#merchant-info']);

  if (!merchantInfo) {
    return null;
  }

  const soldByMatch = merchantInfo.match(/sold by\s+(.+?)(?:\.|$)/i);
  return textOrNull(soldByMatch?.[1]);
}

function inferFulfillmentChannel(input: {
  shipsFromText: string | null;
  soldByText: string | null;
  sellerUrl: string | null;
}): FulfillmentChannel {
  const text =
    `${input.shipsFromText ?? ''} ${input.soldByText ?? ''}`.toLowerCase();
  const sellerUrl = (input.sellerUrl ?? '').toLowerCase();

  if (
    text.includes('amazon') ||
    sellerUrl.includes('isamazonfulfilled=1') ||
    text.includes('fulfilled by amazon')
  ) {
    return FulfillmentChannel.AMAZON;
  }

  if (text.trim().length > 0) {
    return FulfillmentChannel.MERCHANT;
  }

  return FulfillmentChannel.UNKNOWN;
}

function inferConditionType($: CheerioAPI): OfferCondition {
  const offerText = firstText($, ['#buybox', '#corePrice_feature_div', 'body']);

  if (!offerText) {
    return OfferCondition.UNKNOWN;
  }

  if (/\bnew\b/i.test(offerText)) {
    return OfferCondition.NEW;
  }

  if (/\bused\b/i.test(offerText)) {
    return OfferCondition.USED;
  }

  if (/\brenewed\b/i.test(offerText)) {
    return OfferCondition.RENEWED;
  }

  if (/\bcollectible\b/i.test(offerText)) {
    return OfferCondition.COLLECTIBLE;
  }

  if (/\bopen box\b/i.test(offerText)) {
    return OfferCondition.OPEN_BOX;
  }

  return OfferCondition.UNKNOWN;
}
