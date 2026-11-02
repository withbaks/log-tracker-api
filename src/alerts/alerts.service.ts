import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { decryptSecret, encryptSecret } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectsService } from '../projects/projects.service';
import { formatMs } from '../projects/pulse';
import {
  ALERT_KINDS,
  DEFAULT_THRESHOLDS,
  DIGEST_MS,
  type AlertChannel,
  type AlertKind,
} from './alerts.constants';

export type PublicDestination = {
  id: string;
  kind: AlertChannel;
  urlPrefix: string;
  createdAt: string;
};

export type PublicRule = {
  kind: AlertKind;
  enabled: boolean;
  threshold: number;
  lastFiredAt: string | null;
};

@Injectable()
export class AlertsService {
  private readonly logger = new Logger(AlertsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService,
    private readonly config: ConfigService,
  ) {}

  async list(organizationId: string, projectId: string) {
    await this.projects.requireInOrg(organizationId, projectId);
    const [destinations, rules] = await Promise.all([
      this.prisma.alertDestination.findMany({
        where: { projectId },
        orderBy: { createdAt: 'asc' },
      }),
      this.ensureRules(projectId),
    ]);
    return {
      destinations: destinations.map((row) => this.toDestination(row)),
      rules: rules.map((row) => this.toRule(row)),
    };
  }

  async createDestination(
    organizationId: string,
    projectId: string,
    input: {
      kind: AlertChannel;
      url?: string;
      phoneNumberId?: string;
      accessToken?: string;
      recipient?: string;
    },
  ) {
    await this.projects.requireInOrg(organizationId, projectId);
    const secret =
      input.kind === 'whatsapp'
        ? this.requireWhatsApp(input)
        : this.requireWebhook(input.kind, input.url ?? '');
    await this.ensureRules(projectId);
    const created = await this.prisma.alertDestination.create({
      data: {
        projectId,
        kind: input.kind,
        urlCipher: encryptSecret(secret, this.pepper()),
        urlPrefix:
          input.kind === 'whatsapp'
            ? this.whatsappPrefix(secret)
            : this.webhookPrefix(input.kind, secret),
      },
    });
    return this.toDestination(created);
  }

  async removeDestination(
    organizationId: string,
    projectId: string,
    destinationId: string,
  ) {
    await this.projects.requireInOrg(organizationId, projectId);
    const existing = await this.prisma.alertDestination.findFirst({
      where: { id: destinationId, projectId },
    });
    if (!existing) {
      throw new NotFoundException({
        error: 'not_found',
        message: 'Alert destination not found.',
      });
    }
    await this.prisma.alertDestination.delete({ where: { id: destinationId } });
    return this.list(organizationId, projectId);
  }

  async testDestination(
    organizationId: string,
    projectId: string,
    destinationId: string,
  ) {
    await this.projects.requireInOrg(organizationId, projectId);
    const [destination, project] = await Promise.all([
      this.prisma.alertDestination.findFirst({
        where: { id: destinationId, projectId },
      }),
      this.prisma.project.findFirst({
        where: { id: projectId, organizationId },
      }),
    ]);
    if (!destination || !project) {
      throw new NotFoundException({
        error: 'not_found',
        message: 'Alert destination not found.',
      });
    }
    const text = this.formatMessage(project.name, [
      'This is a test ping from ProdTruth.',
    ]);
    try {
      await this.sendToDestination(destination, text);
    } catch (error) {
      throw new BadRequestException({
        error: 'invalid_payload',
        message:
          error instanceof Error
            ? error.message
            : 'Could not deliver that test ping.',
      });
    }
    return { ok: true as const };
  }

  async updateRule(
    organizationId: string,
    projectId: string,
    kind: string,
    patch: { enabled?: boolean; threshold?: number },
  ) {
    await this.projects.requireInOrg(organizationId, projectId);
    if (!this.isKind(kind)) {
      throw new BadRequestException({
        error: 'invalid_payload',
        message: 'Unknown alert rule.',
      });
    }
    await this.ensureRules(projectId);
    if (patch.enabled === undefined && patch.threshold === undefined) {
      throw new BadRequestException({
        error: 'invalid_payload',
        message: 'Provide enabled or threshold.',
      });
    }
    await this.prisma.alertRule.update({
      where: { projectId_kind: { projectId, kind } },
      data: {
        ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
        ...(patch.threshold !== undefined ? { threshold: patch.threshold } : {}),
      },
    });
    return this.list(organizationId, projectId);
  }

