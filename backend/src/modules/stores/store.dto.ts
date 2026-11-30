import { fromGeoCoordinates, type LatLng } from '../../utils/geo';
import { formatNanpPhone } from '../../utils/phone';
import type { CityRecord } from '../cities/city.model';
import type { CountryRecord } from '../countries/country.model';
import type { LocationContext } from '../locations/location.types';
import type { RegionRecord } from '../regions/region.model';
import { logoUrl } from '../retailers/retailer.dto';
import type { RetailerRecord } from '../retailers/retailer.model';
import type { OpeningPeriod } from './opening-hours';
import type { StoreRecord } from './store.model';

/** Public representation of a store. Opening hours appear only once verified. */
export interface StoreDto {
  id: string;
  slug: string;
  name: string;
  /** Site path of the store page, e.g. "/ca/ontario/toronto/stores/no-frills-queen-st-w". */
  path: string;
  retailer: {
    id: string;
    slug: string;
    name: string;
    logoUrl: string | null;
    websiteUrl: string | null;
    officialFlyerUrl: string | null;
  };
  address: {
    line1: string;
    line2: string | null;
    postalCode: string;
    city: string;
    regionCode: string;
    countryCode: string;
    /** One-line address, e.g. "123 Queen St W, Toronto, ON M5V 2T6". */
    formatted: string;
  };
  coordinates: LatLng | null;
  timezone: string;
  hours: { periods: OpeningPeriod[]; verifiedAt: string } | null;
  phone: { e164: string; display: string } | null;
  websiteUrl: string | null;
}

export interface AdminStoreDto {
  id: string;
  slug: string;
  name: string;
  retailer: { id: string; slug: string; name: string; enabled: boolean; archived: boolean };
  country: { id: string; code: string; name: string };
  region: { id: string; code: string; name: string };
  city: { id: string; slug: string; name: string; enabled: boolean };
  address: { line1: string; line2: string | null; postalCode: string };
  coordinates: LatLng | null;
  timezone: string;
  hours: { periods: OpeningPeriod[]; verified: boolean; verifiedAt: string | null } | null;
  phone: string | null;
  websiteUrl: string | null;
  externalStoreId: string | null;
  enabled: boolean;
  archived: boolean;
  archivedAt: string | null;
  /** True when the public site shows this store right now (store, retailer and city all live). */
  publiclyVisible: boolean;
  /** Public page path, whether or not it is currently visible. */
  publicPath: string;
  createdAt: string;
  updatedAt: string;
}

export function storePath(countrySlug: string, regionSlug: string, citySlug: string, storeSlug: string): string {
  return `/${countrySlug}/${regionSlug}/${citySlug}/stores/${storeSlug}`;
}

export function formatAddress(store: StoreRecord, cityName: string, regionCode: string): string {
  const street = [store.address.line1, store.address.line2].filter(Boolean).join(', ');
  return `${street}, ${cityName}, ${regionCode} ${store.address.postalCode}`;
}

export function toStoreDto(store: StoreRecord, retailer: RetailerRecord, location: LocationContext): StoreDto {
  return {
    id: store._id.toString(),
    slug: store.slug,
    name: store.name,
    path: storePath(location.country.slug, location.region.slug, location.city.slug, store.slug),
    retailer: {
      id: retailer._id.toString(),
      slug: retailer.slug,
      name: retailer.name,
      logoUrl: logoUrl(retailer),
      websiteUrl: retailer.websiteUrl,
      officialFlyerUrl: retailer.officialFlyerUrl,
    },
    address: {
      line1: store.address.line1,
      line2: store.address.line2,
      postalCode: store.address.postalCode,
      city: location.city.name,
      regionCode: location.region.code,
      countryCode: location.country.code,
      formatted: formatAddress(store, location.city.name, location.region.code),
    },
    coordinates: store.location ? fromGeoCoordinates(store.location.coordinates) : null,
    timezone: store.timezone,
    hours:
      store.hours?.verifiedAt && store.hours.periods.length > 0
        ? { periods: store.hours.periods.map(({ day, opens, closes }) => ({ day, opens, closes })), verifiedAt: store.hours.verifiedAt.toISOString() }
        : null,
    phone: store.phone ? { e164: store.phone, display: formatNanpPhone(store.phone) } : null,
    websiteUrl: store.websiteUrl,
  };
}

export function toAdminStoreDto(
  store: StoreRecord,
  refs: { retailer?: RetailerRecord; country?: CountryRecord; region?: RegionRecord; city?: CityRecord },
): AdminStoreDto {
  const { retailer, country, region, city } = refs;
  const publiclyVisible =
    store.enabled &&
    !store.archivedAt &&
    !!retailer?.enabled &&
    !retailer.archivedAt &&
    !!city?.enabled &&
    !!region?.enabled &&
    !!country?.enabled;
  return {
    id: store._id.toString(),
    slug: store.slug,
    name: store.name,
    retailer: {
      id: store.retailerId.toString(),
      slug: retailer?.slug ?? '',
      name: retailer?.name ?? 'Unknown retailer',
      enabled: retailer?.enabled ?? false,
      archived: !!retailer?.archivedAt,
    },
    country: { id: store.countryId.toString(), code: country?.code ?? '', name: country?.name ?? '' },
    region: { id: store.regionId.toString(), code: region?.code ?? '', name: region?.name ?? '' },
    city: { id: store.cityId.toString(), slug: city?.slug ?? '', name: city?.name ?? '', enabled: city?.enabled ?? false },
    address: { line1: store.address.line1, line2: store.address.line2, postalCode: store.address.postalCode },
    coordinates: store.location ? fromGeoCoordinates(store.location.coordinates) : null,
    timezone: store.timezone,
    hours: store.hours
      ? {
          periods: store.hours.periods.map(({ day, opens, closes }) => ({ day, opens, closes })),
          verified: store.hours.verifiedAt !== null,
          verifiedAt: store.hours.verifiedAt ? store.hours.verifiedAt.toISOString() : null,
        }
      : null,
    phone: store.phone,
    websiteUrl: store.websiteUrl,
    externalStoreId: store.externalStoreId,
    enabled: store.enabled,
    archived: store.archivedAt !== null,
    archivedAt: store.archivedAt ? store.archivedAt.toISOString() : null,
    publiclyVisible,
    publicPath: storePath(country?.slug ?? '', region?.slug ?? '', city?.slug ?? '', store.slug),
    createdAt: store.createdAt.toISOString(),
    updatedAt: store.updatedAt.toISOString(),
  };
}

/** Fields recorded in the audit log for store changes. */
export function storeAuditSnapshot(store: StoreRecord): Record<string, unknown> {
  return {
    name: store.name,
    slug: store.slug,
    retailerId: store.retailerId.toString(),
    cityId: store.cityId.toString(),
    address: { line1: store.address.line1, line2: store.address.line2, postalCode: store.address.postalCode },
    coordinates: store.location ? fromGeoCoordinates(store.location.coordinates) : null,
    timezone: store.timezone,
    hours: store.hours
      ? {
          periods: store.hours.periods.map(({ day, opens, closes }) => ({ day, opens, closes })),
          verifiedAt: store.hours.verifiedAt ? store.hours.verifiedAt.toISOString() : null,
        }
      : null,
    phone: store.phone,
    websiteUrl: store.websiteUrl,
    externalStoreId: store.externalStoreId,
    enabled: store.enabled,
    archivedAt: store.archivedAt ? store.archivedAt.toISOString() : null,
  };
}
