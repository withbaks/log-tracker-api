import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';

type UserPayload = {
  sub?: string;
  typ?: string;
};

@Injectable()
export class UserAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request & { userId?: string }>();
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
}
