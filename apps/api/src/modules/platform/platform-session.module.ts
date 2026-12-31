import { Module } from '@nestjs/common';
import { PlatformSessionService } from './platform-session.service.js';
import { DrizzlePlatformAdminsRepository } from './repositories/drizzle-platform-admins.repository.js';
import { PlatformAdminsRepository } from './repositories/platform-admins.repository.js';

@Module({
  providers: [
    PlatformSessionService,
    {
      provide: PlatformAdminsRepository,
      useClass: DrizzlePlatformAdminsRepository,
    },
  ],
  exports: [PlatformSessionService, PlatformAdminsRepository],
})
export class PlatformSessionModule {}
