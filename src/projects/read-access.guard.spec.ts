import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { generateReadKey, hashApiKey } from '../common/crypto';
import { ProjectsService } from './projects.service';
import { ReadAccessGuard } from './read-access.guard';

// These packages ship as ESM that this Jest setup doesn't load; the guard only needs their shapes.
jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));
jest.mock('../auth/dashboard-auth.guard', () => ({
  DashboardAuthGuard: class {},
}));

const PEPPER = 'test-pepper';

function context(request: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

function setup(stored: {
  readKeyHash: string | null;
  readKeyLastUsedAt?: Date | null;
}) {
  const project = {
    id: 'p1',
    organizationId: 'org1',
    readKeyLastUsedAt: null,
    ...stored,
  };
  const prisma = {
    project: {
      findFirst: jest.fn(
        ({ where }: { where: { id: string; organizationId: string } }) =>
          Promise.resolve(
            where.id === project.id &&
              where.organizationId === project.organizationId
              ? project
              : null,
          ),
      ),
      update: jest.fn(() => Promise.resolve(project)),
    },
  };
  const config = { getOrThrow: () => PEPPER } as unknown as ConfigService;
  const projects = new ProjectsService(prisma as never, {} as never, config);
  const dashboard = { canActivate: jest.fn(() => Promise.resolve(true)) };
  const guard = new ReadAccessGuard(dashboard as never, projects);
  return { guard, dashboard, prisma };
}

const request = (token: string, over: Record<string, unknown> = {}) => ({
  method: 'GET',
  headers: { authorization: `Bearer ${token}` },
  params: { organizationId: 'org1', projectId: 'p1' },
  ...over,
});

describe('ReadAccessGuard', () => {
  const key = generateReadKey();
  const hash = hashApiKey(key, PEPPER);

  it('generates read keys with their own prefix', () => {
    expect(key.startsWith('ltr_')).toBe(true);
  });

  it('accepts the project read key and records use', async () => {
    const { guard, dashboard, prisma } = setup({ readKeyHash: hash });
    const req = request(key);
    await expect(guard.canActivate(context(req))).resolves.toBe(true);
    expect((req as { readKey?: boolean }).readKey).toBe(true);
    expect(dashboard.canActivate).not.toHaveBeenCalled();
    expect(prisma.project.update).toHaveBeenCalledTimes(1);
  });

  it('does not write on every request', async () => {
    const { guard, prisma } = setup({
      readKeyHash: hash,
      readKeyLastUsedAt: new Date(),
    });
    await guard.canActivate(context(request(key)));
    expect(prisma.project.update).not.toHaveBeenCalled();
  });

  it('rejects a wrong, revoked, or other-project key', async () => {
    const wrong = setup({ readKeyHash: hash });
    await expect(
      wrong.guard.canActivate(context(request(generateReadKey()))),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    const revoked = setup({ readKeyHash: null });
    await expect(
      revoked.guard.canActivate(context(request(key))),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    const other = setup({ readKeyHash: hash });
    await expect(
      other.guard.canActivate(
        context(
          request(key, { params: { organizationId: 'org1', projectId: 'p2' } }),
        ),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('never lets a read key write', async () => {
    const { guard } = setup({ readKeyHash: hash });
    await expect(
      guard.canActivate(context(request(key, { method: 'POST' }))),
    ).rejects.toThrow('Read keys can only read.');
  });

  it('hands signed-in users to the dashboard guard', async () => {
    const { guard, dashboard } = setup({ readKeyHash: hash });
    await guard.canActivate(context(request('eyJhbGciOi.user.jwt')));
    expect(dashboard.canActivate).toHaveBeenCalledTimes(1);
  });
});
