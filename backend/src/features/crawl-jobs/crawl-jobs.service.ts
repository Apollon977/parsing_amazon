import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CrawlJob, CrawlJobStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { QueueService } from '../../queue/queue.service';
import {
  ACTIVE_CRAWL_JOB_STATUSES,
  COMPLETED_CRAWL_JOB_STATUSES,
  FINISHED_CRAWL_JOB_STATUSES,
} from './crawl-job.constants';
import { presentCrawlJob } from './crawl-job.presenter';
import { CrawlJobsGateway } from './crawl-jobs.gateway';
import { resolveTargetKeyOrThrow } from './crawl-job-target-key';
import { CreateCrawlJobDto } from './dto/create-crawl-job.dto';
import { ListCrawlJobsDto } from './dto/list-crawl-jobs.dto';

@Injectable()
export class CrawlJobsService {
  private readonly logger = new Logger(CrawlJobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queueService: QueueService,
    private readonly configService: ConfigService,
    private readonly crawlJobsGateway: CrawlJobsGateway,
  ) {}

  async create(createCrawlJobDto: CreateCrawlJobDto) {
    const sourceUrl = createCrawlJobDto.sourceUrl.trim();

    if (!sourceUrl) {
      throw new BadRequestException('sourceUrl must not be empty.');
    }

    const targetKey = resolveTargetKeyOrThrow({
      type: createCrawlJobDto.type,
      sourceUrl,
      targetKey: createCrawlJobDto.targetKey,
    });

    this.logger.log(
      `Creating crawl job for ${createCrawlJobDto.type}. targetKey=${targetKey}, sourceUrl=${sourceUrl}`,
    );

    const job = await this.prisma.crawlJob.create({
      data: {
        marketplaceCode:
          createCrawlJobDto.marketplaceCode ??
          this.configService.get<string>('DEFAULT_MARKETPLACE_CODE', 'US'),
        type: createCrawlJobDto.type,
        targetType: createCrawlJobDto.targetType,
        sourceUrl,
        targetKey,
        payload: createCrawlJobDto.payload as Prisma.InputJsonValue | undefined,
        priority: createCrawlJobDto.priority ?? 100,
        parserVersion: createCrawlJobDto.parserVersion ?? 'v1',
      },
    });

    try {
      await this.queueService.publishCrawlJob(job);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Queue publish failed.';

      const failedJob = await this.prisma.crawlJob.update({
        where: { id: job.id },
        data: {
          status: CrawlJobStatus.FAILED,
          errorMessage: message,
        },
      });
      this.crawlJobsGateway.emitJobUpdated(presentCrawlJob(failedJob));

      throw new ServiceUnavailableException({
        message:
          'Crawl job was created but could not be published to RabbitMQ.',
        job: presentCrawlJob(failedJob),
      });
    }

    const response = presentCrawlJob(job);
    this.crawlJobsGateway.emitJobUpdated(response);
    this.logger.log(`Crawl job ${job.publicId} created and queued.`);

    return response;
  }

  async findOne(publicId: string) {
    const job = await this.prisma.crawlJob.findUnique({
      where: { publicId },
    });

    if (!job) {
      throw new NotFoundException(`Crawl job ${publicId} was not found.`);
    }

    return presentCrawlJob(job);
  }

  async findMany(query: ListCrawlJobsDto) {
    const jobs = await this.prisma.crawlJob.findMany({
      where: this.buildListWhere(query),
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: query.limit ?? 25,
    });

    return jobs.map((job) => presentCrawlJob(job));
  }

