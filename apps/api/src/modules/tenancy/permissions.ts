import type { MemberRole } from './tenant.guard.js';

/**
 * Permission matrix (single source of truth). A role holds a permission only if
 * it is listed here; anything not listed is denied.
 *
 *                      OWNER  ADMIN  STAFF
 *  store:read            x      x      x     see the store and its dashboard
 *  store:update          x      x            name, contact, appearance
 *  store:delete          x                   close the store
 *  members:read          x      x            list the store's users
 *  members:manage        x      x            invite, change role, remove
 *                                            (ADMIN only acts on STAFF)
 *  catalog:read          x      x      x
 *  catalog:write         x      x      x     products, stock, categories
 *  orders:read           x      x      x
 *  orders:manage         x      x      x     confirm, cancel, fulfil
 *  settings:manage       x      x            hours, coupons, delivery
 */
export const PERMISSIONS = {
  'store:read': ['OWNER', 'ADMIN', 'STAFF'],
  'store:update': ['OWNER', 'ADMIN'],
  'store:delete': ['OWNER'],
  'members:read': ['OWNER', 'ADMIN'],
  'members:manage': ['OWNER', 'ADMIN'],
  'catalog:read': ['OWNER', 'ADMIN', 'STAFF'],
  'catalog:write': ['OWNER', 'ADMIN', 'STAFF'],
  'orders:read': ['OWNER', 'ADMIN', 'STAFF'],
  'orders:manage': ['OWNER', 'ADMIN', 'STAFF'],
  'settings:manage': ['OWNER', 'ADMIN'],
} as const satisfies Record<string, readonly MemberRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function roleHasPermission(
  role: MemberRole,
  permission: Permission,
): boolean {
  return (PERMISSIONS[permission] as readonly MemberRole[]).includes(role);
}

const RANK: Record<MemberRole, number> = { OWNER: 3, ADMIN: 2, STAFF: 1 };

/** Whether `actor` may change a member who currently holds `target`. */
export function canManageRole(actor: MemberRole, target: MemberRole): boolean {
  if (actor === 'OWNER') return true;
  return RANK[actor] > RANK[target];
}
