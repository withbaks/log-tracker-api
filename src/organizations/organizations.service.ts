import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Organization,
  OrganizationInvite,
  Prisma,
  Project,
  User,
} from '@prisma/client';
import {
  apiKeyPrefix,
  apiKeysMatch,
  generateOrgKey,
  hashApiKey,
} from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';

export type OrgRole = 'owner' | 'member';
export type ProjectRole = 'admin' | 'member';

export type PublicProjectAccess = {
  projectId: string;
  name: string;
  role: ProjectRole;
};

export type ProjectAssignmentInput = {
  projectId: string;
  role?: ProjectRole;
};

export type PublicMember = {
  userId: string;
  email: string;
  name: string;
  role: OrgRole;
  projects: PublicProjectAccess[];
};

export type PublicInvite = {
  id: string;
  email: string;
  role: OrgRole;
  createdAt: string;
  projects: PublicProjectAccess[];
};

export type PublicProjectSummary = {
  id: string;
  organizationId: string;
  name: string;
  ingestUrl: string;
  apiKeyPrefix: string;
  readKey: {
    prefix: string;
    createdAt: string;
    lastUsedAt: string | null;
  } | null;
  lastLogAt: string | null;
  logCount: number;
  createdAt: string;
};

export type PublicOrganization = {
  id: string;
  name: string;
  accessKeyPrefix: string;
  createdAt: string;
  role: OrgRole;
  projects: PublicProjectSummary[];
  members: PublicMember[];
  invites: PublicInvite[];
};

