# DealsHub — MongoDB schema plan

Mongoose models with schema validation, explicit indexes and `timestamps` (`createdAt`, `updatedAt`)
on every collection. ✅ = implemented, everything else is the plan for the phase shown.

**Conventions**

* Money: integer minor units (`…Minor`) + `currencyCode` on the same document. See ARCHITECTURE.md §5.
* Location scoping: documents that belong to a place carry `countryId`, `regionId`, `cityId`
  (denormalised for single-index filtering). Retailer-wide offers list every city they apply to in
  `cityIds` (multikey index) instead of being duplicated.
* References are `ObjectId`s; small owned lists are embedded (shopping-list items, opening hours).
* Status fields are closed enums; history is never hard-deleted (`archivedAt`, status changes).
* Repositories only. No module queries another module's collection directly; services call services.

---

## Phase 1 — Locations ✅

### `countries` ✅
| Field | Type | Notes |
|---|---|---|
| name | string | "Canada" |
| code | string | ISO 3166-1 alpha-2, **unique** ("CA") |
| slug | string | URL segment, **unique** ("ca") |
| currencyCode | enum `CAD \| USD` | every price in this country carries it |
| currencySymbol | string | "$" (display only — never used to infer currency) |
| defaultLocale / supportedLocales | string / string[] | "en-CA" / ["en-CA","fr-CA"] |
| defaultTimezone | IANA zone | validated |
| dateFormat | string | numeric pattern, e.g. "yyyy-MM-dd" |
| regionLabel | string | "Province or territory" / "State" |
| postalCodeFormat | enum `CA_POSTAL_CODE \| US_ZIP_CODE` | implemented in code, not as DB regex |
| postalCodeLabel / postalCodeExample | string | "Postal code" / "M5V 2T6" |
| enabled, sortOrder | bool, number | admin-controlled; never overwritten by seeding |

Indexes: `{code}` unique · `{slug}` unique · `{enabled, sortOrder, name}`.

### `regions` ✅
`countryId` (ref) · `name` · `code` ("ON") · `isoCode` ("CA-ON", ISO 3166-2) · `slug` · `type`
(`province | territory | state | federal_district | other`) · `timezone` (default only) · `enabled` · `sortOrder`.

Indexes: `{countryId, code}` unique · `{countryId, slug}` unique · `{isoCode}` unique · `{countryId, enabled, sortOrder, name}`.

### `cities` ✅
`countryId`, `regionId` (refs) · `name` · `slug` (unique per region) · `code` ("CA-ON-TORONTO", global) ·
`timezone` (authoritative) · `location` (GeoJSON Point, optional) · `postalCodePrefixes` (e.g. `["M"]`
for Toronto; postal codes outside them are rejected for this city) · `enabled` · `sortOrder`.

Indexes: `{regionId, slug}` unique · `{code}` unique · `{countryId, regionId, enabled, sortOrder, name}` · `{location: 2dsphere}`.

Seeded reference data: Canada (enabled), 13 provinces/territories (Ontario enabled), United States
(disabled) with 50 states + DC (disabled), Toronto (enabled).

---

## Phase 2 — Identity core, retailers, stores, audit ✅

