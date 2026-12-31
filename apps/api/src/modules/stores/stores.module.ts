import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { DrizzleMembersRepository } from './repositories/drizzle-members.repository.js';
import { MembersRepository } from './repositories/members.repository.js';
import { StoreMembersController } from './store-members.controller.js';
import { StoreMembersService } from './store-members.service.js';
import { StoreProvisioningService } from './store-provisioning.service.js';

@Module({
  imports: [AuthModule, TenancyModule],
  controllers: [StoreMembersController],
  providers: [
    StoreProvisioningService,
    StoreMembersService,
    { provide: MembersRepository, useClass: DrizzleMembersRepository },
  ],
  exports: [StoreProvisioningService],
})
export class StoresModule {}
