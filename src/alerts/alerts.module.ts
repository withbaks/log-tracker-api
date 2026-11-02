import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ProjectsModule } from '../projects/projects.module';
import { AlertsController } from './alerts.controller';
import { AlertsService } from './alerts.service';
import { AlertsWatcher } from './alerts.watcher';

@Module({
  imports: [AuthModule, ProjectsModule],
  controllers: [AlertsController],
  providers: [AlertsService, AlertsWatcher],
  exports: [AlertsService],
})
export class AlertsModule {}
