import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ProjectsService } from './projects.service';
import { ReadAccessGuard } from './read-access.guard';

/** Project routes that a read key may call, alongside signed-in users. */
@Controller('organizations/:organizationId/projects/:projectId')
@UseGuards(ReadAccessGuard)
export class ProjectReadController {
  constructor(private readonly projects: ProjectsService) {}

  @SkipThrottle()
  @Get('stats')
  stats(
    @Param('organizationId') organizationId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.projects.stats(organizationId, projectId);
  }
}