### `users` ✅
`name` · `email` (lower-cased, **unique**) · `passwordHash` (argon2id, `select: false`; null for
Google-only accounts) · `role` (`user | data_reviewer | admin | super_admin`) · `status`
(`active | suspended`) · `passwordChangedAt` · `failedLoginAttempts` + `lockedUntil` (10 consecutive
failures lock the account for 15 minutes) · `lastLoginAt` · ✅ Phase 7: `location {countryId,
regionId, cityId, postalCode}` (the shopper's preferred city; postal code optional) ·
`emailVerifiedAt` (set by Google sign-in; not required) · `googleSubject` (the Google account id).
Indexes: `{email}` unique · `{role, status}` · `{googleSubject}` unique (partial).
Planned for Phase 8: `notificationPreferences`, `marketingConsent` (CASL).

### `sessions` ✅ (replaces the planned `refreshTokens`)
One document per sign-in session (a refresh-token family): `userId` · `refreshTokenHash` (SHA-256
of the current token; raw tokens are never stored) · `previousRefreshTokenHash` + `rotatedAt`
(replay detection) · `expiresAt` (absolute, `SESSION_TTL_DAYS`) · `revokedAt` + `revokedReason`
(`logout | logout_all | password_changed | reuse_detected | account_suspended`) · `lastUsedAt` ·
`userAgent` · `ipAddress`.
Indexes: `{refreshTokenHash}` unique · `{previousRefreshTokenHash}` · `{userId, revokedAt}` ·
`{expiresAt}` **TTL** (expired sessions are deleted automatically).
Why one document per session: access tokens carry the session id, so revoking the session ends
every token of it immediately, with one indexed lookup per request.

### `retailers` ✅
`name` · `slug` (unique per country) · `description` · `websiteUrl` · `officialFlyerUrl` ·
`countryId` + `countryCode` + `currencyCode` (both derived from the country, never from input) ·
`logo {key, contentType, width, height, bytes, permissionBasis, permissionNotes, uploadedBy,
uploadedAt}` (null unless permission to display it was recorded) · `integrationStatus`
(`not_started | evaluating | permission_pending | approved | integrated | blocked`; admins may set
only the first three and `blocked`) · `integrationNotes` · `enabled` · `archivedAt` · `createdBy` ·
`updatedBy`.
Indexes: `{countryId, slug}` unique · `{countryId, enabled, archivedAt, name}` · `{name}`.
"Prepared" retailers (spec 4.3/4.4: 8 Canadian, 8 US) are seeded **disabled**, `not_started`, with
only a name and homepage, and never modified by later seeds. The spec's "data source" field is the
`sources` collection (Phase 5), which references the retailer.

### `stores` ✅
`retailerId` · `countryId`, `regionId`, `cityId` (country and region always derived from the city;
the city must be in the retailer's country) · `name` · `slug` (unique per city) · `address {line1,
line2, postalCode}` (postal/ZIP code normalised per country and checked against the city's
prefixes) · `location` (GeoJSON Point; sanity-checked to be within 100 km of the city centre) ·
`timezone` (defaults to the city's) · `hours {periods[{day, opens, closes}], verifiedAt,
verifiedBy}` (shown publicly only when verified) · `phone` (E.164) · `websiteUrl` ·
`externalStoreId` (the retailer's store number) · `enabled` · `archivedAt` · `createdBy` ·
`updatedBy`.
Indexes: `{cityId, slug}` unique · `{cityId, enabled, archivedAt, retailerId, name}` ·
`{retailerId, cityId}` · `{location: 2dsphere}` · `{retailerId, externalStoreId}` unique (partial).
The spec's separate "postal code" and "ZIP code" fields are one `postalCode` whose format follows
the country.

### `auditLogs` ✅ (append-only)
`actorUserId` (null for system actions) · `actorRole` · `actorLabel` (e.g. `cli:admin:create`) ·
`action` (closed list, e.g. `retailer.updated`, `product.merged`) · `entityType` (`retailer | store |
user | category | product | match_review`) ·
`entityId` · `previousValue` / `newValue` (only the fields that changed) · `requestId` ·
`ipAddress` · `createdAt`.
Indexes: `{entityType, entityId, createdAt:-1}` · `{actorUserId, createdAt:-1}` · `{createdAt:-1}`.
Update and delete operations are rejected by the model.

---

## Phase 3 — Catalogue ✅

### `categories` ✅
`name` · `slug` (unique across all categories; used in `/…/categories/<slug>`) · `description` ·
`parentId` (null for top-level categories; **two levels**: categories and subcategories, as the
spec's product fields "Category ID" + "Subcategory ID") · `countryId` + `countryCode` (null = every
country; a subcategory of a country-only category must be global or in the same country) · `icon`
(one of a curated list of icon names) · `image` (licensed image, see below) · `sortOrder` ·
`enabled` (a disabled category hides its subcategories and their products) · `createdBy` ·
`updatedBy`.
Indexes: `{slug}` unique · `{parentId, sortOrder, name}`.
The 14 top-level categories suggested by the spec (5.2) are reference data, seeded global and
enabled, and never modified by later seeds. Deleting a category is only possible while it has no
subcategories and no products; moving a subcategory (or promoting/demoting a category) moves its
products' `categoryId`/`subcategoryId` with it.

### `products` ✅
`name` · `slug` (unique; generated from brand + name + size, suffixed `-2`, `-3`… when taken) ·
`brand` · `description` · `categoryId` (top-level) · `subcategoryId` · `soldBy` (`package | weight
| each`) · `size {packCount, quantity, unit, netValue, netUnit: g|ml|each, display}` (required for
packages, absent otherwise; `netValue` is the total in grams, millilitres or a count, the base for
unit prices) · `barcodes[] {code, format: EAN-8|UPC-E|UPC-A|EAN-13|GTIN-14, gtin}` (`gtin` is the
canonical 14-digit form; check digits verified; in-store/coupon codes refused) · `attributes`
(normalised key → value, e.g. `{fat: "2%"}`) · `countryCodes[]` (where the product is sold; must fit
the category's country) · `image` · `identity {version, brandKey, tokens[], flags[]}` (normalised
identity used by matching; recomputed when the rules' version changes) · `searchTokens[]` (folded
words for search) · `enabled` · `archivedAt` · `mergedIntoId` + `mergedAt` (a confirmed duplicate
merged into another product; its URL redirects there) · `createdBy` · `updatedBy`.
Indexes: `{slug}` unique · `{barcodes.gtin}` unique (partial: only products with barcodes) ·
`{countryCodes, enabled, archivedAt, categoryId, subcategoryId, name}` (public listings) ·
`{identity.brandKey, size.netUnit, size.netValue}` and `{size.netUnit, size.netValue}` and
`{identity.tokens}` (matching candidates) · `{searchTokens}` (prefix search; Atlas Search replaces it
in production, Phase 4) · `{mergedIntoId}` · `{updatedAt:-1}`.
Products carry **no prices**: offers (Phase 4) reference the product.

**Licensed images** (`categories.image`, `products.image`): `{key, width, height, bytes,
thumbnailWidth, thumbnailHeight, permissionBasis (own_photo | manufacturer_provided |
retailer_provided | licensed | open_licence | other), permissionNotes, sourceUrl, uploadedBy,
uploadedAt}`. Stored only with a recorded permission; re-encoded to WebP (page image ≤ 1000 px and
a ≤ 320 px thumbnail at `<key>-thumb.webp`), metadata stripped.

### `productMatchReviews` ✅
Possible duplicates waiting for a person: `kind` (`duplicate`; Phase 5 adds retailer `listing`
reviews) · `productId` (the product whose check raised it) · `candidateId` (the existing product it
may duplicate) · `pairKey` (`<lower id>:<higher id>`, **unique**: one review per pair, ever) ·
`verdict` (`exact | probable`) · `score` · `reasons[]` · `differences[]` · `source`
(`product_created | product_updated | duplicate_scan`) · `status` (`pending | merged | distinct |
obsolete`) · `keptProductId` · `resolvedBy` · `resolvedAt` · `resolutionNote`.
Indexes: `{pairKey}` unique · `{status, createdAt:-1}` · `{productId, status}` ·
`{candidateId, status}`.
"Distinct" decisions are permanent for the pair (the scan never raises it again); "obsolete"
reviews (a product was archived, deleted or merged elsewhere) reopen if both products return.

---

## Phase 4 — Deals and price history ✅

### `deals` ✅
One offer for one catalogue product at one retailer, entered by staff with its source (Phase 5
adds collected offers through the same rules).

| Field | Notes |
|---|---|
| productId, retailerId | the product must be sold in the retailer's country; archived products/retailers refused |
| scope, storeId, regionId, cityIds[] | `store \| city \| region \| national`; `storeId` only for `store`; `cityIds` = every city the price applies to (snapshot when saved) |
| countryId, countryCode, currencyCode | the retailer's; a price is never shown in another country |
| timezone | the store's, the city's, the region's (if all its cities share one) or the country default |
| promotionType | `sale \| multi_buy \| member_price` (member prices need `conditions` and never count as the lowest price) |
| priceUnit | `item`, or `kg \| lb` for products sold by weight |
| regularPriceMinor | nullable: no regular price from the source ⇒ no discount |
| salePriceMinor, multiBuyQuantity | as advertised ("2 for $5": 500 and 2) |
| effectivePriceMinor | price of one item (or kg/lb), computed |
| discountPercentage, savingsMinor | computed by the API (never accepted from input), only when the effective price is strictly lower than the regular price; 2 decimals, half-up |
| title, description, conditions | "Weekly flyer special", "Limit 4", "PC Optimum members" |
| startDate, expiryDate | calendar dates as printed (nullable: never guessed) |
| startsAt, expiresAt | the same dates as instants in `timezone` (`expiresAt` = midnight after the last day) |
| status, statusHistory[] | `pending_review \| active \| expired \| stale \| unverified \| rejected`; history `{status, at, by, note}` (last 50) |
| source {type: manual, sourceUrl, note} | a link or a note is required |
| lastVerifiedAt, verifiedBy, publishedAt, rejectionReason | |
| product {name, brand, brandKey, categoryId, subcategoryId, soldBy, countryCodes, searchTokens, visible} | denormalised for single-query listings; kept in sync when the product, its category or a merge changes |
| dedupeKey | sha256 of product, retailer, place, cities, type, unit, prices and dates; null once rejected |
| createdBy, updatedBy | |

Indexes (public queries lead with `cityIds` + `status`): `{cityIds, status, expiresAt}` ·
`{cityIds, status, effectivePriceMinor}` · `{cityIds, status, discountPercentage:-1}` ·
`{cityIds, status, publishedAt:-1}` · `{productId, status}` · `{retailerId, status}` ·
`{storeId, status}` · `{product.categoryId}` · `{product.subcategoryId}` · `{status, expiresAt}`
(expiry job) · `{status, lastVerifiedAt}` (staleness job) · `{status, updatedAt:-1}` (review queue) ·
`{dedupeKey}` unique (partial: string keys only).

Public listings show only `active` deals that have started and not ended, in the visitor's city,
whose product, category, retailer and store are all shown on the website (hidden ones are excluded
at query time).

### `priceObservations` ✅
One verified price at one moment: written when a deal is published and each time its price is
verified again. `dealId` · `productId` · `retailerId` · `storeId` · `scope` · `cityIds[]` ·
`currencyCode` · `promotionType` · `priceUnit` · `effectivePriceMinor` · `salePriceMinor` ·
`multiBuyQuantity` · `regularPriceMinor` · `startsAt` · `expiresAt` · `observedAt` · `observedBy`.
Indexes: `{productId, cityIds, observedAt:-1}` · `{dealId, observedAt:-1}`.
A regular collection for now (a MongoDB time-series collection is an option once volumes justify
it, Phase 12). Charts never interpolate: checks more than 8 days apart are not joined.

---

## Phase 5 — Sources and collection ✅

### `sources` ✅
`name` · `slug` (unique) · `retailerId` · `countryId` + `countryCode` (the retailer's) ·
`collectionMethod` (`official_api | authorized_feed | partner_feed | permitted_scraping | manual`) ·
`adapterKey` (the Python collector; null while none exists) · `endpointUrl` · `requestsPerMinute`
(1–120, default 6) · `schedule {cron, timezone}` (null = only when started by staff) ·
`staleAfterHours` (default 48) · `publishWithoutReview` (default false; super admins, feeds/APIs
only) · `notes` · `permission {status: pending | approved | denied | revoked,
automatedCollectionAllowed, redistributionAllowed, historicalAccessAllowed (Phase 6: past flyers stay
listed; only with redistribution), termsUrl, termsReviewedAt, robotsTxtReviewedAt, accessRestrictions,
evidence, notes, decidedBy, decidedAt}` · `enabled` · `lastRunAt` ·
`lastSuccessAt` · `lastFailureAt` · `lastError` · `consecutiveFailures` · `createdBy` · `updatedBy`.
Indexes: `{slug}` unique · `{retailerId}` · `{countryId, enabled}` · `{permission.status}`.
Enabling needs an approved permission with both flags, a collector, and for websites a robots.txt
review and no access restrictions (enforced at every step of a run).

### `syncRuns` ✅ (the spec's ScrapingLogs)
`sourceId` · `retailerId` · `countryCode` · `adapterKey` · `trigger` (`schedule | manual`) ·
`status` (`queued | running | succeeded | partially_succeeded | failed | cancelled`) · `activeKey`
(the source id while queued or running; unique, so one active run per source) · `requestedBy` ·
`queuedAt` · `startedAt` · `finishedAt` · `heartbeatAt` · `collectorId` · `counts {fetched,
rejectedByCollector, submitted, created, reverified, unchanged, held, rejected, superseded,
flyersCreated, flyersReverified}` (flyers: Phase 6) ·
`errorMessage`.
Indexes: `{sourceId, queuedAt:-1}` · `{status, queuedAt}` · `{activeKey}` unique (partial).

### `ingestionRejections` ✅
`sourceId` · `syncRunId` · `externalId` · `stage` (`collector | api`) · `reasons[] {path, message}` ·
`record` (as received, truncated to 8 kB) · `createdAt`.
Indexes: `{syncRunId, createdAt}` · `{sourceId, createdAt:-1}` · `{createdAt}` TTL 90 days.

### `ingestionBatches` ✅
Answers to processed batches for idempotency: `key` (`<runId>:<Idempotency-Key>`, unique) ·
`syncRunId` · `response` · `createdAt` (TTL 7 days).

### `listingReviews` ✅
Collected listings that could not be matched with certainty: `sourceId` · `retailerId` ·
`listingKey` (the product id at the source, else `gtin:…`, else a hash of brand, name and size) ·
`externalProductId` · `listing {name, brand, size, barcode, url}` · `decision` (`needs_review |
no_match`) · `candidates[] {productId, verdict, score, reasons, differences}` · `heldOffers[]
{externalId, syncRunId, record, receivedAt}` (latest 20) · `status` (`pending | linked | created |
ignored | obsolete`) · `resolvedProductId` · `resolvedBy` · `resolvedAt` · `resolutionNote`.
Indexes: `{sourceId, listingKey}` unique while pending · `{status, updatedAt:-1}` · `{sourceId, status}`.

### `sourceProductLinks` ✅
What a source's listing is: `sourceId` · `listingKey` · `productId` (null when set aside) ·
`ignored` · `method` (`barcode | exact_match | reviewer`) · `createdBy`.
Indexes: `{sourceId, listingKey}` unique · `{productId}` (merged duplicates are re-pointed).

### `brandAliases` ✅
Other spellings of catalogue brands: `alias` · `aliasKey` (unique) · `brand` · `brandKey` ·
`createdBy`. Used by the matcher before it compares listings.

### Changes to `deals`
`source` gains `type: collected`, `sourceId`, `syncRunId` and `externalId` (the offer's id at the
source). Index `{source.sourceId, source.externalId, status}` (replacing an earlier price,
per-source staleness).

---

## Phase 6 — Flyers ✅

### `flyers` ✅
A retailer's weekly flyer (spec 11.1).

| Field | Notes |
|---|---|
| retailerId, countryId, countryCode, currencyCode | the retailer's; the retailer never changes (deals point to the flyer) |
| scope, storeId, regionId, cityIds[], timezone | where it applies, resolved exactly like a deal's (`store \| city \| region \| national`; `cityIds` snapshot when saved) |
| slug | unique, for the public URL (`<retailer>-<title>-<startDate>[-n]`); never changes |
| title, flyerUrl | `flyerUrl` = the original flyer at the retailer, always linked |
| documentUrl | an authorised document (e.g. the retailer's PDF), linked only while the source permits redistribution |
| startDate, expiryDate, startsAt, expiresAt | required, as printed; at most 45 days; `expiresAt` = midnight after the last day. Timing (`upcoming \| current \| expired`) is derived, never stored |
| sourceId, externalId, syncRunId | the source whose permission record decides what may be shown; `externalId` = the flyer's id at a collected source (unique per source) |
| pages[] `{_id, key, width, height, bytes, thumbnailWidth, thumbnailHeight, uploadedBy, uploadedAt}` | re-encoded WebP renditions in object storage (`flyer-pages/`); accepted only while the source's approved permission allows redistribution; at most 40 |
| status, statusHistory[] | `draft \| published \| withdrawn`; history `{status, at, by, note}` (last 50) |
| publishedAt, lastVerifiedAt, verifiedBy | `lastVerifiedAt`: staff checked it against the original, or a collector saw it again |
| notes, createdBy, updatedBy | |

Indexes: `{slug}` unique · `{cityIds, status, expiresAt}` (public listings) · `{retailerId,
startsAt:-1}` · `{storeId, status}` · `{status, startsAt:-1}` · `{sourceId, externalId}` unique
(partial, collected flyers).

Public visibility: `published`, retailer (and store) enabled and not archived, covering the city;
ended flyers only when the source's permission allows historical access. Pages and `documentUrl`
are returned only while the source permits redistribution (checked on every read, so revoking a
permission hides them at once).

### Changes to `deals`
`source.flyerId` (the flyer the offer was taken from) and `source.flyerPage`. Index
`{source.flyerId, status}` (partial). The flyer's link is the default `source.sourceUrl`.

### Changes to `sources`
`permission.historicalAccessAllowed` (see above). `syncRuns.counts` gains `flyersCreated` and
`flyersReverified`.

---

## Phase 7 — Accounts and user features ✅

### `passwordResets` ✅
`userId` · `tokenHash` (SHA-256 of the emailed token; unique) · `expiresAt` · `usedAt` ·
`requestedIp` · `createdAt`. Single use; only the newest link of an account works. TTL: deleted a day
after it expired. Indexes: `{tokenHash}` unique · `{userId, createdAt:-1}` · `{expiresAt}` TTL.

### `favorites` ✅
`userId` · `type` (`product | store`) · `productId` | `storeId` · `createdAt`.
Indexes: `{userId, productId}` unique (partial, products) · `{userId, storeId}` unique (partial,
stores) · `{userId, type, createdAt:-1}` · `{productId}` (partial, merges).

### `priceTrackings` ✅
`userId` · `productId` · `cityId` (tracking is location-bound) · `currencyCode` · `targetPriceMinor`
(optional; per item, or per kg for products sold by weight) · `enabled` · `lastSeenPriceMinor` (best
verified price at the last evaluation) · `lastAlertPriceMinor` · `lastEvaluatedAt`.
Indexes: `{userId, productId, cityId}` unique · `{enabled, cityId, productId}` (evaluation job) ·
`{productId}`.

### `priceAlerts` ✅
A verified price that met a tracking, as a snapshot: `userId` · `trackingId` · `productId` ·
`cityId` · `dealId` · `reason` (`target_reached | price_drop`) · `currencyCode` · `comparedPer`
(`item | kg`) · `priceMinor` · `previousPriceMinor` · `differenceMinor` · `targetPriceMinor` ·
`productName` · `retailerName` · `placeLabel` · `sourceUrl` · `productPath` · `offerEndsAt` ·
`readAt` · `createdAt`. Indexes: `{userId, createdAt:-1}` · `{userId, readAt}` · `{trackingId}` ·
`{createdAt}` TTL (one year). Delivered as push/email notifications in Phase 8.

### `shoppingLists` ✅
`userId` · `name` · `countryId` · `cityId` (where the list is priced) · `items[] {_id, productId?,
customName?, quantity (0.001–999; whole numbers for packages), unit (item | kg | lb for catalogue
products; free text for custom items), notes?, preferredBrand?, purchased, addedAt}` (catalogue items
have `productId`; custom items only `customName`) · timestamps. At most 50 lists per user and 200
items per list. Indexes: `{userId, updatedAt:-1}` · `{items.productId}` (merges).

When duplicate catalogue products are merged, favourites, trackings and list items follow the
product kept. Deleting an account deletes all of the above with it.

## Phase 8 — Notifications

### `dealReminders`
`userId` · `dealId` · `remindAt` · `leadTime` · `timezone` · `status` (`scheduled | sent | cancelled`) · `jobId`.
Indexes: `{userId, dealId, leadTime}` unique · `{dealId, status}` (cancel when a deal expires/changes).

### `notifications`
`userId` · `type` (`deal_expiring | price_drop | new_deal_favorite_product | new_deal_favorite_store |
list_item_cheaper | price_alert`) · `title` · `message` · `data {dealId, productId, storeId}` ·
`dedupeKey` · `deliveries {push, email}` · `readAt` · `createdAt`.
Indexes: `{userId, dedupeKey}` unique · `{userId, readAt, createdAt:-1}` · TTL on `createdAt` (retention policy).

### `devices`
`userId` · `fcmToken` (unique) · `platform` · `lastSeenAt` · `disabledAt`.
