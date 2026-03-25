import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import type { Server, Socket } from 'socket.io';
import type { CrawlJobResponse } from './crawl-job.presenter';

@WebSocketGateway({
  namespace: '/crawl-jobs',
  cors: {
    origin: true,
  },
})
export class CrawlJobsGateway
  implements OnGatewayConnection<Socket>, OnGatewayDisconnect<Socket>
{
  private readonly logger = new Logger(CrawlJobsGateway.name);

  @WebSocketServer()
  private server?: Server;

  handleConnection(client: Socket): void {
    this.logger.log(`Socket client connected: ${client.id}`);
  }

  handleDisconnect(client: Socket): void {
    this.logger.log(`Socket client disconnected: ${client.id}`);
  }

  emitJobUpdated(job: CrawlJobResponse): void {
    this.server?.emit('crawl-jobs.job-updated', job);
  }
}
