import {
  canManageRole,
  PERMISSIONS,
  type Permission,
  roleHasPermission,
} from './permissions.js';

const expected: Record<Permission, string[]> = {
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
};

describe('permission matrix', () => {
  it.each(Object.keys(PERMISSIONS) as Permission[])(
    '%s is granted to exactly the expected roles',
    (permission) => {
      const granted = (['OWNER', 'ADMIN', 'STAFF'] as const).filter((role) =>
        roleHasPermission(role, permission),
      );
      expect(granted).toEqual(expected[permission]);
    },
  );

  it('the owner holds every permission', () => {
    for (const permission of Object.keys(PERMISSIONS) as Permission[]) {
      expect(roleHasPermission('OWNER', permission)).toBe(true);
    }
  });
});

describe('canManageRole', () => {
  it.each([
    ['OWNER', 'OWNER', true],
    ['OWNER', 'ADMIN', true],
    ['OWNER', 'STAFF', true],
    ['ADMIN', 'OWNER', false],
    ['ADMIN', 'ADMIN', false],
    ['ADMIN', 'STAFF', true],
    ['STAFF', 'STAFF', false],
    ['STAFF', 'ADMIN', false],
    ['STAFF', 'OWNER', false],
  ] as const)('%s acting on %s -> %s', (actor, target, allowed) => {
    expect(canManageRole(actor, target)).toBe(allowed);
  });
});
