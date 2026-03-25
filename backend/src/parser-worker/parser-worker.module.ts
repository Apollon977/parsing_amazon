import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateEnvironment } from '../config/environment.config';
import { PrismaModule } from '../database/prisma/prisma.module';
import { QueueModule } from '../queue/queue.module';
import { ParserWorkerController } from './parser-worker.controller';
import { ParserWorkerService } from './parser-worker.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      validate: validateEnvironment,
    }),
    PrismaModule,
    QueueModule,
  ],
  controllers: [ParserWorkerController],
  providers: [ParserWorkerService],
})
export class ParserWorkerModule {}
