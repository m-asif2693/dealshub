# DealsHub — Architecture

> Status: **Phases 1–2 implemented** (foundation, Toronto location, staff sign-in, admin dashboard,
> retailers and stores). Everything marked *planned* is design, not code. The phase plan and progress live in [ROADMAP.md](ROADMAP.md); open questions and
> the assumptions made while they are unanswered live in [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md).

Related documents:
[DATABASE.md](DATABASE.md) (schema plan) ·
[API.md](API.md) (endpoint plan) ·
[FRONTEND.md](FRONTEND.md) (routes and rendering) ·
[DATA_COLLECTION.md](DATA_COLLECTION.md) (scrapers, sources, permissions)

---

## 1. Priorities that shape every decision

1. **Data accuracy.** Prices, discounts and dates are never invented. Unknown stays unknown
   (`null`), every offer carries its source and `lastVerifiedAt`, and stale/unverified data is never
   presented as a confirmed current deal.
2. **Authorized collection only.** A source is integrated only after a recorded permission review.
3. **Multi-country from day one.** Country → region → city → postal code → store is part of every
   location-scoped query. CAD and USD are never compared or summed.
4. **Location-based discovery, comparison and the cheapest basket** are the core product.
5. SEO, performance, security and maintainability support the above.

## 2. System overview

```text
                         ┌──────────────────────────── AWS (target) ───────────────────────────┐
 Browser ── HTTPS ──►  CloudFront ──► ALB ──┬─ /*        ──► web: Next.js 16 (SSR/PPR)          │
                                            │                  │ server-side fetch + internal key │
                                            └─ /api/*    ──► api: Express 5 REST ◄──────────────┘
                                                               │        │
                                       MongoDB (Atlas) ◄───────┘        └──► Redis (ElastiCache)
                                              ▲                                ▲      ▲
                                              │                                │      │ BullMQ queues
                                 worker: BullMQ processors ◄───────────────────┘      │
                                 (expiry, staleness, price tracking,                   │
                                  notifications, email, push, cleanup)                 │
                                                                                       │
                                 collectors: Python (Playwright, BeautifulSoup, ───────┘
                                 Pydantic) → POST validated batches to the API
                                 External: Firebase Cloud Messaging, email provider, Google OAuth
```

### Applications (modular monolith, three deployables + one worker role)

| App | Directory | Responsibility |
|---|---|---|
| **web** | `frontend/` | Next.js App Router UI, server rendering for SEO, Server Actions for form posts, cookie handling. Owns no business rules. |
| **api** | `backend/` (`dist/server.js`) | All business logic and data access: REST API, validation, authorization, pricing rules, matching, baskets. |
| **worker** | `backend/` (`dist/jobs/worker.js`) | Same codebase and image as the API, different entrypoint: BullMQ processors and schedules. |
| **collectors** | `scrapers/` | Python workers that fetch *permitted* sources, normalise and validate records, and submit them to the API. They never write to MongoDB directly. |

There are no microservices: the API is one deployable with strongly separated modules
(`backend/src/modules/*`). A module may be extracted later only if scaling data shows it is needed.

## 3. Repository layout

