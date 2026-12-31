import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { CouponsController } from './coupons.controller.js';
import { CouponsService } from './coupons.service.js';
import { DrizzleCouponsRepository } from './repositories/drizzle-coupons.repository.js';
import { CouponsRepository } from './repositories/coupons.repository.js';

@Module({
  imports: [TenancyModule],
  controllers: [CouponsController],
  providers: [
    CouponsService,
    { provide: CouponsRepository, useClass: DrizzleCouponsRepository },
  ],
  exports: [CouponsService],
})
export class CouponsModule {}
