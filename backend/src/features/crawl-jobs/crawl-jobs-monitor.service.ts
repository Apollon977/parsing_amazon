import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { presentCrawlJob } from './crawl-job.presenter';
import { CrawlJobsGateway } from './crawl-jobs.gateway';

const CRAWL_JOB_MONITOR_INTERVAL_MS = 1000;
const CRAWL_JOB_MONITOR_BATCH_SIZE = 100;

type CrawlJobCursor = {
  updatedAt: Date;
  id: bigint;
};

@Injectable()
export class CrawlJobsMonitorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CrawlJobsMonitorService.name);
  private intervalHandle?: NodeJS.Timeout;
  private cursor: CrawlJobCursor | null = null;
  private isPolling = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: CrawlJobsGateway,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.initializeCursor();

    this.intervalHandle = setInterval(() => {
      void this.pollUpdatedJobs();
    }, CRAWL_JOB_MONITOR_INTERVAL_MS);
  }

  onModuleDestroy(): void {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
    }
  }

  private async initializeCursor(): Promise<void> {
    const latestJob = await this.prisma.crawlJob.findFirst({
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        updatedAt: true,
      },
    });

    if (!latestJob) {
      this.cursor = null;
      return;
    }

    this.cursor = {
      updatedAt: latestJob.updatedAt,
      id: latestJob.id,
    };
  }

  private async pollUpdatedJobs(): Promise<void> {
    if (this.isPolling) {
      return;
    }

    this.isPolling = true;

    try {
      while (true) {
        const jobs = await this.prisma.crawlJob.findMany({
          where: this.buildCursorWhere(),
          orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
          take: CRAWL_JOB_MONITOR_BATCH_SIZE,
        });

        if (jobs.length === 0) {
          break;
        }

        for (const job of jobs) {
          this.gateway.emitJobUpdated(presentCrawlJob(job));
          this.cursor = {
            updatedAt: job.updatedAt,
            id: job.id,
          };
        }
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Unknown crawl job monitor error.';
      this.logger.error(`Could not broadcast crawl job updates: ${message}`);
    } finally {
      this.isPolling = false;
    }
  }

  private buildCursorWhere(): Prisma.CrawlJobWhereInput | undefined {
    if (!this.cursor) {
      return undefined;
    }

    return {
      OR: [
        {
          updatedAt: {
            gt: this.cursor.updatedAt,
          },
        },
        {
          updatedAt: this.cursor.updatedAt,
          id: {
            gt: this.cursor.id,
          },
        },
      ],
    };
  }
}
