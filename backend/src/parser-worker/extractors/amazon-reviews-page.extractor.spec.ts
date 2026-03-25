import { AmazonPageParseError } from '../parser-worker.errors';
import { extractAmazonReviewsPage } from './amazon-reviews-page.extractor';

describe('extractAmazonReviewsPage', () => {
  it('parses reviews and authors from a reviews page', () => {
    const extraction = extractAmazonReviewsPage({
      html: `
        <html>
          <body>
            <a data-hook="product-link" href="/dp/B0TEST1234">Product</a>
            <div data-hook="rating-out-of-text">4.8 out of 5</div>
            <div id="filter-info-section">177 global ratings | 146 global reviews</div>

            <div data-hook="review" id="R3S7Z56E3VB7AN">
              <a class="a-profile" href="/gp/profile/amzn1.account.AH35HUCVLTH4YDP6HIREX3WPW55A">
                <span class="a-profile-name">some guy</span>
              </a>
              <i data-hook="review-star-rating">5.0 out of 5 stars</i>
              <a data-hook="review-title" href="/gp/customer-reviews/R3S7Z56E3VB7AN/ref=cm_cr_dp_d_rvw_ttl?ie=UTF8">
                5.0 out of 5 stars cool and important
              </a>
              <span data-hook="review-date">Reviewed in the United States on December 3, 2025</span>
              <span data-hook="avp-badge">Verified Purchase</span>
              <span data-hook="review-body">very glad i picked this up.</span>
              <span data-hook="helpful-vote-statement">One person found this helpful</span>
            </div>

            <div data-hook="review" id="R16T67TLFGFZ5J">
              <a class="a-profile" href="/gp/profile/amzn1.account.AGEEDUNRHIX7Z2LJUA75F2VJXVTA">
                <span class="a-profile-name">Crazy4Shoes</span>
              </a>
              <i data-hook="cmps-review-star-rating">4.0 out of 5 stars</i>
              <a data-hook="review-title" href="/gp/customer-reviews/R16T67TLFGFZ5J/ref=cm_cr_dp_d_rvw_ttl?ie=UTF8">
                4.0 out of 5 stars Hilarious
              </a>
              <span data-hook="review-date">Reviewed in the United States on December 29, 2025</span>
              <span data-hook="format-strip">Vine Customer Review of Free Product</span>
              <span data-hook="review-body">The cat enjoys it.</span>
              <span data-hook="helpful-vote-statement">12 people found this helpful</span>
            </div>

            <ul class="a-pagination">
              <li class="a-selected"><a href="#">1</a></li>
              <li class="a-last">
                <a href="/product-reviews/B0TEST1234?pageNumber=2">Next page</a>
              </li>
            </ul>
          </body>
        </html>
      `,
      url: 'https://www.amazon.com/product-reviews/B0TEST1234',
    });

    expect(extraction.asin).toBe('B0TEST1234');
    expect(extraction.productUrl).toBe('https://www.amazon.com/dp/B0TEST1234');
    expect(extraction.averageRating).toBe('4.8');
    expect(extraction.reviewsCount).toBe(146);
    expect(extraction.currentPageNumber).toBe(1);
    expect(extraction.nextPageUrl).toBe(
      'https://www.amazon.com/product-reviews/B0TEST1234?pageNumber=2',
    );
    expect(extraction.reviews).toHaveLength(2);
    expect(extraction.reviews[0]).toMatchObject({
      externalId: 'R3S7Z56E3VB7AN',
      rating: '5.0',
      title: 'cool and important',
      verifiedPurchase: true,
      vineVoice: false,
      helpfulVotes: 1,
    });
    expect(extraction.reviews[0].author).toMatchObject({
      authorKey: 'amzn1.account.AH35HUCVLTH4YDP6HIREX3WPW55A',
      displayName: 'some guy',
    });
    expect(extraction.reviews[1]).toMatchObject({
      externalId: 'R16T67TLFGFZ5J',
      rating: '4.0',
      title: 'Hilarious',
      verifiedPurchase: false,
      vineVoice: true,
      helpfulVotes: 12,
    });
  });

  it('throws a typed error for a captcha page', () => {
    expect(() =>
      extractAmazonReviewsPage({
        html: `
          <html>
            <head><title>Amazon.com</title></head>
            <body>
              <form action="/errors/validateCaptcha"></form>
              <p>Enter the characters you see below</p>
            </body>
          </html>
        `,
        url: 'https://www.amazon.com/product-reviews/B0TEST1234',
      }),
    ).toThrow(AmazonPageParseError);
  });

  it('falls back to URL pageNumber when pagination state is not rendered', () => {
    const extraction = extractAmazonReviewsPage({
      html: `
        <html>
          <body>
            <div id="filter-info-section">40 global ratings | 32 global reviews</div>
            <div data-hook="review" id="R1">
              <i data-hook="review-star-rating">5.0 out of 5 stars</i>
              <a data-hook="review-title" href="/gp/customer-reviews/R1234567890/ref=cm_cr_dp_d_rvw_ttl?ie=UTF8">
                5.0 out of 5 stars solid
              </a>
              <span data-hook="review-body">text</span>
            </div>
            <a href="/product-reviews/B0TEST1234?pageNumber=4">Go to page 4</a>
          </body>
        </html>
      `,
      url: 'https://www.amazon.com/product-reviews/B0TEST1234?pageNumber=3',
      fallbackAsin: 'B0TEST1234',
    });

    expect(extraction.currentPageNumber).toBe(3);
    expect(extraction.nextPageUrl).toBe(
      'https://www.amazon.com/product-reviews/B0TEST1234?pageNumber=4',
    );
  });

  it('builds the next page URL from review counts when amazon does not render pagination links', () => {
    const extraction = extractAmazonReviewsPage({
      html: `
        <html>
          <head>
            <link rel="canonical" href="https://www.amazon.com/product-reviews/B0TEST1234" />
          </head>
          <body>
            <div id="filter-info-section">177 global ratings | 146 global reviews</div>
            ${Array.from({ length: 8 })
              .map(
                (_, index) => `
                  <div data-hook="review" id="R${index}">
                    <i data-hook="review-star-rating">5.0 out of 5 stars</i>
                    <a data-hook="review-title" href="/gp/customer-reviews/R${index}123456789/ref=cm_cr_dp_d_rvw_ttl?ie=UTF8">
                      5.0 out of 5 stars review ${index}
                    </a>
                    <span data-hook="review-body">text ${index}</span>
                  </div>
                `,
              )
              .join('')}
          </body>
        </html>
      `,
      url: 'https://www.amazon.com/product-reviews/B0TEST1234',
      fallbackAsin: 'B0TEST1234',
    });

    expect(extraction.currentPageNumber).toBe(1);
    expect(extraction.nextPageUrl).toBe(
      'https://www.amazon.com/product-reviews/B0TEST1234?pageNumber=2',
    );
  });
});
