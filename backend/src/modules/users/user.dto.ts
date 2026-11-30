import type { CurrencyCode } from '../../utils/money';
import { type Permission, permissionsFor } from '../auth/permissions';
import { locationDirectory } from '../locations/location-directory';
import type { UserRecord, UserRole } from './user.model';

/** The shopper's preferred location, while that city is available on DealsHub. */
export interface UserLocationDto {
  country: { id: string; slug: string; code: string; name: string; currencyCode: CurrencyCode };
  region: { id: string; slug: string; name: string };
  city: { id: string; slug: string; name: string };
  postalCode: string | null;
  /** The city's pages, e.g. "/ca/ontario/toronto". */
  path: string;
}

/** The signed-in user as returned to that same user. Never includes credentials. */
export interface CurrentUserDto {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  permissions: Permission[];
  lastLoginAt: string | null;
  location: UserLocationDto | null;
  emailVerified: boolean;
  /** False for accounts created with Google that never set a password. */
  hasPassword: boolean;
  googleLinked: boolean;
  createdAt: string;
}

export async function resolveUserLocation(user: Pick<UserRecord, 'location'>): Promise<UserLocationDto | null> {
  if (!user.location) return null;
  const found = await locationDirectory.findCityById(user.location.cityId.toString());
  if (!found) return null;
  const { country, region, city } = found;
  return {
    country: { id: country.dto.id, slug: country.dto.slug, code: country.dto.code, name: country.dto.name, currencyCode: country.dto.currencyCode },
    region: { id: region.dto.id, slug: region.dto.slug, name: region.dto.name },
    city: { id: city.dto.id, slug: city.dto.slug, name: city.dto.name },
    postalCode: user.location.postalCode,
    path: `/${country.dto.slug}/${region.dto.slug}/${city.dto.slug}`,
  };
}

export function toCurrentUserDto(user: UserRecord, location: UserLocationDto | null = null): CurrentUserDto {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    permissions: permissionsFor(user.role),
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    location,
    emailVerified: !!user.emailVerifiedAt,
    // Only accounts created with Google start without a password (until one is set with a reset link).
    hasPassword: !user.googleSubject || !!user.passwordChangedAt,
    googleLinked: !!user.googleSubject,
    createdAt: user.createdAt.toISOString(),
  };
}

/** The current-user DTO with the saved location resolved. */
export async function currentUserDto(user: UserRecord): Promise<CurrentUserDto> {
  return toCurrentUserDto(user, await resolveUserLocation(user));
}
