import { Body, Controller, Headers, Param, Post } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { IngestService } from './ingest.service';

@Controller('ingest')
export class IngestController {
  constructor(private readonly ingest: IngestService) {}

  @Post(':workspaceId')
  @SkipThrottle()
  ingestLogs(
    @Param('workspaceId') workspaceId: string,
    @Headers('authorization') authorization: string | undefined,
    @Headers('x-api-key') apiKeyHeader: string | undefined,
    @Body() body: unknown,
  ) {
    return this.ingest.ingest(workspaceId, authorization, apiKeyHeader, body);
  }
}
