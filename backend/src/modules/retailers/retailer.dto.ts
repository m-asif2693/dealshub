import type { CurrencyCode } from '../../utils/money';
import type { CountryRecord } from '../countries/country.model';
import { getStorage } from '../media/storage';
import type { IntegrationStatus, LogoPermissionBasis, RetailerRecord } from './retailer.model';

/** Public representation of a retailer (only enabled, non-archived retailers are ever returned). */
export interface RetailerDto {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  websiteUrl: string | null;
  officialFlyerUrl: string | null;
  countryCode: string;
  currencyCode: CurrencyCode;
  /** Present only when permission to display the logo has been recorded. */
  logoUrl: string | null;
}

export interface RetailerWithStoreCountDto extends RetailerDto {
  storeCount: number;
}

export interface AdminRetailerDto {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  websiteUrl: string | null;
  officialFlyerUrl: string | null;
  country: { id: string; code: string; name: string; enabled: boolean };
  currencyCode: CurrencyCode;
  logo: {
    url: string;
    width: number;
    height: number;
    bytes: number;
    permissionBasis: LogoPermissionBasis;
    permissionNotes: string | null;
    uploadedAt: string;
  } | null;
  integrationStatus: IntegrationStatus;
  integrationNotes: string | null;
  enabled: boolean;
  archived: boolean;
  archivedAt: string | null;
  storeCount: number;
  createdAt: string;
  updatedAt: string;
}

export function logoUrl(retailer: RetailerRecord): string | null {
  return retailer.logo ? getStorage().publicUrl(retailer.logo.key) : null;
}

export function toRetailerDto(retailer: RetailerRecord): RetailerDto {
  return {
    id: retailer._id.toString(),
    slug: retailer.slug,
    name: retailer.name,
    description: retailer.description,
    websiteUrl: retailer.websiteUrl,
    officialFlyerUrl: retailer.officialFlyerUrl,
    countryCode: retailer.countryCode,
    currencyCode: retailer.currencyCode,
    logoUrl: logoUrl(retailer),
  };
}

export function toAdminRetailerDto(retailer: RetailerRecord, country: CountryRecord | undefined, storeCount: number): AdminRetailerDto {
  return {
    id: retailer._id.toString(),
    slug: retailer.slug,
    name: retailer.name,
    description: retailer.description,
    websiteUrl: retailer.websiteUrl,
    officialFlyerUrl: retailer.officialFlyerUrl,
    country: {
      id: retailer.countryId.toString(),
      code: retailer.countryCode,
      name: country?.name ?? retailer.countryCode,
      enabled: country?.enabled ?? false,
    },
    currencyCode: retailer.currencyCode,
    logo: retailer.logo
      ? {
          url: getStorage().publicUrl(retailer.logo.key),
          width: retailer.logo.width,
          height: retailer.logo.height,
          bytes: retailer.logo.bytes,
          permissionBasis: retailer.logo.permissionBasis,
          permissionNotes: retailer.logo.permissionNotes,
          uploadedAt: retailer.logo.uploadedAt.toISOString(),
        }
      : null,
    integrationStatus: retailer.integrationStatus,
    integrationNotes: retailer.integrationNotes,
    enabled: retailer.enabled,
    archived: retailer.archivedAt !== null,
    archivedAt: retailer.archivedAt ? retailer.archivedAt.toISOString() : null,
    storeCount,
    createdAt: retailer.createdAt.toISOString(),
    updatedAt: retailer.updatedAt.toISOString(),
  };
}

/** Fields recorded in the audit log for retailer changes. */
export function retailerAuditSnapshot(retailer: RetailerRecord): Record<string, unknown> {
  return {
    name: retailer.name,
    slug: retailer.slug,
    description: retailer.description,
    websiteUrl: retailer.websiteUrl,
    officialFlyerUrl: retailer.officialFlyerUrl,
    countryCode: retailer.countryCode,
    currencyCode: retailer.currencyCode,
    integrationStatus: retailer.integrationStatus,
    integrationNotes: retailer.integrationNotes,
    enabled: retailer.enabled,
    archivedAt: retailer.archivedAt ? retailer.archivedAt.toISOString() : null,
    logo: retailer.logo ? { key: retailer.logo.key, permissionBasis: retailer.logo.permissionBasis } : null,
  };
}
