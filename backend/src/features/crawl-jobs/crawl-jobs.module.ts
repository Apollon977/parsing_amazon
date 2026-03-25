import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma/prisma.module';
import { QueueModule } from '../../queue/queue.module';
import { CrawlJobsGateway } from './crawl-jobs.gateway';
import { CrawlJobsMonitorService } from './crawl-jobs-monitor.service';
import { CrawlJobsController } from './crawl-jobs.controller';
import { CrawlJobsService } from './crawl-jobs.service';

@Module({
  imports: [PrismaModule, QueueModule],
  controllers: [CrawlJobsController],
  providers: [CrawlJobsGateway, CrawlJobsMonitorService, CrawlJobsService],
})
export class CrawlJobsModule {}
