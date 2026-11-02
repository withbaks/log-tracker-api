import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AlertsService } from '../alerts/alerts.service';
import { LogsService } from '../logs/logs.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectsService } from '../projects/projects.service';
import { assertSafeTargetUrl } from '../common/url-guard';
import {
  CHECK_INTERVALS,
  CHECK_METHODS,
  CHECK_TIMEOUT_MS,
  MAX_CHECKS_PER_PROJECT,
} from './checks.constants';
import { evaluateExpect, sanitizeExpect } from './expect';
import { probeUrl, sanitizeBody, sanitizeHeaders, summarizeLatencies } from './probe-http';
import {
  estimateCrashPoint,
  MAX_PRESSURE_REQUESTS,
  PRESSURE_CONCURRENCY,
  PRESSURE_DURATIONS,
} from './pressure';
import { buildScanItems, type ScanItem } from './scan';

export type PublicCheck = {
  id: string;
  name: string;
  method: string;
  url: string;
  expectedStatus: number;
  expectHeader: string;
  expectValue: string;
  expectJsonPath: string;
  expectJsonValue: string;
  intervalSeconds: number;
  enabled: boolean;
  lastRunAt: string | null;
  lastOk: boolean | null;
  lastStatusCode: number | null;
  lastDurationMs: number | null;
  createdAt: string;
};

export type PublicPressureRun = {
  id: string;
  checkId: string;
  checkName: string;
  concurrency: number;
  durationSeconds: number;
  status: string;
  requests: number;
  errors: number;
  p50: number | null;
  p95: number | null;
  rps: number | null;
  breakingAt: number | null;
  summary: string;
  createdAt: string;
  finishedAt: string | null;
};

export type PublicDeployScan = {
  id: string;
  checkId: string;
  checkName: string;
  items: ScanItem[];
  createdAt: string;
};

