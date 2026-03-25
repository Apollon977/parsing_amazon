import { load, type CheerioAPI } from 'cheerio';
import type {
  AmazonListingPageExtraction,
  AmazonListingProductExtraction,
} from './amazon-extractor.types';
import {
  assertAmazonPageAvailable,
  extractAsin,
  firstAttr,
  firstText,
  normalizeWhitespace,
  resolveAmazonUrl,
  stableKey,
  textOrNull,
} from './amazon-html.utils';
import { AmazonPageParseError } from '../parser-worker.errors';

type ListingExtractorInput = {
  html: string;
  url: string;
};

type MutableListingProduct = AmazonListingProductExtraction & {
  titleScore: number;
};

export function extractAmazonListingPage({
  html,
  url,
}: ListingExtractorInput): AmazonListingPageExtraction {
  const $ = load(html);

  assertAmazonPageAvailable(html, url, $);

  const canonicalUrl =
    resolveAmazonUrl(
      firstAttr($, ['link[rel="canonical"]', 'meta[property="og:url"]'], 'href') ??
        firstAttr($, ['meta[property="og:url"]'], 'content') ??
        undefined,
    ) ?? url;
  const kind = inferListingKind(canonicalUrl);
  const browseNodeId = extractBrowseNodeId(canonicalUrl) ?? extractBrowseNodeId(url);
  const currentPageNumber = extractCurrentPageNumber($, canonicalUrl);
  const nextPageUrl = extractNextPageUrl($);
  const products = extractProducts($);

  if (products.length === 0) {
    throw new AmazonPageParseError(
      'INVALID_PAGE',
      'Amazon listing page did not contain any discoverable product links.',
    );
  }

  return {
    kind,
    title: extractListingTitle($, canonicalUrl),
    canonicalUrl,
    currentPageNumber,
    nextPageUrl,
    categoryKey:
      browseNodeId ??
      buildListingKey(canonicalUrl) ??
      stableKey('listing', canonicalUrl),
    browseNodeId,
    products,
  };
}

function inferListingKind(url: string): 'category' | 'search' {
  try {
    const parsedUrl = new URL(url);
    const pathname = parsedUrl.pathname.toLowerCase();

    if (pathname.includes('/b/') || parsedUrl.searchParams.has('node')) {
      return 'category';
    }

    return 'search';
  } catch {
    return 'search';
  }
}

function extractBrowseNodeId(url: string): string | null {
  try {
    return textOrNull(new URL(url).searchParams.get('node'));
  } catch {
    return null;
  }
}

function extractListingTitle($: CheerioAPI, url: string): string {
  const rawTitle =
    firstText($, ['title', 'h1', 'meta[property="og:title"]']) ??
    'Amazon listing';
  const normalized = normalizeWhitespace(rawTitle)
    .replace(/^Amazon\.com\s*:?\s*/i, '')
    .replace(/\s*-\s*Amazon\.com\s*$/i, '')
    .trim();

  if (normalized) {
    return normalized;
  }

  try {
    return new URL(url).pathname;
  } catch {
    return 'Amazon listing';
  }
}

function extractCurrentPageNumber($: CheerioAPI, url: string): number {
  try {
    const page = Number.parseInt(new URL(url).searchParams.get('page') ?? '1', 10);

    if (Number.isFinite(page) && page > 0) {
      return page;
    }
  } catch {
    // ignore
  }

  const selectedPageText = firstText($, [
    'span.s-pagination-item.s-pagination-selected',
    'ul.a-pagination li.a-selected',
    'ul.a-pagination li.a-active',
  ]);
  const matched = selectedPageText?.match(/\d+/)?.[0];

  return matched ? Number.parseInt(matched, 10) : 1;
}

function extractNextPageUrl($: CheerioAPI): string | null {
  return resolveAmazonUrl(
    firstAttr(
      $,
      [
        'a.s-pagination-next',
        'ul.a-pagination li.a-last a',
        'a[aria-label*="Go to next page"]',
      ],
      'href',
    ) ?? undefined,
  );
}

