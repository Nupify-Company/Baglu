import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { UsersModule } from '../users/users.module.js';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { DrizzleMembersRepository } from './repositories/drizzle-members.repository.js';
import { DrizzleStoresRepository } from './repositories/drizzle-stores.repository.js';
import { StoresRepository } from './repositories/stores.repository.js';
import { MembersRepository } from './repositories/members.repository.js';
import { StoreMembersController } from './store-members.controller.js';
import { StoreMembersService } from './store-members.service.js';
import { StoreProvisioningService } from './store-provisioning.service.js';

@Module({
  imports: [AuthModule, TenancyModule, UsersModule, CatalogModule],
  controllers: [StoreMembersController],
  providers: [
    StoreProvisioningService,
    StoreMembersService,
    { provide: MembersRepository, useClass: DrizzleMembersRepository },
    { provide: StoresRepository, useClass: DrizzleStoresRepository },
  ],
  exports: [StoreProvisioningService],
})
export class StoresModule {}
