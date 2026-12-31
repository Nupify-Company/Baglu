import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service.js';
import { AuditRepository } from './repositories/audit.repository.js';
import { DrizzleAuditRepository } from './repositories/drizzle-audit.repository.js';

@Global()
@Module({
  providers: [
    AuditService,
    { provide: AuditRepository, useClass: DrizzleAuditRepository },
  ],
  exports: [AuditService, AuditRepository],
})
export class AuditModule {}
