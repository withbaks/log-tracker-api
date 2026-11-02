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
import { AlertsService } from './alerts.service';
import { CreateDestinationDto } from './dto/create-destination.dto';
import { UpdateRuleDto } from './dto/update-rule.dto';

@Controller('organizations/:organizationId/projects/:projectId/alerts')
@UseGuards(DashboardAuthGuard)
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @Get()
  list(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.alerts.list(organizationId, projectId);
  }

  @Post('destinations')
  @UseGuards(ProjectManageGuard)
  createDestination(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
    @Body() body: CreateDestinationDto,
  ) {
    return this.alerts.createDestination(organizationId, projectId, body);
  }

  @Post('destinations/:destinationId/test')
  @UseGuards(ProjectManageGuard)
  testDestination(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
    @Param('destinationId') destinationId: string,
  ) {
    return this.alerts.testDestination(organizationId, projectId, destinationId);
  }

  @Delete('destinations/:destinationId')
  @UseGuards(ProjectManageGuard)
  removeDestination(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
    @Param('destinationId') destinationId: string,
  ) {
    return this.alerts.removeDestination(
      organizationId,
      projectId,
      destinationId,
    );
  }

  @Patch('rules/:kind')
  @UseGuards(ProjectManageGuard)
  updateRule(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
    @Param('kind') kind: string,
    @Body() body: UpdateRuleDto,
  ) {
    return this.alerts.updateRule(organizationId, projectId, kind, {
      enabled: body.enabled,
      threshold: body.threshold,
    });
  }
}
