import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { StoreProvisioningService } from './store-provisioning.service.js';

@Module({
  imports: [AuthModule, TenancyModule],
  providers: [StoreProvisioningService],
  exports: [StoreProvisioningService],
})
export class StoresModule {}
