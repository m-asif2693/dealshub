# DealsHub — REST API plan

Base path: **`/api/v1`** (Express API). Health probes live outside it at `/health/*`.
✅ = implemented and tested. Everything else is the plan for the phase shown.

## Conventions

* **Envelope:** `{ success: true, data, meta? }` or `{ success: false, error: { code, message, details?, context?, requestId? } }`.
  `context` carries structured data for specific errors (e.g. the similar products of a
  `POSSIBLE_DUPLICATE`).
* **Errors:** `400 VALIDATION_ERROR | INVALID_JSON | INVALID_POSTAL_CODE | POSTAL_CODE_OUTSIDE_CITY`,
  `401 UNAUTHORIZED | INVALID_CREDENTIALS | TOKEN_EXPIRED | INVALID_SESSION`,
  `403 FORBIDDEN | ACCOUNT_SUSPENDED`, `404 NOT_FOUND | ROUTE_NOT_FOUND | LOCATION_NOT_FOUND`,
  `409 CONFLICT | POSSIBLE_DUPLICATE`, `413 PAYLOAD_TOO_LARGE`, `415 UNSUPPORTED_MEDIA_TYPE`, `429 RATE_LIMITED`,
  `5xx INTERNAL_ERROR | SERVICE_UNAVAILABLE`. Business-rule violations tied to one input field
  (e.g. a postal code outside the city) are `400 VALIDATION_ERROR` with `details[].path` such as
  `body.address.postalCode`.
* **Location scoping:** location-based endpoints take `country`, `region`, `city` slugs (query or
  path) and run `requireLocation()`; the resolved `req.location` drives every query. Results never
  mix countries or currencies.
* **Pagination:** `?page=1&pageSize=20` (max 100) → `meta: { page, pageSize, totalItems, totalPages, hasNextPage, hasPreviousPage }`.
* **Sorting/filtering:** whitelisted `sort` values per endpoint (e.g. `price_asc`, `discount_desc`,
  `newest`, `expiring_soon`, `name_asc`); filters are validated query params.
* **Auth:** the API accepts only `Authorization: Bearer <access token>` (JWT, HS256, 15 minutes).
  The web app keeps the access and refresh tokens in httpOnly cookies on its own origin and calls
  the API from its server (Server Components, Server Actions, `proxy.ts`), so browsers never see
  the tokens and the API reads no auth cookies (no CSRF surface). Mobile clients use the same
  Bearer flow. Role and account status are read from the database on every request.
  🔒 = authenticated user, 🛡️ = permission noted (see `backend/src/modules/auth/permissions.ts`),
  🤖 = service credential (collectors).
* **Visitor identity:** our Next.js server forwards the visitor's IP in `x-dealshub-client-ip`,
  honoured only together with the valid internal API key (rate limits, audit log).
* **Caching:** public reference reads send `Cache-Control: public, max-age=60, stale-while-revalidate`;
  personalised or postal-code responses send `no-store`.
* **Idempotency:** collectors send an `Idempotency-Key` header on ingestion batches.
* **Request ids:** every response carries `X-Request-Id`; error bodies include it.

## Health — Phase 1 ✅

| Method | Path | Description |
|---|---|---|
| GET | `/health/live` ✅ | Process liveness, version, uptime |
| GET | `/health/ready` ✅ | 200 while MongoDB is reachable (503 otherwise); reports Redis and worker-heartbeat status |
| GET | `/api/v1` ✅ | API name and version |

## Locations — Phase 1 ✅ (admin CRUD in Phase 9)

| Method | Path | Description |
|---|---|---|
| GET | `/countries` ✅ | Available countries with currency, locale, time zone and postal-code settings |
| GET | `/countries/:countrySlug` ✅ | One available country |
| GET | `/regions?country=ca` ✅ | Available provinces/states of a country |
| GET | `/cities?country=ca&region=ontario` ✅ | Available cities of a region |
| GET | `/locations/resolve?country&region&city[&postalCode]` ✅ | Validated location context; normalises and checks the postal code against the city |
| GET | `/locations/tree` ✅ | All available countries → regions → cities (picker, sitemap) |
| 🛡️ | `/admin/countries`, `/admin/regions`, `/admin/cities` (GET, POST, PATCH; enable/disable) | Phase 9 |

