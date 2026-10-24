import { Module } from '@nestjs/common';
import { LogsModule } from '../logs/logs.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { IngestController } from './ingest.controller';
import { IngestService } from './ingest.service';

@Module({
  imports: [WorkspacesModule, LogsModule],
  controllers: [IngestController],
  providers: [IngestService],
})
export class IngestModule {}
