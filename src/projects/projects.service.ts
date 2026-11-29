import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Project } from '@prisma/client';
import { LIVE_WINDOW_MS } from '../common/constants';
import {
  apiKeyPrefix,
  apiKeysMatch,
  generateApiKey,
  generateReadKey,
  hashApiKey,
} from '../common/crypto';
import { OrganizationsService } from '../organizations/organizations.service';
import { PrismaService } from '../prisma/prisma.service';
import { buildPulse } from './pulse';

export type ProjectRole = 'admin' | 'member';

export type PublicProjectMember = {
  userId: string;
  email: string;
  name: string;
  role: ProjectRole;
};

export type PublicProject = {
  id: string;
  organizationId: string;
  name: string;
  ingestUrl: string;
  apiKeyPrefix: string;
  lastLogAt: string | null;
  logCount: number;
  createdAt: string;
  members: PublicProjectMember[];
};

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly organizations: OrganizationsService,
    private readonly config: ConfigService,
  ) {}

  async create(organizationId: string, name: string, userId: string) {
    await this.organizations.requireOrganization(organizationId);
    const apiKey = generateApiKey();
    const project = await this.prisma.$transaction(async (tx) => {
      const created = await tx.project.create({
        data: {
          organizationId,
          name,
          apiKeyHash: this.hash(apiKey),
          apiKeyPrefix: apiKeyPrefix(apiKey),
        },
      });
      await tx.projectMember.create({
        data: {
          userId,
          projectId: created.id,
          role: 'admin',
        },
      });
      return created;
    });

    return {
      ...(await this.toPublic(project)),
      apiKey,
    };
  }

  async getById(
    organizationId: string,
    projectId: string,
  ): Promise<PublicProject> {
    const project = await this.requireInOrg(organizationId, projectId);
    return this.toPublic(project);
  }

  async rotateKey(organizationId: string, projectId: string) {
    await this.requireInOrg(organizationId, projectId);
    const apiKey = generateApiKey();
    const project = await this.prisma.project.update({
      where: { id: projectId },
      data: {
        apiKeyHash: this.hash(apiKey),
        apiKeyPrefix: apiKeyPrefix(apiKey),
      },
    });

    return {
      ...(await this.toPublic(project)),
      apiKey,
    };
  }

  /** Creates or replaces the project's read-only key. The key is shown once. */
  async createReadKey(organizationId: string, projectId: string) {
    await this.requireInOrg(organizationId, projectId);
    const readKey = generateReadKey();
    const project = await this.prisma.project.update({
      where: { id: projectId },
      data: {
        readKeyHash: this.hash(readKey),
        readKeyPrefix: apiKeyPrefix(readKey),
        readKeyCreatedAt: new Date(),
        readKeyLastUsedAt: null,
      },
    });
    return {
      ...(await this.toPublic(project)),
      newReadKey: readKey,
    };
  }

  async revokeReadKey(organizationId: string, projectId: string) {
    await this.requireInOrg(organizationId, projectId);
    const project = await this.prisma.project.update({
      where: { id: projectId },
      data: {
        readKeyHash: null,
        readKeyPrefix: null,
        readKeyCreatedAt: null,
        readKeyLastUsedAt: null,
      },
    });
    return this.toPublic(project);
  }

  /**
   * Checks a read-only key against the project in the URL. The key must belong
   * to that exact project and team; it grants nothing else.
   */
  async authenticateReadKey(
    organizationId: string,
    projectId: string,
    readKey: string,
  ): Promise<Project> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId },
    });
    if (
      !project?.readKeyHash ||
      !apiKeysMatch(this.hash(readKey), project.readKeyHash)
    ) {
      throw new UnauthorizedException({
        error: 'invalid_read_key',
        message: 'Read key is invalid or was revoked.',
      });
    }
    // Record use at most every few minutes so polling doesn't write on every request.
    const last = project.readKeyLastUsedAt?.getTime() ?? 0;
    if (Date.now() - last > 5 * 60 * 1000) {
      await this.prisma.project.update({
        where: { id: project.id },
        data: { readKeyLastUsedAt: new Date() },
      });
    }
    return project;
  }

  async listMembers(organizationId: string, projectId: string) {
    await this.requireInOrg(organizationId, projectId);
    return this.projectMembers(projectId);
  }

  async assignMember(
    organizationId: string,
    projectId: string,
    targetUserId: string,
    role: ProjectRole = 'member',
  ) {
    await this.requireInOrg(organizationId, projectId);
    const membership = await this.prisma.organizationMember.findUnique({
      where: {
        userId_organizationId: {
          userId: targetUserId,
          organizationId,
        },
      },
    });
    if (!membership) {
      throw new BadRequestException({
        error: 'not_a_member',
        message: 'That person is not on this team yet. Invite them first.',
      });
    }

    await this.prisma.projectMember.upsert({
      where: {
        userId_projectId: {
          userId: targetUserId,
          projectId,
        },
      },
      update: { role },
      create: {
        userId: targetUserId,
        projectId,
        role,
      },
    });
    return this.getById(organizationId, projectId);
  }

  async updateMemberRole(
    organizationId: string,
    projectId: string,
    targetUserId: string,
    role: ProjectRole,
  ) {
    await this.requireInOrg(organizationId, projectId);
    const membership = await this.prisma.projectMember.findUnique({
      where: {
        userId_projectId: {
          userId: targetUserId,
          projectId,
        },
      },
    });
    if (!membership) {
      throw new NotFoundException({
        error: 'not_found',
        message: 'That person is not assigned to this project.',
      });
    }
    await this.prisma.projectMember.update({
      where: { id: membership.id },
      data: { role },
    });
    return this.getById(organizationId, projectId);
  }

  async removeMember(
    organizationId: string,
    projectId: string,
    targetUserId: string,
  ) {
    await this.requireInOrg(organizationId, projectId);
    await this.prisma.projectMember.deleteMany({
      where: { userId: targetUserId, projectId },
    });
    return this.getById(organizationId, projectId);
  }

  async stats(organizationId: string, projectId: string) {
    const project = await this.requireInOrg(organizationId, projectId);
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [services, lastReceived, levelRows, recent, checkRows] = await Promise.all([
      this.prisma.logEntry.findMany({
        where: { projectId },
        distinct: ['service'],
        select: { service: true },
        orderBy: { service: 'asc' },
      }),
      this.prisma.logEntry.findFirst({
        where: { projectId },
        orderBy: { receivedAt: 'desc' },
        select: { receivedAt: true },
      }),
      this.prisma.logEntry.groupBy({
        by: ['level'],
        where: { projectId },
        _count: { _all: true },
      }),
      this.prisma.logEntry.findMany({
        where: { projectId, receivedAt: { gte: since } },
        select: { receivedAt: true, level: true, metadata: true },
        orderBy: { receivedAt: 'desc' },
        take: 3000,
      }),
      this.prisma.probeCheck.findMany({
        where: { projectId },
        select: { enabled: true, lastOk: true },
      }),
    ]);

    const levels = { debug: 0, info: 0, warn: 0, error: 0, fatal: 0 };
    for (const row of levelRows) {
      if (row.level in levels) {
        levels[row.level as keyof typeof levels] = row._count._all;
      }
    }

    const bucketMs = 60 * 60 * 1000;
    const endHour = new Date();
    endHour.setUTCMinutes(0, 0, 0);
    endHour.setUTCSeconds(0, 0);
    const origin = endHour.getTime() - 23 * bucketMs;
    const hours = Array.from({ length: 24 }, (_, index) => ({
      at: new Date(origin + index * bucketMs).toISOString(),
      count: 0,
      errors: 0,
    }));
    for (const row of recent) {
      const ts = new Date(row.receivedAt).getTime();
      let index = Math.floor((ts - origin) / bucketMs);
      if (index < 0) {
        index = 0;
      }
      if (index > 23) {
        index = 23;
      }
      hours[index].count += 1;
      if (row.level === 'error' || row.level === 'fatal') {
        hours[index].errors += 1;
      }
    }
    const last24h = recent.length;
    const last24hErrors = recent.filter(
      (row) => row.level === 'error' || row.level === 'fatal',
    ).length;

    const lastReceivedAt = lastReceived?.receivedAt ?? project.lastLogAt;
    const pulse = buildPulse(recent, Date.now(), lastReceivedAt);
    const failingChecks = checkRows.filter(
      (row) => row.enabled && row.lastOk === false,
    ).length;
    return {
      logCount: project.logCount,
      lastLogAt: project.lastLogAt?.toISOString() ?? null,
      lastReceivedAt: lastReceivedAt?.toISOString() ?? null,
      status: this.ingestStatus(lastReceivedAt, project.logCount),
      services: services.map((row) => row.service),
      levels,
      last24h,
      last24hErrors,
      hours,
      checks: {
        total: checkRows.length,
        failing: failingChecks,
      },
      ...pulse,
    };
  }

  async authenticateApiKey(projectId: string, apiKey: string): Promise<Project> {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
    });
    if (!project) {
      throw this.invalidKey();
    }

    const providedHash = this.hash(apiKey);
    if (!apiKeysMatch(providedHash, project.apiKeyHash)) {
      throw this.invalidKey();
    }

    return project;
  }

  async requireInOrg(
    organizationId: string,
    projectId: string,
  ): Promise<Project> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId },
    });
    if (!project) {
      throw new NotFoundException({
        error: 'not_found',
        message: 'Project not found.',
      });
    }
    return project;
  }

  async toPublic(project: Project): Promise<PublicProject> {
    const members = await this.projectMembers(project.id);
    return {
      ...this.organizations.toProjectSummary(project),
      members,
    };
  }

  private async projectMembers(projectId: string): Promise<PublicProjectMember[]> {
    const rows = await this.prisma.projectMember.findMany({
      where: { projectId },
      include: { user: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => ({
      userId: row.userId,
      email: row.user.email,
      name: row.user.name,
      role: row.role === 'admin' ? 'admin' : 'member',
    }));
  }

  private hash(apiKey: string): string {
    return hashApiKey(apiKey, this.config.getOrThrow<string>('API_KEY_PEPPER'));
  }

  private ingestStatus(
    lastReceivedAt: Date | null,
    logCount: number,
  ): 'waiting' | 'idle' | 'live' {
    if (!lastReceivedAt || logCount === 0) {
      return 'waiting';
    }
    if (Date.now() - lastReceivedAt.getTime() <= LIVE_WINDOW_MS) {
      return 'live';
    }
    return 'idle';
  }

  private invalidKey(): UnauthorizedException {
    return new UnauthorizedException({
      error: 'invalid_api_key',
      message: 'API key is invalid.',
    });
  }
}
