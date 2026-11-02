import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';

type UserPayload = {
  sub?: string;
  typ?: string;
};

type AuthedRequest = Request & {
  userId?: string;
  orgRole?: 'owner' | 'member';
  projectRole?: 'admin' | 'member';
};

@Injectable()
export class DashboardAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const token = this.readBearer(request.headers.authorization);
    if (!token) {
      throw new UnauthorizedException({
        error: 'unauthorized',
        message: 'Sign in to continue.',
      });
    }

    let payload: UserPayload;
    try {
      payload = this.jwt.verify<UserPayload>(token);
    } catch {
      throw new UnauthorizedException({
        error: 'unauthorized',
        message: 'Session is invalid or expired.',
      });
    }

    if (payload.typ !== 'user' || !payload.sub) {
      throw new UnauthorizedException({
        error: 'unauthorized',
        message: 'Sign in to continue.',
      });
    }

    request.userId = payload.sub;
    const organizationId = this.param(request, 'organizationId') ?? this.param(request, 'id');
    if (!organizationId) {
      return true;
    }

    const membership = await this.prisma.organizationMember.findUnique({
      where: {
        userId_organizationId: {
          userId: payload.sub,
          organizationId,
        },
      },
    });
    if (!membership) {
      throw new ForbiddenException({
        error: 'forbidden',
        message: 'You are not a member of this team.',
      });
    }

    request.orgRole = membership.role === 'owner' ? 'owner' : 'member';
    request.params.organizationId = organizationId;

    const projectId = this.param(request, 'projectId');
    if (!projectId) {
      return true;
    }
    if (membership.role === 'owner') {
      request.projectRole = 'admin';
      return true;
    }

    const assigned = await this.prisma.projectMember.findUnique({
      where: {
        userId_projectId: {
          userId: payload.sub,
          projectId,
        },
      },
    });
    if (!assigned) {
      throw new ForbiddenException({
        error: 'forbidden',
        message: 'You are not assigned to this project.',
      });
    }

    request.projectRole = assigned.role === 'admin' ? 'admin' : 'member';
    return true;
  }

  private readBearer(authorization?: string): string | null {
    if (!authorization) {
      return null;
    }
    const [scheme, token] = authorization.split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) {
      return null;
    }
    return token;
  }

  private param(request: Request, key: string): string | undefined {
    const value = request.params[key];
    return typeof value === 'string' ? value : undefined;
  }
}