```text
DealsHub/
├─ backend/                      Express API + background worker (TypeScript, CommonJS output)
│  ├─ src/
│  │  ├─ app.ts                  Express app factory (no I/O; used by tests)
│  │  ├─ server.ts               API entrypoint (connect, listen, graceful shutdown)
│  │  ├─ config/                 env validation, logger, MongoDB, Redis
│  │  ├─ middleware/             logging, errors, rate limit, cache headers, requireLocation, ...
│  │  ├─ validators/             shared zod schemas + parseRequest()
│  │  ├─ utils/                  money, postal codes, slugs, time zones, TTL cache, pagination
│  │  ├─ modules/<module>/       model · repository · service · controller · routes · validation · dto
│  │  ├─ routes/                 /api/v1 router assembly
│  │  ├─ jobs/                   queues, processors, worker entrypoint
│  │  ├─ cli/                    staff account commands (admin:create, admin:set-password)
│  │  └─ database/               seeds (reference data), index sync, model registry
│  └─ tests/                     unit + integration (supertest + in-memory MongoDB)
├─ frontend/                     Next.js 16 App Router (TypeScript, Tailwind CSS 4, shadcn/ui)
│  ├─ app/                       routes (see FRONTEND.md)
│  ├─ components/                ui/ (shadcn) · layout/ · location/ · common/ · home/ · admin/ · stores/ · catalogue/
│  ├─ features/                  feature logic: server actions, cookies, validation
│  ├─ services/server|client/    API access (server-only cached reads / browser calls)
│  ├─ lib/ · types/              env, site constants, API envelope helpers / API types
│  ├─ tests/ · e2e/              Jest + React Testing Library / Playwright
│  └─ proxy.ts                   request-time redirect for returning visitors
├─ scrapers/                     Python collectors (core/ models/ normalizers/ services/ sources/ tests/)
├─ contracts/normalization/       shared test vectors: the API and the collectors normalise identically
├─ docs/                         this documentation
├─ docker-compose.yml            local infrastructure + optional full stack
└─ package.json                  convenience scripts across apps
```

## 4. Backend conventions

**Module anatomy.** Each module owns `*.model.ts` (Mongoose schema + indexes), `*.repository.ts`
(all queries, `lean()` reads), `*.service.ts` (business rules), `*.controller.ts` (HTTP in/out only),
`*.routes.ts`, `*.validation.ts` (zod) and `*.dto.ts` (explicit public shapes — documents are never
returned raw).

**Request validation.** Controllers call `parseRequest(schema, req)` which validates
`{ params, query, body }` with zod and returns typed data, or throws `400 VALIDATION_ERROR`.
Express 5's `simple` query parser never builds nested objects from query strings.

**NoSQL-injection defence in depth.** Mongoose `sanitizeFilter` is enabled globally, so any
`$operator` that reaches a filter from user input is neutralised. Operators written by repositories
must be wrapped explicitly: `{ countryId: trusted({ $in: ids }) }`. Wrap the operator **objects**,
also inside `$and`/`$or` lists (`$or: [{ name: trusted({ $regex: p }) }, …]`): Mongoose clones
arrays while building a query, which drops a marker placed on the array itself.

**Response envelope** (all endpoints):

```json
{ "success": true,  "data": { }, "meta": { "page": 1, "pageSize": 20, "totalItems": 87, "totalPages": 5 } }
{ "success": false, "error": { "code": "LOCATION_NOT_FOUND", "message": "…", "details": [{ "path": "city", "message": "…" }], "requestId": "…" } }
```

Error codes are a closed list (`backend/src/utils/app-error.ts`). 5xx messages are generic; details
go to logs with the same `requestId` (also returned in the `X-Request-Id` header).

**Location context.** Every location-scoped endpoint uses `requireLocation()`, which resolves the
`country/region/city` slugs (and optional postal code) against the database and attaches a validated
`req.location`. IDs or slugs sent by clients are never trusted as-is.

**Availability semantics** (implemented in `LocationDirectory`):
a city is available when it, its region and its country are enabled; a region when it is enabled and
has an available city; a country when it is enabled and has an available region. The directory is
built with three indexed queries and cached in-process (`LOCATION_CACHE_TTL_SECONDS`, default 60 s).

## 5. Cross-cutting domain rules

### Money
* Stored as **integer minor units** (`salePriceMinor: 399`) **plus** `currencyCode: 'CAD' | 'USD'`
  on every price-bearing document. No floats are ever persisted.
* Parsing and arithmetic use `decimal.js` (`backend/src/utils/money.ts`); over-precise input
  (`"3.999"`) is rejected, not rounded.
* `discountPercentage = ((regular − effective) / regular) × 100`, rounded half-up to 2 decimals,
  and computed **only** when the source gives a regular price and the effective price (the price of
  one item: `sale ÷ quantity` for "2 for $5") is strictly lower; otherwise `null` and no discount is
  shown. The website rounds it **down** ("27% off" for 27.99%) so it is never overstated.
