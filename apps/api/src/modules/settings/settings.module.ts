import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { BrandingController } from './branding.controller.js';
import { BrandingService } from './branding.service.js';
import { SettingsController } from './settings.controller.js';
import { DrizzleSettingsRepository } from './repositories/drizzle-settings.repository.js';
import { SettingsRepository } from './repositories/settings.repository.js';
import { SettingsService } from './settings.service.js';

@Module({
  imports: [TenancyModule],
  controllers: [SettingsController, BrandingController],
  providers: [
    SettingsService,
    BrandingService,
    { provide: SettingsRepository, useClass: DrizzleSettingsRepository },
  ],
})
export class SettingsModule {}
