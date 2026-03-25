import { AmazonPageParseError } from '../parser-worker.errors';
import { extractAmazonListingPage } from './amazon-listing-page.extractor';

describe('extractAmazonListingPage', () => {
  it('parses search results with data-asin cards and pagination', () => {
    const extraction = extractAmazonListingPage({
      html: `
        <html>
          <head>
            <title>Amazon.com : pigeon toy</title>
            <link rel="canonical" href="https://www.amazon.com/s?k=pigeon+toy" />
          </head>
          <body>
            <div id="search">
              <div data-component-type="s-search-result" data-asin="B0AAA11111">
                <h2><a href="/dp/B0AAA11111"><span>Pigeon Rocket Toy</span></a></h2>
              </div>
              <div data-component-type="s-search-result" data-asin="B0BBB22222">
                <h2><a href="/dp/B0BBB22222"><span>Pigeon Peanut Racer</span></a></h2>
              </div>
            </div>
            <a class="s-pagination-next" href="/s?k=pigeon+toy&page=2">Next</a>
          </body>
        </html>
      `,
      url: 'https://www.amazon.com/s?k=pigeon+toy',
    });

    expect(extraction.kind).toBe('search');
    expect(extraction.title).toBe('pigeon toy');
    expect(extraction.products).toHaveLength(2);
    expect(extraction.products[0]).toMatchObject({
      asin: 'B0AAA11111',
      productUrl: 'https://www.amazon.com/dp/B0AAA11111',
      title: 'Pigeon Rocket Toy',
      position: 1,
    });
    expect(extraction.nextPageUrl).toBe(
      'https://www.amazon.com/s?k=pigeon+toy&page=2',
    );
  });

  it('parses category listings from product links when search cards are absent', () => {
    const extraction = extractAmazonListingPage({
      html: `
        <html>
          <head>
            <title>Amazon.com: Laptops - Computers & Tablets</title>
            <link rel="canonical" href="https://www.amazon.com/Notebooks-Laptop-Computers/b?ie=UTF8&node=565108" />
          </head>
          <body>
            <a href="/Apple-2026-MacBook-13-inch-Laptop/dp/B0GR6JMY9W/ref=pc-laptops-asin-grid">
              Apple 2026 MacBook Neo 13-inch Laptop with A18 Pro chip
            </a>
            <a href="/Apple-2026-MacBook-13-inch-Laptop/dp/B0GR6JMY9W/ref=pc-laptops-asin-grid#customerReviews">
              (75)
            </a>
            <a href="/Apple-2025-MacBook-15-inch-Laptop/dp/B0DZDBDCFH/ref=pc-laptops-asin-grid">
              Apple 2025 MacBook Air 15-inch Laptop with M4 chip
            </a>
          </body>
        </html>
      `,
      url: 'https://www.amazon.com/Notebooks-Laptop-Computers/b/?ie=UTF8&node=565108&ref_=sv_pc_1',
    });

    expect(extraction.kind).toBe('category');
    expect(extraction.browseNodeId).toBe('565108');
    expect(extraction.categoryKey).toBe('565108');
    expect(extraction.products).toHaveLength(2);
    expect(extraction.products[0]).toMatchObject({
      asin: 'B0GR6JMY9W',
      title: 'Apple 2026 MacBook Neo 13-inch Laptop with A18 Pro chip',
      position: 1,
    });
  });

  it('throws a typed error when no product links are present', () => {
    expect(() =>
      extractAmazonListingPage({
        html: `
          <html>
            <head><title>Amazon.com : empty listing</title></head>
            <body><h1>No products here</h1></body>
          </html>
        `,
        url: 'https://www.amazon.com/s?k=empty',
      }),
    ).toThrow(AmazonPageParseError);
  });
});
