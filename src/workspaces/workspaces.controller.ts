import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { DashboardAuthGuard } from '../auth/dashboard-auth.guard';
import { CreateWorkspaceDto } from './dto/create-workspace.dto';
import { OpenWorkspaceDto } from './dto/open-workspace.dto';
import { WorkspacesService } from './workspaces.service';

@Controller('workspaces')
export class WorkspacesController {
  constructor(private readonly workspaces: WorkspacesService) {}

  @Post()
  create(@Body() body: CreateWorkspaceDto) {
    return this.workspaces.create(body.name);
  }

  @Post('open')
  open(@Body() body: OpenWorkspaceDto) {
    return this.workspaces.open(body.workspaceId, body.apiKey);
  }

  @Get(':workspaceId')
  @UseGuards(DashboardAuthGuard)
  get(@Param('workspaceId') workspaceId: string) {
    return this.workspaces.getById(workspaceId);
  }

  @Get(':workspaceId/stats')
  @UseGuards(DashboardAuthGuard)
  stats(@Param('workspaceId') workspaceId: string) {
    return this.workspaces.stats(workspaceId);
  }

  @Post(':workspaceId/rotate-key')
  @UseGuards(DashboardAuthGuard)
  rotateKey(@Param('workspaceId') workspaceId: string) {
    return this.workspaces.rotateKey(workspaceId);
  }
}
