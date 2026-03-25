-- CreateEnum
CREATE TYPE "CrawlJobType" AS ENUM ('PRODUCT_PAGE', 'PRODUCT_REVIEWS_PAGE', 'OFFER_LISTING_PAGE', 'SEARCH_RESULTS_PAGE', 'CATEGORY_PAGE', 'SELLER_PAGE');

-- CreateEnum
CREATE TYPE "CrawlTargetType" AS ENUM ('PRODUCT', 'REVIEWS', 'CATEGORY', 'SELLER', 'OFFER_LISTING', 'SEARCH_QUERY');

-- CreateEnum
CREATE TYPE "CrawlJobStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'FAILED', 'RETRYING', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RawPageType" AS ENUM ('PRODUCT_PAGE', 'PRODUCT_REVIEWS_PAGE', 'OFFER_LISTING_PAGE', 'SEARCH_RESULTS_PAGE', 'CATEGORY_PAGE', 'SELLER_PAGE');

-- CreateEnum
CREATE TYPE "RawPageStorageProvider" AS ENUM ('FILESYSTEM', 'OBJECT_STORAGE', 'DATABASE');

-- CreateEnum
CREATE TYPE "ProductStatus" AS ENUM ('ACTIVE', 'OUT_OF_STOCK', 'UNAVAILABLE', 'REMOVED');