  async evaluateProject(projectId: string, kinds?: AlertKind[]) {
    const destinations = await this.prisma.alertDestination.findMany({
      where: { projectId },
    });
    if (destinations.length === 0) {
      return;
    }
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
    });
    if (!project) {
      return;
    }
    const rules = await this.ensureRules(projectId);
    const wanted = new Set(
      kinds ?? ['error_burst', 'latency_p95', 'auth_spike', 'check_fail'],
    );
    const active = rules.filter((rule) => rule.enabled && wanted.has(rule.kind as AlertKind));
    if (active.length === 0) {
      return;
    }
    const now = Date.now();
    const cooling = active.every(
      (rule) => rule.lastDigestAt && now - rule.lastDigestAt.getTime() < DIGEST_MS,
    );
    if (cooling) {
      return;
    }

    const stats = await this.projects.stats(project.organizationId, projectId);
    const fires: Array<{ kind: AlertKind; text: string }> = [];

    for (const rule of active) {
      if (rule.lastDigestAt && now - rule.lastDigestAt.getTime() < DIGEST_MS) {
        continue;
      }
      const kind = rule.kind as AlertKind;
      const text = this.matchRule(kind, rule.threshold, stats, project.lastLogAt);
      if (text) {
        fires.push({ kind, text });
      }
    }

    if (fires.length === 0) {
      return;
    }

    const body = this.formatMessage(project.name, fires.map((item) => item.text));
    await this.deliver(destinations, body);

    const fired = fires.map((item) => item.kind);
    await this.prisma.alertRule.updateMany({
      where: { projectId, kind: { in: fired } },
      data: { lastFiredAt: new Date(), lastDigestAt: new Date() },
    });
  }

  async evaluateSilentProjects() {
    const rules = await this.prisma.alertRule.findMany({
      where: { kind: 'silent_ingest', enabled: true },
      include: {
        project: {
          include: { alertDestinations: true },
        },
      },
    });
    const now = Date.now();
    for (const rule of rules) {
      if (rule.project.alertDestinations.length === 0) {
        continue;
      }
      if (rule.lastDigestAt && now - rule.lastDigestAt.getTime() < DIGEST_MS) {
        continue;
      }
      if (!rule.project.lastLogAt || rule.project.logCount === 0) {
        continue;
      }
      const quietMs = now - rule.project.lastLogAt.getTime();
      if (quietMs < rule.threshold * 60_000) {
        continue;
      }
      const minutes = Math.max(1, Math.round(quietMs / 60_000));
      const body = this.formatMessage(rule.project.name, [
        `Ingest has been quiet for ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      ]);
      await this.deliver(rule.project.alertDestinations, body);
      await this.prisma.alertRule.update({
        where: { id: rule.id },
        data: { lastFiredAt: new Date(), lastDigestAt: new Date() },
      });
    }
  }

  private matchRule(
    kind: AlertKind,
    threshold: number,
    stats: Awaited<ReturnType<ProjectsService['stats']>>,
    lastLogAt: Date | null,
  ): string | null {
    if (kind === 'silent_ingest') {
      if (!lastLogAt || stats.logCount === 0) {
        return null;
      }
      const quietMs = Date.now() - lastLogAt.getTime();
      if (quietMs < threshold * 60_000) {
        return null;
      }
      const minutes = Math.max(1, Math.round(quietMs / 60_000));
      return `Ingest has been quiet for ${minutes} minute${minutes === 1 ? '' : 's'}.`;
    }
    if (kind === 'error_burst') {
      const count = stats.errorBurst?.last5m ?? 0;
      if (count < threshold) {
        return null;
      }
      return `${Math.round(count)} errors in the last 5 minutes.`;
    }
    if (kind === 'latency_p95') {
      const latency = stats.latency;
      if (!latency || latency.samples < 5 || latency.p95 < threshold) {
        return null;
      }
      return `p95 latency is ${formatMs(latency.p95)} across ${latency.samples} samples.`;
    }
    if (kind === 'check_fail') {
      const failed = stats.checkFails?.last5m ?? 0;
      if (failed < threshold) {
        return null;
      }
      return `${Math.round(failed)} saved check run${failed === 1 ? '' : 's'} failed in the last 5 minutes.`;
    }
    const count = stats.authFails?.last5m ?? 0;
    if (count < threshold) {
      return null;
    }
    return `${Math.round(count)} auth failures in the last 5 minutes.`;
  }

  private async ensureRules(projectId: string) {
    const existing = await this.prisma.alertRule.findMany({
      where: { projectId },
    });
    const have = new Set(existing.map((row) => row.kind));
    const missing = ALERT_KINDS.filter((kind) => !have.has(kind));
    if (missing.length > 0) {
      await this.prisma.alertRule.createMany({
        data: missing.map((kind) => ({
          projectId,
          kind,
          threshold: DEFAULT_THRESHOLDS[kind],
        })),
      });
      return this.prisma.alertRule.findMany({
        where: { projectId },
        orderBy: { kind: 'asc' },
      });
    }
    return existing.sort((a, b) => a.kind.localeCompare(b.kind));
  }

  private async deliver(
    destinations: Array<{ kind: string; urlCipher: string }>,
    text: string,
  ) {
    await Promise.all(
      destinations.map(async (destination) => {
        try {
          await this.sendToDestination(destination, text);
        } catch (error) {
          this.logger.warn(
            `webhook ${destination.kind} failed: ${error instanceof Error ? error.message : 'unknown'}`,
          );
        }
      }),
    );
  }

  private async sendToDestination(
    destination: { kind: string; urlCipher: string },
    text: string,
  ) {
    const secret = decryptSecret(destination.urlCipher, this.pepper());
    if (destination.kind === 'whatsapp') {
      await this.deliverWhatsApp(secret, text);
      return;
    }
    const payload = destination.kind === 'slack' ? { text } : { content: text };
    const response = await fetch(secret, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      throw new Error(
        `${destination.kind} returned ${response.status}. Check the webhook URL.`,
      );
    }
  }

  private async deliverWhatsApp(secret: string, text: string) {
    const parsed = JSON.parse(secret) as {
      phoneNumberId?: string;
      token?: string;
      to?: string;
    };
    if (!parsed.phoneNumberId || !parsed.token || !parsed.to) {
      throw new Error('whatsapp destination is incomplete');
    }
    const response = await fetch(
      `https://graph.facebook.com/v21.0/${parsed.phoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${parsed.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: parsed.to,
          type: 'text',
          text: { body: text.slice(0, 1024) },
        }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!response.ok) {
      const detail = await this.whatsappError(response);
      throw new Error(detail);
    }
  }

  private async whatsappError(response: Response): Promise<string> {
    try {
      const payload = (await response.json()) as {
        error?: { message?: string };
      };
      const message = payload.error?.message?.trim() ?? '';
      if (message && message.length <= 200) {
        return message;
      }
    } catch {
      // Graph sometimes returns an empty body.
    }
    if (response.status === 400 || response.status === 403) {
      return 'WhatsApp rejected the test. Free-form text only works inside a 24-hour session.';
    }
    return `WhatsApp returned ${response.status}.`;
  }

  private requireWhatsApp(input: {
    phoneNumberId?: string;
    accessToken?: string;
    recipient?: string;
  }): string {
    const phoneNumberId = (input.phoneNumberId ?? '').trim();
    const token = (input.accessToken ?? '').trim();
    const recipient = (input.recipient ?? '').trim().replace(/[\s-]/g, '');
    if (!/^\d{5,20}$/.test(phoneNumberId)) {
      throw new BadRequestException({
        error: 'invalid_payload',
        message: 'Use the WhatsApp phone number id from Meta.',
      });
    }
    if (token.length < 20) {
      throw new BadRequestException({
        error: 'invalid_payload',
        message: 'That WhatsApp access token looks too short.',
      });
    }
    const to = recipient.replace(/^\+/, '');
    if (!/^\d{8,15}$/.test(to)) {
      throw new BadRequestException({
        error: 'invalid_payload',
        message: 'Recipient must be a phone number with country code.',
      });
    }
    return JSON.stringify({ phoneNumberId, token, to });
  }

  private whatsappPrefix(secret: string): string {
    try {
      const parsed = JSON.parse(secret) as { to?: string };
      const to = parsed.to ?? '';
      return `whatsapp:…${to.slice(-4)}`;
    } catch {
      return 'whatsapp';
    }
  }

  private formatMessage(projectName: string, lines: string[]): string {
    return [`ProdTruth · ${projectName}`, ...lines].join('\n');
  }

  private requireWebhook(kind: AlertChannel, url: string): string {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new BadRequestException({
        error: 'invalid_payload',
        message: 'That webhook URL is not valid.',
      });
    }
    if (parsed.protocol !== 'https:') {
      throw new BadRequestException({
        error: 'invalid_payload',
        message: 'Webhook URLs must use https.',
      });
    }
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname;
    if (kind === 'discord') {
      const ok =
        (host === 'discord.com' || host === 'discordapp.com') &&
        path.includes('/api/webhooks/');
      if (!ok) {
        throw new BadRequestException({
          error: 'invalid_payload',
          message: 'Use a Discord incoming webhook URL.',
        });
      }
    } else if (host !== 'hooks.slack.com') {
      throw new BadRequestException({
        error: 'invalid_payload',
        message: 'Use a Slack incoming webhook URL.',
      });
    }
    return parsed.toString();
  }

  private webhookPrefix(kind: AlertChannel, url: string): string {
    const parsed = new URL(url);
    if (kind === 'discord') {
      const id = parsed.pathname.split('/').filter(Boolean)[2] ?? 'webhook';
      return `discord:${id}`;
    }
    return `slack:${parsed.host}`;
  }

  private toDestination(row: {
    id: string;
    kind: string;
    urlPrefix: string;
    createdAt: Date;
  }): PublicDestination {
    return {
      id: row.id,
      kind: this.toChannel(row.kind),
      urlPrefix: row.urlPrefix,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toRule(row: {
    kind: string;
    enabled: boolean;
    threshold: number;
    lastFiredAt: Date | null;
  }): PublicRule {
    return {
      kind: this.isKind(row.kind) ? row.kind : 'error_burst',
      enabled: row.enabled,
      threshold: row.threshold,
      lastFiredAt: row.lastFiredAt?.toISOString() ?? null,
    };
  }

  private toChannel(value: string): AlertChannel {
    if (value === 'slack' || value === 'whatsapp' || value === 'discord') {
      return value;
    }
    return 'discord';
  }

  private isKind(value: string): value is AlertKind {
    return (ALERT_KINDS as readonly string[]).includes(value);
  }

  private pepper(): string {
    return this.config.getOrThrow<string>('API_KEY_PEPPER');
  }
}
