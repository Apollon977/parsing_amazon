import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CrawlJob } from '@prisma/client';
import amqp, {
  type AmqpConnectionManager,
  type ChannelWrapper,
  type Options,
} from 'amqp-connection-manager';
import {
  buildParserMainQueueOptions,
  buildParserRetryQueueOptions,
  CRAWL_JOB_PATTERN_BY_TYPE,
  DEFAULT_PARSER_QUEUE,
  getParserDeadLetterQueueName,
  getParserRetryQueueName,
} from './queue.constants';
import type {
  CrawlJobDeadLetterPacket,
  CrawlJobMessage,
  CrawlJobPacket,
} from './queue.types';

type QueueSetupChannel = {
  assertQueue(queueName: string, options?: unknown): Promise<unknown>;
};

@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);
  private readonly rabbitMqUrl: string;
  private readonly queueName: string;
  private readonly retryQueueName: string;
  private readonly deadLetterQueueName: string;
  private readonly connection: AmqpConnectionManager;
  private readonly channelWrapper: ChannelWrapper;

  constructor(private readonly configService: ConfigService) {
    this.rabbitMqUrl = this.configService.get<string>(
      'RABBITMQ_URL',
      'amqp://localhost:5672',
    );
    this.queueName = this.configService.get<string>(
      'RABBITMQ_QUEUE',
      DEFAULT_PARSER_QUEUE,
    );
    this.retryQueueName = this.configService.get<string>(
      'RABBITMQ_RETRY_QUEUE',
      getParserRetryQueueName(this.queueName),
    );
    this.deadLetterQueueName = this.configService.get<string>(
      'RABBITMQ_DLQ',
      getParserDeadLetterQueueName(this.queueName),
    );

    this.connection = amqp.connect([this.rabbitMqUrl]);
    this.connection.on('connect', () => {
      this.logger.log(
        `Connected to RabbitMQ. Main queue: ${this.queueName}, retry queue: ${this.retryQueueName}, DLQ: ${this.deadLetterQueueName}.`,
      );
    });
    this.connection.on('disconnect', (params) => {
      const message = params.err?.message ?? 'Unknown RabbitMQ disconnect.';
      this.logger.error(`RabbitMQ connection dropped: ${message}`);
    });

    this.channelWrapper = this.connection.createChannel({
      json: false,
      setup: async (channel: QueueSetupChannel) => {
        await channel.assertQueue(this.deadLetterQueueName, {
          durable: true,
        });
        await channel.assertQueue(
          this.queueName,
          buildParserMainQueueOptions(),
        );
        await channel.assertQueue(
          this.retryQueueName,
          buildParserRetryQueueOptions(this.queueName),
        );
      },
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.channelWrapper.close();
    await this.connection.close();
  }

  async publishCrawlJob(job: CrawlJob): Promise<CrawlJobMessage> {
    const message = this.buildMessage(job);

    await this.publishPacket(this.queueName, this.buildPacket(job));
    this.logger.log(
      `Published crawl job ${job.publicId} to queue ${this.queueName}.`,
    );

    return message;
  }

  async publishRetryCrawlJob(
    job: CrawlJob,
    options: {
      delayMs: number;
      failureCode: string;
      errorMessage: string;
      attempt: number;
      maxRetries: number;
    },
  ): Promise<void> {
    await this.publishPacket(this.retryQueueName, this.buildPacket(job), {
      expiration: String(options.delayMs),
      headers: {
        'x-crawl-job-public-id': job.publicId,
        'x-crawl-job-attempt': options.attempt,
        'x-crawl-job-max-retries': options.maxRetries,
        'x-crawl-job-failure-code': options.failureCode,
        'x-crawl-job-retry-delay-ms': options.delayMs,
        'x-crawl-job-error-message': options.errorMessage.slice(0, 1024),
      },
      persistent: true,
    } as Options.Publish);

    this.logger.warn(
      `Scheduled retry for crawl job ${job.publicId} via queue ${this.retryQueueName} with delay ${options.delayMs}ms.`,
    );
  }

  async publishDeadLetterPacket(
    packet: CrawlJobDeadLetterPacket,
    publicId: string,
  ): Promise<void> {
    await this.publishPacket(this.deadLetterQueueName, packet, {
      persistent: true,
      headers: {
        'x-crawl-job-public-id': publicId,
      },
    } as Options.Publish);

    this.logger.error(
      `Published crawl job ${publicId} to DLQ ${this.deadLetterQueueName}.`,
    );
  }

  getDeadLetterQueueName(): string {
    return this.deadLetterQueueName;
  }

  private buildMessage(job: CrawlJob): CrawlJobMessage {
    return {
      jobId: job.id.toString(),
      publicId: job.publicId,
      marketplaceCode: job.marketplaceCode,
      type: job.type,
      targetType: job.targetType,
      targetKey: job.targetKey,
      sourceUrl: job.sourceUrl,
      parserVersion: job.parserVersion,
    };
  }

  private buildPacket(job: CrawlJob): CrawlJobPacket {
    return {
      pattern: CRAWL_JOB_PATTERN_BY_TYPE[job.type],
      data: this.buildMessage(job),
    };
  }

  private async publishPacket(
    queueName: string,
    packet: CrawlJobPacket | CrawlJobDeadLetterPacket,
    options: Options.Publish = {},
  ): Promise<void> {
    const body = Buffer.from(JSON.stringify(packet));

    await this.channelWrapper.sendToQueue(queueName, body, {
      persistent: true,
      ...options,
    } as Options.Publish);
  }
}
