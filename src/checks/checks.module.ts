import { Module } from '@nestjs/common';
import { AlertsModule } from '../alerts/alerts.module';
import { AuthModule } from '../auth/auth.module';
import { LogsModule } from '../logs/logs.module';
import { ProjectsModule } from '../projects/projects.module';
import { ChecksController } from './checks.controller';
import { ChecksService } from './checks.service';
import { ChecksWatcher } from './checks.watcher';

@Module({
  imports: [AuthModule, ProjectsModule, LogsModule, AlertsModule],
  controllers: [ChecksController],
  providers: [ChecksService, ChecksWatcher],
})
export class ChecksModule {}
