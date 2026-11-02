import { Module } from '@nestjs/common';
import { AlertsModule } from '../alerts/alerts.module';
import { LogsModule } from '../logs/logs.module';
import { ProjectsModule } from '../projects/projects.module';
import { IngestController } from './ingest.controller';
import { IngestService } from './ingest.service';

@Module({
  imports: [ProjectsModule, LogsModule, AlertsModule],
  controllers: [IngestController],
  providers: [IngestService],
})
export class IngestModule {}
