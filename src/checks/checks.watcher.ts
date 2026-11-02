import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ChecksService } from './checks.service';
import { CHECK_TICK_MS } from './checks.constants';

@Injectable()
export class ChecksWatcher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ChecksWatcher.name);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly checks: ChecksService) {}

  onModuleInit() {
    void this.checks.failStalePressureRuns().catch((error: unknown) => {
      this.logger.warn(
        `stale pressure cleanup failed: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    });
    this.timer = setInterval(() => {
      void this.checks.runDueChecks().catch((error: unknown) => {
        this.logger.warn(
          `check tick failed: ${error instanceof Error ? error.message : 'unknown'}`,
        );
      });
    }, CHECK_TICK_MS);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
