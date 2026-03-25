import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CrawlJob,
  CrawlJobStatus,
  CrawlJobType,
  CrawlTargetType,
  FulfillmentChannel,
  OfferCondition,
  Prisma,
  RawPageStorageProvider,
} from '@prisma/client';
import { PrismaService } from '../database/prisma/prisma.service';
import {
  mergeCrawlJobRuntimePayload,
  type CrawlJobResultSummary,
  type CrawlJobRuntimeLogLevel,
} from '../features/crawl-jobs/crawl-job-runtime';
import { QueueService } from '../queue/queue.service';
import type {
  CrawlJobDeadLetterPacket,
  CrawlJobDeadLetterReason,
  CrawlJobMessage,
} from '../queue/queue.types';
import type {
  AmazonCategoryExtraction,
  AmazonListingPageExtraction,
  AmazonOfferExtraction,
  AmazonOfferListingPageExtraction,
  AmazonProductPageExtraction,
  AmazonReviewAuthorExtraction,
  AmazonReviewExtraction,
  AmazonReviewsPageExtraction,
} from './extractors/amazon-extractor.types';
import { extractAmazonListingPage } from './extractors/amazon-listing-page.extractor';
import { extractAmazonOfferListingPage } from './extractors/amazon-offer-listing-page.extractor';
import { extractAmazonProductPage } from './extractors/amazon-product-page.extractor';
import { extractAmazonReviewsPage } from './extractors/amazon-reviews-page.extractor';
import {
  DEFAULT_RAW_PAGE_STORAGE_DIR,
  RAW_PAGE_TYPE_BY_JOB_TYPE,
} from './parser-worker.constants';
import {
  ACTIVE_CRAWL_JOB_STATUSES,
  buildOfferListingFollowUpPayload,
  buildOfferListingSourceUrl,
  buildListingPaginationFollowUpPayload,
  buildProductReviewsFollowUpPayload,
  buildProductReviewsSourceUrl,
  buildReviewsPaginationFollowUpPayload,
  shouldScheduleProductReviewsFollowUp,
} from './parser-worker.follow-up';
import {
  buildRetryDelayMs,
  DEFAULT_CRAWL_JOB_MAX_RETRIES,
  DEFAULT_CRAWL_JOB_RETRY_DELAY_MS,
  isRetryableParserWorkerError,
  resolveParserWorkerFailureCode,
} from './parser-worker.retry';
import { FetchPageResult, ParserModule } from './parser-worker.types';
import { OrphanedCrawlJobMessageError } from './parser-worker.errors';