function extractProducts($: CheerioAPI): AmazonListingProductExtraction[] {
  const searchResults = $('[data-component-type="s-search-result"]').toArray();

  if (searchResults.length > 0) {
    const products = extractProductsFromSearchResults($);

    if (products.length > 0) {
      return products;
    }
  }

  return extractProductsFromAnchors($);
}

function extractProductsFromSearchResults(
  $: CheerioAPI,
): AmazonListingProductExtraction[] {
  const products: AmazonListingProductExtraction[] = [];
  const seenAsins = new Set<string>();

  $('[data-component-type="s-search-result"]').each((index, element) => {
    const container = $(element);
    const asin =
      textOrNull(container.attr('data-asin'))?.toUpperCase() ??
      extractAsin(container.find('a[href*="/dp/"]').first().attr('href'));
    const productUrl = resolveAmazonUrl(
      container.find('h2 a[href], a[href*="/dp/"]').first().attr('href'),
    );
    const title = selectBestTitle([
      textOrNull(container.find('h2').first().text()),
      textOrNull(container.find('img').first().attr('alt')),
      textOrNull(container.find('a[href*="/dp/"]').first().attr('title')),
    ]);

    if (!asin || !productUrl || seenAsins.has(asin)) {
      return;
    }

    seenAsins.add(asin);
    products.push({
      asin,
      productUrl,
      title,
      position: index + 1,
    });
  });

  return products;
}

function extractProductsFromAnchors(
  $: CheerioAPI,
): AmazonListingProductExtraction[] {
  const products = new Map<string, MutableListingProduct>();
  let index = 0;

  $('a[href*="/dp/"]').each((_, element) => {
    const anchor = $(element);
    const productUrl = resolveAmazonUrl(anchor.attr('href'));
    const asin = extractAsin(productUrl);

    if (!asin || !productUrl) {
      return;
    }

    const title = selectBestTitle([
      textOrNull(anchor.text()),
      textOrNull(anchor.attr('title')),
      textOrNull(anchor.attr('aria-label')),
      textOrNull(anchor.find('img').first().attr('alt')),
      textOrNull(
        anchor
          .closest('li, article, section, div')
          .find('img')
          .first()
          .attr('alt'),
      ),
    ]);
    const titleScore = scoreTitle(title);
    const existing = products.get(asin);

    if (!existing) {
      products.set(asin, {
        asin,
        productUrl,
        title,
        position: ++index,
        titleScore,
      });
      return;
    }

    if (!existing.productUrl.includes('#customerReviews') && productUrl.includes('#customerReviews')) {
      // keep the better canonical-ish URL
    } else {
      existing.productUrl = productUrl;
    }

    if (titleScore > existing.titleScore) {
      existing.title = title;
      existing.titleScore = titleScore;
    }
  });

  return [...products.values()]
    .filter((item) => item.titleScore > 0)
    .sort((left, right) => left.position - right.position)
    .map(({ titleScore: _titleScore, ...product }) => product);
}

function selectBestTitle(candidates: Array<string | null>): string | null {
  let best: string | null = null;
  let bestScore = 0;

  for (const candidate of candidates) {
    const score = scoreTitle(candidate);

    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }

  return best;
}

function scoreTitle(value: string | null): number {
  const normalized = textOrNull(value);

  if (!normalized) {
    return 0;
  }

  if (/^\(?\d+(?:[.,]\d+)?[kK]?\)?$/.test(normalized)) {
    return 0;
  }

  if (/^[\d\s$.,()%+-]+$/.test(normalized)) {
    return 0;
  }

  if (normalized.length < 8) {
    return 0;
  }

  if (!/[A-Za-zА-Яа-я]/.test(normalized)) {
    return 0;
  }

  return normalized.length;
}

function buildListingKey(url: string): string | null {
  try {
    const parsedUrl = new URL(url);
    return `${parsedUrl.hostname}${parsedUrl.pathname}${parsedUrl.search}`.slice(
      0,
      255,
    );
  } catch {
    return null;
  }
}