export type PublicOrganizationSummary = {
  id: string;
  name: string;
  role: OrgRole;
  createdAt: string;
};

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async create(userId: string, name: string) {
    const accessKey = generateOrgKey();
    const organization = await this.prisma.$transaction(async (tx) => {
      const created = await tx.organization.create({
        data: {
          name,
          accessKeyHash: this.hash(accessKey),
          accessKeyPrefix: apiKeyPrefix(accessKey),
        },
      });
      await tx.organizationMember.create({
        data: {
          userId,
          organizationId: created.id,
          role: 'owner',
        },
      });
      return created;
    });

    return {
      ...(await this.getForUser(userId, organization.id)),
      accessKey,
    };
  }

  async listForUser(userId: string): Promise<PublicOrganizationSummary[]> {
    const memberships = await this.prisma.organizationMember.findMany({
      where: { userId },
      include: { organization: true },
      orderBy: { createdAt: 'asc' },
    });
    return memberships.map((row) => ({
      id: row.organization.id,
      name: row.organization.name,
      role: this.asRole(row.role),
      createdAt: row.organization.createdAt.toISOString(),
    }));
  }

  async join(userId: string, organizationId: string, accessKey: string) {
    const organization = await this.authenticateAccessKey(
      organizationId,
      accessKey,
    );
    await this.prisma.organizationMember.upsert({
      where: {
        userId_organizationId: {
          userId,
          organizationId: organization.id,
        },
      },
      update: {},
      create: {
        userId,
        organizationId: organization.id,
        role: 'member',
      },
    });
    return this.getForUser(userId, organization.id);
  }

  async getForUser(
    userId: string,
    organizationId: string,
  ): Promise<PublicOrganization> {
    const membership = await this.requireMembership(userId, organizationId);
    const organization = await this.requireOrganization(organizationId);
    const role = this.asRole(membership.role);
    const [projects, members, invites] = await Promise.all([
      this.visibleProjects(userId, organizationId, role),
      this.listMembers(organizationId),
      role === 'owner'
        ? this.prisma.organizationInvite.findMany({
            where: { organizationId },
            include: {
              projects: { include: { project: { select: { id: true, name: true } } } },
            },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
    ]);
    return this.toPublic(organization, projects, role, members, invites);
  }

  async rotateAccessKey(userId: string, organizationId: string) {
    await this.requireOwner(userId, organizationId);
    const accessKey = generateOrgKey();
    await this.prisma.organization.update({
      where: { id: organizationId },
      data: {
        accessKeyHash: this.hash(accessKey),
        accessKeyPrefix: apiKeyPrefix(accessKey),
      },
    });
    return {
      ...(await this.getForUser(userId, organizationId)),
      accessKey,
    };
  }

  async invite(
    userId: string,
    organizationId: string,
    email: string,
    role: OrgRole = 'member',
    projects: ProjectAssignmentInput[] = [],
  ) {
    await this.requireOwner(userId, organizationId);
    const assignments = await this.resolveAssignments(organizationId, projects);
    const existingMember = await this.prisma.organizationMember.findFirst({
      where: {
        organizationId,
        user: { email },
      },
    });
    if (existingMember) {
      throw new ConflictException({
        error: 'already_member',
        message: 'That person is already on this team.',
      });
    }

    const existingUser = await this.prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      await this.prisma.$transaction(async (tx) => {
        await tx.organizationMember.create({
          data: {
            userId: existingUser.id,
            organizationId,
            role,
          },
        });
        await this.replaceUserProjects(tx, existingUser.id, organizationId, assignments);
      });
      return this.getForUser(userId, organizationId);
    }

    await this.prisma.$transaction(async (tx) => {
      const invite = await tx.organizationInvite.upsert({
        where: {
          organizationId_email: { organizationId, email },
        },
        update: { role },
        create: { organizationId, email, role },
      });
      await this.replaceInviteProjects(tx, invite.id, assignments);
    });
    return this.getForUser(userId, organizationId);
  }

  async removeInvite(userId: string, organizationId: string, inviteId: string) {
    await this.requireOwner(userId, organizationId);
    const invite = await this.prisma.organizationInvite.findFirst({
      where: { id: inviteId, organizationId },
    });
    if (!invite) {
      throw new NotFoundException({
        error: 'not_found',
        message: 'Invite not found.',
      });
    }
    await this.prisma.organizationInvite.delete({ where: { id: inviteId } });
    return this.getForUser(userId, organizationId);
  }

  async removeMember(actorId: string, organizationId: string, targetUserId: string) {
    await this.requireOwner(actorId, organizationId);
    const target = await this.prisma.organizationMember.findUnique({
      where: {
        userId_organizationId: {
          userId: targetUserId,
          organizationId,
        },
      },
    });
    if (!target) {
      throw new NotFoundException({
        error: 'not_found',
        message: 'Member not found.',
      });
    }
    if (this.asRole(target.role) === 'owner') {
      const owners = await this.prisma.organizationMember.count({
        where: { organizationId, role: 'owner' },
      });
      if (owners <= 1) {
        throw new ForbiddenException({
          error: 'forbidden',
          message: 'A team needs at least one owner.',
        });
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.projectMember.deleteMany({
        where: {
          userId: targetUserId,
          project: { organizationId },
        },
      });
      await tx.organizationMember.delete({
        where: {
          userId_organizationId: {
            userId: targetUserId,
            organizationId,
          },
        },
      });
    });
    return this.getForUser(actorId, organizationId);
  }

  async updateInvite(
    userId: string,
    organizationId: string,
    inviteId: string,
    patch: { role?: OrgRole; projects?: ProjectAssignmentInput[] },
  ) {
    await this.requireOwner(userId, organizationId);
    const invite = await this.prisma.organizationInvite.findFirst({
      where: { id: inviteId, organizationId },
    });
    if (!invite) {
      throw new NotFoundException({
        error: 'not_found',
        message: 'Invite not found.',
      });
    }
    if (!patch.role && !patch.projects) {
      throw new BadRequestException({
        error: 'invalid_payload',
        message: 'Provide a role or project list to update.',
      });
    }
    if (patch.role) {
      await this.prisma.organizationInvite.update({
        where: { id: inviteId },
        data: { role: patch.role },
      });
    }
    if (patch.projects) {
      const assignments = await this.resolveAssignments(organizationId, patch.projects);
      await this.replaceInviteProjects(this.prisma, inviteId, assignments);
    }
    return this.getForUser(userId, organizationId);
  }

  async updateMemberRole(
    actorId: string,
    organizationId: string,
    targetUserId: string,
    role?: OrgRole,
    projects?: ProjectAssignmentInput[],
  ) {
    await this.requireOwner(actorId, organizationId);
    const target = await this.prisma.organizationMember.findUnique({
      where: {
        userId_organizationId: {
          userId: targetUserId,
          organizationId,
        },
      },
    });
    if (!target) {
      throw new NotFoundException({
        error: 'not_found',
        message: 'Member not found.',
      });
    }
    if (role && this.asRole(target.role) === 'owner' && role !== 'owner') {
      const owners = await this.prisma.organizationMember.count({
        where: { organizationId, role: 'owner' },
      });
      if (owners <= 1) {
        throw new ForbiddenException({
          error: 'forbidden',
          message: 'A team needs at least one owner.',
        });
      }
    }
    if (!role && !projects) {
      throw new BadRequestException({
        error: 'invalid_payload',
        message: 'Provide a role or project list to update.',
      });
    }
    if (role) {
      await this.prisma.organizationMember.update({
        where: { id: target.id },
        data: { role },
      });
    }
    if (projects) {
      const assignments = await this.resolveAssignments(organizationId, projects);
      await this.replaceUserProjects(this.prisma, targetUserId, organizationId, assignments);
    }
    return this.getForUser(actorId, organizationId);
  }

  ingestUrl(projectId: string): string {
    const base = this.config
      .getOrThrow<string>('PUBLIC_API_URL')
      .replace(/\/$/, '');
    return `${base}/ingest/${projectId}`;
  }

  toPublic(
    organization: Organization,
    projects: Project[],
    role: OrgRole,
    members: PublicMember[],
    invites: Array<
      OrganizationInvite & {
        projects?: Array<{
          projectId: string;
          role: string;
          project: { id: string; name: string };
        }>;
      }
    >,
  ): PublicOrganization {
    return {
      id: organization.id,
      name: organization.name,
      accessKeyPrefix: organization.accessKeyPrefix,
      createdAt: organization.createdAt.toISOString(),
      role,
      projects: projects.map((project) => this.toProjectSummary(project)),
      members,
      invites: invites.map((invite) => ({
        id: invite.id,
        email: invite.email,
        role: this.asRole(invite.role),
        createdAt: invite.createdAt.toISOString(),
        projects: (invite.projects ?? []).map((row) => ({
          projectId: row.project.id,
          name: row.project.name,
          role: this.asProjectRole(row.role),
        })),
      })),
    };
  }

  toProjectSummary(project: Project): PublicProjectSummary {
    return {
      id: project.id,
      organizationId: project.organizationId,
      name: project.name,
      ingestUrl: this.ingestUrl(project.id),
      apiKeyPrefix: project.apiKeyPrefix,
      readKey:
        project.readKeyPrefix && project.readKeyCreatedAt
          ? {
              prefix: project.readKeyPrefix,
              createdAt: project.readKeyCreatedAt.toISOString(),
              lastUsedAt: project.readKeyLastUsedAt?.toISOString() ?? null,
            }
          : null,
      lastLogAt: project.lastLogAt?.toISOString() ?? null,
      logCount: project.logCount,
      createdAt: project.createdAt.toISOString(),
    };
  }

  async requireOrganization(organizationId: string): Promise<Organization> {
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
    });
    if (!organization) {
      throw new NotFoundException({
        error: 'not_found',
        message: 'Team not found.',
      });
    }
    return organization;
  }

  async requireMembership(userId: string, organizationId: string) {
    const membership = await this.prisma.organizationMember.findUnique({
      where: {
        userId_organizationId: { userId, organizationId },
      },
    });
    if (!membership) {
      throw new ForbiddenException({
        error: 'forbidden',
        message: 'You are not a member of this team.',
      });
    }
    return membership;
  }

  async requireOwner(userId: string, organizationId: string) {
    const membership = await this.requireMembership(userId, organizationId);
    if (this.asRole(membership.role) !== 'owner') {
      throw new ForbiddenException({
        error: 'forbidden',
        message: 'Only team owners can do that.',
      });
    }
    return membership;
  }

  async listMembers(organizationId: string): Promise<PublicMember[]> {
    const [rows, assignments] = await Promise.all([
      this.prisma.organizationMember.findMany({
        where: { organizationId },
        include: { user: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.projectMember.findMany({
        where: { project: { organizationId } },
        include: { project: { select: { id: true, name: true } } },
      }),
    ]);
    const byUser = new Map<string, PublicProjectAccess[]>();
    for (const row of assignments) {
      const list = byUser.get(row.userId) ?? [];
      list.push({
        projectId: row.project.id,
        name: row.project.name,
        role: this.asProjectRole(row.role),
      });
      byUser.set(row.userId, list);
    }
    return rows.map((row) =>
      this.toMember(row.user, this.asRole(row.role), byUser.get(row.userId) ?? []),
    );
  }

  toMember(user: User, role: OrgRole, projects: PublicProjectAccess[] = []): PublicMember {
    return {
      userId: user.id,
      email: user.email,
      name: user.name,
      role,
      projects,
    };
  }

  asRole(role: string): OrgRole {
    return role === 'owner' ? 'owner' : 'member';
  }

  asProjectRole(role: string): ProjectRole {
    return role === 'admin' ? 'admin' : 'member';
  }

  private async resolveAssignments(
    organizationId: string,
    projects: ProjectAssignmentInput[],
  ): Promise<Array<{ projectId: string; role: ProjectRole }>> {
    if (projects.length === 0) {
      return [];
    }
    const unique = new Map<string, ProjectRole>();
    for (const item of projects) {
      unique.set(item.projectId, item.role === 'admin' ? 'admin' : 'member');
    }
    const ids = [...unique.keys()];
    const rows = await this.prisma.project.findMany({
      where: { organizationId, id: { in: ids } },
      select: { id: true },
    });
    if (rows.length !== ids.length) {
      throw new NotFoundException({
        error: 'not_found',
        message: 'One of those projects is not on this team.',
      });
    }
    return ids.map((projectId) => ({
      projectId,
      role: unique.get(projectId) ?? 'member',
    }));
  }

  private async replaceInviteProjects(
    db: Prisma.TransactionClient | PrismaService,
    inviteId: string,
    assignments: Array<{ projectId: string; role: ProjectRole }>,
  ) {
    await db.organizationInviteProject.deleteMany({ where: { inviteId } });
    if (assignments.length === 0) {
      return;
    }
    await db.organizationInviteProject.createMany({
      data: assignments.map((item) => ({
        inviteId,
        projectId: item.projectId,
        role: item.role,
      })),
    });
  }

  private async replaceUserProjects(
    db: Prisma.TransactionClient | PrismaService,
    userId: string,
    organizationId: string,
    assignments: Array<{ projectId: string; role: ProjectRole }>,
  ) {
    await db.projectMember.deleteMany({
      where: {
        userId,
        project: { organizationId },
      },
    });
    if (assignments.length === 0) {
      return;
    }
    await db.projectMember.createMany({
      data: assignments.map((item) => ({
        userId,
        projectId: item.projectId,
        role: item.role,
      })),
    });
  }

  private async visibleProjects(
    userId: string,
    organizationId: string,
    role: OrgRole,
  ): Promise<Project[]> {
    if (role === 'owner') {
      return this.prisma.project.findMany({
        where: { organizationId },
        orderBy: { createdAt: 'asc' },
      });
    }

    const assigned = await this.prisma.projectMember.findMany({
      where: {
        userId,
        project: { organizationId },
      },
      include: { project: true },
    });
    return assigned
      .map((row) => row.project)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  private async authenticateAccessKey(
    organizationId: string,
    accessKey: string,
  ): Promise<Organization> {
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
    });
    if (!organization) {
      throw this.invalidKey();
    }

    const providedHash = this.hash(accessKey);
    if (!apiKeysMatch(providedHash, organization.accessKeyHash)) {
      throw this.invalidKey();
    }

    return organization;
  }

  private hash(accessKey: string): string {
    return hashApiKey(accessKey, this.config.getOrThrow<string>('API_KEY_PEPPER'));
  }

  private invalidKey(): UnauthorizedException {
    return new UnauthorizedException({
      error: 'invalid_api_key',
      message: 'Access key is invalid.',
    });
  }
}
