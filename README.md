# Crockery Wholesale System

A web-based B2B wholesale ordering & distribution management system — built with a
Node/Express API (`/server`) and a React (Vite) frontend (`/client`).

## Stack

- **Server:** Node.js, Express, Prisma ORM, Postgres — JWT auth, role-based access
- **Client:** React 18, Vite, React Router, Axios
- **Live:** Vercel (serverless function + static build), Supabase Postgres — see
  [Deployment](#deployment) below

## Data model highlights

- **Stock and customer balances are never stored directly.** Current stock is
  `SUM(StockLedger.changeQty)` per variant; a customer's balance is
  `SUM(Invoice.totalAmount) - SUM(Payment.amount)`. Every change is an append-only
  ledger row, so there is exactly one source of truth for each number and a full
  audit trail for free.
- **Units of measure** are per-product with a conversion factor to the base unit
  (e.g. Piece = 1, Dozen = 12, Carton = 48), so a product can be ordered in whichever
  unit makes sense while all stock math happens consistently in base units.
- **Pricing is per customer group** (Retail Shop / Hotel-Restaurant / Sub-Dealer, etc.),
  not a single flat price list — each variant has one price per group.
- **`Role`, `OrderStatus`, and `MovementType` are plain strings, not Postgres
  enums** — a holdover from when this ran on SQLite (no native enum support there),
  kept as-is when migrating to Postgres to avoid an unrelated schema change. Valid
  values are centralized in `server/src/constants.js` and enforced by Zod at the
  API boundary.
- **A return is recorded as a positive-amount Payment** ("Credit Note") rather than a
  separate ledger concept — crediting a customer for returned goods is economically
  identical to them having paid that much, so it reuses the existing balance formula.
- **Every customer's account shows the full breakdown, not just the net balance** —
  `GET /customers` and `/customers/:id` return `totalInvoiced`, `totalPaid`, and
  `balance` (= invoiced − paid), all derived live, same as the balance alone used to
  be. The Customers and Payments pages display all three.
- **A walk-in/cash customer with no account of their own** uses a single shared,
  pre-seeded "Walk-in / Cash Customer" record (Retail Shop pricing, a very high
  credit limit so it never blocks an order). Confirming an order for it auto-records
  a matching cash Payment inside the same transaction as the invoice, so its balance
  always settles back to 0 — no separate "record payment" step needed for a cash sale.

## Order workflow

Orders move through `Pending → Confirmed → Packed → Dispatched → Delivered`, or
`Pending → Cancelled`. Only the `Pending → Confirmed` transition has real side
effects, all inside one database transaction:

1. Re-validates stock is still available for every line.
2. Enforces the customer's credit limit (their current balance + this order's total
   must not exceed their limit) — an Admin can override this with `allowOverLimit: true`.
3. Deducts stock (a `Sale` movement per line).
4. Generates the invoice.

If any step fails, nothing commits — the order stays `Pending` and nothing is
half-applied. There's no reversal workflow for an order once confirmed (cancel is
only allowed from `Pending`) — returns against individual order lines are the
intended way to walk back a confirmed order instead.

## Known scope decisions (read before extending)

- **This is currently a staff-operated system**, not a self-service customer
  portal: orders are placed by Admin/Sales staff on a customer's behalf (matching
  the real-world finding that WhatsApp/phone ordering is the norm and a web portal
  usually has to coexist with it rather than replace it immediately). Customers do
  not have their own login. Adding customer self-service later means giving
  `Customer` its own auth and scoping the Orders UI/API to "their own orders only".
- **One warehouse per order** — every `Order` has a `warehouseId`, chosen once at
  creation (the order form shows stock at that specific warehouse, not the sum
  across all of them). Confirmation checks/deducts stock only from that warehouse,
  and a later return restocks the same warehouse. A single order cannot be split
  across multiple warehouses — if that's ever needed, it means moving `warehouseId`
  from `Order` down to `OrderItem`. Warehouses themselves are managed via
  `POST /api/inventory/warehouses` (Admin) and the Inventory page's "+ New
  Warehouse" button.
- **No partial-line returns across multiple orders** — a return is always against
  one specific order line, which is the common, auditable case; it does not support
  "return 5 units of this SKU, pick which order they came from automatically."

## Running it locally

