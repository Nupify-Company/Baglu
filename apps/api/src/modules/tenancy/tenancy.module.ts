import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PlatformSessionModule } from '../platform/platform-session.module.js';
import { DrizzleMembershipRepository } from './repositories/drizzle-membership.repository.js';
import { MembershipRepository } from './repositories/membership.repository.js';
import { PermissionGuard } from './permission.guard.js';
import { TenantDatabase } from './tenant-database.service.js';
import { TenantGuard } from './tenant.guard.js';

@Module({
  imports: [PlatformSessionModule],
  providers: [
    TenantDatabase,
    { provide: MembershipRepository, useClass: DrizzleMembershipRepository },
    // Runs after AuthGuard (AuthModule is imported first) and fails closed
    // with 401 if it ever runs without an authenticated user.
    { provide: APP_GUARD, useClass: TenantGuard },
    // Declared after TenantGuard: it reads the role that guard resolves.
    { provide: APP_GUARD, useClass: PermissionGuard },
  ],
  exports: [TenantDatabase],
})
export class TenancyModule {}
