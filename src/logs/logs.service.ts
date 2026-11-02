import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { LOG_LEVELS, type LogLevel } from '../common/constants';
import { fieldError, invalidPayload } from '../common/validation';
import { PrismaService } from '../prisma/prisma.service';

export type PublicLog = {
  id: string;
  timestamp: string;
  receivedAt: string;
  level: string;
  message: string;
  service: string;
  metadata: Record<string, unknown>;
};

type ListQuery = {
  q?: string;
  level?: string;
  service?: string;
  from?: string;
  to?: string;
  cursor?: string;
  limit?: string;
};

@Injectable()
export class LogsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(projectId: string, query: ListQuery) {
    const limit = this.parseLimit(query.limit);
    const filters = this.buildFilters(projectId, query);
    const cursor = this.decodeCursor(query.cursor);

    const rows = await this.prisma.logEntry.findMany({
      where: cursor
        ? {
            AND: [
              filters,
              {
                OR: [
                  { timestamp: { lt: cursor.timestamp } },
                  {
                    timestamp: cursor.timestamp,
                    id: { lt: cursor.id },
                  },
                ],
              },
            ],
          }
        : filters,
      orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const last = page[page.length - 1];

    return {
      items: page.map((row) => this.toPublic(row)),
      nextCursor: hasMore && last ? this.encodeCursor(last.timestamp, last.id) : null,
    };
  }

  async appendInternal(
    projectId: string,
    entry: {
      level: string;
      message: string;
      service: string;
      metadata?: Record<string, unknown>;
    },
  ): Promise<PublicLog> {
    const now = new Date();
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.logEntry.create({
        data: {
          projectId,
          timestamp: now,
          receivedAt: now,
          level: entry.level,
          message: entry.message,
          service: entry.service,
          metadata: JSON.stringify(entry.metadata ?? {}),
        },
      });
      await tx.project.update({
        where: { id: projectId },
        data: {
          lastLogAt: now,
          logCount: { increment: 1 },
        },
      });
      return created;
    });
    return this.toPublic(row);
  }

  async getOne(projectId: string, logId: string): Promise<PublicLog> {
    const row = await this.prisma.logEntry.findFirst({
      where: { id: logId, projectId },
    });
    if (!row) {
      throw new NotFoundException({
        error: 'not_found',
        message: 'Log entry not found.',
      });
    }
    return this.toPublic(row);
  }

  toPublic(row: {
    id: string;
    timestamp: Date;
    receivedAt: Date;
    level: string;
    message: string;
    service: string;
    metadata: string;
  }): PublicLog {
    return {
      id: row.id,
      timestamp: row.timestamp.toISOString(),
      receivedAt: row.receivedAt.toISOString(),
      level: row.level,
      message: row.message,
      service: row.service,
      metadata: this.parseMetadata(row.metadata),
    };
  }

  private buildFilters(
    projectId: string,
    query: ListQuery,
  ): Prisma.LogEntryWhereInput {
    const where: Prisma.LogEntryWhereInput = { projectId };

    if (query.q?.trim()) {
      if (query.q.trim().length > 200) {
        throw invalidPayload('Search query is too long.', [
          fieldError('q', 'q must be 200 characters or fewer.'),
        ]);
      }
      where.message = { contains: query.q.trim() };
    }

    if (query.level) {
      const level = query.level.toLowerCase();
      if (!LOG_LEVELS.includes(level as LogLevel)) {
        throw invalidPayload('Filter is invalid.', [
          fieldError(
            'level',
            `level must be one of: ${LOG_LEVELS.join(', ')}.`,
          ),
        ]);
      }
      where.level = level;
    }

    if (query.service?.trim()) {
      where.service = query.service.trim();
    }

    const from = this.parseDate(query.from, 'from');
    const to = this.parseDate(query.to, 'to');
    if (from || to) {
      where.timestamp = {
        ...(from ? { gte: from } : {}),
        ...(to ? { lte: to } : {}),
      };
    }

    return where;
  }

  private parseLimit(value?: string): number {
    if (!value) {
      return 50;
    }
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
      throw invalidPayload('limit must be an integer between 1 and 100.');
    }
    return parsed;
  }

  private parseDate(value: string | undefined, field: string): Date | undefined {
    if (!value) {
      return undefined;
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw invalidPayload('Time range is invalid.', [
        fieldError(field, `${field} must be a valid ISO-8601 timestamp.`),
      ]);
    }
    return date;
  }

  private encodeCursor(timestamp: Date, id: string): string {
    return Buffer.from(`${timestamp.toISOString()}|${id}`).toString('base64url');
  }

  private decodeCursor(cursor?: string): { timestamp: Date; id: string } | null {
    if (!cursor) {
      return null;
    }
    try {
      const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
      const separator = decoded.lastIndexOf('|');
      if (separator <= 0) {
        throw new Error('bad cursor');
      }
      const timestamp = new Date(decoded.slice(0, separator));
      const id = decoded.slice(separator + 1);
      if (Number.isNaN(timestamp.getTime()) || !id) {
        throw new Error('bad cursor');
      }
      return { timestamp, id };
    } catch {
      throw invalidPayload('cursor is invalid.');
    }
  }

  private parseMetadata(raw: string): Record<string, unknown> {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      return {};
    } catch {
      return {};
    }
  }
}