@Injectable()
export class ParserWorkerService {
  private readonly logger = new Logger(ParserWorkerService.name);
  private parserModulePromise?: Promise<ParserModule>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly queueService: QueueService,
  ) {}

  async processJob(message: CrawlJobMessage): Promise<void> {
    let job: CrawlJob;

    try {
      job = await this.prisma.crawlJob.update({
        where: { publicId: message.publicId },
        data: {
          status: CrawlJobStatus.IN_PROGRESS,
          startedAt: new Date(),
          finishedAt: null,
          errorMessage: null,
          attempt: {
            increment: 1,
          },
        },
      });
    } catch (error) {
      if (isMissingCrawlJobUpdateError(error)) {
        throw new OrphanedCrawlJobMessageError(message.publicId);
      }

      throw error;
    }

    try {
      job = await this.updateJobRuntime(job, {
        progressPercent: 5,
        statusMessage: 'Задача получена worker-ом. Начинаем обработку.',
        logLevel: 'info',
        logMessage: 'RabbitMQ message received by parser worker.',
      });

      job = await this.updateJobRuntime(job, {
        progressPercent: 18,
        statusMessage: 'Загружаем HTML со страницы Amazon.',
        logLevel: 'info',
        logMessage: `Fetching ${job.type} from ${job.sourceUrl}`,
      });

      const page = await this.fetchPage(job);

      job = await this.updateJobRuntime(job, {
        progressPercent: 36,
        statusMessage: `HTML получен. HTTP ${page.status}. Сохраняем сырой ответ.`,
        logLevel: 'info',
        logMessage: `Fetched ${page.url} with HTTP ${page.status}.`,
      });

      const storedPage = await this.storeRawHtml(job, page);
      const fetchedAt = new Date();

      await this.createRawPageRecord(job, page, storedPage, fetchedAt);
      job = await this.updateJobRuntime(job, {
        progressPercent: 52,
        statusMessage:
          'Сырой HTML сохранен. Разбираем страницу и сохраняем сущности.',
        logLevel: 'info',
        logMessage: `Stored raw HTML at ${storedPage.storageKey}.`,
      });

      const resultSummary = await this.persistNormalizedData(job, page, fetchedAt);

      job = await this.updateJobRuntime(job, {
        progressPercent: 86,
        statusMessage:
          'Нормализованные данные записаны в Postgres. Завершаем задачу.',
        resultSummary,
        logLevel: 'info',
        logMessage: 'Normalized entities persisted successfully.',
      });

      job = await this.updateJobRuntime(job, {
        progressPercent: 100,
        statusMessage: 'Парсинг завершен. Результат сохранен в базе.',
        resultSummary,
        logLevel: 'info',
        logMessage: 'Job completed successfully.',
        data: {
          status: CrawlJobStatus.COMPLETED,
          finishedAt: new Date(),
          errorMessage: null,
        },
      });

      this.logger.log(
        `[${job.publicId}] Processed crawl job successfully with progress 100%.`,
      );
    } catch (error) {
      await this.handleJobFailure(job, message, error);
    }
  }

  async publishFailureHandlingDeadLetter(
    message: CrawlJobMessage,
    error: unknown,
  ): Promise<void> {
    const errorMessage =
      error instanceof Error ? error.message : 'Unknown worker error.';
    const failureCode = resolveParserWorkerFailureCode(error);
    const maxRetries = Number(
      this.configService.get<number>(
        'CRAWL_JOB_MAX_RETRIES',
        DEFAULT_CRAWL_JOB_MAX_RETRIES,
      ),
    );

    await this.queueService.publishDeadLetterPacket(
      {
        pattern: `dead-letter.${message.type.toLowerCase()}`,
        data: {
          failedAt: new Date().toISOString(),
          job: messageToDeadLetterJob(message),
          attempt: 0,
          maxRetries,
          delayMs: null,
          retryable: false,
          failureCode,
          errorMessage: `Failure handling error: ${errorMessage}`,
          deadLetterReason: 'FAILURE_HANDLING_ERROR',
        },
      },
      message.publicId,
    );
  }

  private async handleJobFailure(
    job: CrawlJob,
    message: CrawlJobMessage,
    error: unknown,
  ): Promise<void> {
    const errorMessage =
      error instanceof Error ? error.message : 'Unknown parser worker error.';
    const failureCode = resolveParserWorkerFailureCode(error);
    const maxRetries = Number(
      this.configService.get<number>(
        'CRAWL_JOB_MAX_RETRIES',
        DEFAULT_CRAWL_JOB_MAX_RETRIES,
      ),
    );
    const retryDelayBaseMs = Number(
      this.configService.get<number>(
        'CRAWL_JOB_RETRY_DELAY_MS',
        DEFAULT_CRAWL_JOB_RETRY_DELAY_MS,
      ),
    );
    const retryable = isRetryableParserWorkerError(error);
    const shouldRetry = retryable && job.attempt <= maxRetries;

    if (shouldRetry) {
      const retryDelayMs = buildRetryDelayMs(job.attempt, retryDelayBaseMs);
      const scheduledAt = new Date(Date.now() + retryDelayMs);
      const retryMessage = this.formatRetryErrorMessage(
        failureCode,
        errorMessage,
        job.attempt,
        maxRetries,
        retryDelayMs,
      );

      const retryJob = await this.updateJobRuntime(job, {
        statusMessage: retryMessage,
        logLevel: 'warn',
        logMessage: `Retry scheduled after ${failureCode}. Delay ${retryDelayMs}ms.`,
        data: {
          status: CrawlJobStatus.RETRYING,
          scheduledAt,
          finishedAt: null,
          errorMessage: retryMessage,
        },
      });

      try {
        await this.queueService.publishRetryCrawlJob(retryJob, {
          delayMs: retryDelayMs,
          failureCode,
          errorMessage,
          attempt: retryJob.attempt,
          maxRetries,
        });
      } catch (publishError) {
        const publishMessage =
          publishError instanceof Error
            ? publishError.message
            : 'Retry publish failed.';

        await this.updateJobRuntime(job, {
          statusMessage: `Не удалось отправить повторную попытку: ${publishMessage}`,
          logLevel: 'error',
          logMessage: `Retry publish failed: ${publishMessage}`,
          data: {
            status: CrawlJobStatus.FAILED,
            finishedAt: new Date(),
            errorMessage: `Retry publish failed after ${failureCode}: ${publishMessage}`,
          },
        });

        throw publishError;
      }

      this.logger.warn(
        `[${job.publicId}] Retrying after ${failureCode}. Attempt ${job.attempt} of ${maxRetries + 1}.`,
      );
      return;
    }

    const deadLetterReason: CrawlJobDeadLetterReason = retryable
      ? 'MAX_RETRIES_EXCEEDED'
      : 'NON_RETRIABLE_ERROR';
    const finalErrorMessage = this.formatFinalErrorMessage(
      failureCode,
      errorMessage,
      job.attempt,
      maxRetries,
      deadLetterReason,
    );

    const failedJob = await this.updateJobRuntime(job, {
      statusMessage: finalErrorMessage,
      logLevel: 'error',
      logMessage: `Job failed: ${finalErrorMessage}`,
      data: {
        status: CrawlJobStatus.FAILED,
        finishedAt: new Date(),
        errorMessage: finalErrorMessage,
      },
    });

    try {
      await this.queueService.publishDeadLetterPacket(
        this.buildDeadLetterPacket({
          job: failedJob,
          message,
          failureCode,
          errorMessage,
          retryable,
          maxRetries,
          delayMs: null,
          deadLetterReason,
        }),
        failedJob.publicId,
      );
    } catch (publishError) {
      const publishMessage =
        publishError instanceof Error
          ? publishError.message
          : 'Dead-letter publish failed.';

      await this.updateJobRuntime(failedJob, {
        statusMessage: `${finalErrorMessage}. Не удалось опубликовать сообщение в DLQ.`,
        logLevel: 'error',
        logMessage: `DLQ publish failed: ${publishMessage}`,
        data: {
          errorMessage: `${finalErrorMessage}. DLQ publish failed: ${publishMessage}`,
        },
      });

      throw publishError;
    }

    this.logger.error(`[${job.publicId}] Crawl job failed: ${finalErrorMessage}`);
  }

  private async fetchPage(job: CrawlJob): Promise<FetchPageResult> {
    const parserModule = await this.getParserModule();

    switch (job.type) {
      case 'PRODUCT_PAGE':
        return parserModule.fetchAmazonProductPage(job.targetKey);
      case 'PRODUCT_REVIEWS_PAGE':
        return parserModule.fetchAmazonPage(job.sourceUrl);
      case 'OFFER_LISTING_PAGE':
        return parserModule.fetchAmazonPage(job.sourceUrl);
      default:
        return parserModule.fetchAmazonPage(job.sourceUrl);
    }
  }

  private async storeRawHtml(job: CrawlJob, page: FetchPageResult) {
    const storageRoot = path.resolve(
      process.cwd(),
      this.configService.get<string>(
        'RAW_PAGE_STORAGE_DIR',
        DEFAULT_RAW_PAGE_STORAGE_DIR,
      ),
    );
    const now = new Date();
    const datePath = [
      now.getUTCFullYear().toString(),
      String(now.getUTCMonth() + 1).padStart(2, '0'),
      String(now.getUTCDate()).padStart(2, '0'),
    ];
    const directory = path.join(storageRoot, job.marketplaceCode, ...datePath);
    const fileName = `${job.publicId}.html`;
    const absolutePath = path.join(directory, fileName);
    const html = page.body;

    await mkdir(directory, { recursive: true });
    await writeFile(absolutePath, html, 'utf8');

    const relativePath = path
      .relative(process.cwd(), absolutePath)
      .split(path.sep)
      .join('/');

    return {
      storageKey: relativePath,
      byteSize: Buffer.byteLength(html, 'utf8'),
      sha256: createHash('sha256').update(html).digest('hex'),
    };
  }

  private async createRawPageRecord(
    job: CrawlJob,
    page: FetchPageResult,
    storedPage: {
      storageKey: string;
      byteSize: number;
      sha256: string;
    },
    fetchedAt: Date,
  ): Promise<void> {
    await this.prisma.rawPage.upsert({
      where: {
        storageProvider_storageKey: {
          storageProvider: RawPageStorageProvider.FILESYSTEM,
          storageKey: storedPage.storageKey,
        },
      },
      update: {
        crawlJobId: job.id,
        marketplaceCode: job.marketplaceCode,
        pageType: RAW_PAGE_TYPE_BY_JOB_TYPE[job.type],
        sourceUrl: job.sourceUrl,
        canonicalUrl: page.url,
        targetType: job.targetType,
        targetKey: job.targetKey,
        contentSha256: storedPage.sha256,
        contentType: 'text/html; charset=utf-8',
        byteSize: storedPage.byteSize,
        httpStatus: page.status,
        parserVersion: job.parserVersion,
        responseHeaders: page.headers as Prisma.InputJsonValue,
        fetchedAt,
      },
      create: {
        crawlJobId: job.id,
        marketplaceCode: job.marketplaceCode,
        pageType: RAW_PAGE_TYPE_BY_JOB_TYPE[job.type],
        sourceUrl: job.sourceUrl,
        canonicalUrl: page.url,
        targetType: job.targetType,
        targetKey: job.targetKey,
        storageProvider: RawPageStorageProvider.FILESYSTEM,
        storageKey: storedPage.storageKey,
        contentSha256: storedPage.sha256,
        contentType: 'text/html; charset=utf-8',
        byteSize: storedPage.byteSize,
        httpStatus: page.status,
        parserVersion: job.parserVersion,
        responseHeaders: page.headers as Prisma.InputJsonValue,
        fetchedAt,
      },
    });
  }

  private async persistNormalizedData(
    job: CrawlJob,
    page: FetchPageResult,
    seenAt: Date,
  ): Promise<CrawlJobResultSummary> {
    switch (job.type) {
      case 'PRODUCT_PAGE': {
        const extraction = extractAmazonProductPage({
          html: page.body,
          url: page.url,
          fallbackAsin: job.targetKey,
        });

        await this.persistProductPage(job, extraction, seenAt);
        const reviewsScheduled = await this.enqueueProductReviewsFollowUp(
          job,
          extraction,
        );
        const offersScheduled = await this.enqueueOfferListingFollowUp(
          job,
          extraction,
        );
        return {
          kind: 'product',
          title: extraction.title,
          subtitle: extraction.asin,
          productsDiscovered: null,
          categoriesCount: extraction.categories.length,
          offersCount: extraction.buyBoxOffer ? 1 : 0,
          sellersCount: extraction.buyBoxOffer ? 1 : 0,
          reviewsParsed: null,
          reviewsCount: extraction.reviewsCount ?? null,
          rawPagesCount: 1,
          currentPageNumber: null,
          nextPageScheduled: reviewsScheduled || offersScheduled,
        };
      }
      case 'PRODUCT_REVIEWS_PAGE': {
        const extraction = extractAmazonReviewsPage({
          html: page.body,
          url: page.url,
          fallbackAsin: job.targetKey,
        });

        await this.persistReviewsPage(job, extraction, seenAt);
        const nextPageScheduled = await this.enqueueReviewsPaginationFollowUp(
          job,
          extraction,
        );
        return {
          kind: 'reviews',
          title: `Отзывы ${extraction.asin}`,
          subtitle: `Страница ${extraction.currentPageNumber}`,
          productsDiscovered: null,
          categoriesCount: null,
          offersCount: null,
          sellersCount: null,
          reviewsParsed: extraction.reviews.length,
          reviewsCount: extraction.reviewsCount ?? null,
          rawPagesCount: 1,
          currentPageNumber: extraction.currentPageNumber,
          nextPageScheduled,
        };
      }
      case 'OFFER_LISTING_PAGE': {
        const extraction = extractAmazonOfferListingPage({
          html: page.body,
          url: page.url,
          fallbackAsin: job.targetKey,
        });

        await this.persistOfferListingPage(job, extraction, seenAt);
        return {
          kind: 'offers',
          title: `Продавцы ${extraction.asin}`,
          subtitle: extraction.productUrl ?? extraction.asin,
          productsDiscovered: null,
          categoriesCount: null,
          offersCount: extraction.offers.length,
          sellersCount: new Set(extraction.offers.map((item) => item.sellerKey))
            .size,
          reviewsParsed: null,
          reviewsCount: null,
          rawPagesCount: 1,
          currentPageNumber: null,
          nextPageScheduled: null,
        };
      }
      case 'CATEGORY_PAGE':
      case 'SEARCH_RESULTS_PAGE': {
        const extraction = extractAmazonListingPage({
          html: page.body,
          url: page.url,
        });

        if (job.type === 'CATEGORY_PAGE') {
          await this.persistCategoryListingPage(job, extraction);
        }

        const productsScheduled = await this.enqueueDiscoveredProductFollowUps(
          job,
          extraction,
        );
        const nextPageScheduled = await this.enqueueListingPaginationFollowUp(
          job,
          extraction,
        );

        return {
          kind: extraction.kind,
          title: extraction.title,
          subtitle:
            extraction.browseNodeId ??
            `Page ${extraction.currentPageNumber}`,
          productsDiscovered: extraction.products.length,
          categoriesCount: extraction.kind === 'category' ? 1 : null,
          offersCount: null,
          sellersCount: null,
          reviewsParsed: null,
          reviewsCount: null,
          rawPagesCount: 1,
          currentPageNumber: extraction.currentPageNumber,
          nextPageScheduled: nextPageScheduled || productsScheduled,
        };
      }
      default:
        await this.prisma.$transaction(async (tx) => {
          await this.upsertProductHeartbeat(tx, job, page, seenAt);
        });
        return {
          kind: 'generic',
          title: job.targetKey,
          subtitle: job.type,
          productsDiscovered: null,
          categoriesCount: null,
          offersCount: null,
          sellersCount: null,
          reviewsParsed: null,
          reviewsCount: null,
          rawPagesCount: 1,
          currentPageNumber: null,
          nextPageScheduled: null,
        };
    }
  }

  private async persistProductPage(
    job: CrawlJob,
    extraction: AmazonProductPageExtraction,
    seenAt: Date,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const product = await tx.product.upsert({
        where: {
          marketplaceCode_asin: {
            marketplaceCode: job.marketplaceCode,
            asin: extraction.asin,
          },
        },
        update: {
          title: extraction.title,
          productUrl: extraction.productUrl,
          lastSeenAt: seenAt,
          ...(extraction.brand ? { brand: extraction.brand } : {}),
          ...(extraction.description
            ? { description: extraction.description }
            : {}),
          ...(extraction.mainImageUrl
            ? { mainImageUrl: extraction.mainImageUrl }
            : {}),
          ...(extraction.averageRating
            ? { averageRating: extraction.averageRating }
            : {}),
          ...(typeof extraction.ratingsCount === 'number'
            ? { ratingsCount: extraction.ratingsCount }
            : {}),
          ...(typeof extraction.reviewsCount === 'number'
            ? { reviewsCount: extraction.reviewsCount }
            : {}),
        },
        create: {
          marketplaceCode: job.marketplaceCode,
          asin: extraction.asin,
          title: extraction.title,
          productUrl: extraction.productUrl,
          lastSeenAt: seenAt,
          ...(extraction.brand ? { brand: extraction.brand } : {}),
          ...(extraction.description
            ? { description: extraction.description }
            : {}),
          ...(extraction.mainImageUrl
            ? { mainImageUrl: extraction.mainImageUrl }
            : {}),
          ...(extraction.averageRating
            ? { averageRating: extraction.averageRating }
            : {}),
          ...(typeof extraction.ratingsCount === 'number'
            ? { ratingsCount: extraction.ratingsCount }
            : {}),
          ...(typeof extraction.reviewsCount === 'number'
            ? { reviewsCount: extraction.reviewsCount }
            : {}),
        },
      });

      await this.syncProductCategories(
        tx,
        job.marketplaceCode,
        product.id,
        extraction.categories,
        seenAt,
      );
      await this.syncBuyBoxOffer(
        tx,
        job.marketplaceCode,
        product.id,
        extraction.buyBoxOffer,
        seenAt,
      );
      await this.upsertProductReviewStat(
        tx,
        product.id,
        extraction.reviewsCount,
        extraction.averageRating,
        null,
      );
    });
  }

  private async enqueueProductReviewsFollowUp(
    job: CrawlJob,
    extraction: AmazonProductPageExtraction,
  ): Promise<boolean> {
    if (!shouldScheduleProductReviewsFollowUp(extraction.reviewsCount)) {
      this.logger.log(
        `Skipping reviews follow-up for ${extraction.asin}: product has no reviews.`,
      );
      return false;
    }

    const existingActiveJob = await this.prisma.crawlJob.findFirst({
      where: {
        marketplaceCode: job.marketplaceCode,
        type: CrawlJobType.PRODUCT_REVIEWS_PAGE,
        targetType: CrawlTargetType.REVIEWS,
        targetKey: extraction.asin,
        status: {
          in: [...ACTIVE_CRAWL_JOB_STATUSES],
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    if (existingActiveJob) {
      this.logger.log(
        `Skipping reviews follow-up for ${extraction.asin}: active job ${existingActiveJob.publicId} already exists.`,
      );
      return false;
    }

    const followUpJob = await this.prisma.crawlJob.create({
      data: {
        marketplaceCode: job.marketplaceCode,
        type: CrawlJobType.PRODUCT_REVIEWS_PAGE,
        targetType: CrawlTargetType.REVIEWS,
        sourceUrl: buildProductReviewsSourceUrl({
          asin: extraction.asin,
          sourceUrl: job.sourceUrl,
          productUrl: extraction.productUrl,
        }),
        targetKey: extraction.asin,
        payload: buildProductReviewsFollowUpPayload({
          publicId: job.publicId,
          sourceUrl: job.sourceUrl,
          targetKey: job.targetKey,
          ...this.resolveRootJobContext(job),
        }) as Prisma.InputJsonValue,
        priority: job.priority,
        parserVersion: job.parserVersion ?? 'v1',
      },
    });

    try {
      await this.queueService.publishCrawlJob(followUpJob);
      this.logger.log(
        `Scheduled reviews follow-up job ${followUpJob.publicId} for ASIN ${extraction.asin}.`,
      );
      return true;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Queue publish failed.';

      await this.prisma.crawlJob.update({
        where: { id: followUpJob.id },
        data: {
          status: CrawlJobStatus.FAILED,
          errorMessage: message,
          finishedAt: new Date(),
        },
      });

      this.logger.error(
        `Could not publish reviews follow-up job ${followUpJob.publicId}: ${message}`,
      );
      return false;
    }
  }

  private async enqueueOfferListingFollowUp(
    job: CrawlJob,
    extraction: AmazonProductPageExtraction,
  ): Promise<boolean> {
    if (!extraction.buyBoxOffer?.listingUrl) {
      this.logger.log(
        `Skipping offer listing follow-up for ${extraction.asin}: listing URL is missing.`,
      );
      return false;
    }

    const sourceUrl = buildOfferListingSourceUrl({
      asin: extraction.asin,
      sourceUrl: job.sourceUrl,
      listingUrl: extraction.buyBoxOffer.listingUrl,
    });

    const existingActiveJob = await this.prisma.crawlJob.findFirst({
      where: {
        marketplaceCode: job.marketplaceCode,
        type: CrawlJobType.OFFER_LISTING_PAGE,
        targetType: CrawlTargetType.OFFER_LISTING,
        sourceUrl,
        status: {
          in: [...ACTIVE_CRAWL_JOB_STATUSES],
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    if (existingActiveJob) {
      this.logger.log(
        `Skipping offer listing follow-up for ${extraction.asin}: active job ${existingActiveJob.publicId} already exists.`,
      );
      return false;
    }

    const followUpJob = await this.prisma.crawlJob.create({
      data: {
        marketplaceCode: job.marketplaceCode,
        type: CrawlJobType.OFFER_LISTING_PAGE,
        targetType: CrawlTargetType.OFFER_LISTING,
        sourceUrl,
        targetKey: extraction.asin,
        payload: buildOfferListingFollowUpPayload({
          publicId: job.publicId,
          sourceUrl: job.sourceUrl,
          targetKey: job.targetKey,
          ...this.resolveRootJobContext(job),
        }) as Prisma.InputJsonValue,
        priority: job.priority,
        parserVersion: job.parserVersion ?? 'v1',
      },
    });

    try {
      await this.queueService.publishCrawlJob(followUpJob);
      this.logger.log(
        `Scheduled offer listing follow-up job ${followUpJob.publicId} for ASIN ${extraction.asin}.`,
      );
      return true;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Queue publish failed.';

      await this.prisma.crawlJob.update({
        where: { id: followUpJob.id },
        data: {
          status: CrawlJobStatus.FAILED,
          errorMessage: message,
          finishedAt: new Date(),
        },
      });

      this.logger.error(
        `Could not publish offer listing follow-up job ${followUpJob.publicId}: ${message}`,
      );
      return false;
    }
  }

  private async enqueueReviewsPaginationFollowUp(
    job: CrawlJob,
    extraction: AmazonReviewsPageExtraction,
  ): Promise<boolean> {
    const nextPageUrl =
      extraction.nextPageUrl ??
      (await this.resolveImplicitNextReviewsPageUrl(job, extraction));

    if (!nextPageUrl) {
      this.logger.log(
        `Reviews pagination finished for ${extraction.asin}: no next page link found after page ${extraction.currentPageNumber}.`,
      );
      return false;
    }

    if (nextPageUrl === job.sourceUrl) {
      this.logger.warn(
        `Skipping reviews pagination follow-up for ${extraction.asin}: next page URL matches current page URL.`,
      );
      return false;
    }

    const existingActiveJob = await this.prisma.crawlJob.findFirst({
      where: {
        marketplaceCode: job.marketplaceCode,
        type: CrawlJobType.PRODUCT_REVIEWS_PAGE,
        targetType: CrawlTargetType.REVIEWS,
        sourceUrl: nextPageUrl,
        status: {
          in: [...ACTIVE_CRAWL_JOB_STATUSES],
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    if (existingActiveJob) {
      this.logger.log(
        `Skipping reviews pagination follow-up for ${extraction.asin}: active job ${existingActiveJob.publicId} already exists for ${extraction.nextPageUrl}.`,
      );
      return false;
    }

    const nextPageNumber = this.extractPageNumber(nextPageUrl);
    const followUpJob = await this.prisma.crawlJob.create({
      data: {
        marketplaceCode: job.marketplaceCode,
        type: CrawlJobType.PRODUCT_REVIEWS_PAGE,
        targetType: CrawlTargetType.REVIEWS,
        sourceUrl: nextPageUrl,
        targetKey: extraction.asin,
        payload: buildReviewsPaginationFollowUpPayload({
          publicId: job.publicId,
          sourceUrl: job.sourceUrl,
          targetKey: job.targetKey,
          ...this.resolveRootJobContext(job),
          currentPageNumber: extraction.currentPageNumber,
          nextPageNumber,
          nextPageUrl,
        }) as Prisma.InputJsonValue,
        priority: job.priority,
        parserVersion: job.parserVersion ?? 'v1',
      },
    });

    try {
      await this.queueService.publishCrawlJob(followUpJob);
      this.logger.log(
        `Scheduled reviews pagination job ${followUpJob.publicId} for ASIN ${extraction.asin} -> ${nextPageUrl}.`,
      );
      return true;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Queue publish failed.';

      await this.prisma.crawlJob.update({
        where: { id: followUpJob.id },
        data: {
          status: CrawlJobStatus.FAILED,
          errorMessage: message,
          finishedAt: new Date(),
        },
      });

      this.logger.error(
        `Could not publish reviews pagination job ${followUpJob.publicId}: ${message}`,
      );
      return false;
    }
  }

  private async resolveImplicitNextReviewsPageUrl(
    job: CrawlJob,
    extraction: AmazonReviewsPageExtraction,
  ): Promise<string | null> {
    if (extraction.reviews.length === 0) {
      return null;
    }

    const product = await this.prisma.product.findUnique({
      where: {
        marketplaceCode_asin: {
          marketplaceCode: job.marketplaceCode,
          asin: extraction.asin,
        },
      },
      select: {
        reviewsCount: true,
      },
    });
    const knownReviewsCount = product?.reviewsCount ?? null;

    if (
      typeof knownReviewsCount !== 'number' ||
      extraction.currentPageNumber * extraction.reviews.length >= knownReviewsCount
    ) {
      return null;
    }

    try {
      const nextUrl = new URL(job.sourceUrl);
      nextUrl.searchParams.set(
        'pageNumber',
        String(extraction.currentPageNumber + 1),
      );
      return nextUrl.toString();
    } catch {
      return null;
    }
  }

  private async enqueueDiscoveredProductFollowUps(
    job: CrawlJob,
    extraction: AmazonListingPageExtraction,
  ): Promise<boolean> {
    let scheduledCount = 0;

    for (const product of extraction.products) {
      const existingActiveJob = await this.prisma.crawlJob.findFirst({
        where: {
          marketplaceCode: job.marketplaceCode,
          type: CrawlJobType.PRODUCT_PAGE,
          targetType: CrawlTargetType.PRODUCT,
          targetKey: product.asin,
          status: {
            in: [...ACTIVE_CRAWL_JOB_STATUSES],
          },
        },
        orderBy: {
          createdAt: 'desc',
        },
      });

      if (existingActiveJob) {
        continue;
      }

      const followUpJob = await this.prisma.crawlJob.create({
        data: {
          marketplaceCode: job.marketplaceCode,
          type: CrawlJobType.PRODUCT_PAGE,
          targetType: CrawlTargetType.PRODUCT,
          sourceUrl: product.productUrl,
          targetKey: product.asin,
          payload: {
            trigger:
              job.type === CrawlJobType.CATEGORY_PAGE
                ? 'category-product-discovery-follow-up'
                : 'search-product-discovery-follow-up',
            parentJobPublicId: job.publicId,
            parentSourceUrl: job.sourceUrl,
            parentTargetKey: job.targetKey,
            ...this.resolveRootJobContext(job),
            position: product.position,
            discoveredTitle: product.title,
          } as Prisma.InputJsonValue,
          priority: job.priority,
          parserVersion: job.parserVersion ?? 'v1',
        },
      });

      try {
        await this.queueService.publishCrawlJob(followUpJob);
        scheduledCount += 1;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Queue publish failed.';

        await this.prisma.crawlJob.update({
          where: { id: followUpJob.id },
          data: {
            status: CrawlJobStatus.FAILED,
            errorMessage: message,
            finishedAt: new Date(),
          },
        });

        this.logger.error(
          `Could not publish discovered product job ${followUpJob.publicId}: ${message}`,
        );
      }
    }

    if (scheduledCount > 0) {
      this.logger.log(
        `Scheduled ${scheduledCount} discovered product jobs from ${job.type} ${job.publicId}.`,
      );
    }

    return scheduledCount > 0;
  }

  private async enqueueListingPaginationFollowUp(
    job: CrawlJob,
    extraction: AmazonListingPageExtraction,
  ): Promise<boolean> {
    if (!extraction.nextPageUrl) {
      return false;
    }

    const existingActiveJob = await this.prisma.crawlJob.findFirst({
      where: {
        marketplaceCode: job.marketplaceCode,
        type: job.type,
        targetType: job.targetType,
        sourceUrl: extraction.nextPageUrl,
        status: {
          in: [...ACTIVE_CRAWL_JOB_STATUSES],
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    if (existingActiveJob) {
      return false;
    }

    const nextPageNumber = this.extractPageNumber(extraction.nextPageUrl);
    const followUpJob = await this.prisma.crawlJob.create({
      data: {
        marketplaceCode: job.marketplaceCode,
        type: job.type,
        targetType: job.targetType,
        sourceUrl: extraction.nextPageUrl,
        targetKey: job.targetKey,
        payload: buildListingPaginationFollowUpPayload({
          publicId: job.publicId,
          sourceUrl: job.sourceUrl,
          targetKey: job.targetKey,
          ...this.resolveRootJobContext(job),
          currentPageNumber: extraction.currentPageNumber,
          nextPageNumber,
          nextPageUrl: extraction.nextPageUrl,
          trigger:
            job.type === CrawlJobType.CATEGORY_PAGE
              ? 'category-pagination-follow-up'
              : 'search-pagination-follow-up',
        }) as Prisma.InputJsonValue,
        priority: job.priority,
        parserVersion: job.parserVersion ?? 'v1',
      },
    });

    try {
      await this.queueService.publishCrawlJob(followUpJob);
      this.logger.log(
        `Scheduled listing pagination job ${followUpJob.publicId} for ${extraction.nextPageUrl}.`,
      );
      return true;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Queue publish failed.';

      await this.prisma.crawlJob.update({
        where: { id: followUpJob.id },
        data: {
          status: CrawlJobStatus.FAILED,
          errorMessage: message,
          finishedAt: new Date(),
        },
      });

      this.logger.error(
        `Could not publish listing pagination job ${followUpJob.publicId}: ${message}`,
      );
      return false;
    }
  }

  private async persistReviewsPage(
    job: CrawlJob,
    extraction: AmazonReviewsPageExtraction,
    seenAt: Date,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const product = await tx.product.upsert({
        where: {
          marketplaceCode_asin: {
            marketplaceCode: job.marketplaceCode,
            asin: extraction.asin,
          },
        },
        update: {
          lastSeenAt: seenAt,
          productUrl:
            extraction.productUrl ??
            `https://www.amazon.com/dp/${extraction.asin}`,
          ...(extraction.averageRating
            ? { averageRating: extraction.averageRating }
            : {}),
          ...(typeof extraction.reviewsCount === 'number'
            ? { reviewsCount: extraction.reviewsCount }
            : {}),
        },
        create: {
          marketplaceCode: job.marketplaceCode,
          asin: extraction.asin,
          title: `Amazon product ${extraction.asin}`,
          lastSeenAt: seenAt,
          productUrl:
            extraction.productUrl ??
            `https://www.amazon.com/dp/${extraction.asin}`,
          ...(extraction.averageRating
            ? { averageRating: extraction.averageRating }
            : {}),
          ...(typeof extraction.reviewsCount === 'number'
            ? { reviewsCount: extraction.reviewsCount }
            : {}),
        },
      });
      const lastReviewAt = await this.upsertReviews(
        tx,
        job.marketplaceCode,
        product.id,
        extraction.reviews,
        seenAt,
      );

      await this.upsertProductReviewStat(
        tx,
        product.id,
        extraction.reviewsCount ??
          (extraction.reviews.length > 0 ? extraction.reviews.length : null),
        extraction.averageRating,
        lastReviewAt,
      );
    });
  }

  private async persistOfferListingPage(
    job: CrawlJob,
    extraction: AmazonOfferListingPageExtraction,
    seenAt: Date,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const product = await tx.product.upsert({
        where: {
          marketplaceCode_asin: {
            marketplaceCode: job.marketplaceCode,
            asin: extraction.asin,
          },
        },
        update: {
          lastSeenAt: seenAt,
          productUrl:
            extraction.productUrl ??
            `https://www.amazon.com/dp/${extraction.asin}`,
        },
        create: {
          marketplaceCode: job.marketplaceCode,
          asin: extraction.asin,
          title: `Amazon product ${extraction.asin}`,
          lastSeenAt: seenAt,
          productUrl:
            extraction.productUrl ??
            `https://www.amazon.com/dp/${extraction.asin}`,
        },
      });

      await this.syncOffers(
        tx,
        job.marketplaceCode,
        product.id,
        extraction.offers,
        seenAt,
      );
    });
  }

  private async persistCategoryListingPage(
    job: CrawlJob,
    extraction: AmazonListingPageExtraction,
  ): Promise<void> {
    await this.prisma.category.upsert({
      where: {
        marketplaceCode_categoryKey: {
          marketplaceCode: job.marketplaceCode,
          categoryKey: extraction.categoryKey,
        },
      },
      update: {
        browseNodeId: extraction.browseNodeId,
        name: extraction.title,
        path: extraction.canonicalUrl,
      },
      create: {
        marketplaceCode: job.marketplaceCode,
        categoryKey: extraction.categoryKey,
        browseNodeId: extraction.browseNodeId,
        name: extraction.title,
        path: extraction.canonicalUrl,
      },
    });
  }

  private async upsertProductHeartbeat(
    tx: Prisma.TransactionClient,
    job: CrawlJob,
    page: FetchPageResult,
    seenAt: Date,
  ): Promise<void> {
    if (!['PRODUCT', 'REVIEWS', 'OFFER_LISTING'].includes(job.targetType)) {
      return;
    }

    const title = this.extractTitle(page.body);

    await tx.product.upsert({
      where: {
        marketplaceCode_asin: {
          marketplaceCode: job.marketplaceCode,
          asin: job.targetKey,
        },
      },
      update: {
        productUrl: page.url,
        title: title ?? `Amazon product ${job.targetKey}`,
        lastSeenAt: seenAt,
      },
      create: {
        marketplaceCode: job.marketplaceCode,
        asin: job.targetKey,
        title: title ?? `Amazon product ${job.targetKey}`,
        productUrl: page.url,
        lastSeenAt: seenAt,
      },
    });
  }

  private async syncProductCategories(
    tx: Prisma.TransactionClient,
    marketplaceCode: string,
    productId: bigint,
    categories: AmazonCategoryExtraction[],
    seenAt: Date,
  ): Promise<void> {
    if (categories.length === 0) {
      return;
    }

    await tx.productCategory.updateMany({
      where: { productId },
      data: { isPrimary: false },
    });

    let parentId: bigint | null = null;

    for (const category of categories) {
      const categoryRecord: { id: bigint } = await tx.category.upsert({
        where: {
          marketplaceCode_categoryKey: {
            marketplaceCode,
            categoryKey: category.categoryKey,
          },
        },
        update: {
          name: category.name,
          parentId,
          ...(category.browseNodeId
            ? { browseNodeId: category.browseNodeId }
            : {}),
          ...(category.slug ? { slug: category.slug } : {}),
          ...(category.path ? { path: category.path } : {}),
          ...(typeof category.depth === 'number'
            ? { depth: category.depth }
            : {}),
        },
        create: {
          marketplaceCode,
          categoryKey: category.categoryKey,
          name: category.name,
          parentId,
          ...(category.browseNodeId
            ? { browseNodeId: category.browseNodeId }
            : {}),
          ...(category.slug ? { slug: category.slug } : {}),
          ...(category.path ? { path: category.path } : {}),
          ...(typeof category.depth === 'number'
            ? { depth: category.depth }
            : {}),
        },
      });

      await tx.productCategory.upsert({
        where: {
          productId_categoryId: {
            productId,
            categoryId: categoryRecord.id,
          },
        },
        update: {
          isPrimary: category.isPrimary,
          lastSeenAt: seenAt,
        },
        create: {
          productId,
          categoryId: categoryRecord.id,
          isPrimary: category.isPrimary,
          lastSeenAt: seenAt,
        },
      });

      parentId = categoryRecord.id;
    }
  }

  private async syncBuyBoxOffer(
    tx: Prisma.TransactionClient,
    marketplaceCode: string,
    productId: bigint,
    offer: AmazonOfferExtraction | null,
    seenAt: Date,
  ): Promise<void> {
    if (!offer) {
      return;
    }

    await tx.productOffer.updateMany({
      where: {
        marketplaceCode,
        productId,
        isBuyBox: true,
      },
      data: {
        isBuyBox: false,
      },
    });

    await this.upsertOffer(tx, marketplaceCode, productId, offer, seenAt);
  }

  private async syncOffers(
    tx: Prisma.TransactionClient,
    marketplaceCode: string,
    productId: bigint,
    offers: AmazonOfferExtraction[],
    seenAt: Date,
  ): Promise<void> {
    for (const offer of offers) {
      await this.upsertOffer(tx, marketplaceCode, productId, offer, seenAt);
    }
  }

  private async upsertOffer(
    tx: Prisma.TransactionClient,
    marketplaceCode: string,
    productId: bigint,
    offer: AmazonOfferExtraction,
    seenAt: Date,
  ): Promise<void> {
    const seller: { id: bigint } = await tx.seller.upsert({
      where: {
        marketplaceCode_sellerKey: {
          marketplaceCode,
          sellerKey: offer.sellerKey,
        },
      },
      update: {
        name: offer.sellerName,
        lastSeenAt: seenAt,
        ...(offer.sellerUrl ? { storeUrl: offer.sellerUrl } : {}),
        ...(offer.sellerRatingPercent
          ? { ratingPercent: offer.sellerRatingPercent }
          : {}),
        ...(typeof offer.sellerRatingsCount === 'number'
          ? { ratingsCount: offer.sellerRatingsCount }
          : {}),
      },
      create: {
        marketplaceCode,
        sellerKey: offer.sellerKey,
        name: offer.sellerName,
        lastSeenAt: seenAt,
        ...(offer.sellerUrl ? { storeUrl: offer.sellerUrl } : {}),
        ...(offer.sellerRatingPercent
          ? { ratingPercent: offer.sellerRatingPercent }
          : {}),
        ...(typeof offer.sellerRatingsCount === 'number'
          ? { ratingsCount: offer.sellerRatingsCount }
          : {}),
      },
    });

    await tx.productOffer.upsert({
      where: {
        marketplaceCode_productId_sellerId_conditionType_fulfillmentChannel: {
          marketplaceCode,
          productId,
          sellerId: seller.id,
          conditionType: offer.conditionType ?? OfferCondition.UNKNOWN,
          fulfillmentChannel:
            offer.fulfillmentChannel ?? FulfillmentChannel.UNKNOWN,
        },
      },
      update: {
        lastSeenAt: seenAt,
        ...(offer.isBuyBox ? { isBuyBox: true } : {}),
        ...(offer.listingUrl ? { listingUrl: offer.listingUrl } : {}),
        ...(offer.currencyCode ? { currencyCode: offer.currencyCode } : {}),
        ...(offer.priceAmount ? { priceAmount: offer.priceAmount } : {}),
        ...(offer.shippingAmount
          ? { shippingAmount: offer.shippingAmount }
          : {}),
        ...(offer.availabilityText
          ? { availabilityText: offer.availabilityText }
          : {}),
        ...(offer.shipsFromText ? { shipsFromText: offer.shipsFromText } : {}),
        ...(offer.soldByText ? { soldByText: offer.soldByText } : {}),
      },
      create: {
        marketplaceCode,
        productId,
        sellerId: seller.id,
        conditionType: offer.conditionType ?? OfferCondition.UNKNOWN,
        fulfillmentChannel:
          offer.fulfillmentChannel ?? FulfillmentChannel.UNKNOWN,
        lastSeenAt: seenAt,
        isBuyBox: offer.isBuyBox,
        ...(offer.listingUrl ? { listingUrl: offer.listingUrl } : {}),
        ...(offer.currencyCode ? { currencyCode: offer.currencyCode } : {}),
        ...(offer.priceAmount ? { priceAmount: offer.priceAmount } : {}),
        ...(offer.shippingAmount
          ? { shippingAmount: offer.shippingAmount }
          : {}),
        ...(offer.availabilityText
          ? { availabilityText: offer.availabilityText }
          : {}),
        ...(offer.shipsFromText ? { shipsFromText: offer.shipsFromText } : {}),
        ...(offer.soldByText ? { soldByText: offer.soldByText } : {}),
      },
    });
  }

  private async upsertReviews(
    tx: Prisma.TransactionClient,
    marketplaceCode: string,
    productId: bigint,
    reviews: AmazonReviewExtraction[],
    seenAt: Date,
  ): Promise<Date | null> {
    let lastReviewAt: Date | null = null;

    for (const review of reviews) {
      const authorId = review.author
        ? await this.upsertReviewAuthor(tx, marketplaceCode, review.author)
        : null;

      await tx.review.upsert({
        where: {
          marketplaceCode_externalId: {
            marketplaceCode,
            externalId: review.externalId,
          },
        },
        update: {
          productId,
          rating: review.rating,
          lastSeenAt: seenAt,
          helpfulVotes: review.helpfulVotes,
          verifiedPurchase: review.verifiedPurchase,
          vineVoice: review.vineVoice,
          isDeleted: false,
          ...(review.title ? { title: review.title } : {}),
          ...(review.body ? { body: review.body } : {}),
          ...(review.reviewedAt ? { reviewedAt: review.reviewedAt } : {}),
          ...(authorId !== null ? { authorId } : {}),
        },
        create: {
          marketplaceCode,
          externalId: review.externalId,
          productId,
          rating: review.rating,
          lastSeenAt: seenAt,
          helpfulVotes: review.helpfulVotes,
          verifiedPurchase: review.verifiedPurchase,
          vineVoice: review.vineVoice,
          ...(review.title ? { title: review.title } : {}),
          ...(review.body ? { body: review.body } : {}),
          ...(review.reviewedAt ? { reviewedAt: review.reviewedAt } : {}),
          ...(authorId !== null ? { authorId } : {}),
        },
      });

      if (
        review.reviewedAt &&
        (!lastReviewAt || review.reviewedAt.getTime() > lastReviewAt.getTime())
      ) {
        lastReviewAt = review.reviewedAt;
      }
    }

    return lastReviewAt;
  }

  private async upsertReviewAuthor(
    tx: Prisma.TransactionClient,
    marketplaceCode: string,
    author: AmazonReviewAuthorExtraction,
  ): Promise<bigint> {
    const authorRecord: { id: bigint } = await tx.reviewAuthor.upsert({
      where: {
        marketplaceCode_authorKey: {
          marketplaceCode,
          authorKey: author.authorKey,
        },
      },
      update: {
        displayName: author.displayName,
        ...(author.profileUrl ? { profileUrl: author.profileUrl } : {}),
      },
      create: {
        marketplaceCode,
        authorKey: author.authorKey,
        displayName: author.displayName,
        ...(author.profileUrl ? { profileUrl: author.profileUrl } : {}),
      },
    });

    return authorRecord.id;
  }

  private async upsertProductReviewStat(
    tx: Prisma.TransactionClient,
    productId: bigint,
    reviewsCount: number | null,
    averageRating: string | null,
    lastReviewAt: Date | null,
  ): Promise<void> {
    if (typeof reviewsCount !== 'number' && !averageRating && !lastReviewAt) {
      return;
    }

    await tx.productReviewStat.upsert({
      where: { productId },
      update: {
        ...(typeof reviewsCount === 'number' ? { reviewsCount } : {}),
        ...(averageRating ? { averageRating } : {}),
        ...(lastReviewAt ? { lastReviewAt } : {}),
      },
      create: {
        productId,
        ...(typeof reviewsCount === 'number' ? { reviewsCount } : {}),
        ...(averageRating ? { averageRating } : {}),
        ...(lastReviewAt ? { lastReviewAt } : {}),
      },
    });
  }

  private async updateJobRuntime(
    job: CrawlJob,
    params: {
      progressPercent?: number | null;
      statusMessage?: string | null;
      resultSummary?: CrawlJobResultSummary | null;
      logMessage?: string;
      logLevel?: CrawlJobRuntimeLogLevel;
      data?: Prisma.CrawlJobUpdateInput;
    },
  ): Promise<CrawlJob> {
    const nextPayload = mergeCrawlJobRuntimePayload(job.payload, {
      ...(Object.prototype.hasOwnProperty.call(params, 'progressPercent')
        ? { progressPercent: params.progressPercent ?? null }
        : {}),
      ...(Object.prototype.hasOwnProperty.call(params, 'statusMessage')
        ? { statusMessage: params.statusMessage ?? null }
        : {}),
      ...(Object.prototype.hasOwnProperty.call(params, 'resultSummary')
        ? { resultSummary: params.resultSummary ?? null }
        : {}),
      ...(params.logMessage
        ? {
            appendLog: {
              at: new Date().toISOString(),
              level: params.logLevel ?? 'info',
              message: params.logMessage,
            },
          }
        : {}),
    });

    const nextJob = await this.prisma.crawlJob.update({
      where: { id: job.id },
      data: {
        payload: nextPayload,
        ...(params.data ?? {}),
      },
    });

    if (params.logMessage) {
      const prefixedMessage = `[${job.publicId}] ${params.logMessage}`;

      if (params.logLevel === 'error') {
        this.logger.error(prefixedMessage);
      } else if (params.logLevel === 'warn') {
        this.logger.warn(prefixedMessage);
      } else {
        this.logger.log(prefixedMessage);
      }
    }

    return nextJob;
  }

  private buildDeadLetterPacket(params: {
    job: CrawlJob;
    message: CrawlJobMessage;
    failureCode: string;
    errorMessage: string;
    retryable: boolean;
    maxRetries: number;
    delayMs: number | null;
    deadLetterReason: CrawlJobDeadLetterReason;
  }): CrawlJobDeadLetterPacket {
    return {
      pattern: `dead-letter.${params.message.type.toLowerCase()}`,
      data: {
        failedAt: new Date().toISOString(),
        job: messageToDeadLetterJob(params.message),
        attempt: params.job.attempt,
        maxRetries: params.maxRetries,
        delayMs: params.delayMs,
        retryable: params.retryable,
        failureCode: params.failureCode,
        errorMessage: params.errorMessage,
        deadLetterReason: params.deadLetterReason,
      },
    };
  }

  private formatRetryErrorMessage(
    failureCode: string,
    errorMessage: string,
    currentAttempt: number,
    maxRetries: number,
    retryDelayMs: number,
  ): string {
    return `${failureCode}: ${errorMessage}. Retry ${currentAttempt} of ${maxRetries} scheduled in ${retryDelayMs}ms.`;
  }

  private formatFinalErrorMessage(
    failureCode: string,
    errorMessage: string,
    currentAttempt: number,
    maxRetries: number,
    deadLetterReason: CrawlJobDeadLetterReason,
  ): string {
    if (deadLetterReason === 'MAX_RETRIES_EXCEEDED') {
      return `${failureCode}: ${errorMessage}. Max retries exceeded after attempt ${currentAttempt} of ${maxRetries + 1}.`;
    }

    return `${failureCode}: ${errorMessage}. Marked as failed without retry after attempt ${currentAttempt}.`;
  }

  private resolveRootJobContext(job: CrawlJob): {
    rootJobPublicId: string;
    rootJobType: string;
  } {
    const payload =
      job.payload && typeof job.payload === 'object' && !Array.isArray(job.payload)
        ? (job.payload as Record<string, unknown>)
        : {};
    const rootJobPublicId =
      typeof payload.rootJobPublicId === 'string' &&
      payload.rootJobPublicId.trim().length > 0
        ? payload.rootJobPublicId
        : job.publicId;
    const rootJobType =
      typeof payload.rootJobType === 'string' && payload.rootJobType.trim().length > 0
        ? payload.rootJobType
        : job.type;

    return {
      rootJobPublicId,
      rootJobType,
    };
  }

  private extractTitle(html: string): string | null {
    const titleMatch = html.match(/<title>(.*?)<\/title>/i);

    if (!titleMatch?.[1]) {
      return null;
    }

    return titleMatch[1].replace(/\s+/g, ' ').trim().slice(0, 1024);
  }

  private extractPageNumber(url: string): number | null {
    try {
      const parsedUrl = new URL(url);
      const rawValue = parsedUrl.searchParams.get('pageNumber');

      if (!rawValue) {
        return null;
      }

      const parsed = Number.parseInt(rawValue, 10);
      return Number.isNaN(parsed) ? null : parsed;
    } catch {
      return null;
    }
  }

  private async getParserModule(): Promise<ParserModule> {
    if (!this.parserModulePromise) {
      const parserPath = pathToFileURL(
        path.resolve(process.cwd(), '..', 'parser', 'index.js'),
      ).href;

      this.parserModulePromise = import(parserPath) as Promise<ParserModule>;
    }

    return this.parserModulePromise;
  }
}

function messageToDeadLetterJob(message: CrawlJobMessage): CrawlJobMessage {
  return {
    jobId: message.jobId,
    publicId: message.publicId,
    marketplaceCode: message.marketplaceCode,
    type: message.type,
    targetType: message.targetType,
    targetKey: message.targetKey,
    sourceUrl: message.sourceUrl,
    parserVersion: message.parserVersion,
  };
}

function isMissingCrawlJobUpdateError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2025'
  );
}
