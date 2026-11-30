# DealsHub — Data collection design (Python collectors)

> ✅ Phase 5: permission records, the collection pipeline (API + Python collector), listing
> reviews and brand spellings are implemented. **No retailer has been confirmed as a permitted
> source, so no retailer is collected.** The one adapter reads the documented DealsHub feed format
> (§9), which an authorised source can supply. ✅ Phase 6: weekly flyers (§7) are recorded by staff
> or arrive in the same feed; their pages are shown only where a source's permission allows it.

## 1. Permission policy (mandatory, before any code is written for a source)

A source record is created in the admin dashboard and reviewed:

1. Terms of service reviewed (link + date stored).
2. `robots.txt` reviewed for the exact paths to be used (date stored).
3. Automated collection explicitly permitted → `automatedCollectionAllowed`.
4. Commercial redistribution of the data (prices, names, images) permitted → `redistributionAllowed`.
5. Access restrictions noted (login, paywall, CAPTCHA, anti-bot) — **any such restriction ⇒ not
   integrated by scraping**; only an official API, licensed feed or partnership can be used.
6. Rate limit agreed or set conservatively (default 6 requests/min; the source can only lower it).
7. Official APIs, licensed feeds and partnerships are always preferred over scraping.

A source can be enabled only when `permission.status = approved` **and** both flags are true,
a collector exists for it, and (for website collection) robots.txt was reviewed and no access
restriction is recorded. ✅ Enforced by the API when enabling, when queueing, when a collector
claims a run, and on every batch it sends. Admins record sources (`sources:write`); **only super
admins decide permission** (`sources:approve`). Disabling a source or revoking its permission stops
a running collection at its next request (409 `run_not_active`). Changing a source's collection
method or address sends its permission back to review and disables it.

The collectors never bypass CAPTCHA, authentication, paywalls or anti-bot measures, never rotate
identities to evade limits, and identify themselves with an honest User-Agent.

## 2. Pipeline ✅

```text
BullMQ (worker): one job scheduler per enabled source with a schedule ──► queued syncRun
Admin "Collect now" ────────────────────────────────────────────────────► queued syncRun
                                                                              │
Python collector (services.agent) ── POST /scraping/runs/claim ◄─────────────┘
   │ read the source (core.http_client: rate limit, robots.txt for websites, retries, public addresses only)
   │ parse + normalise (adapter) ─► validate (models.offer) ─► refused records kept for the report
   │ drop duplicates within the run
   ├─► POST /scraping/runs/{id}/records   (≤ 200 per batch, Idempotency-Key)
   │       API: validate again ─► place (store id / city / region / national)
   │            ─► product: remembered link ─► barcode ─► exact match ─► otherwise held for review
   │            ─► deal rules of Phase 4 (prices, dates, discount, dedupe)
   │            ─► new deal (review, or live if the source may publish) / re-verified / earlier price replaced
   └─► POST /scraping/runs/{id}/complete  (fetched, refused records, failure message)
                                                         ▼
                deals · priceObservations · syncRuns · ingestionRejections · listingReviews
```

* **Triggering (decided in Phase 5):** collectors *claim* runs from the API over HTTPS with their
  own credential (`COLLECTOR_API_TOKEN`) instead of reading Redis. This avoids depending on
  BullMQ's Python port staying compatible with the Node BullMQ version, keeps collectors at least
  privilege (no database or queue access), and records every run in MongoDB. The worker owns the
  schedules (BullMQ job schedulers, reconciled every 10 minutes) and fails runs whose collector
  stopped reporting (no heartbeat or batch for `COLLECTOR_RUN_TIMEOUT_MINUTES`, default 60);
  queued runs nobody picks up within 24 hours are cancelled.
* **Isolation:** one run per source at a time; a failing source never affects others. Failures are
  recorded on the run and on the source (`lastError`, `consecutiveFailures`).
* **Never on user requests:** user traffic only reads stored data.
* **Deployment:** one or more `scrapers` containers running `python -m services.agent`
  (Compose profile `scrapers`; ECS service or scheduled task in production, Phase 12).

### Product matching of collected listings ✅

1. A link remembered for this source and listing (its product id at the source, else its barcode,
   else brand + name + size).
2. The barcode, when a catalogue product has it.
3. An exact match by the Phase 3 matcher (same brand, size and normalised name). Brand spellings
   ("PC" for "President's Choice") are applied first.
4. Anything else is **held** in *Collected listings*: a reviewer links it to a product, creates the
   product from it (admins), or sets it aside (later offers for it are then refused). Linking
   releases the held offers as deals and remembers the link.

