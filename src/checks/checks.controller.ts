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
import { ProjectManageGuard } from '../auth/project-manage.guard';
import { ChecksService } from './checks.service';
import { CreateCheckDto } from './dto/create-check.dto';
import { PressureDto } from './dto/pressure.dto';
import { UpdateCheckDto } from './dto/update-check.dto';

@Controller('organizations/:organizationId/projects/:projectId/checks')
@UseGuards(DashboardAuthGuard)
export class ChecksController {
  constructor(private readonly checks: ChecksService) {}

  @Get()
  list(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.checks.list(organizationId, projectId);
  }

  @Post()
  @UseGuards(ProjectManageGuard)
  create(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
    @Body() body: CreateCheckDto,
  ) {
    return this.checks.create(organizationId, projectId, body);
  }

  @Patch(':checkId')
  @UseGuards(ProjectManageGuard)
  update(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
    @Param('checkId') checkId: string,
    @Body() body: UpdateCheckDto,
  ) {
    return this.checks.update(organizationId, projectId, checkId, body);
  }

  @Delete(':checkId')
  @UseGuards(ProjectManageGuard)
  remove(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
    @Param('checkId') checkId: string,
  ) {
    return this.checks.remove(organizationId, projectId, checkId);
  }

  @Post(':checkId/run')
  @UseGuards(ProjectManageGuard)
  run(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
    @Param('checkId') checkId: string,
  ) {
    return this.checks.runNow(organizationId, projectId, checkId);
  }

  @Post(':checkId/pressure')
  @UseGuards(ProjectManageGuard)
  pressure(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
    @Param('checkId') checkId: string,
    @Body() body: PressureDto,
  ) {
    return this.checks.startPressure(
      organizationId,
      projectId,
      checkId,
      body.concurrency,
      body.durationSeconds,
    );
  }

  @Post(':checkId/scan')
  @UseGuards(ProjectManageGuard)
  scan(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
    @Param('checkId') checkId: string,
  ) {
    return this.checks.scanNow(organizationId, projectId, checkId);
  }
}
