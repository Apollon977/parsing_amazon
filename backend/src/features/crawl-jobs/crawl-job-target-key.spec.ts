import { BadRequestException } from '@nestjs/common';
import { CrawlJobType } from '@prisma/client';
import {
  deriveTargetKeyFromUrl,
  resolveTargetKeyOrThrow,
} from './crawl-job-target-key';

describe('crawl-job-target-key', () => {
  it('derives ASIN for PRODUCT_PAGE when targetKey is empty', () => {
    expect(
      resolveTargetKeyOrThrow({
        type: CrawlJobType.PRODUCT_PAGE,
        sourceUrl: 'https://www.amazon.com/dp/B0BSVJT9J8',
        targetKey: '',
      }),
    ).toBe('B0BSVJT9J8');
  });

  it('derives key for CATEGORY_PAGE from the full URL', () => {
    expect(
      deriveTargetKeyFromUrl(
        CrawlJobType.CATEGORY_PAGE,
        'https://www.amazon.com/gp/browse.html?node=172282',
      ),
    ).toBe('www.amazon.com/gp/browse.html?node=172282');
  });

  it('keeps a manually provided targetKey', () => {
    expect(
      resolveTargetKeyOrThrow({
        type: CrawlJobType.PRODUCT_PAGE,
        sourceUrl: 'https://www.amazon.com/dp/B0BSVJT9J8',
        targetKey: 'MANUAL-KEY',
      }),
    ).toBe('MANUAL-KEY');
  });

  it('throws a clear error when targetKey cannot be derived', () => {
    expect(() =>
      resolveTargetKeyOrThrow({
        type: CrawlJobType.PRODUCT_PAGE,
        sourceUrl: 'https://www.amazon.com/not-a-product',
        targetKey: '',
      }),
    ).toThrow(BadRequestException);
  });
});
