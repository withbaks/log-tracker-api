import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { DashboardAuthGuard } from '../auth/dashboard-auth.guard';
import { UserId } from '../auth/current-user.decorator';
import { OwnerGuard } from '../auth/owner.guard';
import { AssignMemberDto } from './dto/assign-member.dto';
import { CreateProjectDto } from './dto/create-project.dto';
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

  @SkipThrottle()
  @Get(':projectId/stats')
  stats(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.projects.stats(organizationId, projectId);
  }

  @Post(':projectId/rotate-key')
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
  @UseGuards(OwnerGuard)
  assign(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
    @Body() body: AssignMemberDto,
  ) {
    return this.projects.assignMember(organizationId, projectId, body.userId);
  }

  @Delete(':projectId/members/:memberUserId')
  @UseGuards(OwnerGuard)
  removeMember(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
    @Param('memberUserId') memberUserId: string,
  ) {
    return this.projects.removeMember(organizationId, projectId, memberUserId);
  }
}
