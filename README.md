# DealsHub

Multi-country grocery deals, weekly flyers and price comparison platform. Launch market:
**Toronto, Ontario, Canada**; architecture ready for every Canadian province and the United States.

> **Status: Phase 7 of 12 complete** (shopper accounts with email/password, password reset by
> email and optional Google sign-in; favourites, price tracking with alerts, shopping lists, product
> comparison and the cheapest basket). Earlier: weekly flyers (Phase 6), data collection (5), deals
> with review, search and price history (4), the product catalogue (3), retailers and stores (2). See [docs/ROADMAP.md](docs/ROADMAP.md) for the plan and completion reports.
> **No retailer has approved a data source yet**, so no retailer is collected, no flyer image is
> shown, and every price so far is entered by staff. There is no sample data. Seeded reference data: locations, the 16
> "prepared" retailers from the specification (disabled, no data source) and its 14 suggested
> top-level categories.

| | |
|---|---|
| Web | Next.js 16 (App Router, Cache Components), React 19, TypeScript, Tailwind CSS 4, shadcn/ui |
| API | Node.js, Express 5, TypeScript, Mongoose 9 (MongoDB), zod, argon2id, JWT |
| Jobs | Redis + BullMQ (worker process) |
| Collectors | Python 3.13, Playwright, BeautifulSoup, Pydantic |
| Tests | Jest, React Testing Library, supertest, mongodb-memory-server, pytest, Playwright |
| Deploy | Docker images per app; AWS target (see docs/ARCHITECTURE.md) |

## Documentation

| Document | Contents |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System design, conventions, money/time rules, auth, jobs, security, testing, deployment |
| [docs/DATABASE.md](docs/DATABASE.md) | MongoDB collections, fields and indexes, by phase |
| [docs/API.md](docs/API.md) | REST endpoints and conventions |
| [docs/FRONTEND.md](docs/FRONTEND.md) | Routes, rendering strategy, design system |
| [docs/DATA_COLLECTION.md](docs/DATA_COLLECTION.md) | Source permission policy and collection pipeline |
| [docs/OPEN_QUESTIONS.md](docs/OPEN_QUESTIONS.md) | Unclear requirements and the assumptions in use |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Phases, progress and completion reports |

## Prerequisites

* Node.js **24 LTS** recommended (≥ 20.19 supported), npm 10+
* MongoDB 8 (local install, or `docker compose up -d mongo`)
* Docker Desktop (for Redis, and optionally the whole stack)
* Python 3.12+ (collectors only)

## Run locally

```bash
# 1. Infrastructure
docker compose up -d redis            # add "mongo" if you don't run MongoDB locally

# 2. API
cd backend
cp .env.example .env                  # set INTERNAL_API_KEY and JWT_ACCESS_SECRET (openssl rand -hex 32 each)
npm install
npm run seed                          # reference data: locations, prepared (disabled) retailers, top-level categories
npm run admin:create -- --email you@example.com --name "Your Name"   # first staff account; prompts for a password
npm run dev                           # http://localhost:4000  (health: /health/ready)
npm run dev:worker                    # in a second terminal: background jobs (heartbeat, deal expiry/staleness, collection schedules, nightly duplicate check)

# 3. Web
cd ../frontend
cp .env.example .env.local            # same INTERNAL_API_KEY as the API
npm install
npm run dev                           # http://localhost:3000  (admin: http://localhost:3000/admin)
```

Or run everything in containers:

```bash
cp .env.example .env                  # set INTERNAL_API_KEY and JWT_ACCESS_SECRET; adjust host ports if they clash
docker compose --profile app up --build
docker compose --profile app run --rm -it backend node dist/cli/admin-create.js --email you@example.com --name "Your Name"
```

### Staff accounts

There is no public sign-up for staff. Accounts are created and reset from the command line; the
password is never passed as an argument (it is prompted for, or read from `ADMIN_PASSWORD`):

```bash
npm run admin:create -- --email you@example.com --name "Your Name" [--role super_admin|admin|data_reviewer]
npm run admin:set-password -- --email you@example.com      # forgotten password: resets it and signs out everywhere
```

Roles: `super_admin` and `admin` manage retailers, stores, categories, products, deals and data
sources; only `super_admin` decides a source's permission record; `data_reviewer` reads
everything, approves, verifies or rejects deals in **Deals**, and decides possible duplicates and
collected listings in **Matching**.

### Shopper accounts

Anyone can create a shopper account at `/register`. In development, emails (password reset) are
written as JSON files to `backend/mail-outbox/` (`MAIL_DRIVER=file`): open the newest one to follow
the link. Google sign-in appears only when `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and
`GOOGLE_REDIRECT_URI` (the web app's `/auth/google/callback`) are set in `backend/.env`.

### Data collector (optional)

Set the same random `COLLECTOR_API_TOKEN` in `backend/.env` and as `SCRAPER_API_TOKEN` in
`scrapers/.env`, then run `python -m services.agent` in `scrapers/` (see scrapers/README.md), or
`docker compose --profile app --profile scrapers up`. It only collects sources whose permission a
super admin approved in **Sources**.

## Tests and checks

```bash
cd backend  && npm run lint && npm run typecheck && npm test
cd frontend && npm run lint && npm run typecheck && npm test
cd frontend && npm run test:e2e:install && npm run test:e2e   # needs MongoDB; starts its own API + web build
cd scrapers && pytest && ruff check .   # includes the shared normalisation vectors (contracts/)
```

Backend integration tests start an in-memory MongoDB (`mongodb-memory-server` downloads a binary
once). To reuse a local `mongod`, set `MONGOMS_SYSTEM_BINARY` to its path, or point
`TEST_MONGODB_URI` at a running server.

## Repository layout

```text
backend/    Express API + BullMQ worker + staff CLI (TypeScript)
frontend/   Next.js web app incl. the admin dashboard (TypeScript)
scrapers/   Python data-collection workers (+ product normalisers shared with the API)
contracts/  shared test vectors (normalisation rules both the API and the collectors must follow)
docs/       architecture, schema, API, frontend, data collection, roadmap
docker-compose.yml
```

## Ground rules (from the specification)

* Never invent prices, discounts, dates or history; unknown stays unknown.
* Collect data only from sources whose permission record is approved.
* Never mix currencies or countries; every price carries its currency code.
* Don't present demo data as real; don't claim an integration works until it is tested.