* Amounts in different currencies are never added or compared (`addMoney` throws). A converted
  estimate requires an explicit dated exchange rate and is always labelled as an estimate.
* Unit prices (per 100 g / 100 mL / item, 3 decimals) are derived at read time from the effective
  price and the product's normalised net size (per-kg and per-lb prices convert to per 100 g);
  incompatible units are never compared. When offers for one product are compared, per-lb prices
  are converted to per kg.

### Dates and time zones
* All instants are stored as UTC `Date`s. Each city (and later each store) has an authoritative IANA
  time zone; countries/regions only provide defaults.
* A deal that "ends December 1" keeps the calendar date as entered and is stored as the instant the
  day ends **in the store's (or city's) time zone** (`expiresAt` = midnight starting December 2,
  in UTC; DST-safe). It starts at local midnight of its first day. Reminders (Phase 8) use those
  instants.
* Unknown start/expiry dates are stored as `null` and displayed as "not specified". Never guessed.
* Display formatting uses `Intl` with the country's locale.

### Data provenance and status
Every collected or manually entered record keeps `sourceId`, `sourceUrl` (where applicable),
`lastVerifiedAt` and a status (`pending_review | active | expired | stale | unverified | rejected`).
History is preserved: records are expired or archived, never silently deleted.

### Reference data vs demo data
`npm run seed` loads **reference data** only (countries, ISO 3166-2 subdivisions, time zones, the
launch city) and the retailer configurations the specification asks to *prepare* (name and
homepage only, created disabled with integration status `not_started`; never modified once they
exist). No demo stores, products or prices exist: stores are entered by staff. If sample data is ever needed for local
development it will live in a separate, clearly named `seed:dev-samples` script, flagged in the
database and in the UI.

### Authentication and sessions (Phase 2)

```text
Browser ──(httpOnly cookies dh_at / dh_rt, SameSite=Lax; __Host- + Secure on https)──► Next.js server
Next.js server ──(Authorization: Bearer <access token>, x-internal-api-key, visitor IP)──► API
```

* **Passwords:** argon2id (19 MiB, 2 iterations), NFKC-normalised, 12–128 characters, no
  composition rules, common and email-based passwords rejected. Unknown emails take the same time
  as wrong passwords.
* **Tokens:** 15-minute JWT access token (HS256, issuer/audience/expiry checked, carries user and
  session ids only) + opaque 256-bit refresh token (SHA-256 hash stored) rotated on every use within
  an absolute 30-day session. Replaying a rotated refresh token revokes the session; a repeat within
  20 seconds (parallel tabs) receives an access token only.
* **Every request** re-reads the session (revoked? expired?) and the user (suspended? role?), so
  sign-out, suspensions and role changes apply immediately.
* **Web app (backend-for-frontend):** the login Server Action stores the tokens in httpOnly cookies;
  `proxy.ts` renews an expiring access token before admin pages render (the only place that can both
  set cookies and influence the current render); Server Components and Server Actions call the API
  with the Bearer token. Server Actions are protected against CSRF by Next.js' Origin check; the API
  itself reads no cookies.
* **Permissions:** routes ask for permissions (`retailers:write`, `audit:read`, …), mapped from
  roles in one file; the admin UI hides what a role cannot do, the API enforces it.
* **Rate limits:** sign-in 20 failures / 15 min per visitor IP and 5 per email address (whether or
  not it exists), account lock after 10 consecutive failures; the visitor IP comes from our web
  server (`x-dealshub-client-ip`, trusted only with the internal key).
* **Staff accounts** are created and reset with `npm run admin:create` / `admin:set-password`
  (password prompted or from `ADMIN_PASSWORD`, never a command-line argument).

