# DealsHub data collector (Python)

Collects grocery offers **only from sources whose permission record is approved** in the admin,
validates every record with Pydantic and sends it to the DealsHub API, which validates it again.
See `../docs/DATA_COLLECTION.md` for the design, the permission policy and the feed format.

## How it works

The collector does not decide what or when to collect. The API queues runs (a source's schedule,
or "Collect now" in the admin); the collector asks for the next queued run, performs it and
reports back:

```text
claim run ─► read the source (rate-limited; robots.txt for websites) ─► parse ─► normalise
         ─► validate ─► drop duplicates ─► send batches (Idempotency-Key) ─► complete (counts, refused records)
```

If the source is disabled or its permission revoked during a run, the API answers 409 and the
collector stops at once.

## Status

| Phase | What exists |
|---|---|
| 1 | Skeleton, validated settings, JSON logging, API health check, Dockerfile |
| 3 | `normalizers/`: barcodes, package sizes, brand keys, text folding (same results as the API, see `../contracts/normalization/vectors.json`) |
| 5 (current) | `core/`: base collector contract, adapter registry, polite HTTP client (rate limits, robots.txt, retries with Retry-After, honest User-Agent, size limit, public addresses only), price and date normalisers, duplicate detection. `models/`: offer and run models. `services/`: API client, run loop, agent. `sources/feeds/`: the DealsHub feed format |

**No retailer-specific adapter exists.** One is written only after that retailer's permission record
is approved (terms, robots.txt, automated-collection and redistribution rights reviewed). The only
adapter today reads the documented DealsHub feed format, which an authorised retailer, partner or
licensed provider can supply.

## Layout

```text
scrapers/
  core/        base_scraper, scraper_manager, http_client, price/date normalisers, duplicate_detector, config, healthcheck
  models/      offer.py (what is sent to the API), run.py (what the API hands out)
  normalizers/ product normalisation shared with the API
  services/    api_client, sync_service (one run), agent (the process), logging
  sources/
    feeds/     dealshub_feed_v1 (generic feed format)
    canada/ usa/  retailer adapters, only for approved sources (none yet)
  tests/
```

## Local setup

```bash
cd scrapers
python -m venv .venv
# Windows: .venv\Scripts\activate    macOS/Linux: source .venv/bin/activate
pip install -e ".[dev]"
cp .env.example .env               # set SCRAPER_API_TOKEN = the API's COLLECTOR_API_TOKEN

pytest                             # tests
ruff check . && ruff format --check .
python -m core.healthcheck         # exits 0 when the API at BACKEND_API_URL is healthy
python -m services.agent --once    # perform one queued run, if any
python -m services.agent           # keep running (polls every POLL_INTERVAL_SECONDS)
```

Sources on private or loopback addresses are refused unless `ALLOW_PRIVATE_NETWORK=true`
(local tests only; never in production).