  async findResult(publicId: string) {
    const job = await this.prisma.crawlJob.findUnique({
      where: { publicId },
    });

    if (!job) {
      throw new NotFoundException(`Crawl job ${publicId} was not found.`);
    }

    this.logger.log(`Loading parsed result for crawl job ${publicId}.`);

    const descendants = await this.collectDescendantJobs(publicId);
    const pipelineJobIds = [job.id, ...descendants.map((item) => item.id)];
    const isListingJob =
      job.type === 'CATEGORY_PAGE' || job.type === 'SEARCH_RESULTS_PAGE';

    const [product, rawPages, discoveredProducts] = await Promise.all([
      this.prisma.product.findUnique({
        where: {
          marketplaceCode_asin: {
            marketplaceCode: job.marketplaceCode,
            asin: job.targetKey,
          },
        },
        include: {
          categories: {
            include: {
              category: true,
            },
            orderBy: [{ isPrimary: 'desc' }, { categoryId: 'asc' }],
          },
          offers: {
            include: {
              seller: true,
            },
            orderBy: [{ isBuyBox: 'desc' }, { lastSeenAt: 'desc' }],
            take: 20,
          },
          reviews: {
            include: {
              author: true,
            },
            orderBy: [{ reviewedAt: 'desc' }, { id: 'desc' }],
            take: 12,
          },
          reviewStats: true,
        },
      }),
      this.prisma.rawPage.findMany({
        where: {
          crawlJobId: {
            in: pipelineJobIds,
          },
        },
        orderBy: [{ fetchedAt: 'desc' }, { id: 'desc' }],
        take: 20,
      }),
      this.buildDiscoveredProducts(descendants, publicId, job.marketplaceCode),
    ]);

    const [rawPagesStoredCount, productOffersStoredCount, productReviewsStoredCount] =
      await Promise.all([
        this.prisma.rawPage.count({
          where: {
            crawlJobId: {
              in: pipelineJobIds,
            },
          },
        }),
        product
          ? this.prisma.productOffer.count({
              where: {
                productId: product.id,
              },
            })
          : Promise.resolve(0),
        product
          ? this.prisma.review.count({
              where: {
                productId: product.id,
              },
            })
          : Promise.resolve(0),
      ]);

    const pipeline = this.buildPipelineSummary(job, descendants);
    const pipelineJobs = descendants
      .slice(0, 24)
      .map((descendant) => this.presentPipelineJob(descendant));
    const offersStoredCount = isListingJob
      ? discoveredProducts.reduce(
          (total, item) => total + item.offersStoredCount,
          0,
        )
      : productOffersStoredCount;
    const reviewsReportedTotalCount = isListingJob
      ? discoveredProducts.reduce(
          (total, item) =>
            total + (item.reviewsReportedTotalCount ?? item.reviewsAvailableCount ?? 0),
          0,
        )
      : product?.reviewsCount ?? product?.reviewStats?.reviewsCount ?? 0;
    const reviewsStoredCount = isListingJob
      ? discoveredProducts.reduce(
          (total, item) => total + item.reviewsStoredCount,
          0,
        )
      : productReviewsStoredCount;
    const reviewsAvailableCount = isListingJob
      ? discoveredProducts.reduce(
          (total, item) => total + (item.reviewsAvailableCount ?? 0),
          0,
        )
      : Math.max(product?.reviewStats?.reviewsCount ?? 0, productReviewsStoredCount);

    return {
      job: presentCrawlJob(job),
      hasData:
        product !== null ||
        rawPages.length > 0 ||
        descendants.length > 0 ||
        discoveredProducts.length > 0,
      product:
        product === null
          ? null
          : {
              asin: product.asin,
              title: product.title,
              brand: product.brand,
              description: product.description,
              productUrl: product.productUrl,
              mainImageUrl: product.mainImageUrl,
              averageRating: decimalToString(product.averageRating),
              ratingsCount: product.ratingsCount,
              reviewsCount: product.reviewsCount,
              lastSeenAt: product.lastSeenAt?.toISOString() ?? null,
              categories: product.categories.map((item) => ({
                categoryKey: item.category.categoryKey,
                name: item.category.name,
                path: item.category.path,
                browseNodeId: item.category.browseNodeId,
                isPrimary: item.isPrimary,
              })),
              reviewStats: product.reviewStats
                ? {
                    reviewsCount: product.reviewStats.reviewsCount,
                    averageRating: decimalToString(
                      product.reviewStats.averageRating,
                    ),
                    rating1Count: product.reviewStats.rating1Count,
                    rating2Count: product.reviewStats.rating2Count,
                    rating3Count: product.reviewStats.rating3Count,
                    rating4Count: product.reviewStats.rating4Count,
                    rating5Count: product.reviewStats.rating5Count,
                    lastReviewAt:
                      product.reviewStats.lastReviewAt?.toISOString() ?? null,
                  }
                : null,
            },
      offers: product
        ? product.offers.map((offer) => ({
            id: offer.id.toString(),
            sellerKey: offer.seller.sellerKey,
            sellerName: offer.seller.name,
            sellerUrl: offer.seller.storeUrl,
            isBuyBox: offer.isBuyBox,
            conditionType: offer.conditionType,
            fulfillmentChannel: offer.fulfillmentChannel,
            priceAmount: decimalToString(offer.priceAmount),
            shippingAmount: decimalToString(offer.shippingAmount),
            currencyCode: offer.currencyCode,
            availabilityText: offer.availabilityText,
            shipsFromText: offer.shipsFromText,
            soldByText: offer.soldByText,
            lastSeenAt: offer.lastSeenAt.toISOString(),
          }))
        : [],
      reviews: product
        ? product.reviews.map((review) => ({
            id: review.id.toString(),
            externalId: review.externalId,
            rating: decimalToString(review.rating),
            title: review.title,
            body: review.body,
            reviewedAt: review.reviewedAt?.toISOString() ?? null,
            verifiedPurchase: review.verifiedPurchase,
            helpfulVotes: review.helpfulVotes,
            vineVoice: review.vineVoice,
            author: review.author
              ? {
                  authorKey: review.author.authorKey,
                  displayName: review.author.displayName,
                  profileUrl: review.author.profileUrl,
                }
              : null,
          }))
        : [],
      rawPages: rawPages.map((page) => ({
        id: page.id.toString(),
        pageType: page.pageType,
        sourceUrl: page.sourceUrl,
        canonicalUrl: page.canonicalUrl,
        storageKey: page.storageKey,
        httpStatus: page.httpStatus,
        fetchedAt: page.fetchedAt.toISOString(),
      })),
      summary: {
        rawPagesStoredCount,
        rawPagesShownCount: rawPages.length,
        rawPagesCount: rawPagesStoredCount,
        offersStoredCount,
        offersShownCount: isListingJob
          ? discoveredProducts.length
          : product?.offers.length ?? 0,
        offersCount: offersStoredCount,
        reviewsReportedTotalCount,
        reviewsAvailableCount,
        reviewsStoredCount,
        reviewsShownCount: isListingJob
          ? discoveredProducts.length
          : product?.reviews.length ?? 0,
        reviewsCount: reviewsAvailableCount,
        categoriesCount: isListingJob ? 1 : product?.categories.length ?? 0,
      },
      pipeline,
      pipelineJobs,
      discoveredProducts,
    };
  }

