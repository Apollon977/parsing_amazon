import { FulfillmentChannel, OfferCondition } from '@prisma/client';
import { load, type Cheerio, type CheerioAPI } from 'cheerio';
import type { AnyNode } from 'domhandler';
import type {
  AmazonOfferExtraction,
  AmazonOfferListingPageExtraction,
} from './amazon-extractor.types';
import {
  assertAmazonPageAvailable,
  extractSellerKey,
  inferCurrencyCode,
  normalizeWhitespace,
  parseAmazonDecimal,
  parseAmazonInteger,
  resolveAmazonUrl,
  slugify,
  textOrNull,
} from './amazon-html.utils';
import { AmazonPageParseError } from '../parser-worker.errors';

type OfferListingExtractorInput = {
  html: string;
  url: string;
  fallbackAsin?: string | null;
};

export function extractAmazonOfferListingPage({
  html,
  url,
  fallbackAsin,
}: OfferListingExtractorInput): AmazonOfferListingPageExtraction {
  const $ = load(html);

  assertAmazonPageAvailable(html, url, $);

  const asin = extractOfferListingAsin(url, fallbackAsin);

  if (!asin) {
    throw new AmazonPageParseError(
      'INVALID_PAGE',
      'Amazon offer listing page did not contain a valid ASIN.',
    );
  }

  const origin = extractOrigin(url) ?? 'https://www.amazon.com';
  const offers = $('.aod-information-block')
    .toArray()
    .map((element) => extractOfferBlock($, $(element), asin, url))
    .filter((offer): offer is AmazonOfferExtraction => offer !== null);

  return {
    asin,
    productUrl: `${origin}/dp/${asin}`,
    offers,
  };
}

function extractOfferBlock(
  $: CheerioAPI,
  block: Cheerio<AnyNode>,
  asin: string,
  sourceUrl: string,
): AmazonOfferExtraction | null {
  const sellerLink = block.find('#aod-offer-soldBy a').first();
  const sellerUrl = resolveAmazonUrl(sellerLink.attr('href'));
  const sellerName =
    textOrNull(sellerLink.text()) ??
    extractLabeledValueText(block, '#aod-offer-soldBy');
  const sellerKey =
    extractSellerKey(sellerUrl) ?? (sellerName ? slugify(sellerName) : null);

  if (!sellerName || !sellerKey) {
    return null;
  }

  const headingText = textOrNull(
    block.find('#aod-offer-heading').first().text(),
  );
  const shipsFromText = extractLabeledValueText(block, '#aod-offer-shipsFrom');
  const soldByText = extractLabeledValueText(block, '#aod-offer-soldBy');
  const sellerRatingText = textOrNull(
    block.find('#aod-offer-seller-rating').first().text(),
  );
  const priceText =
    textOrNull(
      block.find('.apex-pricetopay-accessibility-label').first().text(),
    ) ??
    textOrNull(
      block.find('#aod-offer-price .a-price .a-offscreen').first().text(),
    ) ??
    textOrNull(block.find('#aod-offer-price').first().text());
  const shippingAmount = parseAmazonDecimal(
    textOrNull(
      block
        .find('.aod-delivery-promise [data-csa-c-delivery-price]')
        .first()
        .attr('data-csa-c-delivery-price'),
    ),
  );
  const availabilityText = textOrNull(
    normalizeWhitespace(block.find('.aod-delivery-promise').first().text()),
  );

  return {
    sellerKey,
    sellerName,
    sellerUrl,
    listingUrl: sourceUrl,
    conditionType: inferOfferCondition(headingText),
    fulfillmentChannel: inferFulfillmentChannel({
      shipsFromText,
      soldByText,
      sellerUrl,
    }),
    currencyCode: inferCurrencyCode(priceText),
    priceAmount: parseAmazonDecimal(priceText),
    shippingAmount,
    availabilityText,
    shipsFromText,
    soldByText,
    sellerRatingPercent: parseSellerRatingPercent(sellerRatingText),
    sellerRatingsCount: parseSellerRatingsCount(sellerRatingText),
    isBuyBox: false,
  };
}

function extractLabeledValueText(
  block: Cheerio<AnyNode>,
  selector: string,
): string | null {
  const field = block.find(selector).first();

  if (field.length === 0) {
    return null;
  }

  const leftColumn = field.find('.a-col-left').first().text();
  const valueText = normalizeWhitespace(field.text()).replace(
    normalizeWhitespace(leftColumn),
    '',
  );

  return textOrNull(valueText);
}

function inferOfferCondition(label: string | null): OfferCondition {
  const value = (label ?? '').toLowerCase();

  if (value.includes('new')) {
    return OfferCondition.NEW;
  }

  if (value.includes('used')) {
    return OfferCondition.USED;
  }

  if (value.includes('renewed')) {
    return OfferCondition.RENEWED;
  }

  if (value.includes('collectible')) {
    return OfferCondition.COLLECTIBLE;
  }

  if (value.includes('open box')) {
    return OfferCondition.OPEN_BOX;
  }

  return OfferCondition.UNKNOWN;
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

function parseSellerRatingPercent(value: string | null): string | null {
  const matched = value?.match(/(\d+(?:\.\d+)?)%\s+positive/i)?.[1];
  return matched ?? null;
}

function parseSellerRatingsCount(value: string | null): number | null {
  const matched = value?.match(/\(([\d,]+)\s+ratings?\)/i)?.[1];
  return parseAmazonInteger(matched);
}

function extractOfferListingAsin(
  url: string,
  fallbackAsin?: string | null,
): string | null {
  try {
    const parsedUrl = new URL(url);
    const asin = textOrNull(parsedUrl.searchParams.get('asin'));

    if (asin) {
      return asin.toUpperCase();
    }
  } catch {
    // Ignore invalid URLs and fall back.
  }

  return textOrNull(fallbackAsin)?.toUpperCase() ?? null;
}

function extractOrigin(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}
