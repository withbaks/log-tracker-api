import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export const UserId = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const request = context.switchToHttp().getRequest<{ userId?: string }>();
    return request.userId ?? '';
  },
);

export const OrgRole = createParamDecorator(
  (_data: unknown, context: ExecutionContext): 'owner' | 'member' | undefined => {
    const request = context
      .switchToHttp()
      .getRequest<{ orgRole?: 'owner' | 'member' }>();
    return request.orgRole;
  },
);
