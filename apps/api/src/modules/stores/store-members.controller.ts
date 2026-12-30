import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant } from '../../common/decorators/current-tenant.decorator.js';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import { TenantScoped } from '../../common/decorators/tenant-scoped.decorator.js';
import type { TenantContext } from '../tenancy/tenant.guard.js';
import { AddMemberDto, UpdateMemberRoleDto } from './dto/store-member.dto.js';
import {
  StoreMembersService,
  type StoreMember,
} from './store-members.service.js';

@ApiTags('Store members')
@ApiHeader({ name: 'X-Store-Id', required: true })
@TenantScoped()
@Controller('stores/current/members')
export class StoreMembersController {
  constructor(private readonly members: StoreMembersService) {}

  @Get()
  @RequirePermission('members:read')
  @ApiOperation({ summary: 'List the users of the active store' })
  list(@CurrentTenant() tenant: TenantContext): Promise<StoreMember[]> {
    return this.members.list(tenant);
  }

  @Post()
  @RequirePermission('members:manage')
  @ApiOperation({ summary: 'Add a user to the active store' })
  add(
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: AddMemberDto,
  ): Promise<StoreMember> {
    return this.members.add(tenant, dto);
  }

  @Patch(':userId')
  @RequirePermission('members:manage')
  @ApiOperation({ summary: "Change a member's role" })
  changeRole(
    @CurrentTenant() tenant: TenantContext,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateMemberRoleDto,
  ): Promise<StoreMember> {
    return this.members.changeRole(tenant, userId, dto.role);
  }

  @Delete(':userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('members:manage')
  @ApiOperation({ summary: 'Remove a member from the active store' })
  remove(
    @CurrentTenant() tenant: TenantContext,
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<void> {
    return this.members.remove(tenant, userId);
  }
}
