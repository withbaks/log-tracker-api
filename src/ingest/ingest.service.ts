import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import {
  DEFAULT_LOG_LEVEL,
  DEFAULT_SERVICE,
  LOG_LEVELS,
  MAX_LOG_BATCH,
  MAX_MESSAGE_LENGTH,
  MAX_METADATA_BYTES,
  MAX_SERVICE_LENGTH,
  type LogLevel,
} from '../common/constants';
import { AlertsService } from '../alerts/alerts.service';
import { extractApiKey } from '../common/crypto';
import { normalizeMetadata } from '../common/metadata';
import { fieldError, invalidPayload } from '../common/validation';
import { LogsService, type PublicLog } from '../logs/logs.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectsService } from '../projects/projects.service';

type ParsedLog = {
  timestamp: Date;
  level: LogLevel;
  message: string;
  service: string;
  metadata: string;
};

@Injectable()
export class IngestService {
  private readonly logger = new Logger(IngestService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService,
    private readonly logs: LogsService,
    private readonly alerts: AlertsService,
  ) {}

  async ingest(
    projectId: string,
    authorization: string | undefined,
    apiKeyHeader: string | undefined,
    body: unknown,
  ): Promise<{ accepted: number; items: PublicLog[] }> {
    const apiKey = extractApiKey(authorization, apiKeyHeader);
    if (!apiKey) {
      throw new UnauthorizedException({
        error: 'invalid_api_key',
        message: 'Provide the project API key as a Bearer token or X-Api-Key header.',
      });
    }

    const project = await this.projects.authenticateApiKey(projectId, apiKey);
    const parsed = this.parseBody(body);
    const receivedAt = new Date();

    const created = await this.prisma.$transaction(async (tx) => {
      const rows = await Promise.all(
        parsed.map((entry) =>
          tx.logEntry.create({
            data: {
              projectId: project.id,
              timestamp: entry.timestamp,
              receivedAt,
              level: entry.level,
              message: entry.message,
              service: entry.service,
              metadata: entry.metadata,
            },
          }),
        ),
      );

      await tx.project.update({
        where: { id: project.id },
        data: {
          lastLogAt: receivedAt,
          logCount: { increment: rows.length },
        },
      });

      return rows;
    });

    this.logger.log(
      `accepted ${created.length} log(s) for project ${project.id}`,
    );

    void this.alerts.evaluateProject(project.id).catch((error: unknown) => {
      this.logger.warn(
        `alert evaluation failed for ${project.id}: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    });

    return {
      accepted: created.length,
      items: created.map((row) => this.logs.toPublic(row)),
    };
  }

  private parseBody(body: unknown): ParsedLog[] {
    if (body === null || body === undefined) {
      throw invalidPayload('Body must be a JSON object or array of log entries.');
    }

    let entries: unknown[];
    if (Array.isArray(body)) {
      entries = body;
    } else if (typeof body === 'object' && Array.isArray((body as { logs?: unknown }).logs)) {
      entries = (body as { logs: unknown[] }).logs;
    } else if (typeof body === 'object') {
      entries = [body];
    } else {
      throw invalidPayload('Body must be a JSON object or array of log entries.');
    }

    if (entries.length === 0) {
      throw invalidPayload('Provide at least one log entry.');
    }
    if (entries.length > MAX_LOG_BATCH) {
      throw invalidPayload(`A batch can include at most ${MAX_LOG_BATCH} log entries.`);
    }

    return entries.map((entry, index) => this.parseEntry(entry, index));
  }

  private parseEntry(entry: unknown, index: number): ParsedLog {
    const prefix = `logs[${index}]`;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw invalidPayload('Log entry is malformed.', [
        fieldError(prefix, 'Each log entry must be a JSON object.'),
      ]);
    }

    const record = entry as Record<string, unknown>;
    const message = this.parseMessage(record.message, prefix);
    const level = this.parseLevel(record.level, prefix);
    const timestamp = this.parseTimestamp(record.timestamp, prefix);
    const service = this.parseService(record.service, prefix);
    const metadata = this.parseMetadata(record, prefix);

    return { message, level, timestamp, service, metadata };
  }

  private parseMessage(value: unknown, prefix: string): string {
    if (typeof value !== 'string' || !value.trim()) {
      throw invalidPayload('Log entry is malformed.', [
        fieldError(`${prefix}.message`, 'message is required.'),
      ]);
    }
    if (value.length > MAX_MESSAGE_LENGTH) {
      throw invalidPayload('Log entry is malformed.', [
        fieldError(
          `${prefix}.message`,
          `message must be ${MAX_MESSAGE_LENGTH} characters or fewer.`,
        ),
      ]);
    }
    return value;
  }

  private parseLevel(value: unknown, prefix: string): LogLevel {
    if (value === undefined || value === null || value === '') {
      return DEFAULT_LOG_LEVEL;
    }
    if (typeof value !== 'string') {
      throw invalidPayload('Log entry is malformed.', [
        fieldError(`${prefix}.level`, 'level must be a string.'),
      ]);
    }
    const level = value.toLowerCase();
    if (!LOG_LEVELS.includes(level as LogLevel)) {
      throw invalidPayload('Log entry is malformed.', [
        fieldError(
          `${prefix}.level`,
          `level must be one of: ${LOG_LEVELS.join(', ')}.`,
        ),
      ]);
    }
    return level as LogLevel;
  }

  private parseTimestamp(value: unknown, prefix: string): Date {
    if (value === undefined || value === null || value === '') {
      return new Date();
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      const ms = value < 1e12 ? value * 1000 : value;
      const date = new Date(ms);
      if (Number.isNaN(date.getTime())) {
        throw invalidPayload('Log entry is malformed.', [
          fieldError(`${prefix}.timestamp`, 'timestamp must be a valid Unix time.'),
        ]);
      }
      return date;
    }
    if (typeof value === 'string') {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) {
        throw invalidPayload('Log entry is malformed.', [
          fieldError(
            `${prefix}.timestamp`,
            'timestamp must be a valid ISO-8601 string.',
          ),
        ]);
      }
      return date;
    }
    throw invalidPayload('Log entry is malformed.', [
      fieldError(
        `${prefix}.timestamp`,
        'timestamp must be a Unix time or ISO-8601 string.',
      ),
    ]);
  }

  private parseService(value: unknown, prefix: string): string {
    if (value === undefined || value === null || value === '') {
      return DEFAULT_SERVICE;
    }
    if (typeof value !== 'string') {
      throw invalidPayload('Log entry is malformed.', [
        fieldError(`${prefix}.service`, 'service must be a string.'),
      ]);
    }
    const service = value.trim();
    if (!service) {
      return DEFAULT_SERVICE;
    }
    if (service.length > MAX_SERVICE_LENGTH) {
      throw invalidPayload('Log entry is malformed.', [
        fieldError(
          `${prefix}.service`,
          `service must be ${MAX_SERVICE_LENGTH} characters or fewer.`,
        ),
      ]);
    }
    return service;
  }

  private parseMetadata(record: Record<string, unknown>, prefix: string): string {
    const value = record.metadata;
    if (value !== undefined && value !== null && (typeof value !== 'object' || Array.isArray(value))) {
      throw invalidPayload('Log entry is malformed.', [
        fieldError(`${prefix}.metadata`, 'metadata must be a JSON object.'),
      ]);
    }
    const { serialized } = normalizeMetadata(value, record);
    if (serialized.length > MAX_METADATA_BYTES) {
      throw invalidPayload('Log entry is malformed.', [
        fieldError(
          `${prefix}.metadata`,
          `metadata must be ${MAX_METADATA_BYTES} bytes or fewer.`,
        ),
      ]);
    }
    return serialized;
  }
}
