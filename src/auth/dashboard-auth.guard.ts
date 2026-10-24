import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';

type DashboardPayload = {
  sub?: string;
};

@Injectable()
export class DashboardAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const token = this.readBearer(request.headers.authorization);
    if (!token) {
      throw new UnauthorizedException({
        error: 'unauthorized',
        message: 'A dashboard token is required.',
      });
    }

    let payload: DashboardPayload;
    try {
      payload = this.jwt.verify<DashboardPayload>(token);
    } catch {
      throw new UnauthorizedException({
        error: 'unauthorized',
        message: 'Dashboard session is invalid or expired.',
      });
    }

    const workspaceId = this.workspaceIdFromRequest(request);
    if (!payload.sub || !workspaceId || payload.sub !== workspaceId) {
      throw new UnauthorizedException({
        error: 'unauthorized',
        message: 'Dashboard session does not match this workspace.',
      });
    }

    request.params.workspaceId = workspaceId;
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

  private workspaceIdFromRequest(request: Request): string | undefined {
    const value = request.params.workspaceId ?? request.params.id;
    return typeof value === 'string' ? value : undefined;
  }
}