### What happens to a collected offer ✅

* Validated with the same rules as entered deals (Phase 4); refused records are kept 90 days with
  the reasons, visible on the run page.
* New offers wait for review, unless a super admin allowed the source to **publish without review**
  (official APIs and authorised/partner feeds only; default off, OPEN_QUESTIONS #47). An unusually
  large discount (80 %+) always waits for review.
* The same offer seen again re-verifies the live deal (a stale one becomes live again) and adds at
  most one price observation per day. Decisions made by people (rejected, unverified, ended) stand.
* A new price for the same offer id at the source replaces the earlier deal (it ends with a note).
* Collected deals become stale when not seen again within the source's `staleAfterHours`
  (default 48).

## 3. Collector package layout ✅

```text
scrapers/
  core/        base_scraper.py (adapter contract), scraper_manager.py (registry), http_client.py,
               price_normalizer.py, date_normalizer.py, duplicate_detector.py, config.py, healthcheck.py
  normalizers/ text.py, gtin.py, size.py: product normalisation shared with the API
               through contracts/normalization/vectors.json
  models/      offer.py (the record sent to the API), run.py (the run handed out)
  services/    api_client.py, sync_service.py (one run), agent.py (the process), logging_service.py
  sources/     feeds/dealshub_feed_v1.py (generic feed format);
               canada/<source>/, usa/<source>/: one adapter per APPROVED source (none yet)
  tests/
```

**Adapter contract** (`core/base_scraper.py`): `fetch_pages()`, `parse(page) -> raw items`,
`normalize(raw) -> CandidateRecord`, plus `key` and the collection `methods` it may serve (the API
keeps the same list in `ADAPTERS`). Validation, deduplication, rate limiting, robots.txt, retries,
logging and submission are implemented once in `core/` and `services/`, never in an adapter.
Playwright is in the dependencies for future sources that must render pages; browsers are added to
the image only when an approved source needs them.

## 4. Validation rules (collector and API)

* Required: product name, sale price, currency (must match the source's country), retailer,
  source URL (or feed reference), observation time.
* Prices parsed from text with decimal arithmetic into minor units; ranges, "from $x" and
  per-weight prices handled explicitly or rejected — never guessed.
* Dates parsed in the retailer's time zone ("Dec 1", "1 décembre 2026", ISO); missing dates stay
  `null`; unreadable dates refuse the record; an expiry before the start, or already in the past at
  ingestion, is rejected. Offers read more than 7 days ago are refused.
* The place must exist: a store by the retailer's own store id (stores carry it in the admin), a
  city code ("CA-ON-TORONTO"), a province/state code ("CA-ON") or the whole country.
* Product identity: GTIN when present and valid; otherwise brand + normalised name + size/unit.
  Different brands or package sizes are never "exact" matches; uncertain matches go to the review
  queue (*Collected listings*) and its offers are held there (§2).
* Normalisation is identical on both sides: the collectors' `normalizers` package (barcodes with
  GS1 check digits and UPC-E expansion, sizes and units, brand keys, text folding) and the API's
  `catalogue/normalization` module pass the same shared vectors in
  `contracts/normalization/vectors.json`. Change both together; CI runs both test suites.
* Rejected records are kept (90 days) with the reason, visible to admins.

## 5. Duplicate detection ✅

* Within a run, the collector sends an offer once (same id and content; the page it was listed on
  and the reading time do not count).
* Across runs, deals carry the Phase 4 `dedupeKey` (product, retailer, place, cities, type, unit,
  prices, dates): the same offer re-verifies the existing deal. A resent batch with the same
  `Idempotency-Key` gets the first answer (kept 7 days).

## 6. Freshness ✅

Each source defines `staleAfterHours` (default 48). The `deal-lifecycle` queue marks collected deals
`stale` when they are not seen again within that window, entered deals after
`DEAL_STALE_AFTER_DAYS`, and expires deals once their end date passes.

## 7. Weekly flyers ✅ (Phase 6)

Flyer metadata (retailer, store or area, validity dates as printed, title) and a **link to the
original** are always stored and shown. Flyer **pages** (images) and an authorised document link
are stored and shown **only while the flyer's source has an approved permission that allows
redistribution**; that permission is decided by a super admin like any source's (§1). Without such
a source, staff may still record a flyer from the retailer's public flyer page (details and link
only, never a copy of its images), and shoppers are sent to the original. Revoking the permission
hides the pages at once (checked on every read); staff then remove the stored files.

