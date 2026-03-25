import { createHash } from 'node:crypto';
import { type Cheerio, type CheerioAPI } from 'cheerio';
import type { AnyNode } from 'domhandler';
import { AmazonPageParseError } from '../parser-worker.errors';

const AMAZON_BASE_URL = 'https://www.amazon.com';
const AMAZON_DATE_PREFIX = /\bReviewed in .*? on /i;
const NON_DIGIT_PATTERN = /[^\d]/g;
const REVIEW_TITLE_PREFIX_PATTERN = /^\d(?:\.\d)?\s+out of 5 stars\s*/i;

const CURRENCY_CODE_BY_SYMBOL: Record<string, string> = {
  $: 'USD',
  EUR: 'EUR',
  GBP: 'GBP',
  JPY: 'JPY',
};

export function assertAmazonPageAvailable(
  html: string,
  url: string,
  $: CheerioAPI,
): void {
  const pageText = normalizeWhitespace($.root().text());
  const pageTitle = normalizeWhitespace($('title').first().text());
  const lowerHtml = html.toLowerCase();
  const lowerUrl = url.toLowerCase();

  if (
    lowerUrl.includes('/ap/signin') ||
    pageTitle === 'Amazon Sign-In' ||
    pageText.includes('Sign in or create account')
  ) {
    throw new AmazonPageParseError(
      'AUTH_REQUIRED',
      'Amazon requires sign-in for this page.',
    );
  }

  if (
    lowerHtml.includes('opfcaptcha') ||
    lowerHtml.includes('validatecaptcha') ||
    pageText.includes('Enter the characters you see below') ||
    pageText.includes('Type the characters you see in this image')
  ) {
    throw new AmazonPageParseError(
      'BLOCKED',
      'Amazon returned an anti-bot or captcha page.',
    );
  }

  if (
    pageTitle.includes('Page Not Found') ||
    pageText.includes("Sorry! We couldn't find that page.")
  ) {
    throw new AmazonPageParseError(
      'NOT_FOUND',
      'Amazon returned a page-not-found response.',
    );
  }
}

export function normalizeWhitespace(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

export function textOrNull(value: string | null | undefined): string | null {
  const normalized = normalizeWhitespace(value);
  return normalized.length > 0 ? normalized : null;
}

export function firstText(
  $: CheerioAPI,
  selectors: string[],
  scope?: Cheerio<AnyNode>,
): string | null {
  const context = scope ?? $.root();

  for (const selector of selectors) {
    const value = textOrNull(context.find(selector).first().text());

    if (value) {
      return value;
    }
  }

  return null;
}

export function firstAttr(
  $: CheerioAPI,
  selectors: string[],
  attribute: string,
  scope?: Cheerio<AnyNode>,
): string | null {
  const context = scope ?? $.root();

  for (const selector of selectors) {
    const value = textOrNull(context.find(selector).first().attr(attribute));

    if (value) {
      return value;
    }
  }

  return null;
}

export function resolveAmazonUrl(
  urlOrPath: string | null | undefined,
): string | null {
  const value = textOrNull(urlOrPath);

  if (!value) {
    return null;
  }

  try {
    return new URL(value, AMAZON_BASE_URL).toString();
  } catch {
    return null;
  }
}

export function extractAsin(input: string | null | undefined): string | null {
  const value = textOrNull(input);

  if (!value) {
    return null;
  }

  const matched = value.match(
    /\/(?:dp|gp\/product|product-reviews)\/([A-Z0-9]{10})/i,
  );
  return matched?.[1]?.toUpperCase() ?? null;
}

export function extractSellerKey(
  input: string | null | undefined,
): string | null {
  const value = textOrNull(input);

  if (!value) {
    return null;
  }

  const resolved = resolveAmazonUrl(value);

  if (!resolved) {
    return null;
  }

  try {
    const url = new URL(resolved);
    const seller = textOrNull(url.searchParams.get('seller'));

    if (seller) {
      return seller;
    }
  } catch {
    return null;
  }

  return null;
}

export function extractReviewId(
  input: string | null | undefined,
): string | null {
  const value = textOrNull(input);

  if (!value) {
    return null;
  }

  const matched = value.match(
    /(?:reviewId=|\/customer-reviews\/)([A-Z0-9]{10,})/i,
  );
  return matched?.[1]?.toUpperCase() ?? null;
}

export function parseAmazonDecimal(
  input: string | null | undefined,
): string | null {
  const value = textOrNull(input);

  if (!value) {
    return null;
  }

  const matched = value.match(/(\d+(?:[.,]\d+)?)/);

  if (!matched?.[1]) {
    return null;
  }

  return matched[1].replace(',', '.');
}

export function parseAmazonInteger(
  input: string | null | undefined,
): number | null {
  const value = textOrNull(input);

  if (!value) {
    return null;
  }

  const digits = value.match(/\d[\d,]*/)?.[0]?.replace(NON_DIGIT_PATTERN, '');

  if (!digits) {
    return null;
  }

  return Number.parseInt(digits, 10);
}

export function parseHelpfulVotes(input: string | null | undefined): number {
  const value = textOrNull(input);

  if (!value) {
    return 0;
  }

  if (/^one person found this helpful$/i.test(value)) {
    return 1;
  }

  return parseAmazonInteger(value) ?? 0;
}

export function parseAmazonDate(input: string | null | undefined): Date | null {
  const value = textOrNull(input);

  if (!value) {
    return null;
  }

  const cleaned = value.replace(AMAZON_DATE_PREFIX, '');
  const parsed = new Date(cleaned);

  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return parsed;
}

export function cleanReviewTitle(
  input: string | null | undefined,
): string | null {
  const value = textOrNull(input);

  if (!value) {
    return null;
  }

  return textOrNull(value.replace(REVIEW_TITLE_PREFIX_PATTERN, ''));
}

export function inferCurrencyCode(
  input: string | null | undefined,
): string | null {
  const value = textOrNull(input);

  if (!value) {
    return null;
  }

  for (const [symbol, code] of Object.entries(CURRENCY_CODE_BY_SYMBOL)) {
    if (value.includes(symbol)) {
      return code;
    }
  }

  return null;
}

export function slugify(input: string | null | undefined): string | null {
  const value = textOrNull(input)?.toLowerCase();

  if (!value) {
    return null;
  }

  return value
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 255);
}

export function stableKey(prefix: string, input: string): string {
  return `${prefix}:${createHash('sha1').update(input).digest('hex')}`;
}
