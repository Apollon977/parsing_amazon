import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateEnvironment } from './config/environment.config';
import { PrismaModule } from './database/prisma/prisma.module';
import { CrawlJobsModule } from './features/crawl-jobs/crawl-jobs.module';
import { HealthModule } from './features/health/health.module';
import { UsersModule } from './features/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      validate: validateEnvironment,
    }),
    PrismaModule,
    CrawlJobsModule,
    HealthModule,
    UsersModule,
  ],
})
export class AppModule {}
