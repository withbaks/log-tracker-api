import { Body, Controller, Headers, Param, Post } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { IngestService } from './ingest.service';

@Controller('ingest')
export class IngestController {
  constructor(private readonly ingest: IngestService) {}

  @Post(':projectId')
  @SkipThrottle()
  ingestLogs(
    @Param('projectId') projectId: string,
    @Headers('authorization') authorization: string | undefined,
    @Headers('x-api-key') apiKeyHeader: string | undefined,
    @Body() body: unknown,
  ) {
    return this.ingest.ingest(projectId, authorization, apiKeyHeader, body);
  }
}
