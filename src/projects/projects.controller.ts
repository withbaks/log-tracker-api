import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { DashboardAuthGuard } from '../auth/dashboard-auth.guard';
import { UserId } from '../auth/current-user.decorator';
import { ProjectManageGuard } from '../auth/project-manage.guard';
import { AssignMemberDto } from './dto/assign-member.dto';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectMemberDto } from './dto/update-project-member.dto';
import { ProjectsService } from './projects.service';

@Controller('organizations/:organizationId/projects')
@UseGuards(DashboardAuthGuard)
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Post()
  create(
    @UserId() userId: string,
    @Param('organizationId') organizationId: string,
    @Body() body: CreateProjectDto,
  ) {
    return this.projects.create(organizationId, body.name, userId);
  }

  @Get(':projectId')
  get(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.projects.getById(organizationId, projectId);
  }

  @Post(':projectId/read-key')
  @UseGuards(ProjectManageGuard)
  createReadKey(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.projects.createReadKey(organizationId, projectId);
  }

  @Delete(':projectId/read-key')
  @UseGuards(ProjectManageGuard)
  revokeReadKey(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.projects.revokeReadKey(organizationId, projectId);
  }

  @Post(':projectId/rotate-key')
  @UseGuards(ProjectManageGuard)
  rotateKey(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.projects.rotateKey(organizationId, projectId);
  }

  @Get(':projectId/members')
  members(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.projects.listMembers(organizationId, projectId);
  }

  @Post(':projectId/members')
  @UseGuards(ProjectManageGuard)
  assign(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
    @Body() body: AssignMemberDto,
  ) {
    return this.projects.assignMember(
      organizationId,
      projectId,
      body.userId,
      body.role === 'admin' ? 'admin' : 'member',
    );
  }

  @Patch(':projectId/members/:memberUserId')
  @UseGuards(ProjectManageGuard)
  updateMember(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
    @Param('memberUserId') memberUserId: string,
    @Body() body: UpdateProjectMemberDto,
  ) {
    return this.projects.updateMemberRole(
      organizationId,
      projectId,
      memberUserId,
      body.role,
    );
  }

  @Delete(':projectId/members/:memberUserId')
  @UseGuards(ProjectManageGuard)
  removeMember(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
    @Param('memberUserId') memberUserId: string,
  ) {
    return this.projects.removeMember(organizationId, projectId, memberUserId);
  }
}
