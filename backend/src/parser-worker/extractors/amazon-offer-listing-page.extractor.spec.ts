import { AmazonPageParseError } from '../parser-worker.errors';
import { extractAmazonOfferListingPage } from './amazon-offer-listing-page.extractor';

describe('extractAmazonOfferListingPage', () => {
  it('parses sellers and offers from an AOD offer listing response', () => {
    const extraction = extractAmazonOfferListingPage({
      html: `
        <div id="aod-container">
          <div class="aod-information-block">
            <div id="aod-offer-heading"><span>New</span></div>
            <div id="aod-offer-price">
              <span class="apex-pricetopay-accessibility-label">$12.85</span>
            </div>
            <div class="aod-delivery-promise">
              <span data-csa-c-delivery-price="$9.21">$9.21 delivery Tuesday, April 7</span>
            </div>
            <div id="aod-offer-shipsFrom">
              <div class="a-col-left">Ships from</div>
              <div class="a-col-right">Amazon.com</div>
            </div>
            <div id="aod-offer-soldBy">
              <div class="a-col-left">Sold by</div>
              <div class="a-col-right">
                <a href="/gp/aag/main?ie=UTF8&seller=A2X7I3N68J3XPM&isAmazonFulfilled=1&asin=B0TEST1234&ref_=olp_merch_name_1">SMB Stores LLC</a>
              </div>
            </div>
            <div id="aod-offer-seller-rating">Seller rating is 5 out of 5 stars (237 ratings) 98% positive over last 12 months</div>
          </div>

          <div class="aod-information-block">
            <div id="aod-offer-heading"><span>Used</span></div>
            <div id="aod-offer-price">
              <span class="apex-pricetopay-accessibility-label">$10.97</span>
            </div>
            <div class="aod-delivery-promise">
              <span>This item cannot be shipped to your selected delivery location.</span>
            </div>
            <div id="aod-offer-shipsFrom">
              <div class="a-col-left">Ships from</div>
              <div class="a-col-right">Hubbub Ships from United States.</div>
            </div>
            <div id="aod-offer-soldBy">
              <div class="a-col-left">Sold by</div>
              <div class="a-col-right">
                <a href="/gp/aag/main?ie=UTF8&seller=A3724V4USDGNGO&isAmazonFulfilled=0&asin=B0TEST1234&ref_=olp_merch_name_2">Hubbub</a>
              </div>
            </div>
            <div id="aod-offer-seller-rating">Seller rating is 3.5 out of 5 stars (25,929 ratings) 61% positive over last 12 months</div>
          </div>
        </div>
      `,
      url: 'https://www.amazon.com/gp/product/ajax/aodAjaxMain/ref=dp_aod_NEW_mbc?asin=B0TEST1234&m=&pc=dp',
    });

    expect(extraction.asin).toBe('B0TEST1234');
    expect(extraction.productUrl).toBe('https://www.amazon.com/dp/B0TEST1234');
    expect(extraction.offers).toHaveLength(2);
    expect(extraction.offers[0]).toMatchObject({
      sellerKey: 'A2X7I3N68J3XPM',
      sellerName: 'SMB Stores LLC',
      conditionType: 'NEW',
      fulfillmentChannel: 'AMAZON',
      priceAmount: '12.85',
      shippingAmount: '9.21',
      sellerRatingPercent: '98',
      sellerRatingsCount: 237,
      listingUrl:
        'https://www.amazon.com/gp/product/ajax/aodAjaxMain/ref=dp_aod_NEW_mbc?asin=B0TEST1234&m=&pc=dp',
    });
    expect(extraction.offers[1]).toMatchObject({
      sellerKey: 'A3724V4USDGNGO',
      sellerName: 'Hubbub',
      conditionType: 'USED',
      fulfillmentChannel: 'MERCHANT',
      priceAmount: '10.97',
      sellerRatingPercent: '61',
      sellerRatingsCount: 25929,
    });
  });

  it('throws a typed error for a sign-in response', () => {
    expect(() =>
      extractAmazonOfferListingPage({
        html: `
          <html>
            <head><title>Amazon Sign-In</title></head>
            <body><h1>Sign in or create account</h1></body>
          </html>
        `,
        url: 'https://www.amazon.com/gp/product/ajax/aodAjaxMain?asin=B0TEST1234',
      }),
    ).toThrow(AmazonPageParseError);
  });
});
