import { SetMetadata } from '@nestjs/common';

export const TENANT_SCOPED_KEY = 'tenantScoped';

/**
 * Marks a route (or controller) as acting on one store. TenantGuard then
 * requires the X-Store-Id header and checks that the signed-in user is a member
 * of that store. The header is only a request to act on a store, never proof.
 */
export const TenantScoped = () => SetMetadata(TENANT_SCOPED_KEY, true);
