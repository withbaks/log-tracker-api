import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';

@Injectable()
export class ProjectManageGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      orgRole?: 'owner' | 'member';
      projectRole?: 'admin' | 'member';
    }>();
    if (request.orgRole === 'owner' || request.projectRole === 'admin') {
      return true;
    }
    throw new ForbiddenException({
      error: 'forbidden',
      message: 'Only team owners or project admins can do that.',
    });
  }
}