-- CreateEnum
CREATE TYPE "OfferCondition" AS ENUM ('NEW', 'USED', 'RENEWED', 'COLLECTIBLE', 'OPEN_BOX', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "FulfillmentChannel" AS ENUM ('AMAZON', 'MERCHANT', 'UNKNOWN');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrawlJob" (
    "id" BIGSERIAL NOT NULL,
    "publicId" UUID NOT NULL,
    "marketplaceCode" VARCHAR(16) NOT NULL DEFAULT 'US',
    "type" "CrawlJobType" NOT NULL,
    "targetType" "CrawlTargetType" NOT NULL,
    "status" "CrawlJobStatus" NOT NULL DEFAULT 'PENDING',
    "sourceUrl" VARCHAR(2048) NOT NULL,
    "targetKey" VARCHAR(255) NOT NULL,
    "payload" JSONB,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "parserVersion" VARCHAR(64),
    "errorMessage" TEXT,
    "scheduledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrawlJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RawPage" (
    "id" BIGSERIAL NOT NULL,
    "crawlJobId" BIGINT,
    "marketplaceCode" VARCHAR(16) NOT NULL DEFAULT 'US',
    "pageType" "RawPageType" NOT NULL,
    "sourceUrl" VARCHAR(2048) NOT NULL,
    "canonicalUrl" VARCHAR(2048),
    "targetType" "CrawlTargetType" NOT NULL,
    "targetKey" VARCHAR(255) NOT NULL,
    "storageProvider" "RawPageStorageProvider" NOT NULL DEFAULT 'FILESYSTEM',
    "storageKey" VARCHAR(512) NOT NULL,
    "contentSha256" CHAR(64) NOT NULL,
    "contentType" VARCHAR(128),
    "byteSize" INTEGER,
    "httpStatus" INTEGER,
    "parserVersion" VARCHAR(64),
    "responseHeaders" JSONB,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RawPage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" BIGSERIAL NOT NULL,
    "marketplaceCode" VARCHAR(16) NOT NULL DEFAULT 'US',
    "asin" VARCHAR(32) NOT NULL,
    "parentProductId" BIGINT,
    "title" VARCHAR(1024) NOT NULL,
    "brand" VARCHAR(255),
    "description" TEXT,
    "productUrl" VARCHAR(2048),
    "mainImageUrl" VARCHAR(2048),
    "averageRating" DECIMAL(3,2),
    "ratingsCount" INTEGER,
    "reviewsCount" INTEGER,
    "status" "ProductStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Category" (
    "id" BIGSERIAL NOT NULL,
    "marketplaceCode" VARCHAR(16) NOT NULL DEFAULT 'US',
    "categoryKey" VARCHAR(255) NOT NULL,
    "browseNodeId" VARCHAR(64),
    "name" VARCHAR(255) NOT NULL,
    "slug" VARCHAR(255),
    "path" VARCHAR(2048),
    "depth" INTEGER,
    "parentId" BIGINT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductCategory" (
    "productId" BIGINT NOT NULL,
    "categoryId" BIGINT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "rankInCategory" INTEGER,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductCategory_pkey" PRIMARY KEY ("productId","categoryId")
);

-- CreateTable
CREATE TABLE "Seller" (
    "id" BIGSERIAL NOT NULL,
    "marketplaceCode" VARCHAR(16) NOT NULL DEFAULT 'US',
    "sellerKey" VARCHAR(255) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "storeUrl" VARCHAR(2048),
    "ratingPercent" DECIMAL(5,2),
    "ratingsCount" INTEGER,
    "countryCode" VARCHAR(8),
    "lastSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Seller_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductOffer" (
    "id" BIGSERIAL NOT NULL,
    "marketplaceCode" VARCHAR(16) NOT NULL DEFAULT 'US',
    "productId" BIGINT NOT NULL,
    "sellerId" BIGINT NOT NULL,
    "listingUrl" VARCHAR(2048),
    "conditionType" "OfferCondition" NOT NULL DEFAULT 'UNKNOWN',
    "fulfillmentChannel" "FulfillmentChannel" NOT NULL DEFAULT 'UNKNOWN',
    "currencyCode" CHAR(3),
    "priceAmount" DECIMAL(12,2),
    "shippingAmount" DECIMAL(12,2),
    "isBuyBox" BOOLEAN NOT NULL DEFAULT false,
    "availabilityText" VARCHAR(512),
    "shipsFromText" VARCHAR(255),
    "soldByText" VARCHAR(255),
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductOffer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewAuthor" (
    "id" BIGSERIAL NOT NULL,
    "marketplaceCode" VARCHAR(16) NOT NULL DEFAULT 'US',
    "authorKey" VARCHAR(255) NOT NULL,
    "displayName" VARCHAR(255) NOT NULL,
    "profileUrl" VARCHAR(2048),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReviewAuthor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Review" (
    "id" BIGSERIAL NOT NULL,
    "marketplaceCode" VARCHAR(16) NOT NULL DEFAULT 'US',
    "externalId" VARCHAR(64) NOT NULL,
    "productId" BIGINT NOT NULL,
    "authorId" BIGINT,
    "rating" DECIMAL(2,1) NOT NULL,
    "title" VARCHAR(1024),
    "body" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "verifiedPurchase" BOOLEAN NOT NULL DEFAULT false,
    "vineVoice" BOOLEAN NOT NULL DEFAULT false,
    "helpfulVotes" INTEGER NOT NULL DEFAULT 0,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Review_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductReviewStat" (
    "productId" BIGINT NOT NULL,
    "reviewsCount" INTEGER NOT NULL DEFAULT 0,
    "averageRating" DECIMAL(3,2),
    "rating1Count" INTEGER NOT NULL DEFAULT 0,
    "rating2Count" INTEGER NOT NULL DEFAULT 0,
    "rating3Count" INTEGER NOT NULL DEFAULT 0,
    "rating4Count" INTEGER NOT NULL DEFAULT 0,
    "rating5Count" INTEGER NOT NULL DEFAULT 0,
    "lastReviewAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductReviewStat_pkey" PRIMARY KEY ("productId")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "CrawlJob_publicId_key" ON "CrawlJob"("publicId");

-- CreateIndex
CREATE INDEX "CrawlJob_status_scheduledAt_idx" ON "CrawlJob"("status", "scheduledAt");

-- CreateIndex
CREATE INDEX "CrawlJob_marketplaceCode_targetType_targetKey_idx" ON "CrawlJob"("marketplaceCode", "targetType", "targetKey");

-- CreateIndex
CREATE INDEX "RawPage_crawlJobId_idx" ON "RawPage"("crawlJobId");

-- CreateIndex
CREATE INDEX "RawPage_marketplaceCode_pageType_targetKey_fetchedAt_idx" ON "RawPage"("marketplaceCode", "pageType", "targetKey", "fetchedAt");

-- CreateIndex
CREATE INDEX "RawPage_contentSha256_idx" ON "RawPage"("contentSha256");

-- CreateIndex
CREATE UNIQUE INDEX "RawPage_storageProvider_storageKey_key" ON "RawPage"("storageProvider", "storageKey");

-- CreateIndex
CREATE INDEX "Product_marketplaceCode_brand_idx" ON "Product"("marketplaceCode", "brand");

-- CreateIndex
CREATE INDEX "Product_parentProductId_idx" ON "Product"("parentProductId");

-- CreateIndex
CREATE UNIQUE INDEX "Product_marketplaceCode_asin_key" ON "Product"("marketplaceCode", "asin");

-- CreateIndex
CREATE INDEX "Category_marketplaceCode_browseNodeId_idx" ON "Category"("marketplaceCode", "browseNodeId");

-- CreateIndex
CREATE INDEX "Category_parentId_idx" ON "Category"("parentId");

-- CreateIndex
CREATE UNIQUE INDEX "Category_marketplaceCode_categoryKey_key" ON "Category"("marketplaceCode", "categoryKey");

-- CreateIndex
CREATE INDEX "ProductCategory_categoryId_rankInCategory_idx" ON "ProductCategory"("categoryId", "rankInCategory");

-- CreateIndex
CREATE INDEX "Seller_marketplaceCode_name_idx" ON "Seller"("marketplaceCode", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Seller_marketplaceCode_sellerKey_key" ON "Seller"("marketplaceCode", "sellerKey");

-- CreateIndex
CREATE INDEX "ProductOffer_productId_isBuyBox_idx" ON "ProductOffer"("productId", "isBuyBox");

-- CreateIndex
CREATE INDEX "ProductOffer_sellerId_lastSeenAt_idx" ON "ProductOffer"("sellerId", "lastSeenAt");

-- CreateIndex
CREATE UNIQUE INDEX "ProductOffer_marketplaceCode_productId_sellerId_conditionTy_key" ON "ProductOffer"("marketplaceCode", "productId", "sellerId", "conditionType", "fulfillmentChannel");

-- CreateIndex
CREATE INDEX "ReviewAuthor_marketplaceCode_displayName_idx" ON "ReviewAuthor"("marketplaceCode", "displayName");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewAuthor_marketplaceCode_authorKey_key" ON "ReviewAuthor"("marketplaceCode", "authorKey");

-- CreateIndex
CREATE INDEX "Review_productId_reviewedAt_idx" ON "Review"("productId", "reviewedAt");

-- CreateIndex
CREATE INDEX "Review_authorId_idx" ON "Review"("authorId");

-- CreateIndex
CREATE INDEX "Review_marketplaceCode_reviewedAt_idx" ON "Review"("marketplaceCode", "reviewedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Review_marketplaceCode_externalId_key" ON "Review"("marketplaceCode", "externalId");

-- AddForeignKey
ALTER TABLE "RawPage" ADD CONSTRAINT "RawPage_crawlJobId_fkey" FOREIGN KEY ("crawlJobId") REFERENCES "CrawlJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_parentProductId_fkey" FOREIGN KEY ("parentProductId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductCategory" ADD CONSTRAINT "ProductCategory_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductCategory" ADD CONSTRAINT "ProductCategory_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductOffer" ADD CONSTRAINT "ProductOffer_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductOffer" ADD CONSTRAINT "ProductOffer_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "Seller"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "ReviewAuthor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductReviewStat" ADD CONSTRAINT "ProductReviewStat_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

