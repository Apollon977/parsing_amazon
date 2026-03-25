import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { CreateCrawlJobDto } from './dto/create-crawl-job.dto';
import { ListCrawlJobsDto } from './dto/list-crawl-jobs.dto';
import { CrawlJobsService } from './crawl-jobs.service';

@Controller('crawl-jobs')
export class CrawlJobsController {
  constructor(private readonly crawlJobsService: CrawlJobsService) {}

  @Get()
  findMany(@Query() query: ListCrawlJobsDto) {
    return this.crawlJobsService.findMany(query);
  }

  @Get(':publicId/result')
  findResult(@Param('publicId', new ParseUUIDPipe()) publicId: string) {
    return this.crawlJobsService.findResult(publicId);
  }

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  create(@Body() createCrawlJobDto: CreateCrawlJobDto) {
    return this.crawlJobsService.create(createCrawlJobDto);
  }

  @Get(':publicId')
  findOne(@Param('publicId', new ParseUUIDPipe()) publicId: string) {
    return this.crawlJobsService.findOne(publicId);
  }
}
