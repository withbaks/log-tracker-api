import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { DashboardAuthGuard } from '../auth/dashboard-auth.guard';
import { isReadKey } from '../common/crypto';
import { ProjectsService } from './projects.service';

type ReadRequest = Request & { readKey?: boolean };

/**
 * For read-only project routes (logs, stats): accepts a signed-in user exactly
 * like DashboardAuthGuard, or a project read key (`ltr_...`) for that project.
 */
@Injectable()
export class ReadAccessGuard implements CanActivate {
  constructor(
    private readonly dashboard: DashboardAuthGuard,
    private readonly projects: ProjectsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ReadRequest>();
    const token = bearer(request.headers.authorization);
    if (!token || !isReadKey(token)) {
      return this.dashboard.canActivate(context);
    }
    if (request.method !== 'GET') {
      throw new UnauthorizedException({
        error: 'read_only_key',
        message: 'Read keys can only read.',
      });
    }
    const organizationId = param(request, 'organizationId');
    const projectId = param(request, 'projectId');
    if (!organizationId || !projectId) {
      throw new UnauthorizedException({
        error: 'invalid_read_key',
        message: 'Read key is invalid or was revoked.',
      });
    }
    await this.projects.authenticateReadKey(organizationId, projectId, token);
    request.readKey = true;
    return true;
  }
}

function bearer(authorization?: string): string | null {
  const [scheme, token] = (authorization ?? '').split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token.trim() : null;
}

function param(request: Request, key: string): string | undefined {
  const value = request.params[key];
  return typeof value === 'string' ? value : undefined;
}
