import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hashPassword, verifyPassword } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';

export type PublicUser = {
  id: string;
  email: string;
  name: string;
};

export type PublicMembership = {
  id: string;
  name: string;
  role: 'owner' | 'member';
  createdAt: string;
};

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async register(email: string, name: string, password: string) {
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException({
        error: 'email_taken',
        message: 'An account with that email already exists.',
      });
    }

    const user = await this.prisma.user.create({
      data: {
        email,
        name,
        passwordHash: hashPassword(password),
      },
    });

    await this.acceptInvites(user.id, user.email);

    return {
      ...this.toPublic(user),
      token: this.sign(user.id),
    };
  }

  async login(email: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || !verifyPassword(password, user.passwordHash)) {
      throw new UnauthorizedException({
        error: 'invalid_credentials',
        message: 'Email or password is incorrect.',
      });
    }

    return {
      ...this.toPublic(user),
      token: this.sign(user.id),
    };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new UnauthorizedException({
        error: 'unauthorized',
        message: 'Account was not found.',
      });
    }

    const memberships = await this.prisma.organizationMember.findMany({
      where: { userId },
      include: { organization: true },
      orderBy: { createdAt: 'asc' },
    });

    return {
      ...this.toPublic(user),
      organizations: memberships.map((row) => ({
        id: row.organizationId,
        name: row.organization.name,
        role: row.role as 'owner' | 'member',
        createdAt: row.organization.createdAt.toISOString(),
      })),
    };
  }

  toPublic(user: { id: string; email: string; name: string }): PublicUser {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
    };
  }

  sign(userId: string): string {
    return this.jwt.sign({ sub: userId, typ: 'user' });
  }

  private async acceptInvites(userId: string, email: string) {
    const invites = await this.prisma.organizationInvite.findMany({
      where: { email },
      include: { projects: true },
    });
    if (invites.length === 0) {
      return;
    }

    await this.prisma.$transaction(async (tx) => {
      for (const invite of invites) {
        await tx.organizationMember.upsert({
          where: {
            userId_organizationId: {
              userId,
              organizationId: invite.organizationId,
            },
          },
          update: {
            role: invite.role === 'owner' ? 'owner' : 'member',
          },
          create: {
            userId,
            organizationId: invite.organizationId,
            role: invite.role === 'owner' ? 'owner' : 'member',
          },
        });
        for (const assignment of invite.projects) {
          await tx.projectMember.upsert({
            where: {
              userId_projectId: {
                userId,
                projectId: assignment.projectId,
              },
            },
            update: {
              role: assignment.role === 'admin' ? 'admin' : 'member',
            },
            create: {
              userId,
              projectId: assignment.projectId,
              role: assignment.role === 'admin' ? 'admin' : 'member',
            },
          });
        }
      }
      await tx.organizationInvite.deleteMany({ where: { email } });
    });
  }
}
