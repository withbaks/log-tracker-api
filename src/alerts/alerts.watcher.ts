import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { AlertsService } from './alerts.service';
import { SILENT_CHECK_MS } from './alerts.constants';

@Injectable()
export class AlertsWatcher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AlertsWatcher.name);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly alerts: AlertsService) {}

  onModuleInit() {
    this.timer = setInterval(() => {
      void this.alerts.evaluateSilentProjects().catch((error: unknown) => {
        this.logger.warn(
          `silent ingest check failed: ${error instanceof Error ? error.message : 'unknown'}`,
        );
      });
    }, SILENT_CHECK_MS);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