  private async collectDescendantJobs(publicId: string) {
    const descendants: CrawlJob[] = [];
    const visited = new Set<string>([publicId]);
    const queue = [publicId];

    while (queue.length > 0) {
      const parentJobPublicId = queue.shift();

      if (!parentJobPublicId) {
        continue;
      }

      const children = await this.prisma.crawlJob.findMany({
        where: {
          payload: {
            path: ['parentJobPublicId'],
            equals: parentJobPublicId,
          },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });

      for (const child of children) {
        descendants.push(child);

        if (!visited.has(child.publicId)) {
          visited.add(child.publicId);
          queue.push(child.publicId);
        }
      }
    }

    return descendants;
  }

  private buildPipelineSummary(job: { status: CrawlJobStatus }, descendants: Array<{
    status: CrawlJobStatus;
    type: string;
  }>) {
    const jobs = [{ status: job.status, type: 'ROOT' }, ...descendants];
    const totalJobsCount = jobs.length;
    const activeJobsCount = jobs.filter((item) =>
      ACTIVE_CRAWL_JOB_STATUSES.includes(item.status as (typeof ACTIVE_CRAWL_JOB_STATUSES)[number]),
    ).length;
    const completedJobsCount = jobs.filter(
      (item) => item.status === CrawlJobStatus.COMPLETED,
    ).length;
    const failedJobsCount = jobs.filter((item) => item.status === CrawlJobStatus.FAILED)
      .length;
    const retryingJobsCount = jobs.filter(
      (item) => item.status === CrawlJobStatus.RETRYING,
    ).length;
    const pendingJobsCount = jobs.filter((item) => item.status === CrawlJobStatus.PENDING)
      .length;
    const finishedJobsCount = jobs.filter((item) =>
      FINISHED_CRAWL_JOB_STATUSES.includes(item.status as (typeof FINISHED_CRAWL_JOB_STATUSES)[number]),
    ).length;
    const progressPercent =
      totalJobsCount > 0 ? Math.round((finishedJobsCount / totalJobsCount) * 100) : 0;

    return {
      totalJobsCount,
      activeJobsCount,
      completedJobsCount,
      failedJobsCount,
      retryingJobsCount,
      pendingJobsCount,
      progressPercent,
      hasActiveJobs: activeJobsCount > 0,
      productJobsCount: descendants.filter((item) => item.type === 'PRODUCT_PAGE').length,
      reviewJobsCount: descendants.filter((item) => item.type === 'PRODUCT_REVIEWS_PAGE')
        .length,
      offerJobsCount: descendants.filter((item) => item.type === 'OFFER_LISTING_PAGE')
        .length,
      categoryJobsCount: descendants.filter((item) => item.type === 'CATEGORY_PAGE').length,
      searchJobsCount: descendants.filter((item) => item.type === 'SEARCH_RESULTS_PAGE').length,
    };
  }

  private presentPipelineJob(job: CrawlJob) {
    const response = presentCrawlJob(job);

    return {
      publicId: response.publicId,
      type: response.type,
      status: response.status,
      targetKey: response.targetKey,
      sourceUrl: response.sourceUrl,
      progressPercent: response.progressPercent,
      statusMessage: response.statusMessage,
      title: response.resultSummary?.title ?? response.targetKey,
      updatedAt: response.updatedAt,
    };
  }

  private async buildDiscoveredProducts(
    descendants: CrawlJob[],
    publicId: string,
    marketplaceCode: string,
  ) {
    const productJobs = descendants
      .filter((item) => item.type === 'PRODUCT_PAGE')
      .filter((item) => {
        const payload = toObject(item.payload);
        return (
          stringOrNull(payload.rootJobPublicId) === publicId ||
          stringOrNull(payload.parentJobPublicId) === publicId
        );
      })
      .sort((left, right) => {
        const leftPosition = numberOrNull(toObject(left.payload).position) ?? Number.MAX_SAFE_INTEGER;
        const rightPosition =
          numberOrNull(toObject(right.payload).position) ?? Number.MAX_SAFE_INTEGER;

        if (leftPosition !== rightPosition) {
          return leftPosition - rightPosition;
        }

        return left.createdAt.getTime() - right.createdAt.getTime();
      });

    if (productJobs.length === 0) {
      return [];
    }

    const productRecords = await this.prisma.product.findMany({
      where: {
        marketplaceCode,
        asin: {
          in: [...new Set(productJobs.map((item) => item.targetKey))],
        },
      },
      include: {
        reviewStats: true,
        _count: {
          select: {
            offers: true,
            reviews: true,
            categories: true,
          },
        },
      },
    });
    const productRecordMap = new Map(
      productRecords.map((product) => [product.asin, product]),
    );

    return productJobs.map((item) => {
      const payload = toObject(item.payload);
      const response = presentCrawlJob(item);
      const productRecord = productRecordMap.get(item.targetKey);
      const reviewsReportedTotalCount =
        productRecord?.reviewsCount ?? response.resultSummary?.reviewsCount ?? null;
      const reviewsAvailableCount = Math.max(
        productRecord?.reviewStats?.reviewsCount ?? 0,
        productRecord?._count.reviews ?? 0,
      );
      const childJobs = descendants.filter(
        (descendant) =>
          stringOrNull(toObject(descendant.payload).parentJobPublicId) ===
          item.publicId,
      );
      const reviewJobs = childJobs.filter(
        (child) => child.type === 'PRODUCT_REVIEWS_PAGE',
      );
      const offerJobs = childJobs.filter(
        (child) => child.type === 'OFFER_LISTING_PAGE',
      );

      return {
        publicId: response.publicId,
        targetKey: response.targetKey,
        sourceUrl: response.sourceUrl,
        status: response.status,
        progressPercent: response.progressPercent,
        statusMessage: response.statusMessage,
        title:
          productRecord?.title ??
          response.resultSummary?.title ??
          stringOrNull(payload.discoveredTitle) ??
          response.targetKey,
        position: numberOrNull(payload.position),
        productUrl: productRecord?.productUrl ?? response.sourceUrl,
        mainImageUrl: productRecord?.mainImageUrl ?? null,
        brand: productRecord?.brand ?? null,
        averageRating: decimalToString(productRecord?.averageRating),
        categoriesCount: productRecord?._count.categories ?? 0,
        reviewsReportedTotalCount,
        reviewsAvailableCount:
          reviewsAvailableCount > 0 ? reviewsAvailableCount : reviewsReportedTotalCount,
        reviewsStoredCount: productRecord?._count.reviews ?? 0,
        offersStoredCount: productRecord?._count.offers ?? 0,
        reviewJobsCount: reviewJobs.length,
        reviewJobsCompletedCount: reviewJobs.filter(
          (reviewJob) => reviewJob.status === CrawlJobStatus.COMPLETED,
        ).length,
        reviewJobsActiveCount: reviewJobs.filter((reviewJob) =>
          ACTIVE_CRAWL_JOB_STATUSES.includes(
            reviewJob.status as (typeof ACTIVE_CRAWL_JOB_STATUSES)[number],
          ),
        ).length,
        reviewJobsFailedCount: reviewJobs.filter(
          (reviewJob) => reviewJob.status === CrawlJobStatus.FAILED,
        ).length,
        offerJobsCount: offerJobs.length,
        offerJobsCompletedCount: offerJobs.filter(
          (offerJob) => offerJob.status === CrawlJobStatus.COMPLETED,
        ).length,
        offerJobsActiveCount: offerJobs.filter((offerJob) =>
          ACTIVE_CRAWL_JOB_STATUSES.includes(
            offerJob.status as (typeof ACTIVE_CRAWL_JOB_STATUSES)[number],
          ),
        ).length,
        offerJobsFailedCount: offerJobs.filter(
          (offerJob) => offerJob.status === CrawlJobStatus.FAILED,
        ).length,
        updatedAt: response.updatedAt,
      };
    });
  }

  private buildListWhere(query: ListCrawlJobsDto): Prisma.CrawlJobWhereInput {
    switch (query.statusGroup) {
      case 'active':
        return {
          status: {
            in: [...ACTIVE_CRAWL_JOB_STATUSES],
          },
        };
      case 'completed':
        return {
          status: {
            in: [...COMPLETED_CRAWL_JOB_STATUSES],
          },
        };
      case 'finished':
        return {
          status: {
            in: [...FINISHED_CRAWL_JOB_STATUSES],
          },
        };
      default:
        return {};
    }
  }
}

function decimalToString(
  value: Prisma.Decimal | null | undefined,
): string | null {
  return value ? value.toString() : null;
}

function toObject(value: Prisma.JsonValue | null): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  return {};
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
