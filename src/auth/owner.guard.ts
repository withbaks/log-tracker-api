import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';

@Injectable()
export class OwnerGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<{ orgRole?: 'owner' | 'member' }>();
    if (request.orgRole !== 'owner') {
      throw new ForbiddenException({
        error: 'forbidden',
        message: 'Only team owners can do that.',
      });
    }
    return true;
  }
}
