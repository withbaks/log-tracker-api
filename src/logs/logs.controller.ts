import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { DashboardAuthGuard } from '../auth/dashboard-auth.guard';
import { ProjectsService } from '../projects/projects.service';
import { LogsService } from './logs.service';

@Controller('organizations/:organizationId/projects/:projectId/logs')
@UseGuards(DashboardAuthGuard)
@SkipThrottle()
export class LogsController {
  constructor(
    private readonly logs: LogsService,
    private readonly projects: ProjectsService,
  ) {}

  @Get()
  async list(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
    @Query('q') q?: string,
    @Query('level') level?: string,
    @Query('service') service?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    await this.projects.requireInOrg(organizationId, projectId);
    return this.logs.list(projectId, {
      q,
      level,
      service,
      from,
      to,
      cursor,
      limit,
    });
  }

  @Get(':logId')
  async getOne(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
    @Param('logId') logId: string,
  ) {
    await this.projects.requireInOrg(organizationId, projectId);
    return this.logs.getOne(projectId, logId);
  }
}
