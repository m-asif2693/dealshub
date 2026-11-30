# DealsHub — Roadmap and progress

| Phase | Scope | Status |
|---|---|---|
| 1 | Project foundation: apps, TypeScript, MongoDB, Redis/BullMQ, env config, location models, Canada/Ontario/Toronto, location selection, Docker, tests | ✅ **Complete (2026-11-25)** |
| 2 | Identity core + admin shell (moved forward, see below), retailers, stores, audit log | ✅ **Complete (2026-11-25)** |
| 3 | Categories, product catalogue, barcodes, normalisation, product matching + review queue | ✅ **Complete (2026-11-26)** |
| 4 | Deals: manual entry, validation, discount rules, lifecycle jobs, location listings, search, filters, sorting, price history | ✅ **Complete (2026-11-26)** |
| 5 | Data collection: source permission records, Python framework, ingestion API, dedupe, scheduling, sync logs | ✅ **Complete (2026-11-26)** (no retailer source approved yet) |
| 6 | Weekly flyers: listings, original links, permitted viewer, flyer-to-deal mapping | ✅ **Complete (2026-11-26)** (no flyer image permission granted yet) |
| 7 | Accounts & user features: registration, Google OAuth, password reset, profile/location sync, favourites, price tracking, shopping lists, comparison, unit prices, cheapest basket | ✅ **Complete (2026-11-26)** (Google and SES need credentials) |
| 8 | Notifications: FCM push, email, reminders, price drops, notification centre, preferences | Next |
| 9 | Admin dashboard completion: analytics, location/source/job management, user management, audit log viewer | Planned |
| 10 | Canadian expansion: provinces, cities, French UI, permitted retailers | Planned |
| 11 | USA activation: states, cities, USD, ZIP flows, permitted retailers | Planned |
| 12 | Production readiness: security review, CSP, performance, SEO validation, monitoring, backups, AWS deployment | Planned |

