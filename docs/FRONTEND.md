# DealsHub — Frontend route and rendering plan

Next.js **16.4** App Router with **Cache Components** and **Partial Prefetching** (the defaults of
this Next.js version), React 19, TypeScript, Tailwind CSS 4, shadcn/ui (Radix, "Nova" preset).
✅ = implemented.

> This Next.js version differs from older ones. Before changing framework-level code, read the
> bundled docs in `frontend/node_modules/next/dist/docs/` (see `frontend/AGENTS.md`).

## How SSR / SSG / ISR map onto Cache Components

| Classic term | How it is done here |
|---|---|
| SSG | Static parts of every route are prerendered into a **static shell** at build time |
| ISR | Data functions use `"use cache"` + `cacheLife(...)` + `cacheTag(...)`; entries revalidate in the background and can be invalidated by tag |
| SSR | Request-specific parts (params without `generateStaticParams`, `searchParams`, cookies) render at request time inside `<Suspense>` and stream into the shell |
| CSR | Client Components only for interactivity (forms, filters, favourites buttons) |

**Rules we follow**

1. **The build never calls the API.** Data reads happen behind `params`, `cookies()`, `searchParams`
   or `await connection()`, so `next build` works in CI/Docker without a running backend.
2. Request-time reads are wrapped in `<Suspense>` with skeleton fallbacks; layouts never `await
   params` at the top level (keeps the static shell).
3. Shared data is cached at the data level (`services/server/*`), tagged per domain
   (`locations`, `stores`, `catalogue`, `deals`). Admin Server Actions call `updateTag(...)` after
   each change (product, category, retailer and store changes also refresh `deals`, whose cards
   carry their facts), so the next public request reads fresh data. Deal data is cached for at
   most a minute: an offer that ends on its own drops out within that time. (Caches are per server
   instance until a shared cache handler is configured — Phase 12.)
4. Search engines get complete HTML: Next.js renders blocking for known crawlers, so metadata is in
   `<head>`. Pages for unknown cities are answered with a **real 404 in `proxy.ts`** (a streamed
   page can only send `200` + `noindex`).
5. Server-only code imports `server-only`; secrets are server-only env vars (no `NEXT_PUBLIC_` secrets).
6. Browser API calls go to same-origin `/api/v1/*` (rewritten to the API locally; routed by the
   load balancer in production). Authenticated calls never come from the browser: Server
   Components and Server Actions call the API with the session's Bearer token (see
   ARCHITECTURE.md, "Authentication and sessions").
7. Long admin forms submit through `useFormAction` (components/admin/use-form-action.ts), so an
   API validation error never wipes what was typed (React resets `<form action>` forms).
8. Next.js keeps previously visited pages mounted but hidden for instant back navigation. E2E
   tests therefore locate controls by role (which skips hidden elements) or filter to visible ones.
   It is also why admin forms build their element ids with `useFieldIds()` (React `useId`): with
   fixed ids, two mounted copies of the same form made labels point at the hidden form's controls.

## Routes

