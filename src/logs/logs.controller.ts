import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { DashboardAuthGuard } from '../auth/dashboard-auth.guard';
import { LogsService } from './logs.service';

@Controller('workspaces/:workspaceId/logs')
@UseGuards(DashboardAuthGuard)
export class LogsController {
  constructor(private readonly logs: LogsService) {}

  @Get()
  list(
    @Param('workspaceId') workspaceId: string,
    @Query('q') q?: string,
    @Query('level') level?: string,
    @Query('service') service?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    return this.logs.list(workspaceId, {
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
  getOne(
    @Param('workspaceId') workspaceId: string,
    @Param('logId') logId: string,
  ) {
    return this.logs.getOne(workspaceId, logId);
  }
}
