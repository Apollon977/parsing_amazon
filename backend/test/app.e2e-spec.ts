import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

describe('HealthController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('/api/health (GET)', () => {
    return request(app.getHttpServer())
      .get('/api/health')
      .expect(200)
      .expect(({ body }) => {
        const responseBody = body as {
          status: string;
          service: string;
          timestamp: string;
        };

        expect(responseBody.status).toBe('ok');
        expect(responseBody.service).toBe('backend');
        expect(typeof responseBody.timestamp).toBe('string');
      });
  });

  it('/api/crawl-jobs/not-found (GET) returns 400 for invalid UUID', () => {
    return request(app.getHttpServer())
      .get('/api/crawl-jobs/not-found')
      .expect(400)
      .expect(({ body }) => {
        const responseBody = body as {
          statusCode: number;
          message: string | string[];
          error: string;
        };

        expect(responseBody.statusCode).toBe(400);
        expect(
          typeof responseBody.message === 'string' ||
            Array.isArray(responseBody.message),
        ).toBe(true);
        expect(responseBody.error).toBe('Bad Request');
      });
  });
});