### Server
```powershell
cd server
npm install
copy .env.example .env   # fill in DATABASE_URL / DIRECT_URL / JWT_SECRET
npx prisma migrate dev --name init
node prisma/seed.js
npm run dev
```
API runs at `http://localhost:4000`. `DATABASE_URL`/`DIRECT_URL` point at a
Postgres database (see [Deployment](#deployment) for how the live app is set up —
local dev normally targets the same Supabase project's `crockery` schema).

Seeded logins: `admin` / `admin123` (Admin), `sales1` / `sales123` (Sales),
`warehouse1` / `warehouse123` (Warehouse).

### Client
```powershell
cd client
npm install
npm run dev
```
App runs at `http://localhost:5173` (proxies `/api` to the server). A
`.claude/launch.json` entry named `crockery-client` is also set up for preview tooling.

## Progress against the 15-step plan

- [x] 1. Project scaffolding (server + client, configs, env)
- [x] 2. Database schema design
- [x] 3. Database setup (SQLite + migrations + seed data)
- [x] 4. Auth & authorization (JWT login, role middleware)
- [x] 5. Product catalog API (list/detail/create/update, per-group price list)
- [x] 6. Customer/dealer API (list/detail/create/update, computed balance)
- [x] 7. Inventory API (purchase/damage/adjustment movements, low-stock report)
- [x] 8. Order management API (create → confirm → pack → dispatch → deliver,
      credit-limit enforcement, atomic stock deduction + invoicing)
- [x] 9. Invoicing & payments API
- [x] 10. Returns API (restocks + credits the customer)
- [x] 11. React app scaffolding (routing, auth context, API client, theme)
- [x] 12. Admin-facing ordering UI (catalog, create order, status actions, returns)
- [x] 13. Admin panel UI (Products, Customers, Inventory, Payments)
- [x] 14. Reports & dashboard UI (sales summary, top sellers, receivables aging,
      low-stock widget)
- [x] 15. Testing & deployment prep — manually verified end-to-end (see below);
      54 automated backend tests in place (see below); deployed live on Vercel
      (see [Deployment](#deployment))

## What's been verified end to end

Walked a full scenario through the live API and the UI: tiered pricing resolved
correctly per customer group, an order created → confirmed (stock deducted, invoice
generated) → packed → dispatched → delivered, a partial payment reducing the
balance, an over-limit order correctly rejected at confirmation (with the
transaction rolling back cleanly), an invalid status transition rejected, a return
correctly restocking and crediting the customer, and the low-stock/aging/sales
reports all reflecting the resulting state correctly.

## Automated tests (server)

```powershell
cd server
npm test
```

54 Jest + Supertest tests across 10 files (`server/tests/`), run against a
dedicated `crockery_test` Postgres schema on the same database (dropped and
recreated fresh via `migrate deploy` in `globalSetup.js`, dropped again after
the run) — never the `crockery` schema the app actually uses. Routes are hit
over HTTP via `supertest(app)` (`server/src/app.js` exports the Express app
separately from `index.js`'s `listen()` call, specifically so tests can do
this without a live port).

Coverage focuses on the highest-risk logic first, per the note that used to
be here:
- Order confirmation's transaction: stock deduction, invoice generation,
  credit-limit enforcement (including the Admin `allowOverLimit` escape
  hatch), and that a rejected confirmation leaves nothing committed.
- The full order status state machine, including rejected out-of-sequence
  and backward transitions.
- Tiered pricing (per customer group) and unit-conversion pricing (Dozen vs
  Piece).
- Returns: restocking, balance crediting, and over-return rejection.
- Role-based access control on the write endpoints.
- The balance formula (`invoiced - paid`) directly, and the low-stock/aging/
  sales reports.
- The walk-in/cash customer: confirming its order auto-settles the matching
  payment, leaving its balance at 0.
- Multi-warehouse fulfillment: confirming an order deducts stock only from
  its own warehouse (another warehouse's stock is untouched even if it has
  plenty); confirmation is rejected if the *order's* warehouse lacks stock,
  even when a different warehouse doesn't; `GET /products?warehouseId=` scopes
  stock correctly; a return restocks the order's own warehouse.

Writing these tests caught a real bug: `returns.js` was recording a return's
credit note as a *negative* Payment, which — given `balance = invoiced -
paid` — increased the customer's balance instead of reducing it. Fixed by
storing credit notes as positive amounts, same as a cash payment.

## Automated tests (client)

```powershell
cd client
npm test
```

18 Vitest + React Testing Library tests across 6 files (`client/src/**/*.test.jsx`),
run in `jsdom` with `api/client`'s axios instance mocked per test (no real
network calls, no server needed to run them). Covers:
- `AuthContext`: login persists the token/user to `localStorage` and updates
  state; logout clears both; a previously-logged-in user is restored from
  `localStorage` on mount.
- `Login` page: submits credentials and navigates on success; shows an error
  and does not navigate on failure.
- `App` routing: an unauthenticated user is redirected from `/` to `/login`;
  an authenticated one sees the protected Dashboard; `/login` is reachable
  directly either way.
- `Dashboard`: stat cards and both tables render correctly from the four
  endpoints they fetch, including the empty states.
- `Customers` page: the `balance-owed` styling is applied only when a
  customer's balance is positive; the new-customer form converts
  `customerGroupId`/`creditLimit` to numbers before posting; a server error
  is surfaced to the user.
- `apiErrorMessage` helper: plain-string errors, Zod `fieldErrors` flattening,
  and the generic fallback.

## Deployment

The app is live on Vercel, serving both the built React app and the API from one
project/domain:

- **Database:** a dedicated `crockery` Postgres schema inside the same Supabase
  project that backs another app (BuizBoats) — kept fully separate by schema, not
  a separate database, since that project's own code never touches raw Postgres.
  Tests run against a sibling `crockery_test` schema on the same database.
  `DATABASE_URL` (pooled, port 6543, `pgbouncer=true`) is used at runtime;
  `DIRECT_URL` (unpooled, port 5432) is used only by `prisma migrate` — both carry
  `?schema=crockery`. See `server/.env.example`.
- **API:** `api/index.js` is a single Vercel serverless function wrapping the
  existing Express app (`module.exports = app`) — Vercel passes the original
  `req.url` through unmodified, so no route changes were needed. `vercel.json`
  explicitly rewrites every `/api/*` request there
  (`{"source": "/api/(.*)", "destination": "/api"}`); relying on Vercel's
  filesystem-based `[...path].js` catch-all convention did *not* work for nested
  paths like `/api/auth/login` on this project's "Other" framework preset, so
  don't reintroduce that pattern.
- **Frontend:** a separate rewrite sends every non-`/api` path to `/index.html`
  for client-side routing (`{"source": "/((?!api/).*)", "destination": "/index.html"}`)
  — the negative lookahead matters, since a plain `/(.*)` catch-all would shadow
  the API rewrite above and swallow every `/api/*` request.
- **Build:** the root `package.json`'s `vercel-build` script builds the client
  then runs `prisma generate` for the server (`server/package.json` has `prisma`
  in `dependencies`, not `devDependencies`, plus a `postinstall: prisma generate`,
  so the client stays buildable on its own too).
- **Deployment Protection (Vercel Authentication)** is off for this project, so
  the URL is reachable without a Vercel login — toggled via the Vercel REST API
  (`PATCH /v9/projects/{id}` with `ssoProtection: null`), since this CLI version
  has no dedicated subcommand for it.
- To redeploy: `vercel --prod --yes` from the repo root (Vercel CLI `48.x`
  avoided both a Windows symlink issue in `69.x`'s dependency cache and a
  server-side minimum-version rejection in versions below `47.2.x`).
- **`vercel.json`'s `buildCommand` must stay explicit** — clearing it (to stop
  `vercel-build` running twice during the build) silently broke static output
  entirely: every route including `/` started 404ing even though the build log
  still showed the Vite build succeeding. The double build is a harmless
  inefficiency; leave `buildCommand` set.
- **Stable URL:** `https://crockery-wholesale.vercel.app` — this alias always
  points at the latest production deployment, unlike the per-deploy
  `crockery-wholesale-<hash>-ahmedvillas.vercel.app` URLs `vercel --prod` prints.

## Demo data

Production has ~3 months of backfilled demo data (orders, invoices, payments,
and stock movements with realistic dates and a mix of statuses/payment
states) so the dashboard and reports aren't empty for a demo — every row it
created is tagged `[DEMO]` in its notes field. It was generated by
`server/src/scripts/seedDemoData.js`, run once via a temporary Admin-only
route (since removed — local connections to the Supabase pooler from this
machine were intermittently TLS-resetting, so it ran from Vercel's own
network path instead, which was confirmed to reach the database fine). The
script no-ops if any `[DEMO]`-tagged order already exists, so it's safe to
wire back up the same way if it's ever needed again.

A rounding bug in its stock-clamping logic initially oversold `PLT-001` into
negative stock (rounded up to a full unit even with less than one unit's
worth left); fixed in the script and corrected in production via
`server/src/scripts/fixNegativeStock.js` (also run once via a temporary
route, also since removed).

## Suggested next steps

- Expand client test coverage to the remaining pages (Orders, Inventory,
  Payments, Reports, Products) — the setup above covers the pattern, the rest
  is more of the same.
- Decide on customer self-service login, if wanted.
- Point the deployment at a stable production domain (`vercel domains`/aliasing)
  instead of the auto-generated per-deploy URL, if a fixed URL is wanted.
