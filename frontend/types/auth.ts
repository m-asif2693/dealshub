/** Mirrors backend/src/modules/users/user.dto.ts and auth/permissions.ts. */

export type UserRole = "user" | "data_reviewer" | "admin" | "super_admin";

export type Permission =
  | "admin:access"
  | "locations:read"
  | "retailers:read"
  | "retailers:write"
  | "stores:read"
  | "stores:write"
  | "categories:read"
  | "categories:write"
  | "products:read"
  | "products:write"
  | "matches:review"
  | "deals:read"
  | "deals:write"
  | "deals:review"
  | "sources:read"
  | "sources:write"
  | "sources:approve"
  | "flyers:read"
  | "flyers:write"
  | "audit:read";

/** The shopper's preferred location (while that city is available). */
export interface UserLocation {
  country: { id: string; slug: string; code: string; name: string; currencyCode: "CAD" | "USD" };
  region: { id: string; slug: string; name: string };
  city: { id: string; slug: string; name: string };
  postalCode: string | null;
  /** e.g. "/ca/ontario/toronto". */
  path: string;
}

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  permissions: Permission[];
  lastLoginAt: string | null;
  location: UserLocation | null;
  emailVerified: boolean;
  /** False for Google accounts that never set a password. */
  hasPassword: boolean;
  googleLinked: boolean;
  createdAt: string;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  user: "Shopper",
  data_reviewer: "Data reviewer",
  admin: "Admin",
  super_admin: "Super admin",
};
