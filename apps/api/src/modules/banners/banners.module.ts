import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { BannersController } from './banners.controller.js';
import { BannersService } from './banners.service.js';
import { DrizzleBannersRepository } from './repositories/drizzle-banners.repository.js';
import { BannersRepository } from './repositories/banners.repository.js';

@Module({
  imports: [TenancyModule],
  controllers: [BannersController],
  providers: [
    BannersService,
    { provide: BannersRepository, useClass: DrizzleBannersRepository },
  ],
})
export class BannersModule {}
