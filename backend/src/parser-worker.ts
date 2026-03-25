import { NestFactory } from '@nestjs/core';
import { Transport, MicroserviceOptions } from '@nestjs/microservices';
import { ParserWorkerModule } from './parser-worker/parser-worker.module';
import {
  buildParserMainQueueOptions,
  DEFAULT_PARSER_QUEUE,
} from './queue/queue.constants';
import { DEFAULT_RABBITMQ_PREFETCH_COUNT } from './parser-worker/parser-worker.constants';

async function bootstrap() {
  const queueName = process.env.RABBITMQ_QUEUE ?? DEFAULT_PARSER_QUEUE;
  const prefetchCount = Number.parseInt(
    process.env.RABBITMQ_PREFETCH_COUNT ??
      String(DEFAULT_RABBITMQ_PREFETCH_COUNT),
    10,
  );

  const app = await NestFactory.createMicroservice<MicroserviceOptions>(
    ParserWorkerModule,
    {
      transport: Transport.RMQ,
      options: {
        urls: [process.env.RABBITMQ_URL ?? 'amqp://localhost:5672'],
        queue: queueName,
        queueOptions: buildParserMainQueueOptions(),
        noAck: false,
        prefetchCount: Number.isNaN(prefetchCount)
          ? DEFAULT_RABBITMQ_PREFETCH_COUNT
          : prefetchCount,
      },
    },
  );

  await app.listen();
}

void bootstrap();