## Auth & users — core in Phase 2 ✅, shopper accounts in Phase 7 ✅

| Method | Path | Description |
|---|---|---|
| POST | `/auth/login` ✅ | `{email, password}` → `{user, session: {accessToken, accessTokenExpiresAt, refreshToken, refreshTokenExpiresAt}}`. Same `INVALID_CREDENTIALS` answer for unknown emails and wrong passwords (constant-time); limits: 20 failures/15 min per IP, 5 per email address, account lock after 10 consecutive failures |
| POST | `/auth/refresh` ✅ | `{refreshToken}` → new access token + rotated refresh token. Replaying an already-rotated token revokes the whole session; a repeat within 20 s (parallel tabs) returns an access token and `refreshToken: null` |
| POST | `/auth/logout` ✅ | ends the session of the Bearer token and/or `{refreshToken}`; idempotent |
| POST | `/auth/logout-all` ✅ 🔒 | ends every session of the user (audited) |
| GET | `/users/me` ✅ 🔒 | `{id, name, email, role, permissions[], lastLoginAt, location {country, region, city, postalCode, path} \| null, emailVerified, hasPassword, googleLinked, createdAt}` |
| PUT | `/users/me/password` ✅ 🔒 | `{currentPassword, newPassword}`; policy: 12–128 characters, not common, not containing the email; other sessions are signed out (audited) |
| GET | `/auth/options` ✅ | `{googleEnabled, passwordResetEnabled}`: what the sign-in page may offer |
| POST | `/auth/register` ✅ | `{name, email, password, location {country, region, city, postalCode?}}` → 201 with `{user, session}` (signed in at once; role `user`). `EMAIL_TAKEN` (409) for an existing address; location validated like everywhere (404, postal code errors); 30 registrations and reset requests per IP per 15 min. Email confirmation is not required (OPEN_QUESTIONS #55) |
| POST | `/auth/password-reset/request` ✅ | `{email}` → always **202** (nothing reveals whether the address is registered); an active account gets a single-use link (`FRONTEND_URL/reset-password?token=…`, valid `PASSWORD_RESET_TTL_MINUTES`, only the newest works, at most 3 emails per account per hour, 5 requests per address per 15 min). **503** when email is not configured |
| POST | `/auth/password-reset/confirm` ✅ | `{token, newPassword}` → sets the password, ends every session (audited); `INVALID_RESET_TOKEN` (400) for unknown, used or expired links |
| POST | `/auth/google/authorization` ✅ | `{state, nonce, codeChallenge}` (generated by the web app) → `{url}` of Google's consent page (PKCE S256); 503 when Google sign-in is not configured |
| POST | `/auth/google/callback` ✅ | `{code, codeVerifier, nonce}` → the API exchanges the code with its client secret, checks the ID token (issuer, audience, expiry, nonce, verified email) and signs in: the linked account, else the shopper account with the same email (linked), else a new shopper account (`created: true`). **Staff accounts never sign in with Google** (403) |
| PATCH | `/users/me` ✅ 🔒 | `{name?, location? {country, region, city, postalCode?} \| null}` |
| PUT | `/users/me/email` ✅ 🔒 | `{email, currentPassword}` (accounts without a password set one with a reset link first) |
| DELETE | `/users/me` ✅ 🔒 | shoppers only: `{currentPassword}` (or `{confirm: "DELETE"}` for Google-only accounts) → deletes the account with its favourites, price tracking and alerts, lists, sessions and reset links |
| PUT | `/users/me/notification-preferences` 🔒 | Phase 8 |

## User features — Phase 7 ✅

All `/me/*` routes need a signed-in user (🔒), are never cached, and only ever touch that user's
records: another user's id answers **404** like a missing one.

| Method | Path | Description |
|---|---|---|
| GET | `/me/favorites?country&region&city` ✅ | `{products[] {productId, displayName, product (summary in this city) \| null, bestOffer, offerCount}, stores[] {storeId, name, slug, retailer, cityName, path \| null, available}}` |
| GET | `/me/favorites/ids` ✅ | `{productIds[], storeIds[]}` (buttons on product and store pages) |
| POST | `/me/favorites` ✅ | `{type: product \| store, id}` (saving twice changes nothing; 500 per type) |
| DELETE | `/me/favorites/products/:id`, `/me/favorites/stores/:id` ✅ | |
| GET | `/me/price-trackings` ✅ | trackings with the product, city, target, best current verified price and offer; `meta.unreadAlerts` |
| GET | `/me/price-trackings/lookup?productId&country&region&city` ✅ | the tracking of one product in one city, or null |
| POST | `/me/price-trackings` ✅ | `{productId, location {country, region, city}, targetPrice?}` (per item, or per kg for products sold by weight) → tracks (or updates the target) and evaluates at once; 100 per user |
| PATCH / DELETE | `/me/price-trackings/:id` ✅ | `{targetPrice?, enabled?}` |
| GET | `/me/price-alerts?page` ✅ | alerts newest first: `{reason: target_reached \| price_drop, priceMinor, previousPriceMinor, differenceMinor, targetPriceMinor, productName, productPath, retailerName, placeLabel, sourceUrl, offerEndsAt, read}`; `meta.unread` |
| POST | `/me/price-alerts/read` ✅ | marks every alert read |
| GET / POST | `/me/shopping-lists` ✅ | summaries / `{name, location}` (50 lists per user) |
| GET / PATCH / DELETE | `/me/shopping-lists/:id` ✅ | the list with each item's cheapest current price and the summary `{totalItems, purchased, remaining, pricedRemaining, estimatedTotalMinor, savingsMinor, complete, unpricedItemIds}` (spec 16.3; incomplete when an item still to buy has no verified price) / `{name?, location?}` (a list with catalogue products stays in its country) / delete |
| POST | `/me/shopping-lists/:id/items` ✅ | `{productId, quantity?, unit?, notes?, preferredBrand?}` (units: packages for products sold that way, kg/lb by weight; the same product is added to its unpurchased line) or `{customName, quantity?, unit?, notes?, preferredBrand?}` (custom items, never priced); 200 items per list |
| PATCH / DELETE | `/me/shopping-lists/:id/items/:itemId` ✅ | `{quantity?, unit?, notes?, preferredBrand?, purchased?, customName?}` |
| GET | `/me/shopping-lists/:id/basket?maxStores=1..4&preferredStores=id,id&minCoverage=0..100` ✅ | the cheapest basket for the items still to buy (spec 17): `storeBaskets[]` (the list at each store; stores with identical prices grouped), `plan` (the recommended combination: lines with store, price, subtotal; missing items; total, savings, coverage, complete), `tradeOffs[]` (best plan for 1…maxStores stores), `belowMinimumCoverage`, `storeChoices[]` |

### Comparison (public, cached 60 s)

| Method | Path | Description |
|---|---|---|
| GET | `/compare?country&region&city&products=slug,slug` ✅ | up to 4 products: `{products[] {product, size, role: reference \| alternative, bestOffer, offerCount, unitGroup: 100 g \| 100 mL \| item, cheapestPerUnit}, missingSlugs[]}`; unit prices are compared only within the same unit group |

## Notifications & reminders — Phase 8

| Method | Path | Description |
|---|---|---|
| GET | `/notifications?unread` 🔒 | Notification centre |
| PATCH | `/notifications/:id/read` 🔒 · POST `/notifications/read-all` 🔒 · DELETE `/notifications/:id` 🔒 | |
| POST / DELETE | `/notifications/devices` 🔒 | register/unregister an FCM token |
| POST / DELETE | `/deals/:dealId/reminders` 🔒 | only for deals with a known expiry |

## Flyers — Phase 6 ✅

### Public (location-scoped, `Cache-Control: public, max-age=60`)

| Method | Path | Description |
|---|---|---|
| GET | `/flyers?country&region&city[&retailer&store&week&timing&page&pageSize]` ✅ | published flyers covering the city: `current` and `upcoming` by default; `timing=expired` lists past flyers **only** from sources whose permission allows historical access. `store` = the store's own flyers plus its retailer's flyers for the city; `week` = ISO week (`2026-W48`), flyers valid at some point that week in the city's time zone. Hidden retailers and stores are excluded; unknown retailer/store → 404 |
| GET | `/flyers/facets?country&region&city` ✅ | `{retailers[] {slug, name, count}, stores[] {slug, name, retailerName}, weeks[] {week, first, last}}` |
| GET | `/flyers/:flyerSlug?country&region&city` ✅ | one flyer: `{title, path, timing, startDate, expiryDate, placeLabel, retailer, store?, flyerUrl (always), documentUrl (only when permitted), lastVerifiedAt, viewer {allowed, pageCount}, cover?, pages[]}`; `pages` and `documentUrl` are empty unless the flyer's source has an **approved permission allowing redistribution**; 404 for drafts, withdrawn flyers and ended flyers without historical access |
| GET | `/deals?…&flyer=<flyerSlug>` ✅ | the live deals taken from one flyer (404 for an unknown or unpublished flyer) |

### Admin (🛡️ `flyers:read` for all staff; `flyers:write` for admins and super admins)

| Method | Path | Description |
|---|---|---|
| GET, POST | `/admin/flyers` ✅ | list (`status=draft\|published\|withdrawn\|all, timing, retailerId, sourceId, q, page`; `meta.counts` per status) / record (`retailerId, scope: store\|city\|region\|national, storeId?\|cityId?\|regionId?, title, flyerUrl, documentUrl?, startDate, expiryDate, sourceId?, notes?`) as a **draft**. Dates are required (as printed), at most 45 days, not already ended; the source must belong to the retailer |
| GET, PATCH, DELETE | `/admin/flyers/:id` ✅ | details (`viewerAllowed`, `viewerProblems`, `historicalAccess`, `dealCounts`, `hiddenReasons`, `publicPath`, `statusHistory`) / edit (not the retailer; the slug stays; a source that does not permit pages is refused while pages exist) / delete (never published and no deals taken from it; page files deleted) |
| POST | `/admin/flyers/:id/actions` ✅ | `{action: publish \| withdraw \| verify, note?}`: publish a draft or withdrawn flyer (not ended, retailer/store not archived); withdraw needs a reason; verify records "checked against the original" |
| POST | `/admin/flyers/:id/pages` ✅ | multipart `image` (PNG/JPEG/WebP, ≤ 8 MB, signature-checked, re-encoded to WebP ≤ 1800 px + 360 px thumbnail, metadata removed); **409** unless the source's approved permission allows redistribution; at most 40 pages |
| PUT | `/admin/flyers/:id/pages/order` ✅ | `{pageIds[]}`: every current page exactly once (409 if the pages changed meanwhile) |
| DELETE | `/admin/flyers/:id/pages/:pageId` ✅ | removes a page and its files |
| POST, PATCH | `/admin/deals` ✅ | accept `flyerId` (one of the retailer's flyers, not withdrawn) and `flyerPage`; the flyer's link becomes the default source URL. `GET /admin/deals?flyerId=` lists a flyer's deals |

`GET /admin/overview` adds `flyers {draft, published, withdrawn, current}`.

## Data collection — Phase 5 ✅

### Collector protocol (🤖 `Authorization: Bearer <COLLECTOR_API_TOKEN>`; 503 when collection is not configured)

| Method | Path | Description |
|---|---|---|
| POST | `/scraping/runs/claim` ✅ | `{collectorId, adapters[]}` → the oldest queued run of an adapter the collector has: `{run {id, trigger}, source {id, name, adapterKey, collectionMethod, endpointUrl, requestsPerMinute, obeyRobotsTxt}, retailer {id, name, countryCode, currencyCode, timezone}}`; **204** when there is none |
| POST | `/scraping/runs/:runId/heartbeat` ✅ | still working (runs silent for `COLLECTOR_RUN_TIMEOUT_MINUTES` fail) |
| POST | `/scraping/runs/:runId/records` ✅ | `Idempotency-Key` header + `{records[]}` (≤ 200; format in DATA_COLLECTION.md §2 and `ingestion.validation.ts`) → per record `{index, externalId, outcome: created \| reverified \| unchanged \| held \| rejected, dealId?, reviewId?, reasons?}` and counts. A resent key returns the first answer (`Idempotent-Replay: true`). Phase 6: records with `kind: "flyer"` are weekly flyers (`{kind, externalId, title, url, documentUrl?, startDate, expiryDate, scope, externalStoreId?\|cityCode?\|regionCode?, observedAt}`, result `kind: "flyer"`, `flyerId`; counts `flyersCreated`, `flyersReverified`); offers may name their flyer (`flyerId` = the flyer's id at the source, `flyerPage`), sent in the same or an earlier batch |
| POST | `/scraping/runs/:runId/complete` ✅ | `{outcome: succeeded \| failed, fetched, rejected[] {externalId?, reasons[], record?} (≤ 500), errorMessage?}` → the run (`partially_succeeded` when records were refused) |

Any call for a run that is no longer active (source disabled, permission revoked, run cancelled
or failed) answers **409** with `error.context.reason = "run_not_active"`: the collector stops.

### Admin

| Method | Path | Description |
|---|---|---|
| GET | `/admin/sources/options` ✅ 🛡️ `sources:read` | collection methods and the collectors that exist |
| GET, POST | `/admin/sources` ✅ 🛡️ `sources:read` / `sources:write` | list (`q, retailerId, enabled, permissionStatus, page`) / record (`name, retailerId, collectionMethod, adapterKey?, endpointUrl?, requestsPerMinute?, schedule? {cron, timezone}, staleAfterHours?, publishWithoutReview?, notes?`); starts pending and disabled |
| GET, PATCH, DELETE | `/admin/sources/:id` ✅ 🛡️ | details (`enableProblems`, `activeRun`, `nextRunAt`) / edit (a new method or address returns the permission to review; `publishWithoutReview` needs `sources:approve`) / delete (only never-collected sources) |
| POST | `/admin/sources/:id/permission` ✅ 🛡️ `sources:approve` (super admins) | `{status: approved \| denied \| revoked, automatedCollectionAllowed, redistributionAllowed, historicalAccessAllowed (Phase 6: past flyers stay listed; only with redistribution), termsUrl?, termsReviewedAt?, robotsTxtReviewedAt?, accessRestrictions, evidence?, notes?}`; approval needs evidence and a review date (websites: robots.txt date, no access restrictions); deny/revoke need a reason; revoking disables the source and cancels its runs |
| POST | `/admin/sources/:id/enable`, `/disable` ✅ 🛡️ `sources:write` | enabling lists what is missing (409) |
| GET, POST | `/admin/sources/:id/runs` ✅ 🛡️ | the source's runs / "Collect now" (409 when one is queued or running) |
| GET | `/admin/sync-runs?sourceId&status&page`, `/admin/sync-runs/:id` ✅ 🛡️ `sources:read` | runs with counts (`meta.counts` per status) |
| GET | `/admin/ingestion-rejections?sourceId&syncRunId&page` ✅ 🛡️ `sources:read` | refused records with reasons (kept 90 days) |
| GET | `/admin/listing-reviews?status=pending\|resolved\|…&sourceId&page`, `/admin/listing-reviews/:id` ✅ 🛡️ `products:read` | collected listings to match (`meta.pending`), with candidates and held offers |
| POST | `/admin/listing-reviews/:id/resolve` ✅ 🛡️ `matches:review` | `{decision: link \| create \| ignore, productId?, product? {name, brand?, size?, categoryId} (create: also `products:write`), note?}` → held offers released as deals (`released` counts); first decision wins |
| GET, POST, DELETE | `/admin/brand-aliases[/:id]` ✅ 🛡️ `products:read` / `products:write` | other spellings of catalogue brands, used by matching |

**Roles:** data reviewers read sources and runs and decide collected listings; admins record,
edit, enable and run sources; only super admins decide permission records and whether a source
publishes without review.

## Admin completion — Phase 9

| Method | Path | Description |
|---|---|---|
| 🛡️ | `/admin/overview` (extended) | users, active users, locations, sources and jobs analytics |
| 🛡️ super_admin | `/admin/users?q&role&status`, `PATCH /admin/users/:id/role|status` | |
| 🛡️ | `/admin/jobs?queue&status` | BullMQ job inspection |