@Injectable()
export class ChecksService {
  private readonly logger = new Logger(ChecksService.name);
  private readonly running = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService,
    private readonly logs: LogsService,
    private readonly alerts: AlertsService,
  ) {}

  async list(organizationId: string, projectId: string) {
    await this.projects.requireInOrg(organizationId, projectId);
    const [checks, pressureRuns, deployScans] = await Promise.all([
      this.prisma.probeCheck.findMany({
        where: { projectId },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.pressureRun.findMany({
        where: { projectId },
        include: { check: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      this.prisma.deployScan.findMany({
        where: { projectId },
        include: { check: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);
    return {
      checks: checks.map((row) => this.toCheck(row)),
      pressureRuns: pressureRuns.map((row) => this.toPressure(row)),
      deployScans: deployScans.map((row) => this.toScan(row)),
    };
  }

  async create(
    organizationId: string,
    projectId: string,
    input: {
      name: string;
      url: string;
      method?: string;
      expectedStatus?: number;
      intervalSeconds?: number;
      headers?: Record<string, string>;
      body?: string;
      expectHeader?: string;
      expectValue?: string;
      expectJsonPath?: string;
      expectJsonValue?: string;
    },
  ) {
    await this.projects.requireInOrg(organizationId, projectId);
    const count = await this.prisma.probeCheck.count({ where: { projectId } });
    if (count >= MAX_CHECKS_PER_PROJECT) {
      throw new BadRequestException({
        error: 'invalid_payload',
        message: `A project can have ${MAX_CHECKS_PER_PROJECT} checks.`,
      });
    }
    const parsed = await assertSafeTargetUrl(input.url);
    const method = this.requireMethod(input.method ?? 'GET');
    const intervalSeconds = this.requireInterval(input.intervalSeconds ?? 300);
    let body = '';
    let expect: ReturnType<typeof sanitizeExpect>;
    try {
      body = sanitizeBody(method, input.body);
      expect = sanitizeExpect(input);
    } catch (error) {
      throw new BadRequestException({
        error: 'invalid_payload',
        message: error instanceof Error ? error.message : 'Check payload is invalid.',
      });
    }
    const created = await this.prisma.probeCheck.create({
      data: {
        projectId,
        name: input.name.trim(),
        method,
        url: parsed.toString(),
        headers: JSON.stringify(sanitizeHeaders(input.headers)),
        body,
        expectHeader: expect.expectHeader,
        expectValue: expect.expectValue,
        expectJsonPath: expect.expectJsonPath,
        expectJsonValue: expect.expectJsonValue,
        expectedStatus: input.expectedStatus ?? 200,
        intervalSeconds,
      },
    });
    void this.runSaved(created.id).catch((error: unknown) => {
      this.logger.warn(
        `first check run failed: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    });
    return this.toCheck(created);
  }

  async update(
    organizationId: string,
    projectId: string,
    checkId: string,
    patch: {
      enabled?: boolean;
      intervalSeconds?: number;
      expectedStatus?: number;
    },
  ) {
    const check = await this.requireCheck(organizationId, projectId, checkId);
    const intervalSeconds =
      patch.intervalSeconds === undefined
        ? undefined
        : this.requireInterval(patch.intervalSeconds);
    const updated = await this.prisma.probeCheck.update({
      where: { id: check.id },
      data: {
        ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
        ...(intervalSeconds !== undefined ? { intervalSeconds } : {}),
        ...(patch.expectedStatus !== undefined
          ? { expectedStatus: patch.expectedStatus }
          : {}),
      },
    });
    return this.toCheck(updated);
  }

  async remove(organizationId: string, projectId: string, checkId: string) {
    const check = await this.requireCheck(organizationId, projectId, checkId);
    await this.prisma.probeCheck.delete({ where: { id: check.id } });
    return this.list(organizationId, projectId);
  }

  async runNow(organizationId: string, projectId: string, checkId: string) {
    const check = await this.requireCheck(organizationId, projectId, checkId);
    return this.runSaved(check.id);
  }

  async startPressure(
    organizationId: string,
    projectId: string,
    checkId: string,
    concurrency: number,
    durationSeconds: number,
  ) {
    const check = await this.requireCheck(organizationId, projectId, checkId);
    if (
      !(PRESSURE_CONCURRENCY as readonly number[]).includes(concurrency) ||
      !(PRESSURE_DURATIONS as readonly number[]).includes(durationSeconds)
    ) {
      throw new BadRequestException({
        error: 'invalid_payload',
        message: 'Use 1, 5, or 20 concurrent for 15, 30, or 60 seconds.',
      });
    }
    const inflight = await this.prisma.pressureRun.findFirst({
      where: { projectId, status: 'running' },
    });
    if (inflight) {
      throw new BadRequestException({
        error: 'invalid_payload',
        message: 'A pressure run is already in flight for this project.',
      });
    }
    await assertSafeTargetUrl(check.url);
    const run = await this.prisma.pressureRun.create({
      data: {
        projectId,
        checkId: check.id,
        concurrency,
        durationSeconds,
      },
      include: { check: true },
    });
    void this.executePressure(run.id).catch((error: unknown) => {
      this.logger.warn(
        `pressure run failed: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    });
    return this.toPressure(run);
  }

  async scanNow(organizationId: string, projectId: string, checkId: string) {
    const check = await this.requireCheck(organizationId, projectId, checkId);
    await assertSafeTargetUrl(check.url);
    const headers = this.headersOf(check.headers);
    const [get, options] = await Promise.all([
      probeUrl(check.url, {
        method: check.method,
        headers,
        body: check.body || undefined,
        timeoutMs: CHECK_TIMEOUT_MS,
      }),
      probeUrl(check.url, {
        method: 'OPTIONS',
        extraHeaders: {
          Origin: 'https://app.prodtruth.dev',
          'Access-Control-Request-Method': check.method,
        },
        timeoutMs: CHECK_TIMEOUT_MS,
      }),
    ]);
    const items = buildScanItems({
      url: check.url,
      expectedStatus: check.expectedStatus,
      get,
      options,
    });
    const created = await this.prisma.deployScan.create({
      data: {
        projectId,
        checkId: check.id,
        items: JSON.stringify(items),
      },
      include: { check: true },
    });
    const failed = items.filter((item) => !item.ok).length;
    await this.logs.appendInternal(projectId, {
      level: failed === 0 ? 'info' : 'warn',
      message: `Deploy scan for ${check.name}: ${items.length - failed}/${items.length} checks look ready.`,
      service: 'scan',
      metadata: {
        event: 'deploy.scan',
        route: this.routeOf(check.url),
        statusCode: get.status || undefined,
        durationMs: get.durationMs,
      },
    });
    return this.toScan(created);
  }

  async runDueChecks() {
    const now = Date.now();
    const due = await this.prisma.probeCheck.findMany({
      where: { enabled: true },
      orderBy: { lastRunAt: 'asc' },
      take: 20,
    });
    for (const check of due) {
      const intervalMs = check.intervalSeconds * 1000;
      if (check.lastRunAt && now - check.lastRunAt.getTime() < intervalMs) {
        continue;
      }
      await this.runSaved(check.id).catch((error: unknown) => {
        this.logger.warn(
          `scheduled check failed: ${error instanceof Error ? error.message : 'unknown'}`,
        );
      });
    }
  }

  async failStalePressureRuns() {
    const cutoff = new Date(Date.now() - 3 * 60_000);
    await this.prisma.pressureRun.updateMany({
      where: { status: 'running', createdAt: { lt: cutoff } },
      data: {
        status: 'failed',
        summary: 'Run stopped after a restart or timeout.',
        finishedAt: new Date(),
      },
    });
  }

  private async runSaved(checkId: string): Promise<PublicCheck> {
    if (this.running.has(checkId)) {
      const current = await this.prisma.probeCheck.findUnique({
        where: { id: checkId },
      });
      if (!current) {
        throw new NotFoundException({
          error: 'not_found',
          message: 'Check not found.',
        });
      }
      return this.toCheck(current);
    }
    this.running.add(checkId);
    try {
      const check = await this.prisma.probeCheck.findUnique({
        where: { id: checkId },
      });
      if (!check) {
        throw new NotFoundException({
          error: 'not_found',
          message: 'Check not found.',
        });
      }
      await assertSafeTargetUrl(check.url);
      const result = await probeUrl(check.url, {
        method: check.method,
        headers: this.headersOf(check.headers),
        body: check.body || undefined,
        timeoutMs: CHECK_TIMEOUT_MS,
      });
      const assertion = evaluateExpect({
        headers: result.headers,
        bodyText: result.bodyText,
        expectHeader: check.expectHeader,
        expectValue: check.expectValue,
        expectJsonPath: check.expectJsonPath,
        expectJsonValue: check.expectJsonValue,
      });
      const ok =
        result.ok && result.status === check.expectedStatus && assertion === null;
      const failReason =
        assertion ??
        (result.status ? String(result.status) : result.error || 'no response');
      const updated = await this.prisma.probeCheck.update({
        where: { id: check.id },
        data: {
          lastRunAt: new Date(),
          lastOk: ok,
          lastStatusCode: result.status || null,
          lastDurationMs: result.durationMs,
        },
      });
      await this.logs.appendInternal(check.projectId, {
        level: ok ? 'info' : 'error',
        message: ok
          ? `${check.method} ${check.url} ${result.status} in ${result.durationMs}ms`
          : `${check.method} ${check.url} failed (${failReason})`,
        service: 'check',
        metadata: {
          event: ok ? 'check.ok' : 'check.fail',
          route: this.routeOf(check.url),
          statusCode: result.status || undefined,
          durationMs: result.durationMs,
        },
      });
      if (!ok) {
        void this.alerts
          .evaluateProject(check.projectId, ['check_fail', 'error_burst'])
          .catch((error: unknown) => {
            this.logger.warn(
              `check alert failed: ${error instanceof Error ? error.message : 'unknown'}`,
            );
          });
      }
      return this.toCheck(updated);
    } finally {
      this.running.delete(checkId);
    }
  }

  private async executePressure(runId: string) {
    const run = await this.prisma.pressureRun.findUnique({
      where: { id: runId },
      include: { check: true },
    });
    if (!run) {
      return;
    }
    try {
      await assertSafeTargetUrl(run.check.url);
      const headers = this.headersOf(run.check.headers);
      const deadline = Date.now() + run.durationSeconds * 1000;
      const latencies: number[] = [];
      let requests = 0;
      let errors = 0;
      const tick = async () => {
        while (Date.now() < deadline && requests < MAX_PRESSURE_REQUESTS) {
          const result = await probeUrl(run.check.url, {
            method: run.check.method,
            headers,
            body: run.check.body || undefined,
            timeoutMs: CHECK_TIMEOUT_MS,
          });
          requests += 1;
          latencies.push(result.durationMs);
          if (!result.ok || result.status !== run.check.expectedStatus) {
            errors += 1;
          }
        }
      };
      await Promise.all(
        Array.from({ length: run.concurrency }, () => tick()),
      );
      const { p50, p95 } = summarizeLatencies(latencies);
      const elapsed = Math.max(1, (Date.now() - run.createdAt.getTime()) / 1000);
      const rps = requests / elapsed;
      const estimate = estimateCrashPoint({
        concurrency: run.concurrency,
        requests,
        errors,
        p95,
        durationSeconds: Math.min(run.durationSeconds, Math.round(elapsed)),
      });
      await this.prisma.pressureRun.update({
        where: { id: run.id },
        data: {
          status: 'done',
          requests,
          errors,
          p50,
          p95,
          rps,
          breakingAt: estimate.breakingAt,
          summary: estimate.summary,
          finishedAt: new Date(),
        },
      });
      await this.logs.appendInternal(run.projectId, {
        level: estimate.breakingAt ? 'warn' : 'info',
        message: estimate.summary,
        service: 'pressure',
        metadata: {
          event: 'pressure.run',
          route: this.routeOf(run.check.url),
          durationMs: p95,
          statusCode: errors === 0 ? run.check.expectedStatus : 500,
        },
      });
    } catch (error) {
      await this.prisma.pressureRun.update({
        where: { id: run.id },
        data: {
          status: 'failed',
          summary:
            error instanceof Error ? error.message : 'Pressure run failed.',
          finishedAt: new Date(),
        },
      });
    }
  }

  private async requireCheck(
    organizationId: string,
    projectId: string,
    checkId: string,
  ) {
    await this.projects.requireInOrg(organizationId, projectId);
    const check = await this.prisma.probeCheck.findFirst({
      where: { id: checkId, projectId },
    });
    if (!check) {
      throw new NotFoundException({
        error: 'not_found',
        message: 'Check not found.',
      });
    }
    return check;
  }

  private requireMethod(value: string): string {
    const method = value.toUpperCase();
    if (!(CHECK_METHODS as readonly string[]).includes(method)) {
      throw new BadRequestException({
        error: 'invalid_payload',
        message: 'method must be GET, HEAD, OPTIONS, POST, PUT, PATCH, or DELETE.',
      });
    }
    return method;
  }

  private requireInterval(value: number): number {
    if (!(CHECK_INTERVALS as readonly number[]).includes(value)) {
      throw new BadRequestException({
        error: 'invalid_payload',
        message: 'interval must be 60, 300, 900, or 3600 seconds.',
      });
    }
    return value;
  }

  private headersOf(raw: string): Record<string, string> {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {};
      }
      const record: Record<string, string> = {};
      for (const [key, value] of Object.entries(parsed)) {
        if (typeof value === 'string') {
          record[key] = value;
        }
      }
      return sanitizeHeaders(record);
    } catch {
      return {};
    }
  }

  private routeOf(url: string): string {
    try {
      return new URL(url).pathname || '/';
    } catch {
      return '/';
    }
  }

  private toCheck(row: {
    id: string;
    name: string;
    method: string;
    url: string;
    expectedStatus: number;
    expectHeader: string;
    expectValue: string;
    expectJsonPath: string;
    expectJsonValue: string;
    intervalSeconds: number;
    enabled: boolean;
    lastRunAt: Date | null;
    lastOk: boolean | null;
    lastStatusCode: number | null;
    lastDurationMs: number | null;
    createdAt: Date;
  }): PublicCheck {
    return {
      id: row.id,
      name: row.name,
      method: row.method,
      url: row.url,
      expectedStatus: row.expectedStatus,
      expectHeader: row.expectHeader,
      expectValue: row.expectValue,
      expectJsonPath: row.expectJsonPath,
      expectJsonValue: row.expectJsonValue,
      intervalSeconds: row.intervalSeconds,
      enabled: row.enabled,
      lastRunAt: row.lastRunAt?.toISOString() ?? null,
      lastOk: row.lastOk,
      lastStatusCode: row.lastStatusCode,
      lastDurationMs: row.lastDurationMs,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toPressure(row: {
    id: string;
    checkId: string;
    check: { name: string };
    concurrency: number;
    durationSeconds: number;
    status: string;
    requests: number;
    errors: number;
    p50: number | null;
    p95: number | null;
    rps: number | null;
    breakingAt: number | null;
    summary: string;
    createdAt: Date;
    finishedAt: Date | null;
  }): PublicPressureRun {
    return {
      id: row.id,
      checkId: row.checkId,
      checkName: row.check.name,
      concurrency: row.concurrency,
      durationSeconds: row.durationSeconds,
      status: row.status,
      requests: row.requests,
      errors: row.errors,
      p50: row.p50,
      p95: row.p95,
      rps: row.rps,
      breakingAt: row.breakingAt,
      summary: row.summary,
      createdAt: row.createdAt.toISOString(),
      finishedAt: row.finishedAt?.toISOString() ?? null,
    };
  }

  private toScan(row: {
    id: string;
    checkId: string;
    check: { name: string };
    items: string;
    createdAt: Date;
  }): PublicDeployScan {
    return {
      id: row.id,
      checkId: row.checkId,
      checkName: row.check.name,
      items: this.parseItems(row.items),
      createdAt: row.createdAt.toISOString(),
    };
  }

  private parseItems(raw: string): ScanItem[] {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed.filter((item): item is ScanItem => {
        return (
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as ScanItem).id === 'string' &&
          typeof (item as ScanItem).title === 'string' &&
          typeof (item as ScanItem).detail === 'string' &&
          typeof (item as ScanItem).ok === 'boolean'
        );
      });
    } catch {
      return [];
    }
  }
}
