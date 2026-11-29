import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { OrganizationsModule } from '../organizations/organizations.module';
import { ProjectReadController } from './project-read.controller';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';
import { ReadAccessGuard } from './read-access.guard';

@Module({
  imports: [AuthModule, OrganizationsModule],
  controllers: [ProjectsController, ProjectReadController],
  providers: [ProjectsService, ReadAccessGuard],
  exports: [ProjectsService, ReadAccessGuard],
})
export class ProjectsModule {}