**Plan adjustment (applied in Phase 2 as proposed — OPEN_QUESTIONS #18):** admin interfaces start
in Phase 2, but authentication was scheduled for Phase 7. Phase 2 therefore also delivered the
security core: users, argon2id password hashing, JWT access + rotating refresh tokens, role-based
access control, an admin bootstrap command and the audit log. Public registration, Google OAuth,
password reset and all end-user features remain in Phase 7.

---

## Phase 8 preview (awaiting go-ahead)

Specification Phase 8: notifications (spec 18, 19): Firebase Cloud Messaging push, email,
deal-expiry reminders, price-drop notifications, the notification centre and preferences.

1. **Notification centre:** `notifications` per user (title, message, type, date, read/unread,
   related product or deal; mark read, mark all read, delete), with a duplicate guard per event.
   The Phase 7 price alerts become notifications.
2. **Types (spec 19):** saved deal ending soon, favourite product price drop, new deal for a
   favourite product, new offer at a favourite store, shopping-list product cheaper, price alerts.
   Created by worker jobs from verified deals only.
3. **Deal reminders (spec 18):** save a deal and ask for a reminder 24 h, 12 h or a custom time
   before it ends, in the store's time zone; only for deals with a known end date; cancelled when
   the deal ends, changes or is withdrawn. Scheduled as delayed BullMQ jobs.
4. **Delivery:** email through the Phase 7 mail service (SES); push through Firebase Cloud
   Messaging (web push in the browser with a service worker; device tokens registered per
   browser). Without Firebase credentials push is "not configured" and only email and the centre
   are used. Preferences: push on/off, email on/off, reminder timing, categories and stores of
   interest, quiet hours; unsubscribe links in every email.
5. Tests at every layer; E2E: a shopper saves a deal with a reminder, the reminder appears in the
   centre at the right time (worker job run in the test), a verified price drop creates a
   notification and an email in the outbox, preferences turn email off.

Decisions that would help before Phase 8:
* a Firebase project for web push (or email and the centre only until one exists);
* whether email notifications need a confirmed email address first (#55) and the sender domain for
  SES (#23); marketing consent wording (CASL, #3);
* please confirm the Phase 7 assumptions #55–#59;
* still open: #1, #2, #27 (git/CI), #30 (staff two-factor).

---

## Phase 7 completion report

Deliverable from the specification: *"Complete user shopping experience."* Verified end to end (E2E,
desktop and mobile, real API, database and production build): a shopper creates an account in
Toronto and lands on the city signed in; saves a product; tracks its price with a target the
current verified offer already meets, and the alert appears with the price and target; starts a
list from the product page, adds a second product and a custom item; the list shows the cheapest
price per item and says the estimate is incomplete; the cheapest basket splits the list across two
retailers ($7.98) and shows the saving against the best single store, and with "one store only"
picks the store that has both products ($9.48); favourites show the best price; two products are
compared; the profile is updated; signing out protects the shopper's pages. A second shopper resets
a forgotten password through the emailed link (read from the API's mail outbox), the link works
once, and the account is deleted with everything in it.

### Features implemented

* **Accounts (spec 20):** registration (name, email, password, preferred city from the available
  cities, optional postal code) signing in at once; sign-in for shoppers and staff with the right
  landing page; **password reset by email** (single-use 256-bit link, 30 minutes, only its hash
  stored, the same answer for every address, limits per IP, address and account, every session
  ended); **Google sign-in** (OpenID Connect with PKCE, state and nonce; the secret stays on the
  API; ID-token claims checked; shopper accounts with the same verified email linked; staff never
  sign in with Google), offered only when configured; profile (name, city, postal code), email
  change with the password, password change, sign out everywhere, **account deletion** with all
  the shopper's data. Header account menu on every page. Users only ever reach their own data.
* **Email:** one mail interface: Amazon SES in production, a JSON outbox folder in development and
  tests (refused in production), or none (reset then reports it is unavailable).
* **Favourites (spec 15.1–15.2):** products (with their best current verified price in the
  shopper's city) and stores (with a link to their deals); buttons on product and store pages.
* **Price tracking (spec 15.3):** per product and city, optional target price (per item or per
  kg); alerts only from verified live offers, once per price level, with the new price, the
  previous verified price, the difference and the source link; a worker job every 15 minutes and
  an immediate check when tracking starts; alerts page with tracked products (target, pause, stop).
* **Shopping lists (spec 16):** several lists priced in a city; catalogue products (packages, or kg
  and lb by weight) and clearly marked custom items; quantity, unit, notes, preferred brand,
  bought; the cheapest current price per item; the summary (items, bought, remaining, estimated
  total, savings) says when the estimate is incomplete and never counts a missing price as free.
* **Cheapest basket (spec 17):** the list at each store (area-wide offers apply at all the
  retailer's stores; identical stores grouped), the best combination of up to 1–4 stores (most items
  priced, then the lowest total), the trade-off per number of stores, preferred stores, a minimum
  share of priced items; missing items listed; "complete" only when every item has a price; prices
  before tax; travel distance not used (stated).
* **Comparison (spec 13):** up to four products side by side (reference and alternatives) with the
  best verified price and the unit price; "lowest per unit" only between products measured the
  same way; "Compare" on product pages kept in the browser.
* Catalogue merges move saved products, tracking and list items to the product kept. The home
  page's feature section now links what has shipped.

### Files created

| Area | Files |
|---|---|
| Backend modules | `modules/accounts/` (account.service, account.routes, account.validation, google-client, password-reset.model); `modules/mail/mailer.ts`; `modules/favorites/` (favorite.model, favorite.service); `modules/price-tracking/` (price-tracking.model, price-tracking-rules, price-tracking.service); `modules/shopping-lists/` (shopping-list.model, shopping-list.service, basket-optimizer); `modules/compare/` (compare.service, compare.routes); `modules/me/me.routes.ts`; `modules/products/shopper-data-merge.ts`; `jobs/processors/price-tracking.processor.ts` |
| Backend tests | `tests/unit/` (basket-optimizer, price-tracking-rules, accounts-units); `tests/integration/` (accounts, shopper-features) |
| Web routes | `app/(public)/` (register, forgot-password, reset-password, account, favorites, price-alerts, shopping-lists, `shopping-lists/[listId]`, `shopping-lists/[listId]/basket`); `app/auth/google/route.ts`, `app/auth/google/callback/route.ts`; `app/[country]/[region]/[city]/compare/page.tsx` |
| Web components and logic | `components/account/` (account-menu, account-menu-popover, auth-card, auth-forms, account-forms, city-choice, shopper-page); `components/shopper/` (shopper-controls, shopper-panels, tracking-editor, list-forms); `features/auth/` (account-actions, google-flow); `features/shopper/` (actions, compare-list, require-user); `features/location/write-location-cookie.ts`; `services/server/shopper-service.ts`; `types/shopper.ts` |
| Web tests | `tests/components/shopper.test.tsx`; `e2e/shopper.spec.ts` |

### Files modified

Backend: `config/env.ts` (mail, password reset, Google), `.env.example`, `middleware/rate-limit.ts`
(registration and reset limits), `utils/app-error.ts` (`EMAIL_TAKEN`, `INVALID_RESET_TOKEN`),
`modules/users/` (model: location, email verified, Google id; repository; dto with the location and
sign-in methods; service), `modules/auth/auth.service.ts` (sessions for registration and Google),
`modules/locations/` (city lookup by id), `modules/products/product.service.ts` (public summaries;
merges move shopper data), `modules/deals/deal.service.ts` (basket offers), `routes/index.ts`,
`database/models.ts`, `jobs/` (queue, worker), `package.json` (`@aws-sdk/client-sesv2`), tests
(auth, test environment).
Web: `proxy.ts` (shopper pages; session renewal on city pages), `components/layout/site-header.tsx`
(account menu), `components/auth/login-form.tsx` (unique field ids), `features/auth/actions.ts`
(shopper landing), `app/(public)/login/page.tsx`, product and store pages (tools), home feature
section, `lib/format.ts`, types, `playwright.config.ts` and `e2e/support/accounts.ts` (mail outbox),
proxy tests.
Root and docs: `.gitignore` (mail outbox), `README.md`, every file in `docs/`.

### Database models

`PasswordReset` (`passwordResets`, TTL), `Favorite` (`favorites`), `PriceTracking` (`priceTrackings`),
`PriceAlert` (`priceAlerts`, TTL one year), `ShoppingList` (`shoppingLists`); `users` gains
`location`, `emailVerifiedAt`, `googleSubject`. Fields and indexes in DATABASE.md.

### API endpoints implemented

Accounts: `GET /auth/options`, `POST /auth/register`, `POST /auth/password-reset/request`,
`POST /auth/password-reset/confirm`, `POST /auth/google/authorization`, `POST /auth/google/callback`,
`PATCH /users/me`, `PUT /users/me/email`, `DELETE /users/me` (`GET /users/me` extended).
Shopper (`/me`): `GET|POST /favorites`, `GET /favorites/ids`, `DELETE /favorites/{products|stores}/:id`,
`GET|POST /price-trackings`, `GET /price-trackings/lookup`, `PATCH|DELETE /price-trackings/:id`,
`GET /price-alerts`, `POST /price-alerts/read`, `GET|POST /shopping-lists`,
`GET|PATCH|DELETE /shopping-lists/:id`, `POST /shopping-lists/:id/items`,
`PATCH|DELETE /shopping-lists/:id/items/:itemId`, `GET /shopping-lists/:id/basket`.
Public: `GET /compare`.

### Frontend pages

`/register` · `/forgot-password` · `/reset-password` · `/account` · `/favorites` · `/price-alerts` ·
`/shopping-lists` · `/shopping-lists/[listId]` · `/shopping-lists/[listId]/basket` ·
`/[country]/[region]/[city]/compare`; route handlers `/auth/google`, `/auth/google/callback`.
Changed: `/login` (shoppers, Google, reset), every page's header (account menu), product pages
("Your tools"), store pages ("Save store"), city home (feature section).

### Background jobs

New queue `price-tracking` → `evaluate-price-trackings` every 15 minutes (one best-price query per
city for all its tracked products). Reset links and alerts expire through MongoDB TTL indexes.

### Tests executed and results (2026-11-26)

| Suite | Result |
|---|---|
| Backend unit + integration (Jest, supertest, in-memory MongoDB) | **499 / 499 passed (35 suites; Phase 6: 453) · coverage 90.1 % statements, 78.6 % branches** |
| Frontend unit + component (Jest, React Testing Library) | **142 / 142 passed (17 suites; Phase 6: 131)** |
| End-to-end (Playwright: real API + seeded DB + production web build; desktop and mobile Chrome) | **46 / 46 passed (23 per device; Phase 6: 21 per device), including the new shopper journeys** |
| Collectors (pytest) | **100 / 100 passed** (unchanged this phase) |
| Lint / typecheck / build | ESLint + `tsc` clean (backend, frontend); backend `tsc` build ✓; `next build` ✓ (E2E) |
| Running stack | Local: API and worker restarted on the Phase 7 code (all earlier API and worker processes stopped first), indexes created for the 5 new collections, worker serving `price-tracking`; `/auth/options` reports password reset on (emails go to `backend/mail-outbox/`) and Google off; sign-in, registration, reset and comparison pages answer; shopper pages send signed-out visitors to sign-in |

Bugs found by the new tests and fixed:
* Sign-in and the new account forms used fixed element ids; with the previous page kept mounted by
  Next.js, a label could point at the hidden form's field (typing went nowhere). All use generated
  ids now.
* "Has a password" was derived from a date some older accounts lack; now only Google-created
  accounts without a password set count as password-less.
* The reset-request limit query was blocked by the database's query sanitising (it needed the
  trusted-operator wrapper).
* After deleting an account the home page redirected returning visitors and dropped the
  confirmation; the sign-in page now confirms it.
* The product page's "Your tools" title was not a heading (screen-reader navigation).
* Offer end dates on lists were shown in a fixed time zone; they now show the printed date.

### Known issues and limitations

1. **Google sign-in is built but not configured**: it needs a Google Cloud OAuth client (and is
   tested with a simulated Google). Without it the button is not shown.
2. **Email in production needs SES set up** (verified sending domain, out of the sandbox, #23);
   until then password reset reports it is unavailable. Email addresses are not confirmed (#55).
3. **Price alerts are shown in the app only**; push and email delivery is Phase 8 (#60).
4. The basket uses exact products only (#59), full multi-buy bundles (#58), and no travel distance
   (#33). Taxes are not included (#6).
5. No data export yet (#57); no privacy policy or terms pages yet (#3).
6. Shopper pages are not cached (per user); the product page's tools stream in after the cached
   page.
7. Still open from earlier phases: no git repository or CI (#27), password-only staff sign-in
   (#30), no Content-Security-Policy yet (Phase 12), local Node 20 (#25).

No critical errors remain open.

### Remaining tasks carried forward

* Notifications, deal reminders, notification preferences and the notification centre (Phase 8).
* "Trending deals" from aggregated saves and tracking (#44, Phase 9); data export (#57).
* SES domain verification and the Google OAuth client before launch (Phase 12).

---

## Phase 6 completion report

Deliverable from the specification: *"Working weekly flyer section."* Verified end to end (E2E,
desktop and mobile, real API, database and production build): an admin records a retailer's
weekly flyer whose source a super admin approved for publishing, adds a page image, takes an offer
from it (the deal form starts from the flyer's retailer, area, dates and link and records the page)
and publishes the flyer; a data reviewer approves the offer; the city's flyer page (filtered by
retailer), the flyer page (original link, page viewer, "Deals from this flyer") and the store page
show it; withdrawing the flyer removes it from the website at once. A flyer without a permitting
source never gets pages: staff see why, shoppers are sent to the original.

### Features implemented

* **Flyers (spec 11.1):** retailer, where it applies (one store, a city, a province/state or the
  country; resolved exactly like a deal's), title, the **link to the original** (always shown), an
  optional authorised document, the dates as printed (required, at most 45 days), currency, source,
  last checked, status (draft → published → withdrawn, with history) and the derived timing
  (upcoming, current, ended). Stable public addresses (`<retailer>-<title>-<start date>`).
* **Copyright rule (spec 11.2, OPEN_QUESTIONS #2):** page images are stored and shown **only while
  the flyer's source has a permission record, approved by a super admin, that allows
  redistribution**. Checked on upload and on every read: revoking the permission hides the pages
  and the document link immediately; staff see why and can remove the files. A source that does not
  permit pages cannot replace a permitting one while pages exist. Pages are re-encoded (WebP, 1800 px
  and a thumbnail, metadata removed), at most 40 per flyer, reorderable.
* **Past flyers:** listed after they end only where the source's permission also allows historical
  access (a new box on the permission record, super admins only); `noindex`.
* **Flyer items → deals (spec 11.3):** "Add an offer from this flyer" creates a deal for a catalogue
  product with the flyer reference and page; it goes through the Phase 4 rules and the review queue.
  Deals keep the flyer reference through edits. Collected offers can name their flyer; uncertain
  product matches wait in *Collected listings* (Phase 5).
* **Collected flyers:** the DealsHub feed format gains `flyers[]`; the collector sends a page's
  flyers before its offers (`kind: "flyer"` records in the same idempotent batches). New flyers are
  drafts unless the source may publish without review; a flyer seen again is updated and
  re-verified; withdrawn flyers stay withdrawn; offers naming an unknown flyer are refused. Runs
  count new and re-seen flyers.
* **Public site (spec 11.2):** `/[city]/flyers` with current, upcoming and (permitted) past flyers,
  filters by retailer, store and week (the available retailers and weeks are listed); flyer pages
  with the original link, the permitted viewer (page list, full-size pages) or a "read it on the
  retailer's website" panel, and the verified deals taken from the flyer; "Flyers" in the city
  navigation, this week's flyers on the city home page, a store's flyers on its page, flyer URLs in
  the sitemap; a flyer-specific not-found page.
* **Admin:** Flyers list (status tabs with counts, dates, retailer and title filters), flyer form,
  flyer page (publish / mark checked / withdraw with a reason, details, pages, offers from the flyer,
  edit, delete if never published, history and audit), dashboard card, deal pages link their flyer,
  source pages show the new permission box. Permissions: `flyers:read` (all staff), `flyers:write`
  (admins and super admins).

### Files created

| Area | Files |
|---|---|
| Backend module | `modules/flyers/` (flyer-rules, flyer.model, flyer.repository, flyer.dto, flyer.validation, flyer.service, flyer.routes); `modules/deals/offer-area.ts` (where an offer or flyer applies, shared by deals and flyers) |
| Backend tests | `tests/helpers/flyers.ts`; `tests/unit/flyer-rules.test.ts`; `tests/integration/flyers.test.ts` |
| Collectors | `models/flyer.py`; `tests/test_flyers.py` |
| Web routes | `app/[country]/[region]/[city]/flyers/` (page, `[flyerSlug]/page`, `[flyerSlug]/not-found`); `app/admin/flyers/` (page, new/page, `[flyerId]/page`) |
| Web components and logic | `components/flyers/flyer-card.tsx`; `components/home/city-flyers.tsx`; `components/admin/` (flyer-form, flyer-pages); `features/admin/` (flyer-actions, flyer-display); `services/server/flyer-service.ts`; `types/flyers.ts` |
| Web tests | `tests/components/flyers.test.tsx`; `e2e/flyers.spec.ts` |

### Files modified

Backend: `modules/deals/` (model: `source.flyerId`, `source.flyerPage` and index; service: flyer
reference, flyer filter, area resolution moved to `offer-area.ts`; repository: flyer filters and
counts; validation; dto), `modules/collection/` (ingestion of `kind: "flyer"` records and offers
naming a flyer; run counts), `modules/sources/` (`historicalAccessAllowed`; repository query),
`modules/media/` (`flyer-pages` folder, page renditions), `modules/auth/permissions.ts`
(`flyers:read|write`), `modules/audit/` (flyer entries; entries keep the record's name as a label),
`modules/admin/admin.routes.ts` (flyers, overview), `routes/index.ts` (`/flyers`),
`database/models.ts`; tests for collection, retailers and stores (audit label).
Collectors: `models/offer.py` (`flyerId`, `flyerPage`), `core/` (base collector, duplicate filter),
`services/` (api client, sync loop), `sources/feeds/dealshub_feed_v1.py` (`flyers[]`).
Web: city layout (navigation), city home, store page, sitemap, feature preview (flyers no longer
"coming soon"), admin navigation, dashboard, deal form and pages (`flyerId`/page, "From the flyer"),
new-deal page (`?flyerId=`), source permission form and page, sync-run page, activity feed, status
badges, `lib/format.ts` (date ranges), types, `next.config.ts` (upload size), test fixtures.
Docs: every file in `docs/`, `README.md`.
Line endings: 138 files that earlier scripted edits had saved with Windows line endings were
normalised to LF, as `.editorconfig` requires (no content change).

### Database models

`Flyer` (`flyers`): new. `deals.source` gains `flyerId`, `flyerPage`; `sources.permission` gains
`historicalAccessAllowed`; `syncRuns.counts` gains `flyersCreated`, `flyersReverified`. Fields and
indexes in DATABASE.md.

### API endpoints implemented

Public: `GET /flyers`, `GET /flyers/facets`, `GET /flyers/:flyerSlug`; `GET /deals?flyer=`.
Admin: `GET|POST /admin/flyers`, `GET|PATCH|DELETE /admin/flyers/:id`,
`POST /admin/flyers/:id/actions`, `POST /admin/flyers/:id/pages`,
`PUT /admin/flyers/:id/pages/order`, `DELETE /admin/flyers/:id/pages/:pageId`; `flyerId`/`flyerPage`
on `POST|PATCH /admin/deals` and `GET /admin/deals?flyerId=`; `historicalAccessAllowed` on
`POST /admin/sources/:id/permission`; `GET /admin/overview` adds flyers.
Collector protocol: `kind: "flyer"` records and `flyerId`/`flyerPage` on offers in
`POST /scraping/runs/:id/records`.

### Frontend pages

`/[country]/[region]/[city]/flyers` · `/[country]/[region]/[city]/flyers/[flyerSlug]` ·
`/admin/flyers` · `/admin/flyers/new` · `/admin/flyers/[flyerId]`. Changed: city home ("This
week's flyers"), store pages ("Flyers for this store"), city navigation ("Flyers"), sitemap, admin
deal pages and the new-deal flow, admin dashboard, source pages.

### Background jobs

None added: a flyer's timing (upcoming, current, ended) is derived from its dates on every read, so
nothing has to be updated when a week turns over. Collected flyers use the Phase 5 `data-collection`
queue unchanged.

### Tests executed and results (2026-11-26)

| Suite | Result |
|---|---|
| Backend unit + integration (Jest, supertest, in-memory MongoDB) | **453 / 453 passed** (30 suites; Phase 5: 424) · coverage 90.1 % statements, 78.9 % branches |
| Frontend unit + component (Jest, React Testing Library) | **131 / 131 passed** (16 suites; Phase 5: 124) |
| End-to-end (Playwright: real API + seeded DB + production web build; desktop and mobile Chrome) | ****42 / 42 passed** (21 per device; Phase 5: 19 per device), including the new flyer journeys** |
| Collectors (pytest) | **100 / 100 passed** (Phase 5: 96) |
| Lint / typecheck / build | ESLint + `tsc` clean (backend, frontend); ruff lint + format clean (collectors); backend `tsc` build ✓; `next build` ✓ (E2E) |
| Visual check | Screenshots of the flyer listing, flyer page with viewer and deal, city home and admin flyer pages on desktop and phone, made with a temporary spec against the E2E stack (removed afterwards) |
| Running stack | Local: API and worker restarted on the Phase 6 code; indexes created for `flyers` and the new deal index; `GET /flyers` answers (no flyer recorded in your dev database); the city flyer page and the admin flyer pages load (behind sign-in). An earlier restart had left the old API holding port 4000; all old processes were stopped and one API and one worker run now |

Bugs found by the new tests and the visual check, and fixed:
* Activity entries for unchanged-name updates (publish, page changes, approvals of other records
  too) showed an id instead of the record's name: the audit log now keeps the name as a label.
* A flyer card had two links to the same page (cover and title); the cover is now hidden from
  assistive technology and keyboard focus.
* A missing flyer showed the city-level "location not available" page; it now has its own page.
* A filter value missing from the (up to a minute old) cached choices fell back to "All".

### Known issues and limitations

1. **No retailer has granted flyer permission** (#1, #2): no flyer image can be shown yet. Staff can
   list flyers with their details and the link to the original.
2. **PDF flyers are not converted into pages** (#51); pages are uploaded as images one at a time.
3. **Stored pages stay in storage after a permission is revoked** until staff remove them (they are
   hidden at once; the flyer page lists them for removal). Old page URLs keep working until then
   (random, unguessable names).
4. Area snapshots: a flyer for a province or the country covers the cities that existed when it was
   saved (same as deals); saving it again picks up new cities.
5. Collected flyers wait for an admin to publish them unless the source may publish without review
   (#52); offers from a flyer may go live before the flyer itself.
6. Public pages update within the cache lifetime after changes made outside the admin screens (up
   to a minute).
7. Still open from earlier phases: no git repository or CI (#27), password-only staff sign-in
   (#30), no Content-Security-Policy yet (Phase 12), local Node 20 (#25).

No critical errors remain open.

### Remaining tasks carried forward

* Shopper accounts and user features (Phase 7); flyer favourites/alerts can build on them.
* PDF-to-pages conversion, if a source supplies PDFs (#51).
* A clean-up job for page files of flyers whose permission was revoked, once a retention rule is
  decided (Phase 9 jobs dashboard).

---

## Phase 5 completion report

Deliverable from the specification: *"Data collection infrastructure for approved sources."*
Verified end to end (E2E, desktop and mobile, real API and database, **the real Python
collector**): a super admin records an authorised feed for a retailer, approves its permission
record, enables it and starts a collection; the Python collector claims the run and reads a test
feed served by the test; the offer whose barcode is in the catalogue becomes a deal waiting for
review, the unknown product waits in *Collected listings* where a product is created from it, and
a record with a "from $2.99" price is refused and reported; a data reviewer approves the collected
deal and it appears on the product page; revoking the permission disables the source.

### Features implemented

* **Sources and permission records (spec 7–8, 21.8):** a source per retailer feed or API with its
  collection method (official API, authorised feed, partner feed, website with written
  permission, copied by staff), collector, address, rate limit, schedule (cron + time zone) and
  freshness window. Its permission record (automated collection allowed, publication allowed,
  terms and robots.txt reviewed, access restrictions, evidence) is decided **only by super
  admins**. A source runs only while approved for both automated collection and publication;
  websites additionally need a robots.txt review and no logins, paywalls, CAPTCHAs or anti-bot
  measures. Changing a source's method or address returns its permission to review. Every change
  is audited.
* **Collection runs:** queued by schedules (one BullMQ job scheduler per source, reconciled every
  10 minutes) or "Collect now"; one active run per source; claimed by collectors over HTTPS with
  their own credential; re-checked at every step, so disabling or revoking stops a run at its next
  request; heartbeats; runs whose collector stops reporting fail, runs nobody picks up are
  cancelled; per-run counts (read, sent, new, seen again, to match, refused, earlier prices
  replaced) and source health (last success, last failure, consecutive failures).
* **Ingestion:** batches of up to 200 with an Idempotency-Key (a resent batch gets the first
  answer); every record validated again (currency, place by the retailer's own store id or by
  city/region code, observation time, Phase 4 deal rules); product matching by remembered link,
  barcode or exact match, anything else held for a reviewer; new offers wait for review unless a
  super admin let the source publish without it (feeds/APIs only; large discounts always reviewed);
  the same offer seen again re-verifies the live deal (once a day in the price history); a new
  price for the same offer replaces the earlier deal; collected deals go stale on their source's
  schedule; refused records kept 90 days with their reasons.
* **Collected listings (spec 5.3):** a review queue with the listing, its held offers and similar
  catalogue products; reviewers link it to a product (or search for one), admins create the product
  from it, or it is set aside (later offers refused). Decisions are remembered per source;
  merged duplicate products keep their links.
* **Brand spellings (OPEN_QUESTIONS #35):** other spellings of catalogue brands ("PC" → "President's
  Choice"), used by the matcher for listings and the match checker.
* **Python collector (`scrapers/`):** adapter contract and registry; polite HTTP client (rate limit
  that can only be lowered, robots.txt with crawl delay for websites, retries with exponential
  backoff and Retry-After, honest User-Agent, size limit, 401/403 stop the run, only public
  addresses, redirects re-checked); price normaliser ("2 for $5", "$1.99/lb", "99¢", French
  formats; ranges and "from" prices refused); date normaliser (unknown stays unknown); offer and
  run models; within-run duplicate filter; API client with retries and stop on 409; the run loop
  (batches, heartbeats, completion with refused records or failure); the agent process
  (`python -m services.agent [--once]`). One adapter: the documented **DealsHub feed format v1**,
  which an authorised retailer, partner or licensed provider can supply. **No retailer-specific
  collector exists**, because no retailer has granted permission.
* **Admin:** Sources (list with permission filters, form, source page with permission decision,
  enable/disable, Collect now, recent runs, edit, audit), collection runs with refused records,
  Matching sub-navigation with Collected listings and Brand spellings, dashboard counts, sources
  on retailer pages, "Sources" in the navigation.
* **Deployment:** the collector image runs the agent (health check kept as a Docker HEALTHCHECK);
  Compose profile `scrapers`; `COLLECTOR_API_TOKEN` switches collection on.

### Files created

| Area | Files |
|---|---|
| Backend modules | `modules/sources/` (source-rules, source.model, source.repository, source.dto, source.validation, source.service, source.routes); `modules/collection/` (collection.models, collection.repository, collection.service, ingestion.validation, ingestion.service, collection.routes); `modules/listing-reviews/` (listing-review.models, listing-review.repository, listing-review.routes); `modules/brand-aliases/` (brand-alias.model, brand-alias.service); `middleware/collector-auth.ts` |
| Backend jobs | `jobs/collection-jobs.ts` (API-side schedules), `jobs/processors/data-collection.processor.ts` |
| Backend tests | `tests/helpers/collection.ts`; `tests/unit/source-rules.test.ts`; `tests/integration/` (sources, collection, listing-reviews) |
| Collectors | `core/` (base_scraper, scraper_manager, http_client, price_normalizer, date_normalizer, duplicate_detector); `models/` (offer, run); `services/` (api_client, sync_service, agent); `sources/feeds/` (dealshub_feed_v1); tests (test_normalizers_collection, test_http_client, test_feed_and_sync) |
| Web routes | `app/admin/sources/` (page, new/page, [sourceId]/page); `app/admin/sync-runs/` (page, [runId]/page); `app/admin/matching/listings/` (page, [reviewId]/page); `app/admin/matching/brands/page.tsx` |
| Web components and logic | `components/admin/` (source-form, permission-form, listing-create-form, brand-alias-form, matching-nav); `features/admin/` (source-actions, source-form); `types/sources.ts` |
| Web tests | `tests/components/sources-admin.test.tsx`; `e2e/data-collection.spec.ts` |

### Files modified

Backend: `config/env.ts` (`COLLECTOR_API_TOKEN`, `COLLECTOR_RUN_TIMEOUT_MINUTES`), `.env.example`,
`database/models.ts`, `routes/index.ts` (`/scraping`), `server.ts`, `jobs/queues.ts`,
`jobs/worker.ts`, `modules/admin/admin.routes.ts` (sources, runs, listings, aliases, overview
counts), `modules/auth/permissions.ts` (`sources:read|write|approve`),
`modules/audit/audit-log.model.ts`, `modules/deals/` (model: collected origin and index;
repository: per-source staleness, replacing earlier prices, last observation; service:
`upsertCollected`, per-source staleness, source names in admin DTOs; dto),
`modules/catalogue/matching/match.service.ts` (brand spellings), `modules/products/product.service.ts`
(links follow merges), `modules/stores/store.repository.ts`, `tests/setup/test-env.ts`.
Collectors: `core/config.py`, `sources/__init__.py`, `pyproject.toml` (tzdata), `Dockerfile` (runs
the agent), `.env.example`, `README.md`.
Web: `components/admin/` (admin-nav, activity-list, status-badges, retailer-form), `app/admin/`
(dashboard, matching pages, retailer page), `services/server/admin-service.ts`, `types/admin.ts`,
`types/auth.ts`, `playwright.config.ts`, `e2e/support/accounts.ts`, `tests/fixtures/deals.ts`.
Root and docs: `docker-compose.yml`, `.env.example`, `README.md`, every file in `docs/`.

### Database models

`Source` (`sources`), `SyncRun` (`syncRuns`), `IngestionRejection` (`ingestionRejections`, TTL 90
days), `IngestionBatch` (`ingestionBatches`, TTL 7 days), `ListingReview` (`listingReviews`),
`SourceProductLink` (`sourceProductLinks`), `BrandAlias` (`brandAliases`); `deals.source` gains the
collected origin. Fields and indexes in DATABASE.md.

### API endpoints implemented

Collector protocol (service credential): `POST /scraping/runs/claim`,
`POST /scraping/runs/:id/heartbeat`, `POST /scraping/runs/:id/records`,
`POST /scraping/runs/:id/complete`.
Admin: `GET /admin/sources/options`, `GET|POST /admin/sources`, `GET|PATCH|DELETE /admin/sources/:id`,
`POST /admin/sources/:id/permission`, `POST /admin/sources/:id/enable|disable`,
`GET|POST /admin/sources/:id/runs`, `GET /admin/sync-runs`, `GET /admin/sync-runs/:id`,
`GET /admin/ingestion-rejections`, `GET /admin/listing-reviews`, `GET /admin/listing-reviews/:id`,
`POST /admin/listing-reviews/:id/resolve`, `GET|POST /admin/brand-aliases`,
`DELETE /admin/brand-aliases/:id`. `GET /admin/overview` adds sources and listings to match.

### Frontend pages

`/admin/sources` · `/admin/sources/new` · `/admin/sources/[sourceId]` · `/admin/sync-runs` ·
`/admin/sync-runs/[runId]` · `/admin/matching/listings` · `/admin/matching/listings/[reviewId]` ·
`/admin/matching/brands`. Matching gained a sub-navigation, the dashboard two cards, retailer pages
a "Data sources" section, the navigation "Sources". No public page changed: collected offers appear
through the existing deal pages once approved.

### Background jobs

Queue `data-collection` → `queue-source-run` (one job scheduler per enabled source with a
schedule), `sweep-collection-runs` every 5 minutes, `reconcile-source-schedules` every 10 minutes
and at start. `deal-lifecycle` → `mark-stale-deals` now uses each source's freshness window for
collected deals. The runs themselves are performed by the Python collector process.

### Tests executed and results (2026-11-26)

| Suite | Result |
|---|---|
| Backend unit + integration (Jest, supertest, in-memory MongoDB) | **424 / 424 passed** (28 suites; Phase 4: 401) · coverage 89.8 % statements, 78.2 % branches |
| Frontend unit + component (Jest, React Testing Library) | **124 / 124 passed** (15 suites; Phase 4: 118) |
| End-to-end (Playwright: real API + seeded DB + production web build + **real Python collector**; desktop and mobile Chrome) | **38 / 38 passed** (19 per device; Phase 4: 17 per device) |
| Collectors (pytest) | **96 / 96 passed** (Phase 4: 64) |
| Lint / typecheck | ESLint + `tsc` clean (backend, frontend); ruff lint + format clean (collectors) |
| Builds | Docker images ✓ (backend 257 MB, frontend 236 MB, collectors 308 MB); `next build` ✓ (E2E and image) |
| Running stack | Local: API and worker restarted on the Phase 5 code, indexes created for the 7 new collections, worker serving `data-collection`, new admin pages behind sign-in, collection endpoints answer 503 while no collector credential is set (your dev `.env`). Containers: a throwaway Compose project (deleted afterwards) ✓: production refuses a plain-http feed address; a source recorded, approved by a super admin, enabled and queued; the worker registered its schedule; the **collector container** claimed the run, read a test feed served from this machine, sent 2 offers (1 deal for review via barcode, 1 listing held for matching) and completed; the collector service started and its health check passed |

Bugs found by the new tests and fixed:
* A collected offer seen again was refused as "already entered" by the shared deal validation
  instead of re-verifying the deal (integration test).
* The same offer listed on two feed pages was sent twice (its fallback URL was the page address).
* Python had no time zones on Windows (no zone database): `tzdata` added, which also keeps the
  slim image independent of the OS files.
* Test assumptions corrected: a listing that only reorders the product's words *is* an exact
  match; "Presidents Choice" is already the same brand key as "President's Choice" (no alias
  needed); a barcode starting with 2 is an in-store code and correctly refused; the "create
  product" section starts collapsed when similar products exist.

### Known issues and limitations

1. **No retailer is collected:** no permission has been granted (OPEN_QUESTIONS #1). The pipeline
   is proven with test feeds; the first real source needs its permission record and either the
   DealsHub feed format or a dedicated collector written after approval.
2. **No browser rendering:** Playwright browsers are not in the collector image (#48); feeds and
   APIs do not need them.
3. **Collected offers wait for review by default** (#47). Letting a source publish without review
   is a super admin's decision per source.
4. **Public pages show approved deals within the cache lifetime** (immediately after admin actions
   on deals; up to a minute otherwise).
5. **Address checks happen before connecting:** a host could in theory resolve to a private address
   only at connection time (DNS rebinding); production collectors should also run in a network
   without access to internal services (Phase 12).
6. Feed addresses must be https in production; local tests may use http.
7. Still open from earlier phases: no git repository or CI (#27), password-only staff sign-in
   (#30), no Content-Security-Policy yet (Phase 12), local Node 20 (#25).

No critical errors remain open.

### Remaining tasks carried forward

* Flyers and flyer items (Phase 6), including flyers in the feed format.
* Retailer-specific collectors once permissions exist; browsers in the image if needed.
* Collector deployment and network isolation in AWS (Phase 12); jobs dashboard (Phase 9).

---

## Phase 4 completion report

Deliverable from the specification: *"Working grocery deals platform with admin-managed data."*
Verified end to end (E2E, desktop and mobile, real API and database): an admin finds a catalogue
product and enters a deal for a Toronto store with its source; it waits for review and is not
public; a data reviewer approves it, after which it appears on the product page (offers table,
lowest price, start of its verified price history), on the city's deals page (found through the
filters), in search and on the city home page; the reviewer ends it and it leaves every public
page while its history is kept. A second journey checks the large-discount confirmation and that
data reviewers can review deals but not enter them.

### Features implemented

* **Deals (spec 6):** one offer for one catalogue product at one retailer, with its place
  (`scope`: one store, a city, a province/state or nationwide; the cities covered are stored),
  promotion type (sale price, multi-buy "2 for $5", member price with its conditions), price unit
  (item, or per kg / per lb for products sold by weight), sale and optional regular price, title,
  details, conditions, start and end dates as printed (unknown stays unknown), source link and/or
  note, last verification and the full status history.
* **Price validation and discounts:** prices as decimals with the currency's precision (integer
  minor units, decimal.js); the API computes the effective price (per item for multi-buy), the
  discount (only when a regular price is given and the effective price is strictly lower; half-up
  to 2 decimals; shown rounded down) and the savings; an 80%+ discount needs an explicit
  confirmation; the product must be sold in the retailer's country; member prices need their
  conditions; multi-buy is refused for by-weight prices; the same offer cannot be entered twice.
* **Dates and time zones:** calendar dates are converted to instants in the store's (city's,
  region's or country's) time zone: start at local midnight, end at midnight after the last day,
  DST-safe; offers longer than 366 days or already ended are refused.
* **Lifecycle (spec 6):** pending review → active → expired, stale, unverified or rejected; atomic
  transitions (the first decision wins); a reviewer may publish their own entry by confirming the
  check; editing a live deal sends it back to review; only never-published deals can be deleted;
  every change is audited. Jobs expire ended deals every 5 minutes and mark deals not re-verified
  within `DEAL_STALE_AFTER_DAYS` (7) stale every hour.
* **Location-based listings (spec 10):** `/[city]/deals` with filters (category or subcategory,
  retailer, store, brand, offer type, minimum discount, maximum price, ends within 1/3/7 days,
  current or upcoming offers, search words), five sort orders, removable filter chips, 24 per page
  with pagination that keeps the filters, honest empty states, `noindex` for filtered views, and a
  filter form that works without JavaScript.
* **Product offers and price history (spec 12.1–12.2):** the product page lists current offers
  cheapest first (per-lb prices compared per kg) with the lowest verified price highlighted, the
  spread, unit prices, dates and last verification; member prices are listed apart. The price
  history chart uses verified observations only (recorded at publication and each verification),
  leaves gaps of more than 8 days open, has a legend with marker shapes, a hover/touch crosshair,
  arrow-key readout and a table view, and says "not enough history" below two checks on two days.
  Product pages with per-item offers carry schema.org Product/AggregateOffer data.
* **Unit prices (spec 13):** per 100 g, per 100 mL or per item, derived from the product's net size
  and the effective price (3 decimals); full comparison pages follow in Phase 7.
* **Search (spec 14):** a search page with products (cheapest current offer and offer count),
  retailers and stores; prefix, case- and accent-insensitive matching and barcode lookup; ranking
  by exact words, current offers and name prefix; autocomplete (products and categories) in the
  header and the city hero with keyboard support; recent searches kept in the browser only;
  pagination; location-aware results. Atlas Search remains the production plan.
* **Home sections (spec 9.3, 9.7, 9.8):** featured deals (biggest savings, member prices
  excluded), ending soon and recently added, each deal shown once; "Explore deals" and search in
  the hero; "Deals" in the header. Store pages list their live deals. Trending (9.6) waits for
  user activity (Phase 7).
* **Admin deal management (spec 21.7):** `/admin/deals` with status tabs and counts (review queue
  first) and filters; adding a deal starts from the catalogue product; the deal form (where,
  price, dates, description, source; large-discount confirmation; "publish now" for reviewers);
  the deal page with summary, source link, review decisions in confirmation dialogs (approve,
  verify price, mark unverified, end now, reject with a reason, delete if never published), edit
  form, status history and audit trail. The dashboard counts deals waiting for review; product
  admin pages link to their deals. Permissions: `deals:read` (all staff), `deals:review` (data
  reviewers, admins), `deals:write` (admins).
* **Consistency:** deal cards carry product facts kept in sync by the catalogue services (edits,
  category moves, merges); hiding a product, category, retailer or store hides its deals at once;
  every admin change that can affect deals refreshes the public deal caches.

### Files created

| Area | Files |
|---|---|
| Backend modules | `modules/deals/` (deal-rules, deal.model, deal.repository, deal-catalogue, deal.dto, deal.validation, deal.service, deal.controller, deal.routes); `modules/search/` (search.service, search.routes); `utils/zoned-time.ts` |
| Backend jobs | `jobs/processors/deal-lifecycle.processor.ts` |
| Backend tests | `tests/helpers/deals.ts`; `tests/unit/deal-rules.test.ts`; `tests/integration/` (admin-deals, public-deals) |
| Web routes | `app/[country]/[region]/[city]/deals/page.tsx`, `search/page.tsx`; `app/admin/deals/` (page, new/page, [dealId]/page) |
| Web components | `components/deals/` (price-tag, deal-card, offers-table, price-history-chart, deal-filters, clean-query-form); `components/search/` (search-box, product-result); `components/home/city-deals.tsx`; `components/admin/` (deal-form, deal-review-actions) |
| Web logic | `features/admin/` (deal-actions, deal-display); `features/deals/deal-query.ts`; `features/search/recent-searches.ts`; `services/server/deal-service.ts`; `services/client/search-client.ts`; `types/deals.ts` |
| Web tests | `tests/unit/deal-helpers.test.ts`; `tests/components/` (deals, deals-admin); `tests/fixtures/deals.ts`; `e2e/admin-deals.spec.ts` |

### Files modified

Backend: `config/env.ts` (`DEAL_STALE_AFTER_DAYS`), `.env.example`, `database/models.ts`,
`routes/index.ts` (`/deals`, `/search`), `modules/admin/admin.routes.ts` (deal counts, `/admin/deals`),
`modules/auth/permissions.ts`, `modules/audit/audit-log.model.ts` (deal entity and actions),
`modules/products/` (product.routes: offers and price history; product.service: deal sync, delete
guard, merges), `modules/categories/category.service.ts`, repositories of cities, retailers and
stores, `jobs/queues.ts`, `jobs/worker.ts`.
Web: `app/[country]/[region]/[city]/` (layout: Deals link and header search; page: deal sections;
products/[productSlug]: offers, history, structured data; stores/[storeSlug]: store deals),
`app/admin/page.tsx` (deals card, "Add deal"), `app/admin/products/[productId]/page.tsx` (deals
card), `app/sitemap.ts` (deals page), `app/globals.css` (chart series tokens),
`components/home/` (city-hero: search and "Explore deals"; feature-roadmap), `components/layout/site-header.tsx`
(search slot; sticky from tablet width up), `components/admin/` (admin-nav, activity-list,
status-badges, confirm-action), `features/admin/` (form-state; deal cache refresh in category,
product, match-review, retailer and store actions), `services/server/admin-service.ts`,
`lib/format.ts` (money, unit price, discount, dates), `lib/json-ld.ts` (Product with offers),
`types/admin.ts`, `types/auth.ts`, and the empty-state wording checked by three earlier E2E specs.
Docs: `README.md` and every file in `docs/`.

### Database models

`Deal` (`deals`) and `PriceObservation` (`priceObservations`); audit log entity `deal`. Fields,
indexes and rules in DATABASE.md.

### API endpoints implemented

Public: `GET /deals` (filters, sort, pagination), `GET /deals/facets`,
`GET /deals/collections/:name` (featured, recent, top-discounts, expiring-soon),
`GET /products/:productSlug/offers`, `GET /products/:productSlug/price-history`, `GET /search`,
`GET /search/suggest`.
Admin: `GET|POST /admin/deals`, `GET|PATCH|DELETE /admin/deals/:id`,
`POST /admin/deals/:id/actions` (approve, reject, verify, mark_unverified, expire).
`GET /admin/overview` now also counts deals by status.

### Frontend pages

New: `/[country]/[region]/[city]/deals` · `/[country]/[region]/[city]/search` · `/admin/deals` ·
`/admin/deals/new` · `/admin/deals/[dealId]`. Changed: the city home (deal sections, hero search,
"Explore deals"), product pages (offers, price history), store pages (their deals), the header
("Deals" link and search box), the admin dashboard, product admin pages and navigation.

### Background jobs

Queue `deal-lifecycle` → `expire-deals` every 5 minutes and `mark-stale-deals` hourly (idempotent
job schedulers; their own worker connection). Public pages never rely on them for correctness:
ended offers are filtered out when read.

### Tests executed and results (2026-11-26)

| Suite | Result |
|---|---|
| Backend unit + integration (Jest, supertest, in-memory MongoDB 8.2) | **401 / 401 passed** (24 suites; Phase 3: 360) · coverage 90.8 % statements, 79.8 % branches |
| Frontend unit + component (Jest, React Testing Library) | **118 / 118 passed** (14 suites; Phase 3: 93) |
| End-to-end (Playwright: real API + seeded DB + production web build; desktop and mobile Chrome) | **34 / 34 passed** (17 per device; Phase 3: 15 per device) |
| Collectors (pytest) | **64 / 64 passed** (unchanged this phase) |
| Lint / typecheck | ESLint + `tsc` clean (backend, frontend); ruff lint + format clean (collectors) |
| Builds | `tsc` build ✓; `next build` ✓ (inside the E2E run and the image); Docker images ✓ (backend 257 MB, frontend 235 MB, collectors 307 MB) |
| Running stack | Local: API, worker and web restarted on the Phase 4 code, deal indexes created (`npm run db:indexes`), new pages render with honest empty states (no deals in the development database), the worker runs `expire-deals` and `mark-stale-deals` on schedule (completed, none failed). Containers: a throwaway `docker compose --profile app` project (own MongoDB, Redis and ports, deleted afterwards) ✓: deal indexes created by the setup job; worker serving `deal-lifecycle` (both schedulers registered, runs completed, none failed); a clearly labelled check deal entered and published through the API, its 27.32 % discount computed, listed by the public offers, deals (retailer filter) and search endpoints, and rendered by the containerised product, deals, search and city home pages; ending it removed it from the public offers while its verified observation was kept |
| Visual check | The new components rendered with the unit-test fixtures on a temporary page (deleted afterwards), at desktop and phone widths, light and dark: deal cards, offers table, filters, price history chart (hover readout), and the header |

Bugs found by the new tests and checks, and fixed:
* Review decisions showed their success message under their own button, which disappears once
  the decision is made (approve, reject, end now, mark unverified): the message never appeared. The
  deal page now shows the outcome (`?decision=`), found by the E2E journey.
* Search fetched the cheapest offer with two queries per candidate product (up to 200 per
  search) and compared per-lb and per-kg prices as if they were the same unit. It now uses one
  aggregation that compares by-weight offers per kg (new integration test).
* Price-history points carried the regular price in the deal's own unit (per lb) next to per-kg
  prices; they are now converted like the sale price.
* The price chart's unit label overlapped the top price tick (seen in the visual check).
* On phones, the offers table hid unit price, dates and verification in a sideways scroll, and the
  header wrapped to three sticky rows; both fixed (details under the price; header sticky from
  tablet width up).
* The deal filter form put every empty field in the URL; a small script now submits only the
  filters in use (the plain form still works without JavaScript).
* Three earlier E2E specs checked empty-state wording ("…yet") that is now "…right now" (offers can
  end); the city-home check no longer assumes there are no deals in the test database.

### Known issues and limitations

1. **No real prices yet, by design:** no retailer has authorised a data source (OPEN_QUESTIONS #1),
   so every offer is entered by staff from a source they may use. Nothing is seeded; public pages
   show honest empty states until deals are entered and approved.
2. **Working assumptions built in, to confirm:** member prices kept out of the lowest price (#7),
   multi-buy compared per item (#8), deal scopes (#9), reviewers may publish their own entries
   (#40), 7-day re-verification (#41), offers without an end date stay live while re-verified
   (#42), 80% large-discount confirmation (#43).
3. **Search is the local engine:** prefix matching and barcode lookup with simple ranking over at
   most 100 candidates; no typo tolerance or synonyms until Atlas Search (#19/#20).
4. **Caching:** an offer that ends on its own leaves cached public pages within a minute (cache
   lifetime); staff actions refresh them at once. Caches are per server instance (Phase 12).
5. **Price history** is recorded from Phase 4 on; charts appear only once a product has verified
   prices on two different days. Observations are kept indefinitely (#46).
6. **Not modelled yet:** "buy one get one", mix-and-match and points offers; trending deals (needs
   user activity, Phase 7); comparison pages and per-oz/lb unit prices for the US (Phase 7/11).
7. The lifecycle jobs need the worker (Redis). Without it, ended offers still disappear from the
   website (filtered when read), but their status stays `active` in the admin until the worker runs.
8. Deals denormalise a cities snapshot: a city added to a province later is not covered by older
   region-wide or national deals until they are edited.
9. Still open from earlier phases: no git repository or CI (#27), password-only staff sign-in
   (#30), no Content-Security-Policy yet (Phase 12), local Node 20 (#25).

### Remaining tasks carried forward

* Collected offers from approved sources through the same validation (Phase 5).
* Flyer items mapped to deals (Phase 6).
* Comparison pages, favourites, price tracking, trending deals (Phase 7); deal reminders and
  price-drop notifications (Phase 8).
* Atlas Search and production caching (Phase 12).

---

## Phase 3 completion report

Deliverable from the specification: *"Working grocery catalog."* Verified end to end (E2E,
desktop and mobile, real API and database): an admin adds a subcategory and a product (size
parsed, barcode check digit verified, permitted photo), which appears on the public category and
product pages; a probable duplicate is stopped when it is created, an edit that turns a product
into a look-alike raises a review, and a data reviewer merges the pair, after which the
duplicate's URL redirects to the product kept.

### Features implemented

* **Categories (spec 5.2, 21.6):** two-level tree (category → subcategory), global or limited to
  one country, icon (curated set) and optional licensed image, description, enable/disable (a
  disabled category hides its subcategories and products), reorder among siblings, move in the
  tree (products follow), delete only when empty. The 14 top-level categories suggested by the
  specification are seeded as reference data.
* **Products (spec 5.1, 21.6):** name, brand (with suggestions of spellings in use), description,
  category + subcategory, how it is sold (package / by weight / by the piece), package size parsed
  from text ("2 L", "6 x 355 mL", "16 fl oz", "dozen") and converted to grams, millilitres or a
  count (weight/volume, base for unit prices), several barcodes, normalised attributes ("fat:
  2%"), countries where it is sold, licensed photo, enable/disable, archive/restore, delete
  (unless products were merged into it), readable URL names, "why is this product hidden"
  explanations and a link to its public page.
* **Barcodes:** UPC-A, EAN-13, EAN-8, UPC-E (expanded) and GTIN-14 with GS1 check-digit
  validation, canonical 14-digit GTIN so all spellings compare equal, unique across the catalogue,
  in-store/coupon/variable-weight codes refused with a plain explanation, lookup by barcode.
* **Normalisation library:** text folding, sizes and units (US definitions for oz, lb, fl oz, pt,
  qt, gal), brand keys and a versioned product identity (name words without brand, size and
  filler words; synonyms; variant markers such as organic, lactose-free, diet, zero sugar,
  percentages). Shared with the Python collectors through `contracts/normalization/vectors.json`:
  both implementations pass the same vectors.
* **Matching (spec 5.3):** barcode matches are exact; different brands, sizes, selling methods,
  variants, percentages or attribute values are never exact (at most "similar alternatives"); same
  brand + size + normalised name is exact; other look-alikes scoring ≥ 0.6 go to a person. Every
  verdict lists what agrees, what differs and what rules a match out. The specification's own
  examples ("Milk 2L", "Dairy Milk 2 Litres", "Whole Milk 2L") are uncertain and go to review.
* **Admin review and merging (spec 21.6):** duplicate warning when creating a product (the admin
  ticks each similar product as "different" to proceed; recorded as a decision); review queue with
  side-by-side comparison and live re-comparison; decisions "same product, keep A/B" (merge) or
  "different products" (never raised again); `data_reviewer` can decide (its first write
  permission); merges move barcodes, countries and a missing image/description to the product
  kept, retire the duplicate and redirect its URL (308); "merge into another product" tool on the
  product page; **match checker** showing how a retailer-style listing would be read and matched.
* **Background job:** `catalogue` queue with a nightly duplicate scan (03:30 Toronto time) and an
  on-demand "Check for duplicates now"; refreshes identities built by older rules; status (last
  run, failure, next run) shown on the Matching page.
* **Public pages:** `/ca/ontario/toronto/categories` and category pages (product grid, subcategory
  chips, pagination, breadcrumb structured data), product pages (brand, size with net
  weight/volume, barcodes, attributes, category path, permitted photo or icon tile, honest "no
  verified prices yet" and "no price history yet"), "Shop by category" on the city home, a
  "Categories" link in the header, sitemap entries, real 404s and merged-product redirects from
  `proxy.ts`, `noindex` while a listing is empty.
* **Licensed images:** product and category photos need a recorded permission basis, optional
  source and confirmation; re-encoded to WebP (page image and thumbnail), metadata removed, 5 MB
  limit.
* **Dashboard:** counts for categories, products and pending reviews; audit history for every
  category, product and review change.

### Files created

| Area | Files |
|---|---|
| Backend modules | `modules/catalogue/normalization/` (text, gtin, size, identity); `modules/catalogue/matching/` (compare, match.service); `modules/categories/` and `modules/products/` (model, repository, dto, validation, service, controller, routes); `modules/match-reviews/` (model, repository, service, validation, controller, routes); `modules/media/catalogue-image.ts`, `catalogue-image.validation.ts` |
| Backend other | `jobs/catalogue-jobs.ts`, `jobs/processors/duplicate-scan.processor.ts`; `database/seeds/seed-categories.ts`, `seeds/reference-data/categories.ts` |
| Backend tests | `tests/helpers/catalogue.ts`; `tests/unit/` (catalogue-normalization, catalogue-jobs); `tests/integration/` (admin-categories, admin-products, match-reviews, public-catalogue) |
| Shared | `contracts/normalization/vectors.json` |
| Collectors | `normalizers/` (\_\_init\_\_, text, gtin, size); `tests/test_normalizers.py` |
| Web routes | `app/admin/categories/` (page, new/page, [categoryId]/page); `app/admin/products/` (page, new/page, [productId]/page); `app/admin/matching/` (page, [reviewId]/page, check/page); `app/[country]/[region]/[city]/categories/page.tsx`, `categories/[categorySlug]/page.tsx`, `products/[productSlug]/page.tsx` |
| Web components | `components/catalogue/` (category-icon, category-card, product-card, product-image); `components/admin/` (category-form, product-form, catalogue-image-form, match-candidates, product-comparison, duplicate-scan-button, use-field-ids); `components/home/city-categories.tsx` |
| Web logic | `features/admin/` (category-actions, product-actions, match-review-actions, catalogue-form, catalogue-image-upload); `features/catalogue/catalogue-lookup.ts`; `services/server/catalogue-service.ts`; `lib/json-ld.ts`; `types/catalogue.ts` |
| Web tests | `tests/unit/catalogue-form.test.ts`; `tests/components/catalogue.test.tsx`; `tests/fixtures/catalogue.ts`; `e2e/admin-catalogue.spec.ts` |

### Files modified

Backend: `routes/index.ts`, `modules/admin/admin.routes.ts` (overview counts, catalogue routes),
`modules/auth/permissions.ts`, `modules/audit/audit-log.model.ts`, `modules/media/storage.ts` and
`image.ts`, `middleware/upload.ts` (per-route size limit), `middleware/error-handler.ts`,
`utils/app-error.ts` and `utils/api-response.ts` (error `context`), `validators/fields.ts`,
`database/models.ts`, `database/seeds/seed.ts`, `jobs/queues.ts`, `jobs/worker.ts`, `server.ts`.
Web: `proxy.ts`, `next.config.ts` (Server Action body limit 6 MB), `lib/api/http.ts`,
`features/admin/form-state.ts`, `services/server/admin-service.ts`, `types/admin.ts`, `types/auth.ts`,
`app/admin/page.tsx`, `app/[country]/[region]/[city]/layout.tsx` and `page.tsx`, `app/sitemap.ts`,
`components/admin/` (admin-nav, activity-list, status-badges, and per-instance ids in
retailer-form, retailer-logo-form, store-form, opening-hours-fields), `tests/unit/proxy.test.ts`,
`tests/components/admin-forms.test.tsx`.
Collectors: `pyproject.toml`, `Dockerfile`, `README.md`. Root and docs: `README.md`, every file in
`docs/`.

### Database models

`Category` (`categories`), `Product` (`products`), `MatchReview` (`productMatchReviews`); licensed
image sub-document shared by both. Fields and indexes in DATABASE.md.

### API endpoints implemented

Public: `GET /categories`, `GET /categories/:categorySlug`, `GET /products` (category filter,
search by words or barcode, pagination), `GET /products/:productSlug`,
`GET /media/product-images|category-images/:file`.
Admin: `GET|POST /admin/categories`, `GET|PATCH|DELETE /admin/categories/:id`,
`POST /admin/categories/:id/move`, `POST|DELETE /admin/categories/:id/image`;
`GET|POST /admin/products`, `GET|PATCH|DELETE /admin/products/:id`,
`POST /admin/products/:id/archive|restore|merge`, `POST|DELETE /admin/products/:id/image`,
`GET /admin/products/brands`, `POST /admin/products/match-preview`;
`GET /admin/match-reviews`, `GET /admin/match-reviews/:id`, `POST /admin/match-reviews/:id/resolve`,
`GET /admin/match-reviews/for-product/:productId`, `GET|POST /admin/match-reviews/scan`.
`GET /admin/overview` now also counts categories, products and pending reviews.

### Frontend pages

`/admin/categories` · `/admin/categories/new` · `/admin/categories/[categoryId]` ·
`/admin/products` · `/admin/products/new` · `/admin/products/[productId]` · `/admin/matching` ·
`/admin/matching/[reviewId]` · `/admin/matching/check` · `/[country]/[region]/[city]/categories` ·
`/[country]/[region]/[city]/categories/[categorySlug]` ·
`/[country]/[region]/[city]/products/[productSlug]`; the city home gained "Shop by category" and
the header a "Categories" link.

### Background jobs

Queue `catalogue` → `duplicate-scan`: nightly at 03:30 America/Toronto (idempotent job scheduler)
and on demand (deduplicated, one at a time). Verified with Redis and the worker both locally and in
the container stack. The Phase 1 heartbeat keeps running.

### Tests executed and results (2026-11-26)

| Suite | Result |
|---|---|
| Backend unit + integration (Jest, supertest, in-memory MongoDB 8.2) | **360 / 360 passed** (21 suites; Phase 2: 230) · coverage 90.7 % statements, 80.3 % branches |
| Frontend unit + component (Jest, React Testing Library) | **93 / 93 passed** (11 suites; Phase 2: 75) |
| End-to-end (Playwright: real API + seeded DB + production web build; desktop and mobile Chrome) | **30 / 30 passed** (15 per device; Phase 2: 12 per device) |
| Collectors (pytest) | **64 / 64 passed** (Phase 2: 10), incl. every shared normalisation vector |
| Lint / typecheck | ESLint + `tsc` clean (backend, frontend); ruff lint + format clean (collectors) |
| Builds | `tsc` build ✓; `next build` ✓; Docker images ✓ (backend 257 MB, frontend 234 MB, collectors 307 MB; normalisers run inside the collectors image) |
| Running stack | Local: API, worker, web, Redis ✓ (categories seeded, public catalogue pages, real 404s, sign-in redirect, a duplicate scan queued through the API and run by the worker). Containers: `docker compose --profile app up` ✓: categories seeded by the setup job, product created with the in-container staff account, photo re-encoded by sharp on Alpine and served through the web origin, product page 200 with honest price state, unknown product 404, scan run by the worker container, image files deleted with the product |

Bugs found by the new tests and fixed:
* Admin forms used fixed element ids. Next.js keeps visited pages mounted but hidden, so two copies
  of a form made labels point at the hidden form's fields. This also affected the Phase 2
  retailer and store forms; all now use per-instance ids.
* Brand detection missed brands containing digits ("E2E", "7UP"), and brand words were removed
  from anywhere in a name ("Milk Farm Chocolate Milk" lost "milk"). Normalisation rules are now
  version 2; stored identities refresh on the next scan.
* A brand added seconds earlier was not recognised by the match checker (60 s cache). The cache
  is now cleared whenever products change.
* `trusted([...])` around `$or` lists does not survive Mongoose's query cloning. Operators are now
  marked individually (rule documented).
* "™" turned into "TM" when folding text (Unicode decomposition).
* A Phase 2 component test failed intermittently (it read a status message one render too early).

### Known issues and limitations

1. **No prices yet, by design:** product pages show honest empty price and history states until
   deals arrive (Phase 4). Product structured data with offers comes with them; pages carry
   breadcrumb data now.
2. **Search is a foundation only:** prefix matching on words plus barcode lookup, without
   relevance ranking or typo tolerance. The search page, autocomplete and Atlas Search come in
   Phase 4.
3. **Matching is heuristic:** look-alike flavours of the same brand and size ("Milk" vs
   "Chocolate Milk") can be flagged for review; reviewers decide once and the pair is never raised
   again. Brand aliases ("PC" = "President's Choice") are not modelled yet (OPEN_QUESTIONS #35).
4. **Merges are final** (no "unmerge"); the retired record and the audit log keep everything
   (#39). Merges are not transactional locally: the duplicate is restored if updating the product
   kept fails (tested); Atlas transactions are planned for Phase 12.
5. **Per-instance caches:** the brand list used by the match checker is cleared on writes in the
   same API instance; other instances refresh within 60 s. Public catalogue pages follow the
   Phase 2 cache behaviour (instant from the dashboard, about a minute for direct API changes).
6. The sitemap lists up to 5,000 products per city; it needs splitting into several sitemaps
   before the catalogue grows beyond that (Phase 12).
7. Category and product images use the same storage as logos: S3 is still unit-tested only.
8. Still open from earlier phases: no git repository or CI (#27), password-only staff sign-in
   (#30), no Content-Security-Policy yet (Phase 12), local Node 20 (#25).

No critical errors remain open.

### Remaining tasks carried forward

* Deals, offers, unit prices and price history on product pages; search page and autocomplete
  (Phase 4).
* Retailer listing reviews in the matching queue and brand aliases (Phase 5).
* Licensed product data source decision (#38); French category names (Phase 10).

---

## Phase 2 completion report

Deliverable from the specification: *"Admin can manage Toronto grocery retailers and stores."*
Verified end to end (E2E, desktop and mobile): a staff member signs in, adds a Toronto retailer
with a permitted logo and one of its stores, the store appears on the public site with verified
hours and structured data, and archiving it turns its page into a 404.

### Features implemented

* **Staff sign-in and sessions:** argon2id passwords (12+ characters, common/email-based rejected),
  15-minute JWT access tokens + rotating refresh tokens with replay detection (session revoked),
  sessions re-checked on every request (sign-out, suspension and role changes apply immediately),
  sign-out, sign-out everywhere, change password (signs out other sessions).
* **Abuse protection:** sign-in limits per visitor IP and per email address (unknown emails
  included), account lock after 10 consecutive failures, same answer and timing for unknown emails
  and wrong passwords.
* **Web sessions (backend-for-frontend):** tokens live only in httpOnly cookies (`__Host-` + Secure
  on https); `proxy.ts` renews expiring sessions before admin pages render and redirects signed-out
  visitors to `/login?next=…` (validated, same-site only); the API is Bearer-only.
* **Role-based access:** `data_reviewer` (read-only), `admin`, `super_admin` mapped to permissions;
  enforced by the API, mirrored in the UI.
* **Staff account commands:** `npm run admin:create` and `admin:set-password` (password prompted
  or from `ADMIN_PASSWORD`, never an argument; audited as system actions).
* **Audit log:** every admin change records actor, action, entity, the changed fields before/after,
  request id and IP; append-only; shown as a readable history on the dashboard and record pages.
* **Retailers (spec 4.1, 4.5, 21.4):** create, edit, country assignment (currency derived; locked
  once stores exist), website and official flyer links, description, integration status + notes
  (admins cannot claim "approved"/"integrated"), enable/disable, archive/restore, delete (only
  without stores), logo upload with a recorded permission basis (re-encoded WebP, metadata
  stripped), list with search/country/status filters and store counts.
* **Stores (spec 4.2, 4.5, 21.5):** create and edit with retailer and city assignment (country and
  province derived from the city; city must be in the retailer's country), address with postal
  code normalised per country and checked against the city (Toronto: M…), coordinates sanity check
  (≤ 100 km from the city centre, catches swapped lat/lng), time zone (defaults to the city),
  opening hours with explicit verification (shown publicly only when verified; the date is kept
  while hours are unchanged), phone (E.164), store page link, retailer store number,
  enable/disable, archive/restore, list with filters, "why is this store hidden" explanations.
* **Prepared retailers (spec 4.3/4.4):** 8 Canadian and 8 US retailer configurations seeded
  disabled, `not_started`, name + homepage only, never modified by later seeds.
* **Public pages:** `/ca/ontario/toronto/stores` (grouped by retailer, logo or neutral monogram,
  official flyer/website links), store pages with address, map link, phone, verified hours,
  honest "no verified deals yet" state and schema.org `GroceryStore` JSON-LD; "Grocery stores in
  Toronto" section on the city home (spec 9.4); "Stores" link in the city header; sitemap entries;
  real 404 for unknown or hidden stores; `noindex` while a city has no stores.
* **Admin dashboard:** protected layout, dashboard with live counts and recent activity, retailer
  and store screens, account page; confirmation dialogs for every destructive action; forms keep
  input after validation errors; mobile layout.
* **Media storage:** pluggable local disk (served by the API with immutable caching) or
  S3-compatible bucket.

### Files created

| Area | Files |
|---|---|
| Backend modules | `modules/auth/` (auth.service, auth.controller, auth.routes, auth.validation, auth.types, permissions, password.service, token.service, session.model, session.repository); `modules/users/` (model, repository, dto, service, controller, routes, validation); `modules/audit/` (audit-log.model, audit.service, actor); `modules/retailers/` and `modules/stores/` (model, repository, dto, validation, service, controller, routes; stores/opening-hours); `modules/media/` (storage, image, media.routes); `modules/locations/admin-location.service.ts`; `modules/admin/admin.routes.ts` |
| Backend other | `middleware/authenticate.ts`, `middleware/upload.ts`; `utils/` (client-ip, diff, geo, phone, regex); `validators/fields.ts`; `database/schemas/geo-point.ts`; `database/seeds/seed-retailers.ts`, `seeds/reference-data/retailers.ts`; `cli/` (admin-create, admin-set-password, cli-utils) |
| Backend tests | `tests/helpers/` (auth, retail); `tests/unit/` (auth, stores-and-media); `tests/integration/` (auth, admin-retailers, admin-stores, public-stores, admin-overview-seed-users) |
| Web routes | `app/(public)/login/page.tsx`; `app/admin/` (layout, page, error, not-found, account/page, retailers/page, retailers/new/page, retailers/[retailerId]/page, stores/page, stores/new/page, stores/[storeId]/page); `app/[country]/[region]/[city]/stores/page.tsx`, `stores/[storeSlug]/page.tsx` |
| Web components | `components/admin/` (admin-shell, admin-nav, activity-list, checkbox-field, confirm-action, field, form-message, opening-hours-fields, page-header, pagination-links, retailer-form, retailer-logo-form, status-badges, store-form, use-form-action); `components/auth/` (login-form, change-password-form); `components/stores/` (retailer-mark, store-card, opening-hours); `components/home/city-stores.tsx`; shadcn `components/ui/` (table, textarea, alert-dialog) |
| Web logic | `features/auth/` (actions, proxy-session); `features/admin/` (form-state, retailer-actions, store-actions); `features/stores/store-exists.ts`; `lib/auth/` (session-cookies, redirects, client-ip); `lib/format.ts`, `lib/slug.ts`; `services/server/` (session, admin-service, store-service); `types/` (auth, admin, store) |
| Web tests | `tests/unit/` (auth-helpers, proxy); `tests/components/` (admin-forms, stores-and-activity); `tests/fixtures/admin.ts`; `e2e/admin-retailers-stores.spec.ts`, `e2e/support/accounts.ts`, `e2e/fixtures/test-logo.png` |

### Files modified

Backend: `app.ts`, `routes/index.ts`, `config/env.ts`, `utils/app-error.ts`, `middleware/rate-limit.ts`,
`middleware/error-handler.ts`, `types/express.d.ts`, `modules/cities/city.model.ts` (shared GeoJSON
schema), country/region/city repositories, `database/models.ts`, `database/seeds/seed.ts`,
`package.json` (+ lock), `jest.config.js`, `.env.example`, `Dockerfile`, `.dockerignore`,
`tests/setup/test-env.ts`, `tests/unit/config.test.ts`.
Web: `proxy.ts`, `next.config.ts`, `lib/server-env.ts`, `lib/api/http.ts`,
`services/server/api-client.ts`, `components/layout/site-header.tsx`,
`app/[country]/[region]/[city]/layout.tsx` and `page.tsx`, `app/robots.ts`, `app/sitemap.ts`,
`playwright.config.ts`, `.env.example`, `.dockerignore`.
Root and docs: `README.md`, `docker-compose.yml`, `.env.example`, `.gitignore`, all files in `docs/`.

### Database models

`User`, `Session`, `AuditLog`, `Retailer`, `Store` (fields and indexes in DATABASE.md). The planned
`refreshTokens` collection became `sessions` (one document per sign-in; see DATABASE.md).

### API endpoints implemented

Auth and users: `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`,
`POST /auth/logout-all`, `GET /users/me`, `PUT /users/me/password`.
Public: `GET /retailers`, `GET /retailers/:retailerSlug`, `GET /stores`, `GET /stores/:storeSlug`,
`GET /media/retailer-logos/:file`.
Admin: `GET /admin/overview`, `GET /admin/locations`, `GET /admin/audit-logs`;
`GET|POST /admin/retailers`, `GET|PATCH|DELETE /admin/retailers/:id`,
`POST /admin/retailers/:id/archive|restore`, `POST|DELETE /admin/retailers/:id/logo`;
`GET|POST /admin/stores`, `GET|PATCH /admin/stores/:id`, `POST /admin/stores/:id/archive|restore`.

### Frontend pages

`/login` · `/admin` · `/admin/retailers` · `/admin/retailers/new` · `/admin/retailers/[retailerId]` ·
`/admin/stores` · `/admin/stores/new` · `/admin/stores/[storeId]` · `/admin/account` ·
`/[country]/[region]/[city]/stores` · `/[country]/[region]/[city]/stores/[storeSlug]`; the city home
gained a stores section and the header a "Stores" link.

### Background jobs

None added. Expired sessions are removed by a MongoDB TTL index; logo files replaced or removed by
an admin are deleted immediately. The Phase 1 heartbeat job keeps running.

### Tests executed and results (2026-11-25)

| Suite | Result |
|---|---|
| Backend unit + integration (Jest, supertest, in-memory MongoDB 8.2) | **230 / 230 passed** (15 suites; Phase 1: 124) · coverage 89.4 % statements, 78.0 % branches |
| Frontend unit + component (Jest, React Testing Library) | **75 / 75 passed** (9 suites; Phase 1: 28), incl. `proxy.ts` session renewal and 404 handling |
| End-to-end (Playwright: real API + seeded DB + production web build; desktop and mobile Chrome) | **24 / 24 passed** (12 per device; Phase 1: 7 per device) |
| Collectors (pytest) | **10 / 10 passed** (unchanged) |
| Lint / typecheck | ESLint + `tsc` clean (backend, frontend); ruff clean (collectors) |
| Builds | `tsc` build ✓; `next build` **without the API running** ✓ (all new routes partially prerendered); Docker images ✓ (backend 257 MB, frontend 233 MB) |
| Running stack | Local: API, worker, web, Redis ✓ (staff sign-in, admin pages, `/admin` → sign-in redirect, stores pages, unknown store 404). Containers: `docker compose --profile app up` ✓ — staff account created with the in-container command, sign-in, retailer, logo upload (native image and password libraries on Alpine), store, public store page and logo through the web container |

Bugs found by the new tests and fixed: admin timestamps crashed (`Intl` rejects `timeZoneName`
with `dateStyle`); React 19 cleared long forms after a validation error (now kept); the image build
type-checked the Playwright config (test tooling now excluded from the image).

### Known issues and limitations

1. **Rate-limit counters are in memory** (per API instance), now including sign-in limits. Move to
   a Redis store before running more than one API instance.
2. **Audit entries are written after the change, not in the same transaction** (local MongoDB is a
   standalone server). A failed audit write is logged with the full entry. Use transactions on the
   Atlas replica set (Phase 12).
3. **Public page caches are per web instance.** Dashboard changes refresh public pages immediately
   on the instance that handled them; other instances, and changes made directly through the API,
   follow within about a minute (verified with the container stack). A shared cache handler is
   planned for Phase 12.
4. **S3 storage is unit-tested against a mocked client only**; it has not run against a real bucket
   (needs the AWS account, Phase 12). Local storage suits a single API instance.
5. **Staff sign-in is password-only** (no two-factor yet, OPEN_QUESTIONS #30); staff accounts are
   managed from the command line until the user-management screen (Phase 9); no email password
   reset until Phase 7.
6. The admin form edits one opening period per day (the API stores up to three); holiday hours are
   not modelled (OPEN_QUESTIONS #32). No "stores near me" yet (#33).
7. The prepared retailers' names follow the specification and their homepages were entered from
   general knowledge; they stay disabled until an admin verifies them (#31).
8. Next.js keeps previously visited pages mounted (hidden); E2E tests locate controls by role.
9. `npm audit`: production dependencies 0 vulnerabilities; one moderate advisory in a Jest
   dev-dependency (`glob`), no runtime impact.
10. The AWS SDK warns that from January 2027 it requires Node ≥ 22: another reason to move local
    development to Node 24 (Docker images already use 24).
11. `serverActions.bodySizeLimit` (3 MB, for logo uploads) is configured under Next.js `experimental`.
12. Still open from Phase 1: no git repository/CI (#27), no Content-Security-Policy yet (Phase 12).

No critical errors remain open.

### Remaining tasks carried forward

* Redis-backed rate limiting, shared Next.js cache handler, transactions for audit writes, S3 bucket
  verification (before the first multi-instance deployment / Phase 12).
* Two-factor authentication for staff (#30), user and role management screens (Phase 9).
* Source records and permission reviews behind each retailer's integration status (Phase 5).

---

## Phase 1 completion report

### Features implemented

* Three separated applications: `frontend/` (Next.js), `backend/` (Express API + BullMQ worker
  entrypoint), `scrapers/` (Python skeleton), with root scripts and docker-compose.
* Validated configuration for every app (zod / pydantic-settings); boot fails fast on bad config;
  `.env.example` files everywhere; no secrets in code.
* MongoDB via Mongoose 9 with `sanitizeFilter`, explicit index management (`db:indexes`), automatic
  index builds off in staging/production.
* Redis + BullMQ: Redis connection management, `maintenance` queue with an idempotent job
  scheduler and a worker heartbeat (proves the pipeline end to end; readiness reports it).
* Multi-country location model: countries → regions → cities with currency, locale, time zone,
  postal-code format, ISO codes, coordinates and city postal-code prefixes.
* Reference seed (idempotent, never overwrites admin flags): Canada (enabled), 13
  provinces/territories (Ontario enabled), United States (disabled) with 50 states + DC (disabled),
  Toronto (enabled).
* Public location API with consistent availability rules, location resolution middleware
  (`requireLocation`) for all future location-based endpoints, postal-code validation per country
  and per city (Toronto must start with "M").
* API foundations: response envelope, closed error codes, request ids, structured logs with
  redaction, helmet, CORS allow-list, per-IP rate limiting (SSR exempt via internal key), body
  limits, cache headers, graceful shutdown, liveness/readiness probes.
* Decimal-safe money utilities (minor units, decimal.js, discount rule) ready for Phase 4.
* Web: landing page (hero "Find the Best Grocery Deals Near You", location chooser, city links,
  roadmap and trust sections), change-location page, Toronto city home with honest empty states,
  location badge in the header, global/city 404s, error boundaries, skeletons.
* Location selection flow: Country → Province/State → City (+ optional postal code) with
  on-demand loading, single-option pre-selection, client + server validation, saved in an
  httpOnly cookie via a Server Action; returning visitors are redirected to their city; unknown
  cities return a real HTTP 404 (proxy).
* SEO: per-city titles/descriptions/canonical/Open Graph, server-rendered metadata for crawlers,
  `robots.txt`, dynamic `sitemap.xml`, `noindex` on utility and error pages.
* Docker: multi-stage non-root images for API/worker, web (standalone) and collectors; compose
  with MongoDB, Redis, one-off DB setup, API, worker, web and collectors.

### Files created

| Area | Files |
|---|---|
| Root | `README.md`, `package.json`, `docker-compose.yml`, `.env.example`, `.gitignore`, `.editorconfig`, `.nvmrc` |
| Docs | `docs/ARCHITECTURE.md`, `DATABASE.md`, `API.md`, `FRONTEND.md`, `DATA_COLLECTION.md`, `OPEN_QUESTIONS.md`, `ROADMAP.md` |
| Backend config | `package.json`, `tsconfig.json`, `tsconfig.build.json`, `jest.config.js`, `eslint.config.mjs`, `.env.example`, `Dockerfile`, `.dockerignore` |
| Backend source | `src/app.ts`, `src/server.ts`; `config/` (env, load-env, logger, database, redis); `middleware/` (request-logger, error-handler, internal-request, rate-limit, cache-control, require-location); `validators/` (common, request); `utils/` (app-error, api-response, money, postal-code, slug, timezone, ttl-cache, pagination, with-timeout); `types/express.d.ts`; `routes/index.ts`; `modules/countries|regions|cities/` (model, repository, dto, service, controller, routes, validation); `modules/locations/` (types, location-directory, service, controller, routes, validation); `modules/health/` (service, controller, routes); `jobs/` (queues, worker, processors/heartbeat.processor); `database/` (models, sync-indexes, seeds/seed, seeds/seed-locations, seeds/reference-data/locations) |
| Backend tests | `tests/setup/` (test-env, global-setup, global-teardown); `tests/helpers/` (database, fixtures); `tests/unit/` (money, postal-code, utils, config); `tests/integration/` (health, locations, app, seed-and-models) |
| Frontend source | `proxy.ts`; `app/` ((public)/layout, (public)/page, (public)/location/page, [country]/[region]/[city]/layout, page, not-found, not-found, error, global-error, robots, sitemap); `components/` (layout/site-header, site-footer, site-logo; location/location-picker, location-picker-skeleton, location-badge; common/empty-state, section, section-error-boundary; home/available-cities, city-hero, feature-roadmap, trust-principles); `features/location/` (actions, location-cookie, postal-code, picker-defaults, available-city-paths); `services/server/` (api-client, location-service); `services/client/location-client.ts`; `lib/` (server-env, site, api/http); `types/location.ts`; `.env.example`, `Dockerfile`, `.dockerignore` |
| Frontend tests | `jest.config.mjs`, `jest.setup.ts`, `tests/` (fixtures, mocks, unit ×3, components ×2), `playwright.config.ts`, `e2e/location-selection.spec.ts` |
| shadcn/ui (generated) | `components.json`, `components/ui/` (button, card, select, native-select, input, label, badge, skeleton, separator, sheet, alert, sonner), `lib/utils.ts` |
| Collectors | `pyproject.toml`, `README.md`, `.env.example`, `Dockerfile`, `.dockerignore`, `core/` (\_\_init\_\_, config, healthcheck), `services/` (\_\_init\_\_, logging_service), `models/__init__.py`, `sources/` (+ canada/, usa/), `tests/test_config_and_healthcheck.py` |

### Files modified (from the official scaffolds)

`frontend/next.config.ts` (rewrites, headers, standalone, roots), `app/layout.tsx` (metadata, fonts,
skip link), `app/globals.css` (brand tokens), `package.json` (name, scripts, deps),
`eslint.config.mjs` (ignores), `.gitignore` (keep `.env.example`). Removed the scaffold
`app/page.tsx` and sample SVGs.

### Database models

`Country`, `Region`, `City` with validation and indexes (see DATABASE.md). All other collections are
planned per phase.

### API endpoints implemented

`GET /health/live`, `GET /health/ready`, `GET /api/v1`, `GET /api/v1/countries`,
`GET /api/v1/countries/:countrySlug`, `GET /api/v1/regions`, `GET /api/v1/cities`,
`GET /api/v1/locations/resolve`, `GET /api/v1/locations/tree`.

### Frontend pages

`/` · `/location` · `/[country]/[region]/[city]` (Toronto: `/ca/ontario/toronto`) · 404 pages ·
`/robots.txt` · `/sitemap.xml`.

### Background jobs

Queue `maintenance` → `worker-heartbeat` every 60 s (BullMQ job scheduler, idempotent), retries and
retention defaults for all future queues. Verified in Redis: scheduled jobs complete and the API's
readiness reports `worker: up`.

### Tests executed and results (2026-11-25)

| Suite | Result |
|---|---|
| Backend unit + integration (Jest, supertest, in-memory MongoDB 8.2) | **124 / 124 passed** (8 suites) · coverage 86.7 % statements, 76.3 % branches |
| Frontend unit + component (Jest, React Testing Library) | **28 / 28 passed** (5 suites) |
| End-to-end (Playwright: real API + seeded DB + production web build; desktop and mobile Chrome) | **14 / 14 passed** |
| Collectors (pytest) | **10 / 10 passed** |
| Lint / typecheck | ESLint + `tsc` clean (backend, frontend); ruff lint + format clean (collectors) |
| Builds | `tsc` build ✓, `next build` **without the API running** ✓ (static shells prerendered), 3 Docker images ✓ |
| Running stack | Local: API, worker, web, Redis (Docker) ✓. Containers: `docker compose --profile app up` → MongoDB, Redis, DB setup (indexes + seed), API (healthy: MongoDB/Redis/worker up), worker, web (landing 200, Toronto 200, unknown city 404, crawler HTML with title) ✓, collectors health check inside the network ✓ |

### Known issues and limitations

1. **Rate limiting uses the in-memory store** (per instance). Switch to a Redis-backed store before
   running more than one API instance.
2. **Caches are per process:** location directory 60 s (API), location data `cacheLife('hours')`
   (web), proxy city list 60 s. On-demand invalidation arrives with the admin location editor (Phase 9).
3. The saved location lives in a cookie only; syncing it to the user profile comes with accounts (Phase 7).
4. The header shows no main navigation yet. Links appear as each feature ships (search in Phase 4).
5. URL variants the proxy does not match (e.g. uppercase `/CA/...`) fall back to the page's own
   not-found UI, which sends `200` + `noindex` rather than `404`.
6. Postal-code rules exist in the API (authoritative) and in the browser (instant feedback).
7. Toolchain notes: local Node 20 is end-of-life (images use Node 24); the frontend keeps the
   scaffold's ESLint 9 and TypeScript 5.9 (backend uses ESLint 10 / TypeScript 6.0); TypeScript 7
   is not yet usable with ts-jest/typescript-eslint/Next type-checking.
8. MongoDB driver 7.9 loads `os` via dynamic `import()`, which fails silently under Jest; we pass
   `runtimeAdapters: { os }` (harmless in production, documented in `config/database.ts`).
9. No Content-Security-Policy yet (nonce-based CSP planned for Phase 12).
10. The project is not a git repository and has no CI pipeline yet (OPEN_QUESTIONS #27).
11. Next.js collects anonymous telemetry during local builds unless disabled
    (`npx next telemetry disable`); Docker builds disable it.

No critical errors remain open.

### Remaining tasks carried forward

* Persist location on the user profile (Phase 7).
* Main navigation, search bar in the header and hero (Phase 4).
* Redis-backed rate limiting and CI pipeline (before the first multi-instance/staging deploy).

---

## Requirements traceability (specification section → phase)

| Spec § | Topic | Phase(s) |
|---|---|---|
| 2 | Mandatory stack | 1 ✅ (all apps scaffolded on the required stack) |
| 3 | Multi-country architecture, location selection | 1 ✅ (model, seed, selection); 10–11 (activation) |
| 4 | Retailers & stores | 2 ✅ |
| 5 | Product catalogue & matching | 3 ✅ |
| 6 | Deals | 4 ✅ |
| 7–8 | Sources, permissions, Python collectors | 1 (skeleton ✅), 5 ✅ (permission records, pipeline, feed format; no retailer approved yet) |
| 9 | Homepage sections | 1 (hero, location ✅), 2 (stores ✅), 3 (categories ✅), 4 ✅ (featured, ending soon, recently added, search), 6 ✅ (this week's flyers), 7 ✅ (shopping tools), 9 (trending, #44) |
| 10 | Deal listing page | 4 ✅ |
| 11 | Weekly flyers | 6 ✅ (listings, flyer pages, permitted viewer, flyer items as deals, flyers in the feed) |
| 12–14 | Product details, comparison, search | 3 ✅ (product pages, search foundation), 4 ✅ (offers, price history, unit prices, search page, autocomplete), 7 ✅ (comparison) |
| 15–17 | Favourites, price tracking, shopping lists, cheapest basket | 7 ✅ (alerts in the app; delivery in 8) |
| 18–19 | Reminders, notifications | 8 |
| 20 | Authentication & profile | 2 (core ✅), 7 ✅ (registration, reset, Google, profile, deletion) |
| 21 | Admin dashboard | 2 ✅ (shell, retailers, stores, activity), 3 ✅ (categories, products, matching), 4 ✅ (deal management, review queue), 5 ✅ (sources, runs, collected listings, brand spellings), 6 ✅ (flyers, pages, offers from a flyer), 8 (incremental), 9 (analytics, users, audit viewer) |
| 22 | MongoDB design | 1 ✅ (locations), 2 ✅ (identity, retailers, stores, audit), 3 ✅ (catalogue, match reviews), 4 ✅ (deals, price observations), 5 ✅ (sources, runs, rejections, listings, links, aliases), 6 ✅ (flyers), 7 ✅ (accounts, favourites, tracking, alerts, lists, reset links) → each phase |
| 23–24 | Backend / frontend architecture | 1 ✅ |
| 25 | SEO | 1 ✅ (foundations) → every phase, 12 (validation) |
| 26 | UI/UX design system | 1 ✅ (tokens, components) → every phase |
| 27 | Background jobs | 1 ✅ (infrastructure), 3 ✅ (duplicate scan), 4 ✅ (deal expiry and staleness), 5 ✅ (collection schedules, sweep), 7 ✅ (price tracking) → 8 |
| 28 | Security | 1 ✅ (foundations), 2 ✅ (auth, RBAC, audit, uploads), 12 |
| 29 | Performance | every phase, 12 |
| 30 | Testing | every phase |
| 31 | Docker / AWS | 1 ✅ (Docker), 12 (AWS) |