| Route | Phase | Rendering | Index | Notes |
|---|---|---|---|---|
| `/` ✅ | 1 | static shell + streamed picker & city links | yes | `proxy.ts` sends returning visitors to their city |
| `/location` ✅ | 1 | shell + cookie-dependent picker | no | change location; pre-filled from the saved choice |
| `/[country]/[region]/[city]` ✅ | 1 | shell + streamed city content; cached location data | yes | city home: hero with search and "Explore deals", deal sections (featured, ending soon, recently added; one honest empty state when there are none), "Shop by category", grocery stores in the city |
| `/[country]/[region]/[city]/deals` ✅ | 4 | streamed, `searchParams`-driven filters/sort/pagination (cached `deals` data) | page 1 and `?page=N` only | filters (category, retailer, store, brand, offer type, discount, maximum price, ends within, current/upcoming), sort, search words, removable filter chips, 24 per page; the filter form is a GET form whose script drops empty fields from the URL; filtered or re-sorted views are `noindex, follow` with canonical to the main list; unknown filter values get an explanation |
| `/[country]/[region]/[city]/search?q=` ✅ | 4 | streamed | no | products with their cheapest current offer (member prices excluded) and offer count, plus matching retailers and stores; paginated |
| `/[country]/[region]/[city]/stores` ✅ (+ `/[storeSlug]` ✅) | 2 | shell + streamed, cached store data (`stores` tag) | yes (empty listing: noindex) | grouped by retailer; store pages have schema.org `GroceryStore` data, verified hours only, and the store's live deals (its own and its retailer's offers covering the city; Phase 4); unknown stores get a real 404 from `proxy.ts` |
| `/[country]/[region]/[city]/categories` ✅ (+ `/[categorySlug]` ✅) | 3 | shell + streamed, cached catalogue data (`catalogue` tag) | yes (empty: noindex) | categories with products; category pages list products (24 per page, `?page=`), subcategory chips, BreadcrumbList data; unknown categories get a real 404 from `proxy.ts` |
| `/[country]/[region]/[city]/products/[productSlug]` ✅ | 3–4 | shell + streamed, cached product and offers | yes | brand, name, size with net weight/volume, barcodes, attributes, category path, licensed photo or icon tile; **offers table** (cheapest first, lowest verified price highlighted, spread, unit prices, dates, last verified; member prices listed apart) and **price history** chart (verified checks only, gaps left open, table view, keyboard readout; a "not enough history" message below two checks on two days); schema.org Product with AggregateOffer when per-item offers exist; a merged duplicate's URL redirects (308) to the product kept |
| `/[country]/[region]/[city]/compare?products=a,b` ✅ | 7 | streamed, cached comparison data (`deals` tag) | no | up to four products side by side (reference and alternatives): size, best verified price, unit price with "lowest per 100 g / 100 mL / item" only within the same unit, where, end date; products are picked with "Compare" on product pages (kept in the browser, `localStorage`, guarded) |
| `/[country]/[region]/[city]/flyers` ✅ (+ `/[flyerSlug]` ✅) | 6 | shell + streamed, cached flyer data (`flyers` tag) | the main listing and current/upcoming flyer pages (filtered views and past flyers: noindex) | current and upcoming flyers (past ones only where the source permits historical access), filters by retailer, store and ISO week; cards show the printed dates, the area, the cover only where permitted and always the link to the original. Flyer page: "Open the original flyer", the authorised document where permitted, "Deals from this flyer" (verified deals linked to it), and a page viewer (page list with jump links, full-size pages) **only** when the source permits redistribution; otherwise a "read it on the retailer's website" panel. A missing, withdrawn or ended flyer gets its own not-found page. "Flyers" is in the city navigation; the city home page shows this week's flyers and store pages their flyers |
| `/login` ✅, `/register` ✅, `/forgot-password` ✅, `/reset-password` ✅ | 2/7 | static shell + client forms | no | sign-in for shoppers and staff (staff go to the admin, shoppers to their city or `next`), "Continue with Google" when configured, registration with the city (one select of the available cities) and optional postal code, reset request (same answer for every address) and new password (`referrer: no-referrer`); route handlers `/auth/google` and `/auth/google/callback` run the Google flow (state, nonce and PKCE verifier in a 10-minute httpOnly cookie) |
| `/account` ✅, `/favorites` ✅, `/price-alerts` ✅, `/shopping-lists` ✅ (+ `/[listId]` ✅, `/[listId]/basket` ✅) | 7 | per-user, streamed, never cached | no | the signed-in shopper's pages with a shared section navigation: profile (name, city, postal code), email and password, sign out everywhere, delete account; saved products with their best price and saved stores; alerts (new ones highlighted, mark read, previous price, difference, source) and tracked products (target, pause, stop); lists (create in a city), a list (cheapest price per item, honest estimate, add a catalogue product by search or a custom item, bought, quantities, settings, delete) and its cheapest basket (stores to visit 1–4, minimum share of priced items, preferred stores; recommended plan, the saving of visiting more stores, the list at each store). The header's account menu links them; `proxy.ts` sends visitors without a session to sign-in. Product pages get "Your tools" (save, price alert, add to a list, compare) and store pages "Save store" |
| `/notifications` | 8 | per-user | no | |
| `/admin` ✅, `/admin/retailers` (+ `/new`, `/[retailerId]`) ✅, `/admin/stores` (+ `/new`, `/[storeId]`) ✅, `/admin/account` ✅ | 2–9 | per-user, streamed, role-checked on the server | no | `proxy.ts` renews sessions / redirects to sign-in; separate layout; destructive actions ask for confirmation |
| `/admin/categories` (+ `/new`, `/[categoryId]`) ✅, `/admin/products` (+ `/new`, `/[productId]`) ✅, `/admin/matching` (+ `/[reviewId]`, `/check`) ✅ | 3 | per-user, streamed, role-checked | no | category tree with reorder; product form with duplicate warning, licensed images, merge tool; review queue with side-by-side comparison; read-only match checker |
| `/admin/sources` (+ `/new`, `/[sourceId]`) ✅, `/admin/sync-runs` (+ `/[runId]`) ✅, `/admin/matching/listings` (+ `/[reviewId]`) ✅, `/admin/matching/brands` ✅ | 5 | per-user, streamed, role-checked | no | sources with permission badges and filters; source form (method, collector, address, rate limit, schedule presets or cron, time zone, freshness; "publish without review" for super admins on feeds/APIs); source page with the permission record and the super admin's decision form, enable/disable, "Collect now", recent runs, edit, audit; runs with counts and refused records; collected listings with candidates, product search to link, "create product" (admins) and "set aside"; brand spellings. Matching has a sub-navigation; the dashboard counts sources and listings to match; retailer pages link their sources |
| `/admin/flyers` (+ `/new`, `/[flyerId]`) ✅ | 6 | per-user, streamed, role-checked | no | status tabs with counts, filters (dates, retailer, title); flyer form (retailer, area, title, link to the original, authorised document, printed dates, source with what its permission allows, notes); flyer page with publish / mark checked / withdraw (with a reason) in confirmation dialogs, details, **pages** (upload one page at a time, reorder, remove; only when the source permits it, otherwise the reasons), "Offers from this flyer" with "Add an offer from this flyer" (the deal form starts with the flyer's retailer, area, dates and link and asks for the page), edit, delete (never published), history. Deal pages link their flyer; the dashboard counts current flyers; the source permission form gains "past flyers may stay listed" |
| `/admin/deals` (+ `/new`, `/[dealId]`) ✅ | 4 | per-user, streamed, role-checked | no | status tabs with counts (review queue first), filters; "add deal" starts by choosing the catalogue product; the deal form (where, price, dates, description, source; large-discount confirmation; "publish now" for reviewers); deal page with summary, review decisions in confirmation dialogs (approve, verify, mark unverified, end now, reject with a reason, delete if never published), edit form, status history and audit trail. The dashboard shows deals waiting for review; product pages link to their deals |
| `/robots.txt` ✅ · `/sitemap.xml` ✅ | 1 | static / request-time | — | sitemap grows with each content type |

## Structure

```text
frontend/
  app/                     routes; (public)/ group for non-city pages
  components/ui/           shadcn/ui primitives (generated; customise via tokens)
  components/layout/       header, footer, logo
  components/location/     location picker, badge
  components/common/       empty state, section, error boundary
  components/home/         landing/city sections (incl. "Grocery stores in <city>")
  components/stores/       store cards, opening hours, retailer logo/monogram
  components/catalogue/    category icons and cards, product cards, product image (or icon tile)
  components/deals/        price tag, deal card, offers table, price history chart, filters
  components/flyers/       flyer card and grid (printed dates, area, permitted cover, original link)
  components/search/       search box (autocomplete, recent searches), search results
  components/admin/        admin shell, forms, confirmation dialog, badges, activity feed
  components/auth/         sign-in and change-password forms
  components/account/      account menu, sign-up/reset forms, city choice, account forms, shopper page frame
  components/shopper/      favourite, price-alert, add-to-list and compare controls; list forms
  features/<feature>/      server actions, cookies, validation, feature logic (auth, admin, ...)
  services/server/         cached, server-only API reads
  services/client/         browser API calls
  lib/                     env, site constants, API envelope helpers, auth cookies/redirects
  types/                   API types
  tests/  e2e/             Jest + RTL / Playwright
```

## Design system

* Tokens in `app/globals.css` (OKLCH). Brand primary is a fresh green; `--deal` (red-orange) is
  reserved for discount badges; contrast meets WCAG AA for text. Charts use `--series-1..8`
  (categorical, fixed order, checked for colour-vision deficiency against the card colour in
  light and dark mode); a series is also told apart by marker shape, a legend and a table view.
* Mobile-first layouts, `max-w-6xl` content width, 16–24 px gutters.
* Every data region has a **skeleton**, an **empty state** and an **error state**. Empty states
  never show sample data.
* Prices: sale price prominent, regular price struck through, currency code shown wherever more
  than one currency could be in play, discount badge only when a discount is computed, "Last
  verified" always visible.
* Accessibility: semantic landmarks, skip link, labelled controls, visible focus rings,
  `aria-live` for async status, native selects for location choice (best on mobile). The search
  box is an ARIA combobox (arrow keys, Enter, Escape); recent searches stay in the browser
  (`localStorage`, guarded) and can be cleared.
