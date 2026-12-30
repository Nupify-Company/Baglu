import { SetMetadata } from '@nestjs/common';
import type { Permission } from '../../modules/tenancy/permissions.js';

export const PERMISSION_KEY = 'requiredPermission';

/**
 * Requires the caller's role in the active store to hold the permission. Use
 * together with @TenantScoped(); without a tenant the request is refused.
 */
export const RequirePermission = (permission: Permission) =>
  SetMetadata(PERMISSION_KEY, permission);