* **Expired flyers** stay listed only where the permission also allows historical access
  (`historicalAccessAllowed`); otherwise they leave the website when they end.
* **Lifecycle:** draft → published → withdrawn (with a reason); upcoming / current / ended is derived
  from the printed dates. Collected flyers arrive as drafts unless the source may publish without
  review (trusted feeds and APIs only); a flyer seen again is updated, a withdrawn one stays withdrawn.
* **Flyer items → deals (spec 11.3):** each item is entered as a deal for a catalogue product
  ("Add an offer from this flyer", which starts from the flyer's retailer, area, dates and link) or
  sent by a collector with the flyer's id (`flyerId`, `flyerPage`). The deal keeps the flyer
  reference and goes through the same validation, matching and review as every deal: collected items
  whose product match is uncertain wait in *Collected listings* for a person.
* Page images are uploaded by staff (PNG/JPEG/WebP, re-encoded, metadata removed). Collectors never
  download flyer images; converting PDF flyers into pages is not built (OPEN_QUESTIONS #51).

## 8. Manual entry ✅ (Phase 4)

Until a source's permission is approved, **manual entry is the only way prices reach DealsHub**.
Staff with `deals:write` (admins) enter an offer at `/admin/deals/new`, exactly as the retailer
advertises it: the catalogue product, the retailer, where the price applies (one store, a city, a
province/state or nationwide), the offer type, sale and (if shown) regular price, dates as printed
(left empty when not stated) and the **source**: a link to the flyer or product page and/or a note
such as "in-store shelf tag, Nov 25" (one of them is required; stored as `source.type: manual` with
the person who entered it).

* The API computes the discount and unit price; nothing is typed in or estimated.
* A data reviewer (`deals:review`) checks the price against the source before it is published.
  Reviewers may publish their own entries by confirming that check. Edits to a live deal send it
  back to review.
* Live deals must be re-verified at least every `DEAL_STALE_AFTER_DAYS` (default 7) or they become
  stale and leave the website; each verification is recorded as a price observation (the price
  history).
* Validation, currency, expiry, dedupe and audit rules are the ones collected deals will use in
  Phase 5. Publicly visible information is not automatically allowed to be copied: staff enter only
  offers from sources the business is allowed to use (OPEN_QUESTIONS #1).

## 9. The DealsHub feed format (version 1) ✅

For retailers, partners and licensed providers that agree to supply their offers. A JSON document
at an https address (pages linked with `next`):

```json
{
  "format": "dealshub-feed/1",
  "offers": [
    {
      "id": "w48-1001",
      "product": { "id": "sku-1001", "name": "2% Milk", "brand": "Natrel", "size": "2 L", "barcode": "UPC or EAN printed on the package" },
      "store": "1234",
      "scope": "store",
      "city": "CA-ON-TORONTO",
      "region": "CA-ON",
      "type": "sale",
      "price": "3.99",
      "regularPrice": "5.49",
      "unit": "item",
      "conditions": "Limit 4",
      "title": "Weekly special",
      "validFrom": "2026-11-25",
      "validTo": "2026-12-01",
      "url": "https://www.retailer.example/offers/w48-1001"
    }
  ],
  "next": null
}
```

* `id` is stable for the offer; a changed price under the same id replaces the earlier deal.
* `store` is the retailer's own store id; without it, `scope` is `city`, `region` or `national`
  with `city` / `region` codes.
* `price` may be printed text: "3.99", "2 for $5", "$1.99/lb". Ranges and "from" prices are refused.
* Dates as printed; unknown dates are left out (never guessed).
* `currency` may be given; otherwise the retailer's currency is assumed (a mismatch is refused).

### Flyers in the feed ✅ (Phase 6)

```json
{
  "format": "dealshub-feed/1",
  "flyers": [
    {
      "id": "w48",
      "title": "Weekly flyer",
      "url": "https://www.retailer.example/flyer/w48",
      "document": "https://www.retailer.example/flyer/w48.pdf",
      "validFrom": "2026-11-20",
      "validTo": "2026-11-26",
      "scope": "region",
      "region": "CA-ON"
    }
  ],
  "offers": [{ "id": "w48-1001", "flyer": "w48", "flyerPage": 3, "...": "as above" }],
  "next": null
}
```

* `flyers` is optional. The collector sends a page's flyers before its offers (`kind: "flyer"`
  records); an offer naming an unknown flyer is refused.
* Flyer dates are required, as printed (at most 45 days). `url` is the original flyer, always linked.
* No images are sent: pages are added by staff where the source's permission allows it.
