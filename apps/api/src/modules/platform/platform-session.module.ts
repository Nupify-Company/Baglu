import { Module } from '@nestjs/common';
import { PlatformSessionService } from './platform-session.service.js';

@Module({
  providers: [PlatformSessionService],
  exports: [PlatformSessionService],
})
export class PlatformSessionModule {}
