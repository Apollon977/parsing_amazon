import { Controller, Logger } from '@nestjs/common';
import { Ctx, EventPattern, Payload, RmqContext } from '@nestjs/microservices';
import type { CrawlJobMessage } from '../queue/queue.types';
import { ParserWorkerService } from './parser-worker.service';
import { OrphanedCrawlJobMessageError } from './parser-worker.errors';

@Controller()
export class ParserWorkerController {
  private readonly logger = new Logger(ParserWorkerController.name);

  constructor(private readonly parserWorkerService: ParserWorkerService) {}

  @EventPattern('amazon.crawl.product-page')
  async handleProductPage(
    @Payload() message: CrawlJobMessage,
    @Ctx() context: RmqContext,
  ) {
    await this.handleMessage(message, context);
  }

  @EventPattern('amazon.crawl.product-reviews-page')
  async handleProductReviewsPage(
    @Payload() message: CrawlJobMessage,
    @Ctx() context: RmqContext,
  ) {
    await this.handleMessage(message, context);
  }

  @EventPattern('amazon.crawl.offer-listing-page')
  async handleOfferListingPage(
    @Payload() message: CrawlJobMessage,
    @Ctx() context: RmqContext,
  ) {
    await this.handleMessage(message, context);
  }

  @EventPattern('amazon.crawl.search-results-page')
  async handleSearchResultsPage(
    @Payload() message: CrawlJobMessage,
    @Ctx() context: RmqContext,
  ) {
    await this.handleMessage(message, context);
  }

  @EventPattern('amazon.crawl.category-page')
  async handleCategoryPage(
    @Payload() message: CrawlJobMessage,
    @Ctx() context: RmqContext,
  ) {
    await this.handleMessage(message, context);
  }

  @EventPattern('amazon.crawl.seller-page')
  async handleSellerPage(
    @Payload() message: CrawlJobMessage,
    @Ctx() context: RmqContext,
  ) {
    await this.handleMessage(message, context);
  }

  private async handleMessage(
    message: CrawlJobMessage,
    context: RmqContext,
  ): Promise<void> {
    const channel = context.getChannelRef() as {
      ack(message: unknown): void;
    };
    const originalMessage = context.getMessage() as unknown;

    try {
      this.logger.log(
        `Received ${message.type} job ${message.publicId} for target ${message.targetKey}.`,
      );
      await this.parserWorkerService.processJob(message);
      this.logger.log(`Acknowledging job ${message.publicId}.`);
      channel.ack(originalMessage);
    } catch (error) {
      if (error instanceof OrphanedCrawlJobMessageError) {
        this.logger.warn(
          `Skipping stale RabbitMQ message for missing crawl job ${message.publicId}.`,
        );
        channel.ack(originalMessage);
        return;
      }

      const messageText =
        error instanceof Error ? error.message : 'Unknown worker error.';
      this.logger.error(
        `Parser worker failed for ${message.publicId}: ${messageText}`,
      );

      try {
        await this.parserWorkerService.publishFailureHandlingDeadLetter(
          message,
          error,
        );
      } catch (deadLetterError) {
        const deadLetterMessage =
          deadLetterError instanceof Error
            ? deadLetterError.message
            : 'Unknown DLQ publish error.';
        this.logger.error(
          `Could not publish failure-handling DLQ packet for ${message.publicId}: ${deadLetterMessage}`,
        );
      } finally {
        channel.ack(originalMessage);
      }
    }
  }
}
