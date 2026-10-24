import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Workspace } from '@prisma/client';
import { LIVE_WINDOW_MS } from '../common/constants';
import {
  apiKeyPrefix,
  apiKeysMatch,
  generateApiKey,
  hashApiKey,
} from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';

export type PublicWorkspace = {
  id: string;
  name: string;
  ingestUrl: string;
  apiKeyPrefix: string;
  lastLogAt: string | null;
  logCount: number;
  createdAt: string;
};

@Injectable()
export class WorkspacesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async create(name: string) {
    const apiKey = generateApiKey();
    const workspace = await this.prisma.workspace.create({
      data: {
        name,
        apiKeyHash: this.hash(apiKey),
        apiKeyPrefix: apiKeyPrefix(apiKey),
      },
    });

    return {
      ...this.toPublic(workspace),
      apiKey,
      dashboardToken: this.sign(workspace.id),
    };
  }

  async open(workspaceId: string, apiKey: string) {
    const workspace = await this.authenticateApiKey(workspaceId, apiKey);
    return {
      ...this.toPublic(workspace),
      dashboardToken: this.sign(workspace.id),
    };
  }

  async getById(workspaceId: string): Promise<PublicWorkspace> {
    const workspace = await this.requireWorkspace(workspaceId);
    return this.toPublic(workspace);
  }

  async rotateKey(workspaceId: string) {
    const apiKey = generateApiKey();
    const workspace = await this.prisma.workspace.update({
      where: { id: workspaceId },
      data: {
        apiKeyHash: this.hash(apiKey),
        apiKeyPrefix: apiKeyPrefix(apiKey),
      },
    });

    return {
      ...this.toPublic(workspace),
      apiKey,
    };
  }

  async stats(workspaceId: string) {
    const workspace = await this.requireWorkspace(workspaceId);
    const services = await this.prisma.logEntry.findMany({
      where: { workspaceId },
      distinct: ['service'],
      select: { service: true },
      orderBy: { service: 'asc' },
    });

    const lastReceived = await this.prisma.logEntry.findFirst({
      where: { workspaceId },
      orderBy: { receivedAt: 'desc' },
      select: { receivedAt: true },
    });

    const lastReceivedAt = lastReceived?.receivedAt ?? workspace.lastLogAt;
    return {
      logCount: workspace.logCount,
      lastLogAt: workspace.lastLogAt?.toISOString() ?? null,
      lastReceivedAt: lastReceivedAt?.toISOString() ?? null,
      status: this.ingestStatus(lastReceivedAt, workspace.logCount),
      services: services.map((row) => row.service),
    };
  }

  async authenticateApiKey(
    workspaceId: string,
    apiKey: string,
  ): Promise<Workspace> {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
    });
    if (!workspace) {
      throw this.invalidKey();
    }

    const providedHash = this.hash(apiKey);
    if (!apiKeysMatch(providedHash, workspace.apiKeyHash)) {
      throw this.invalidKey();
    }

    return workspace;
  }

  ingestUrl(workspaceId: string): string {
    const base = this.config.getOrThrow<string>('PUBLIC_API_URL').replace(/\/$/, '');
    return `${base}/ingest/${workspaceId}`;
  }

  toPublic(workspace: Workspace): PublicWorkspace {
    return {
      id: workspace.id,
      name: workspace.name,
      ingestUrl: this.ingestUrl(workspace.id),
      apiKeyPrefix: workspace.apiKeyPrefix,
      lastLogAt: workspace.lastLogAt?.toISOString() ?? null,
      logCount: workspace.logCount,
      createdAt: workspace.createdAt.toISOString(),
    };
  }

  private async requireWorkspace(workspaceId: string): Promise<Workspace> {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
    });
    if (!workspace) {
      throw new NotFoundException({
        error: 'not_found',
        message: 'Workspace not found.',
      });
    }
    return workspace;
  }

  private hash(apiKey: string): string {
    return hashApiKey(apiKey, this.config.getOrThrow<string>('API_KEY_PEPPER'));
  }

  private sign(workspaceId: string): string {
    return this.jwt.sign({ sub: workspaceId });
  }

  private ingestStatus(
    lastReceivedAt: Date | null,
    logCount: number,
  ): 'waiting' | 'idle' | 'live' {
    if (!lastReceivedAt || logCount === 0) {
      return 'waiting';
    }
    if (Date.now() - lastReceivedAt.getTime() <= LIVE_WINDOW_MS) {
      return 'live';
    }
    return 'idle';
  }

  private invalidKey(): UnauthorizedException {
    return new UnauthorizedException({
      error: 'invalid_api_key',
      message: 'API key is invalid.',
    });
  }
}
