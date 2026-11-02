import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Organization, OrganizationInvite, Project, User } from '@prisma/client';
import {
  apiKeyPrefix,
  apiKeysMatch,
  generateOrgKey,
  hashApiKey,
} from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';

export type OrgRole = 'owner' | 'member';

export type PublicMember = {
  userId: string;
  email: string;
  name: string;
  role: OrgRole;
};

export type PublicInvite = {
  id: string;
  email: string;
  role: OrgRole;
  createdAt: string;
};

export type PublicProjectSummary = {
  id: string;
  organizationId: string;
  name: string;
  ingestUrl: string;
  apiKeyPrefix: string;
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
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([] as OrganizationInvite[]),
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
  ) {
    await this.requireOwner(userId, organizationId);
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
      await this.prisma.organizationMember.create({
        data: {
          userId: existingUser.id,
          organizationId,
          role,
        },
      });
      return this.getForUser(userId, organizationId);
    }

    await this.prisma.organizationInvite.upsert({
      where: {
        organizationId_email: { organizationId, email },
      },
      update: { role },
      create: { organizationId, email, role },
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

  async updateMemberRole(
    actorId: string,
    organizationId: string,
    targetUserId: string,
    role: OrgRole,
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
    if (this.asRole(target.role) === 'owner' && role !== 'owner') {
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
    await this.prisma.organizationMember.update({
      where: { id: target.id },
      data: { role },
    });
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
    invites: OrganizationInvite[],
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
    const rows = await this.prisma.organizationMember.findMany({
      where: { organizationId },
      include: { user: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.toMember(row.user, this.asRole(row.role)));
  }

  toMember(user: User, role: OrgRole): PublicMember {
    return {
      userId: user.id,
      email: user.email,
      name: user.name,
      role,
    };
  }

  asRole(role: string): OrgRole {
    return role === 'owner' ? 'owner' : 'member';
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