### Shopper accounts (Phase 7)
* **Registration** creates a `user` account with the preferred city and signs in at once (the
  same sessions as staff). Email confirmation is not required (OPEN_QUESTIONS #55).
* **Password reset:** a 256-bit single-use token, emailed as a link to the web app; only its SHA-256
  hash is stored; it expires after 30 minutes and every session ends when it is used. The request
  answers the same for every address; limits per IP, per address and per account.
* **Email** goes through one mail interface: Amazon SES in production, a JSON "outbox" folder in
  development and tests (refused in production), or none (reset then answers 503).
* **Google sign-in:** OpenID Connect authorisation code flow with PKCE. The web app keeps `state`,
  `nonce` and the verifier in a short-lived httpOnly cookie; the API holds the client secret,
  exchanges the code and checks the ID token's issuer, audience, expiry, nonce and verified email
  (received directly from Google over TLS, so its signature keys are not fetched). Shopper accounts
  with the same email are linked; staff accounts never sign in with Google.
* **Privacy:** an account holds its name, email, city (postal code optional) and what the shopper
  creates; deleting the account deletes all of it. Every `/me` query is scoped to the signed-in
  user; another user's records answer 404.
* **Session renewal on public pages:** `proxy.ts` also renews an expiring access token on city
  pages when a refresh token is present, so the header shows a signed-in shopper correctly.

### Shopping lists and the cheapest basket (Phase 7)
* A list is priced in its city with the **current verified offers for everyone** (member prices
  excluded), for the exact catalogue product of each item: alternatives are never substituted;
  quantities convert only between kg and lb; a multi-buy price covers full bundles, the rest needs
  the stated regular price; custom items are never priced. Nothing missing is treated as free, and
  an estimate or basket is "complete" only when every item has a price.
* `basket-optimizer.ts` (pure): the list at each store (an area-wide offer applies at all the
  retailer's stores in the city; stores with identical prices are grouped), then the best
  combination of at most 1–4 store groups (most items priced, then lowest total), with the
  trade-off per number of stores, preferred stores and a minimum share of priced items. Travel
  distance is not used (DealsHub does not know where the shopper is).

### Uploaded media (Phases 2–3)
Retailer logos are trademarks and pack shots are copyrighted: every upload must record why DealsHub
may display it (permission basis, optional source and notes, explicit confirmation). The API accepts
PNG, JPEG or WebP (checked by signature bytes, never by name or client content type; SVG is
rejected), refuses images over 25 megapixels or the size limit (logos 2 MB, product and category
images 5 MB), and re-encodes them to WebP with all metadata removed: logos ≤ 512 px; catalogue
images ≤ 1000 px plus a ≤ 320 px thumbnail for listings. Without a permitted image the website shows
a neutral monogram or category icon, never a stand-in photo. Keys are server-generated UUIDs.
Storage is pluggable: `local` (disk, served by the API at `/api/v1/media/*` with immutable caching;
single instance) or `s3` (any S3-compatible bucket, served from `MEDIA_PUBLIC_BASE_URL`, credentials
from the AWS provider chain).

### Deals (Phase 4)
* **One offer = one product at one retailer, for a place.** `scope` says where the price applies:
  one store, all the retailer's stores in a city, in a province/state, or nationwide. The cities
  covered are stored (`cityIds`); a store-specific price is never assumed to be retailer-wide
  (OPEN_QUESTIONS #9). Member prices are a separate promotion type with their conditions and never
  count as the lowest price (#7); multi-buy offers are compared per item (#8).
* **Lifecycle.** Staff enter a deal (`pending_review`); a data reviewer checks it against its source
  and approves it (`active`, live while it runs). Live deals must be re-verified: after
  `DEAL_STALE_AFTER_DAYS` (default 7) without a check they become `stale` and leave the website.
  Reviewers can also mark a deal `unverified`, reject it (with a reason) or end it now (`expired`);
  the hourly and five-minute jobs below do the rest. A reviewer may publish what they enter
  themselves (they confirm the check); everyone else's entries wait for review. Editing a live deal
  sends it back to review unless a reviewer publishes the change. Transitions are atomic (the first
  decision wins). Only never-published deals can be deleted; every change is audited.
* **Validation** is the same for every path (manual now, collected in Phase 5): prices as decimals
  with at most the currency's precision, regular price optional, an 80%+ discount needs an explicit
  confirmation, dates as calendar dates in the store's time zone (unknown stays unknown, no offer
  longer than 366 days, nothing already ended), a source link or note is required, and the same
  offer cannot be entered twice (`dedupeKey`).
* **Public reads** filter at query time on status, timing, city, and the visibility of the product,
  category, retailer and store, so hiding any of them hides its deals at once. Product facts are
  copied onto the deal for single-query listings and kept in sync by the catalogue services
  (product edits, category moves, merges).
* **Price history** comes only from `priceObservations`, written when a deal is published or
  verified. The chart joins checks at most 8 days apart and leaves longer gaps open; with fewer
  than two checks on two different days it shows a "not enough history" message instead.
* **Search** (local and CI): candidates by word prefix or barcode, ranked by exact words (3 per
  word, prefixes 1), a current offer (2) and a name starting with the query (1), bounded to 100
  candidates; cheapest offers come from one aggregation. Atlas Search replaces the candidate
  query in production (#19/#20).
* **Caching.** API responses are publicly cacheable for 60 s; Next.js caches deal data for a minute
  under the `deals` tag, which every admin change that can affect a deal (deals, products,
  categories, merges, retailers, stores) invalidates at once.

### Data collection (Phase 5)
* **Sources and permission.** Every place offers may come from is a `source` with a permission
  record decided by a super admin (automated collection allowed, publication allowed, terms and
  robots.txt reviewed, evidence). Runs happen only while that permission allows them; the check is
  repeated when queueing, when a collector claims a run and on every batch, so disabling or
  revoking stops a run at once.
* **Collectors pull work.** Python collectors (`scrapers/`, `python -m services.agent`) claim
  queued runs over HTTPS with their own credential (`COLLECTOR_API_TOKEN`), read the source politely
  (rate limit, robots.txt for websites, retries honouring Retry-After, honest User-Agent, public
  addresses only), validate and send batches with an Idempotency-Key, and report the outcome. They
  never touch MongoDB or Redis. See DATA_COLLECTION.md §2.
* **The API never trusts collectors.** Every record is validated again, placed (store by the
  retailer's own store id, city, region or country), matched to a product (remembered link,
  barcode, exact match; otherwise held for a reviewer in *Collected listings*), and saved through
  the Phase 4 deal rules. New offers wait for review unless a super admin let the source publish
  without it (feeds and APIs only); large discounts always wait.
* **Brand spellings** (`brandAliases`) are applied by the matcher before comparing listings.

### Weekly flyers (Phase 6)
* **Metadata always, images only with permission.** A flyer (`flyers`) records the retailer, the
  area it covers (resolved like a deal's), the dates as printed and the link to the original, which
  is always shown. Page images are stored (re-encoded WebP in object storage) and shown only while
  the flyer's source has an approved permission allowing redistribution; the API checks this on
  every read, so revoking a permission hides them at once. Past flyers stay listed only where the
  permission allows historical access.
* **Flyer items are deals.** An item becomes a deal for a catalogue product with `source.flyerId`
  and `source.flyerPage`, through the same rules and review as every deal; collected items with an
  uncertain product match wait in *Collected listings*. The flyer page lists its live deals.
* **Collected flyers** travel in the same record batches as offers (`kind: "flyer"`), sent before
  the offers that name them; they arrive as drafts unless the source may publish without review.
* **Caching.** Next.js caches flyer data for a minute under the `flyers` tag; admin flyer actions
  invalidate it at once.

### Product catalogue, normalisation and matching (Phase 3)
* **Catalogue model.** Products are independent of retailers and carry no prices; offers (deals)
  reference them. A two-level category tree (category → subcategory) can be global or
  limited to one country; products list the countries where they are sold.
* **Normalisation** (`backend/src/modules/catalogue/normalization`, mirrored by
  `scrapers/normalizers`, both held to `contracts/normalization/vectors.json`): text folding
  (accents, "&", "×", trademark signs, decimal commas), **barcodes** (GS1 check digits; UPC-E
  expansion; canonical 14-digit GTIN; in-store, coupon and variable-weight codes refused),
  **sizes** ("2 x 500 mL", "355 mL x 12", "6 pack 355 mL", "1/2 gal", "dozen"; converted to grams,
  millilitres or a count with US definitions for oz/lb/fl oz/pt/qt/gal), **brand keys**, and a
  versioned **identity** (name words without brand, size and filler words; synonyms unified;
  variant markers such as organic, lactose-free, diet, zero sugar and percentages).
* **Matching rules** (`catalogue/matching/compare.ts`, spec 5.3): a shared barcode is an exact
  match; a different brand, size, selling method, variant marker, percentage or recorded attribute
  rules identity out (the product is at most a *similar alternative*); same brand, same size and an
  identical normalised name is an exact match; anything else scoring ≥ 0.6 is *probable* and goes
  to a person. Every verdict carries its reasons, differences and conflicts.
* **Where matching runs.** Creating a product stops on probable duplicates (409 with the
  candidates) until the admin confirms they are different (recorded as a resolved review); an edit
  that creates a look-alike raises a review; the nightly duplicate scan re-checks the whole
  catalogue (and recomputes identities built by older rules). Reviewers merge confirmed
  duplicates: the kept product receives barcodes, countries and missing image/description, the
  duplicate is retired and its URL redirects (308) to the product kept. Retailer listings
  (Phase 5) will use the same matcher; the admin match checker shows its result today.
* **Not transactional locally.** A merge releases the duplicate first (so its unique barcodes can
  move) and puts it back if updating the kept product fails; Atlas transactions are planned for
  Phase 12, as for audit writes.

## 6. Background jobs (Redis + BullMQ)

| Queue | Phase | Jobs |
|---|---|---|
| `maintenance` | 1 ✅ | `worker-heartbeat` (every 60 s; readiness reports worker liveness) · later: data cleanup |
| `catalogue` | 3 ✅ | `duplicate-scan`: nightly at 03:30 Toronto time and on demand from the admin (deduplicated: one at a time); raises a review per new probable-duplicate pair |
| `deal-lifecycle` | 4 ✅ | `expire-deals` every 5 minutes (deals whose last day has ended become `expired`, unpublished ones included); `mark-stale-deals` hourly (live deals not re-verified within `DEAL_STALE_AFTER_DAYS` become `stale`). Public reads never depend on them: an ended offer is filtered out at query time |
| `data-collection` | 5 ✅ | `queue-source-run`: one job scheduler per enabled source with a schedule (`source-run:<id>`, cron in the source's time zone) queues a run for the collectors; `sweep-collection-runs` every 5 minutes fails runs whose collector stopped reporting and cancels runs nobody picked up within 24 h; `reconcile-source-schedules` every 10 minutes (and at start) makes the schedulers match the sources. The runs themselves are performed by the Python collectors, which claim them from the API |
| `price-tracking` | 7 ✅ | `evaluate-price-trackings` every 15 minutes: one best-price query per city for its tracked products; an alert when a verified price reaches the target (or, without one, drops below the previous verified price), once per price level. Also evaluated when a tracking is created or changed |
| `notifications` | 8 | fan-out of price drops, new deals, expiring saved deals; dedupe per user + event |
| `email`, `push` | 8 | delivery via the email provider and Firebase Cloud Messaging |

Design rules: every job has a deterministic `jobId` (e.g. `expire:<dealId>`, `notify:<userId>:<eventKey>`)
so duplicates are rejected by BullMQ; processors are idempotent (state checks before writes);
defaults are 3 attempts with exponential backoff; completed jobs are kept 24 h and failed jobs 7 days
for job history; schedules use `upsertJobScheduler` (idempotent across restarts); long-lived history
(sync runs) is written to MongoDB. One failing source or job type never blocks another (separate
queues, per-job error handling). Nothing is scraped during user requests.

## 7. Security plan

| Area | Plan | Status |
|---|---|---|
| Transport & headers | HTTPS only (ALB/CloudFront), HSTS, `helmet` on the API, security headers on the web app; CSP with nonces in Phase 12 | headers ✅ |
| Input | zod validation on every request; Express 5 simple query parser; Mongoose `sanitizeFilter`; body limit 100 kB | ✅ |
| Rate limiting | per-IP limiter on `/api/v1` (SSR traffic exempt via internal key); sign-in limits per visitor IP and per email + account lock; Redis store before multi-instance deploys | ✅ (in-memory store) |
| AuthN | argon2id; 15-min JWT access token + rotating refresh token with replay detection (see "Authentication and sessions"); Google OAuth in Phase 7 | ✅ core |
| AuthZ | role → permission map, enforced in API middleware; status and role read from the database per request; admin UI also guarded server-side | ✅ |
| CSRF | API is Bearer-only (no ambient credentials); Next.js Server Actions check the Origin; SameSite=Lax cookies | ✅ |
| Secrets | env vars validated at boot; AWS Secrets Manager/SSM in production; nothing secret in browser bundles (no `NEXT_PUBLIC_` secrets) | ✅ |
| Logging | request IDs, structured JSON logs, redaction of auth headers, cookies, passwords and tokens; query strings (postal codes) not logged | ✅ |
| Audit | `auditLogs` for every admin mutation (actor, entity, changed fields before/after, request id, IP); append-only; confirmation dialogs for destructive actions | ✅ |
| Uploads | signature-based type check, size and pixel limits, re-encoding, server-generated keys, permission record for logos; local or S3 storage | ✅ (S3 driver unit-tested against a mocked client only) |
| Privacy | data minimisation (postal code optional), account deletion, consent records for marketing email (CASL) | Phase 7–8 |
| Dependencies | `npm audit`/Dependabot, pinned major versions, lockfiles | CI (Phase 12) |

The internal API key only exempts server-rendering traffic from per-IP limits; it grants no user or
admin privileges.

## 8. Testing strategy

| Layer | Tooling | Scope |
|---|---|---|
| Backend unit | Jest + SWC | money, postal codes, slugs, config, caches, pure services |
| Backend integration | Jest + supertest + mongodb-memory-server (or `TEST_MONGODB_URI`) | full HTTP stack per module: validation, authorization, location isolation, persistence rules |
| Frontend unit/component | Jest + React Testing Library (`next/jest`) | client components, form behaviour, helpers |
| Scrapers | pytest (+ `httpx.MockTransport`) | normalisers, parsers against saved fixtures, validation, dedupe, retry behaviour |
| End-to-end | Playwright (desktop + mobile Chrome) against the real API, a seeded test database and a production build | user journeys; grows each phase until the full journey (select Toronto → search milk → compare → favourite → list → cheapest basket) |

Rules: every bug fix gets a regression test; tests never hit live retailer sites (recorded fixtures
only); CI runs lint, typecheck, unit, integration and E2E on every pull request.

## 9. Deployment (target) and environments

* **Images:** `backend` (API and worker), `frontend` (Next.js standalone), `scrapers`. Multi-stage,
  non-root, health-checked.
* **AWS (proposed — see OPEN_QUESTIONS.md):** ECS Fargate services for web, api, worker; scheduled
  ECS tasks or a long-running service for collectors; ALB with path routing (`/api/*` → api);
  CloudFront for static assets and caching; MongoDB Atlas on AWS (`ca-central-1`) with continuous
  backups; ElastiCache (Valkey/Redis OSS) for BullMQ; S3 for uploaded logos/images; Secrets Manager;
  CloudWatch logs and alarms; error monitoring (e.g. Sentry) in Phase 12.
* **Environments:** `development` (local, docker-compose infra), `test` (CI), `staging` (production
  mirror with its own data), `production`. Index creation (`npm run db:indexes:prod`) and reference
  seeding (`npm run seed:prod`) run as a release step; automatic index builds are off in
  staging/production.
* **Health checks:** `GET /health/live` (process), `GET /health/ready` (MongoDB required; Redis and
  worker heartbeat reported). The web image checks `/robots.txt`.
