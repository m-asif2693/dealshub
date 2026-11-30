import type { UserRole } from '../users/user.model';

/**
 * Fine-grained permissions checked by the API. Roles map to permissions here, in one place;
 * routes ask for a permission, never for a role.
 */
export const PERMISSIONS = [
  'admin:access',
  'locations:read',
  'retailers:read',
  'retailers:write',
  'stores:read',
  'stores:write',
  'categories:read',
  'categories:write',
  'products:read',
  'products:write',
  /** Resolve product match reviews (confirm or reject possible duplicates, merge confirmed ones). */
  'matches:review',
  'deals:read',
  /** Enter and edit deals (saved for review). */
  'deals:write',
  /** Approve, reject, verify, mark unverified and expire deals; publish while saving. */
  'deals:review',
  'sources:read',
  /** Record data sources, edit their settings, enable/disable them and start a collection run. */
  'sources:write',
  /** Decide a source's permission record (approve, deny, revoke): a business and legal decision. */
  'sources:approve',
  'flyers:read',
  /** Record weekly flyers, add their pages (where permitted), publish, withdraw and verify them. */
  'flyers:write',
  'audit:read',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const READ_ONLY_STAFF: readonly Permission[] = [
  'admin:access',
  'locations:read',
  'retailers:read',
  'stores:read',
  'categories:read',
  'products:read',
  'deals:read',
  'sources:read',
  'flyers:read',
];

const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  user: [],
  // Reviewers read everything and resolve match reviews (their first write permission).
  data_reviewer: [...READ_ONLY_STAFF, 'matches:review', 'deals:review'],
  admin: [
    ...READ_ONLY_STAFF,
    'retailers:write',
    'stores:write',
    'categories:write',
    'products:write',
    'matches:review',
    'deals:write',
    'deals:review',
    'sources:write',
    'flyers:write',
    'audit:read',
  ],
  // Only super admins approve, deny or revoke a source's permission to be collected and published.
  super_admin: PERMISSIONS,
};

export function permissionsFor(role: UserRole): Permission[] {
  return [...ROLE_PERMISSIONS[role]];
}

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
