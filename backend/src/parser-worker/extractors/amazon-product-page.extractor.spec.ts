import { AmazonPageParseError } from '../parser-worker.errors';
import { extractAmazonProductPage } from './amazon-product-page.extractor';

describe('extractAmazonProductPage', () => {
  it('parses a product page with categories and buy box data', () => {
    const extraction = extractAmazonProductPage({
      html: `
        <html>
          <head>
            <title>Amazon.com: Example Product</title>
            <link rel="canonical" href="https://www.amazon.com/dp/B0TEST1234" />
          </head>
          <body>
            <div id="wayfinding-breadcrumbs_feature_div">
              <ul>
                <li><a href="/toys/b/ref=dp_bc_1?ie=UTF8&node=165793011">Toys & Games</a></li>
                <li><a href="/b/ref=dp_bc_2?ie=UTF8&node=23539911011">Vehicles</a></li>
                <li><a href="/Kids-Play-Cars-Race/b/ref=dp_bc_3?ie=UTF8&node=23627234011">Cars & Race Cars</a></li>
              </ul>
            </div>
            <span id="productTitle">Accoutrements Pigeon in a Peanut</span>
            <a id="bylineInfo">Brand: Accoutrements</a>
            <a id="acrPopover" title="4.8 out of 5 stars"></a>
            <span id="acrCustomerReviewText">177 ratings</span>
            <div id="feature-bullets">
              <ul>
                <li><span class="a-list-item">Even pigeons dream of driving.</span></li>
                <li><span class="a-list-item">Pull back and release.</span></li>
              </ul>
            </div>
            <img id="landingImage" src="https://images.amazon.com/pigeon.jpg" />
            <table id="tabular-buybox">
              <tr><td>Ships from</td><td>Amazon</td></tr>
              <tr><td>Sold by</td><td><a href="/gp/help/seller/at-a-glance.html?seller=A1XAJB9J3EEKC1&asin=B0TEST1234&isAmazonFulfilled=1">RMD Essentials</a></td></tr>
            </table>
            <div id="corePrice_feature_div">
              <span class="a-price"><span class="a-offscreen">$11.05</span></span>
            </div>
            <div id="availability"><span>Only 3 left in stock - order soon.</span></div>
            <a href="/gp/offer-listing/B0TEST1234/ref=dp_olp_pn">other sellers</a>
          </body>
        </html>
      `,
      url: 'https://www.amazon.com/dp/B0TEST1234',
    });

    expect(extraction.asin).toBe('B0TEST1234');
    expect(extraction.title).toBe('Accoutrements Pigeon in a Peanut');
    expect(extraction.brand).toBe('Accoutrements');
    expect(extraction.averageRating).toBe('4.8');
    expect(extraction.ratingsCount).toBe(177);
    expect(extraction.reviewsCount).toBe(177);
    expect(extraction.description).toContain('Even pigeons dream of driving.');
    expect(extraction.mainImageUrl).toBe(
      'https://images.amazon.com/pigeon.jpg',
    );
    expect(extraction.categories).toHaveLength(3);
    expect(extraction.categories[2]).toMatchObject({
      categoryKey: '23627234011',
      name: 'Cars & Race Cars',
      isPrimary: true,
    });
    expect(extraction.buyBoxOffer).toMatchObject({
      sellerKey: 'A1XAJB9J3EEKC1',
      sellerName: 'RMD Essentials',
      priceAmount: '11.05',
      currencyCode: 'USD',
      availabilityText: 'Only 3 left in stock - order soon.',
      fulfillmentChannel: 'AMAZON',
      listingUrl:
        'https://www.amazon.com/gp/offer-listing/B0TEST1234/ref=dp_olp_pn',
    });
  });

  it('throws a typed error when Amazon asks for sign-in', () => {
    expect(() =>
      extractAmazonProductPage({
        html: `
          <html>
            <head><title>Amazon Sign-In</title></head>
            <body><h1>Sign in or create account</h1></body>
          </html>
        `,
        url: 'https://www.amazon.com/ap/signin',
      }),
    ).toThrow(AmazonPageParseError);
  });
});
