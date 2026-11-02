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
import { OwnerGuard } from '../auth/owner.guard';
import { UserAuthGuard } from '../auth/user-auth.guard';
import { CreateOrganizationDto } from './dto/create-organization.dto';
import { InviteMemberDto } from './dto/invite-member.dto';
import { OpenOrganizationDto } from './dto/open-organization.dto';
import { UpdateInviteDto } from './dto/update-invite.dto';
import { UpdateMemberDto } from './dto/update-member.dto';
import { OrganizationsService } from './organizations.service';

@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @Post()
  @UseGuards(UserAuthGuard)
  create(@UserId() userId: string, @Body() body: CreateOrganizationDto) {
    return this.organizations.create(userId, body.name);
  }

  @Get()
  @UseGuards(UserAuthGuard)
  list(@UserId() userId: string) {
    return this.organizations.listForUser(userId);
  }

  @Post('join')
  @UseGuards(UserAuthGuard)
  join(@UserId() userId: string, @Body() body: OpenOrganizationDto) {
    return this.organizations.join(userId, body.organizationId, body.accessKey);
  }

  @Get(':organizationId')
  @UseGuards(DashboardAuthGuard)
  get(
    @UserId() userId: string,
    @Param('organizationId') organizationId: string,
  ) {
    return this.organizations.getForUser(userId, organizationId);
  }

  @Post(':organizationId/rotate-key')
  @UseGuards(DashboardAuthGuard, OwnerGuard)
  rotateKey(
    @UserId() userId: string,
    @Param('organizationId') organizationId: string,
  ) {
    return this.organizations.rotateAccessKey(userId, organizationId);
  }

  @Post(':organizationId/invites')
  @UseGuards(DashboardAuthGuard, OwnerGuard)
  invite(
    @UserId() userId: string,
    @Param('organizationId') organizationId: string,
    @Body() body: InviteMemberDto,
  ) {
    return this.organizations.invite(
      userId,
      organizationId,
      body.email,
      body.role === 'owner' ? 'owner' : 'member',
      body.projects ?? [],
    );
  }

  @Patch(':organizationId/invites/:inviteId')
  @UseGuards(DashboardAuthGuard, OwnerGuard)
  updateInvite(
    @UserId() userId: string,
    @Param('organizationId') organizationId: string,
    @Param('inviteId') inviteId: string,
    @Body() body: UpdateInviteDto,
  ) {
    return this.organizations.updateInvite(userId, organizationId, inviteId, {
      role: body.role,
      projects: body.projects,
    });
  }

  @Delete(':organizationId/invites/:inviteId')
  @UseGuards(DashboardAuthGuard, OwnerGuard)
  removeInvite(
    @UserId() userId: string,
    @Param('organizationId') organizationId: string,
    @Param('inviteId') inviteId: string,
  ) {
    return this.organizations.removeInvite(userId, organizationId, inviteId);
  }

  @Patch(':organizationId/members/:memberUserId')
  @UseGuards(DashboardAuthGuard, OwnerGuard)
  updateMember(
    @UserId() userId: string,
    @Param('organizationId') organizationId: string,
    @Param('memberUserId') memberUserId: string,
    @Body() body: UpdateMemberDto,
  ) {
    return this.organizations.updateMemberRole(
      userId,
      organizationId,
      memberUserId,
      body.role,
      body.projects,
    );
  }

  @Delete(':organizationId/members/:memberUserId')
  @UseGuards(DashboardAuthGuard, OwnerGuard)
  removeMember(
    @UserId() userId: string,
    @Param('organizationId') organizationId: string,
    @Param('memberUserId') memberUserId: string,
  ) {
    return this.organizations.removeMember(userId, organizationId, memberUserId);
  }
}
