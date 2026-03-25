export type FetchPageResult = {
  status: number;
  url: string;
  headers: unknown;
  body: string;
  rawBody: unknown;
};

export type ParserModule = {
  fetchAmazonPage(
    urlOrPath: string,
    config?: Record<string, unknown>,
  ): Promise<FetchPageResult>;
  fetchAmazonProductPage(
    asin: string,
    config?: Record<string, unknown>,
  ): Promise<FetchPageResult>;
  fetchAmazonReviewsPage(
    asin: string,
    config?: Record<string, unknown>,
  ): Promise<FetchPageResult>;
};
