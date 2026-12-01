# 6. Architecture

For developers.

## Stack

| Part | Choice |
|---|---|
| Frontend | Plain JavaScript, no framework. One HTML shell, CSS and a few JS files. |
| Charts | Chart.js (bundled in `public/vendor/`) |
| Backend | Node.js + Express |
| Database | SQLite through **sql.js** (WebAssembly). It lives in memory and is saved after every change. |
| Storage | Local files in development. Online: database in **Upstash Redis**, photos in **Vercel Blob** |
| Hosting | Vercel (static files + one function + one daily cron) |
| Fonts | Inter (text), Playfair Display (the Q. logo and tagline) |

## Folders

```
qalaika-crm/
├─ server/
│  ├─ app.js          Express app: auth, roles, all CRM API routes
│  ├─ instagram.js    Instagram Studio: connect, sync, webhook, rules, inbox, AI replies
│  ├─ ai.js           Groq AI: smart DM replies and growth report
│  ├─ db.js           SQLite schema, migrations, helpers (q.get / q.all / q.run)
│  ├─ storage.js      Saves the database file and photos (local files, or Upstash Redis + Vercel Blob)
│  ├─ index.js        Local dev server (adds static files, port 4310)
│  └─ starter.sqlite  First-run data
├─ api/
│  └─ index.js        Vercel entry point (exports the Express app)
├─ public/
│  ├─ index.html      CRM shell and login
│  ├─ instagram.html  Instagram Studio window
│  ├─ core.js         Shared helpers (api(), charts, forms, drawers, formatting)
│  ├─ app.js          CRM pages and navigation
│  ├─ ig.js           Instagram Studio pages
│  ├─ brain.js        Brain tab: live neural map (SVG, pulses, live feed)
│  ├─ app.css         All styling (CRM + Studio)
│  ├─ sw.js, manifest.webmanifest, icons/   Install-as-app files
│  └─ img/            Block-print and mandala background art
├─ docs/              This documentation
├─ vercel.json        Output folder, rewrites, headers, daily cron
└─ package.json
```

## How a request flows

1. The browser calls `/api/...`. On Vercel, a rewrite in `vercel.json` sends it to `api/index.js`.
2. Middleware order in `server/app.js`: security headers → CSRF check → JSON parser (keeps the raw body for webhook signatures) → **load the database** → public routes (login, Instagram webhook) → **login check** → force-password-change check → **team role guard** → admin routes → CRM routes → 404 and error handler.
3. After a request that changed data, the database file is saved **before** the answer is sent.
4. On Vercel, every request first checks whether another instance saved a newer database and reloads if so.

## Database tables

| Table | Holds |
|---|---|
| `users` | Logins: name, email, password hash, role (`admin` / `team`), `must_change` |
| `designs`, `design_images` | Dresses and their photos |
| `affiliates` | Affiliates, `commission_flat` (₹ per piece) |
| `customers` | Customers, unique by 10-digit phone |
| `orders`, `order_events` | Orders (price, cost and commission frozen at creation) and their status history |
| `batches` | Production batches |
| `payouts` | Commission payouts (`due` / `paid`) |
| `targets` | Monthly targets |
| `settings` | Key/value settings and the session secret (if no env var) |
| `tasks` | Team tasks, deadlines, points, outcome |
| `savings` | Savings entries (`saved` / `used`) |
| `ig_kv` | Instagram account (encrypted token), cached insights, automation on/off |
| `ig_snapshots` | One row per day: followers, follows, media count |
| `ig_rules` | Automation rules |
| `ig_contacts`, `ig_messages` | People and every DM/comment (in and out) |
| `ig_comment_replies` | Comments already answered (one private reply per comment) |
| `ig_trace` | One row per decision (what was seen, which route it took, why, what was sent). Feeds the Brain map. Pruned to ~800 rows. |

Codes are made automatically: `DSN-001`, `AFF-001`, `CUS-001`, `ORD-0001`, `BAT-001`, `PAY-001`, `TSK-001`.

## API

All routes are under `/api`, return JSON, need a login cookie (except login and the webhook), and are **admin only** unless marked.

### Auth
`POST /login` · `POST /logout` · `GET /me` (all) · `POST /password` (all)

### Designs and photos
`GET /designs` · `GET /designs/:id` · `POST /designs` · `PUT /designs/:id` · `DELETE /designs/:id`
`POST /designs/:id/images` (multipart) · `PUT /images/:id` (label, cover) · `DELETE /images/:id`
`GET /uploads/:file` (public, serves photos)

### Orders and customers
`GET /orders` · `GET /orders/:id` · `POST /orders` · `PUT /orders/:id` · `DELETE /orders/:id` · `GET /orders.csv`
`GET /customers` · `PUT /customers/:id`

### Affiliates, production, payouts, targets
`GET|POST /affiliates` · `PUT|DELETE /affiliates/:id`
`GET|POST /batches` · `PUT|DELETE /batches/:id`
`GET /payouts` · `POST /payouts/generate` · `PUT /payouts/:id/pay`
`GET /targets` · `PUT /targets/:month`

### Money
`GET /savings` · `POST /savings` · `PUT|DELETE /savings/:id`
`GET /dashboard?days=&channel=&group=` · `GET /founder/today`

### Team
`GET /team/members` (all) · `GET /team/leaderboard` (all)
`GET /tasks` (all; team sees only their own) · `POST /tasks` · `PUT /tasks/:id` · `DELETE /tasks/:id`
`POST /tasks/:id/start` (all) · `POST /tasks/:id/submit` (all) · `POST /tasks/:id/approve` · `POST /tasks/:id/reject`
`GET /settings` (all) · `GET /users` · `POST /users` · `POST /users/:id/reset` · `DELETE /users/:id`

### Instagram (admin only, except the webhook)
`GET|POST /ig/webhook` (public, signature checked)
`GET /ig/status` · `GET /ig/connect` · `GET /ig/callback` · `POST /ig/disconnect` · `POST /ig/subscribe` · `POST /ig/sync` · `GET /ig/overview`
`GET|POST /ig/rules` · `PUT|DELETE /ig/rules/:id` · `POST /ig/auto` · `POST /ig/test`
`GET /ig/brain?since=` · `POST /ig/brain/try` (dry run) · `GET|PUT /ig/ai` · `GET /ig/ai/models` · `POST /ig/ai/test` · `POST /ig/ai/report` · `POST /ig/inbox/:cid/resolve` · `POST /ig/ai/create`
`GET /ig/report?days=` · `GET /ig/export/{posts,followers,messages,decisions}.csv`
`GET /ig/inbox` · `GET /ig/inbox/:cid` · `POST /ig/inbox/:cid/reply`

## Frontend notes

- `core.js` holds everything shared by the CRM and the Instagram window (the `api()` helper that handles sign-out, `mk()` for charts, drawers and forms).
- Pages are plain functions (`pDashboard`, `pOrders`, ...) that fill `#view`.
- The CRM menu entry **Instagram ↗** opens `instagram.html` in its own window.
- `sw.js` caches the app shell so it opens fast and can be installed. The API is never cached.

## Adding a feature (short recipe)

1. Add the table in `server/db.js` (`CREATE TABLE IF NOT EXISTS`, or an `ALTER` in the migrations list).
2. Add routes in `server/app.js`. Validate input with the helpers `oneOf`, `dateOr`, `text`, `num`.
3. If team members must not see it, do nothing: new routes are **admin only by default**. Only paths in `TEAM_OK` are open to team.
4. Add a page function in `public/app.js` and an entry in `NAV` and `PAGES`.
