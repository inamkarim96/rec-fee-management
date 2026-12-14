# REC Islamabad (JK) — School Contribution Collection & Financial Management

A complete, production-oriented Contribution collection and financial management system for **REC Islamabad (JK)**. It is a real full-stack application — every list, filter, calculation, report, receipt and export is backed by SQLite data and server-side business logic, not mock UI state.

---

## Highlights

- **Real financial engine** — integer-paisa money, atomic payment + receipt + audit writes, idempotency, duplicate protection, reversals and corrections that never delete history.
- **Academic sessions** — create, activate and close yearly sessions; every enrollment, obligation and payment is session-tagged so historical sessions report independently.
- **Configurable promotions** — preview then apply promote/repeat/graduate/withdraw decisions with per-student overrides, duplicate prevention and batch revert that never overwrites prior classes, sessions or payments.
- **Flexible Contribution components** — tuition, transport and other charges resolved per student with class/student overrides, discounts, full exemptions and effective dates; monthly generation prevents duplicates.
- **Dynamic students** — full lifecycle (active/inactive/transferred/graduated/withdrawn), duplicate prevention, Excel/CSV bulk import with per-row error reporting.
- **Complete workflow** — students, classes, sessions, promotions, Contribution structures, Contribution collection, receipts, daily/monthly/class-wise/session reports, student statements, users, roles, audit logs and a 10-tab settings centre.
- **Exports everywhere** — PDF, Excel (`.xlsx`), CSV and print-friendly layouts generated from one shared report model so screen and export totals always match.
- **Role-based access control** — administrator, accountant and report-viewer roles, with configurable session, promotion, Contribution-generation and correction/reversal rights.
- **Modern responsive UI** — React 19 + Tailwind CSS v4, Stripe/Linear-inspired layout, mobile drawer, global search palette (`Ctrl/Cmd + K`), accessible forms and dialogs.

---

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, TypeScript, Vite 6, Tailwind CSS v4, React Router v7, Lucide icons |
| Backend | Node.js, Express 4, better-sqlite3, Zod validation |
| Database | SQLite (WAL mode, foreign keys, versioned migrations) |
| Documents | PDFKit (receipts & reports), ExcelJS (Excel), UTF-8 CSV |
| Auth | httpOnly session cookie, bcryptjs password hashes, server-side sessions |

---

## Quick start

### Prerequisites

- Node.js **20.19+** (tested on Node 24)
- npm 10+
- Windows, macOS or Linux

### Install and run (development)

```bash
npm install
npm run db:reset     # create a clean configuration-only server/data/Contribution.db
npm run dev          # API on :3001 + Vite dev server on :5173
```

Open **http://localhost:5173**.

The Vite dev server proxies `/api` to `http://localhost:3001`.

### Build and run (production-style, single process)

```bash
npm run build        # type-check + build client into client/dist
npm start            # Express serves the API and the built UI on :3001
```

Open **http://localhost:3001**.

### Deploy on Vercel

Use two Vercel projects so the backend domain serves the API and the client domain serves the UI:

| Project | Root Directory | Purpose |
| --- | --- | --- |
| API project (`rec-Contribution-management`) | `.` (repository root) | PostgreSQL-backed Express API; `/` returns API status JSON |
| Client project (`rec-Contribution-management-8hzb`) | `client` | Vite frontend; `/api/*` is forwarded to the API project |

The root project builds only the API deployment status page in `public/`; it does not build or serve the client. The client deployment uses its `client/vercel.json` rewrite. PostgreSQL/Neon stores persistent application data.

Add these private environment variables to the API project only:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL/Neon connection string |
| `ADMIN_USERNAME` | Initial administrator username |
| `ADMIN_PASSWORD` | Initial administrator password (12 or more characters) |
| `APP_ORIGIN` | `https://rec-Contribution-management-8hzb.vercel.app` |
| `NODE_ENV` | `production` |
| `COOKIE_SECURE` | `true` |
| `COOKIE_SAME_SITE` | `lax` for same-origin API calls |

On its first API request, the server initializes the admin account from `ADMIN_USERNAME` and `ADMIN_PASSWORD`. That bootstrap runs once per database. Later password changes should be made through the app’s user management. Do not add admin secrets to variables with a `VITE_` prefix; those are exposed in the browser bundle.

The browser calls `/api` on the client domain. Vercel forwards those requests to the API project while keeping the browser on the client domain.

The `.env.example`, `server/.env.example`, and `client/.env.example` files list the supported local and deployment variables.

### Run the automated tests

```bash
npm test
```

This seeds an isolated temporary database and runs the 33 end-to-end backend scenarios. See [TESTING.md](./TESTING.md).

---

## Local development accounts

For local development only, the seed utility retains demo accountant and viewer accounts. Production administrator credentials are set in private server environment variables and are never displayed on the login page.

---

## Configuration baseline

`npm run db:reset` initializes a clean configuration-only database with no students, payments or Contribution amounts:

| Item | Value |
| --- | --- |
| Classes | 10 (Class 1–10) |
| Academic session | Current year session (`active`) |
| Contribution structures | 0 — class and student Contributions are entered in **Settings → Tuition / Transport Contributions** |
| Students & payments | 0 (starts clean) |

This keeps a fresh install free of demo transaction data. The automated test suite seeds its own isolated fixture database (80 students, ~460 payments, Contribution structures, class days and lifecycle history) so every scenario has realistic data; see [TESTING.md](./TESTING.md). A backup of the original seed database is kept in `server/data/backups/`.

---

## Modules

| Module | What it does |
| --- | --- |
| **Dashboard** | Today/month collection, outstanding balance, active students, lifecycle KPIs (newly registered, promoted, graduated, withdrawn), Contribution components, 14-day trend, class cards, session filter |
| **Students** | Search, filter by session/class/status, pagination, add/edit, transfer, lifecycle statuses, Excel/CSV bulk import with per-row errors, profile, obligations, ledger and statement |
| **Student detail** | Profile, transport status, Contribution override, obligations, ledger, class history, academic (session) history, promotion history, statement and payment actions |
| **Classes** | Class list with month collection/outstanding/student counts; next-class mapping and final-class flag; class detail with Contribution performance |
| **Academic sessions** | Create, activate and close yearly sessions; expected/collected/outstanding rollups; session detail with monthly breakdown and session students |
| **Promotions** | Session-to-session preview (promote/repeat/graduate/withdraw) with per-student overrides, bulk apply, history and guarded batch revert |
| **Contribution collection** | Student picker, live balance preview, amount/method/reference/remarks, duplicate confirmation, receipt success panel |
| **Receipts** | Every receipt including voided ones; searchable list, receipt detail, print layout, PDF download |
| **Contribution structure** | Overview, tuition/transport/other structures, monthly vs class-day methods, student overrides, discounts and exemptions, scheduled class days |
| **Daily report** | Posted payments for a date, class and method breakdowns, session filter, PDF/Excel/CSV/print |
| **Monthly report** | Month expected/collected/outstanding, cumulative outstanding, class summary, per-student detail, session filter, exports |
| **Class-wise report** | Date-range comparison by class with de-duplicated grand totals and student detail, session filter, exports |
| **Users & roles** | Create/edit users, reset passwords, deactivate, edit role permissions (sessions, promotions, Contribution generation and correction/reversal rights) |
| **Audit logs** | Append-only trail with filters, facets, before/after JSON detail |
| **Settings** | 10 tabs: General, Academic sessions, Classes, Promotion, Tuition Contributions, Transport Contributions, Student Contributions, Discounts & exemptions, Monthly generation, Permissions |
| **Global search** | `Ctrl/Cmd + K` palette across students, payments, receipts and classes |

---

## Financial integrity design

### Money

- All monetary values are stored as **integer paisa** (`1 PKR = 100 paisa`).
- Rupee strings such as `"1,250.50"` are parsed without floating-point arithmetic.
- The API returns paisa; the UI formats for display only.
- Amounts with more than two decimals, zero, or negative values are rejected.

### Atomic writes

- Payment creation writes the payment, receipt, receipt snapshot and audit entry inside one SQLite transaction.
- Reversal and correction similarly update payment status, void the old receipt, create the replacement and write audit rows atomically.
- If any step fails, nothing is committed.

### Idempotency and duplicate protection

- Every payment requires an `idempotencyKey` (minimum 8 characters). Repeating the same key returns the original payment with `duplicate: true` instead of charging twice.
- A second, similar payment (same student, amount, date and method within two minutes) is rejected with HTTP `409 POSSIBLE_DUPLICATE` until the client explicitly sends `confirmDuplicate: true`.

### History preservation

- Financial records are **never hard-deleted**.
- Reversals mark the payment `reversed` and void its receipt.
- Corrections mark the original `corrected`, void its receipt, create a linked replacement payment and receipt, and preserve both sides of the correction.
- Students and classes are deactivated, not deleted.
- Audit rows are append-only.

### Server-side calculation

- Contribution obligations are derived on the server from Contribution structures and scheduled class days.
- The client never computes balances, totals or report figures; it renders API values.
- Obligations are recalculated lazily when Contribution configuration, class assignment, admission or status changes. Payments never reference obligations directly, so recalculation is safe.

---

## Contribution calculation

Each monthly obligation is built from separate **components** — tuition, transport and other charges — then reduced by any discount. For each component and period the system resolves the applicable Contribution structure in this order:

1. **Student-specific structure** (override / concession / transport exemption)
2. **Class structure** for that period
3. **Institution default** (for tuition/transport when no class or student rule applies)

Structures are effective-dated, so historical periods keep the rule that applied at the time.

```
amount_due = tuition + transport + other − discount
```

- Discounts reduce the **tuition** component first, then any remaining balance.
- A structure marked **full exemption** charges nothing for that category (for example a student who does not use transport).
- Transport is charged separately and reported as its own component; it is never folded into tuition, so it can never be double-charged.

### Monthly method

```
obligation = monthly Contribution amount
```

### Class-day method

```
obligation = per-day rate × number of scheduled class days in the period
```

- Class days are stored per class in `scheduled_class_dates`.
- If a period has no scheduled days, no class-day obligation is created.
- A student's class on any date is resolved from `student_class_history`, so historical periods use the class the student was actually in at that time.
- Inactive/transferred students stop accruing obligations after their status date.

### Monthly generation and proration

- **Settings → Monthly generation** creates obligations for a period for every eligible student and records a generation run (students, obligation count, total). Existing obligations are never duplicated.
- The proration policy is configurable: charge a **full month** or **prorate by active days** for students who join or leave mid-month.
- Generated obligations older than the current month are frozen when configuration is rebuilt unless a forced rebuild is requested, so historical months do not silently change.

---

## Academic sessions and promotions

- Every enrollment, Contribution obligation and payment is tagged with an **academic session**. Exactly one session is current at a time; closing a session archives it without deleting any data, and all reports accept a session filter.
- Sessions can be created ahead of time as `planned`, then activated. A session detail page shows expected/collected/outstanding, a component split by month, lifecycle outcomes, and its enrolled students with a class filter.
- **Promotions** are always previewed before they are applied. The preview classifies each student as **promote** (configured next class), **repeat**, **graduate** (final class) or **withdraw**, and any decision or target class can be overridden per student.
- Class progression is **configurable** (Settings → Classes / Promotion): each class has a next class or is marked final. Nothing about progression is hard-coded.
- Applying a batch closes the old enrollment and class history at the target-session start, opens a new enrollment in the target session, and updates the student's current class. Prior classes, sessions and payments are never overwritten.
- Batches are fully reversible (`promotion_batches` + `promotion_records`). A revert is blocked if posted payments already exist in the target session, and it removes the phantom class-history row so history stays truthful. Every action is audited.

---

## Reports and exports

All reports are built once by the backend (`buildDailyReport`, `buildMonthlyReport`, `buildClassWiseReport`, `buildSessionReport`, `buildStudentStatement`) and converted to a single shared document model (`buildReportDocument`). PDF, Excel and CSV are rendered from that same model, so totals cannot drift between the screen and an export.

| Report | Filters | Exports |
| --- | --- | --- |
| Daily collection | date, session, class, method, student, search | PDF, Excel, CSV, print |
| Monthly Contribution | month, session, class, search | PDF, Excel, CSV, print |
| Class-wise | date range, session, class | PDF, Excel, CSV, print |
| Academic session | session, month, class | PDF, Excel, CSV, print |
| Student statement | student, optional date range | PDF, Excel, CSV |

Exporting requires the `reports.export` permission.

---

## Role-based access control

| Permission | Admin | Accountant | Viewer |
| --- | :---: | :---: | :---: |
| `dashboard.view` | ✓ | ✓ | ✓ |
| `students.view` | ✓ | ✓ | ✓ |
| `students.manage` | ✓ | — | — |
| `classes.view` | ✓ | ✓ | ✓ |
| `classes.manage` | ✓ | — | — |
| `sessions.view` | ✓ | ✓ | ✓ |
| `sessions.manage` | ✓ | — | — |
| `promotions.manage` | ✓ | — | — |
| `payments.create` | ✓ | ✓ | — |
| `payments.reverse` | ✓ | — | — |
| `payments.correct` | ✓ | — | — |
| `Contributions.view` | ✓ | ✓ | ✓ |
| `Contributions.manage` | ✓ | — | — |
| `Contributions.generate` | ✓ | ✓ | — |
| `reports.view` | ✓ | ✓ | ✓ |
| `reports.export` | ✓ | ✓ | — |
| `receipts.view` | ✓ | ✓ | ✓ |
| `users.manage` | ✓ | — | — |
| `audit.view` | ✓ | — | — |
| `settings.manage` | ✓ | — | — |

- The administrator role always has full access and cannot be limited.
- Correction and reversal rights are configurable per role in **Users & roles → Roles & permissions**.
- The backend enforces every permission; hiding a UI control is never the only protection.

---

## API overview

Base URL: `/api`

| Group | Representative endpoints |
| --- | --- |
| Auth | `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password` |
| Meta | `GET /meta/public`, `GET /meta/bootstrap` |
| Dashboard | `GET /dashboard/overview`, `GET /dashboard/classes/:id` |
| Search | `GET /search?q=` |
| Classes | `GET /classes`, `POST /classes`, `PUT /classes/:id` (incl. `nextClassId`/`isFinal`), `DELETE /classes/:id`, `GET /classes/:id` |
| Students | `GET /students` (filters incl. `sessionId`), `POST /students`, `GET /students/:id`, `PUT /students/:id`, `POST /students/:id/transfer`, `POST /students/:id/status`, `GET /students/:id/financials`, `GET /students/:id/payments`, `GET /students/:id/statement`, `POST /students/import` |
| Academic sessions | `GET /sessions`, `POST /sessions`, `GET /sessions/:id`, `POST /sessions/:id/activate`, `POST /sessions/:id/close`, `GET /sessions/:id/students`, `GET /sessions/:id/report`, `GET /sessions/:id/report/export` |
| Promotions | `GET /promotions/preview`, `POST /promotions/apply`, `GET /promotions/batches`, `GET /promotions/history`, `POST /promotions/batches/:id/revert` |
| Payments | `POST /payments`, `GET /payments`, `GET /payments/:id`, `POST /payments/:id/reverse`, `POST /payments/:id/correct` |
| Receipts | `GET /receipts`, `GET /receipts/:id`, `GET /receipts/:id/pdf` |
| Reports | `GET /reports/daily`, `GET /reports/monthly`, `GET /reports/class-wise`, `GET /reports/student/:id` (all accept `sessionId` where relevant; `?format=pdf\|excel\|csv`) |
| Contributions | `GET/POST/PUT/DELETE /Contributions/structures` (scope, category, discount, exemption), `GET/POST/DELETE /Contributions/class-days`, `GET /Contributions/Contribution-summary`, `GET /Contributions/generation-runs`, `POST /Contributions/generate` |
| Users & roles | `GET/POST/PUT/DELETE /users`, `POST /users/:id/reset-password`, `GET /roles`, `PUT /roles/:id/permissions` |
| Audit | `GET /audit`, `GET /audit/facets`, `GET /audit/:id` |
| Settings | `GET /settings`, `PUT /settings` |

Errors use a consistent shape:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Please check the submitted values.", "details": [] } }
```

---

## Data model

| Table | Purpose |
| --- | --- |
| `roles`, `users`, `sessions` | RBAC, accounts and server-side sessions |
| `classes` | Dynamic class list with `next_class_id` and `is_final` promotion mapping |
| `students` | Student profile, current class, Contribution method, lifecycle status, transport settings |
| `student_class_history` | Effective-dated class assignment and transfers |
| `student_enrollments` | Per-session enrollment (class, status, outcome) |
| `academic_sessions` | Yearly sessions with start/end dates and one current session |
| `promotion_batches`, `promotion_records` | Applied promotion batches and per-student decisions (reversible) |
| `Contribution_structures` | Class-level and student-level Contribution rules by category and period (tuition/transport/other, discount, exemption) |
| `scheduled_class_dates` | Class-day calendar for per-day Contributions |
| `Contribution_obligations` | Derived per-session expected Contributions split into components |
| `Contribution_generation_runs` | Monthly generation audit (period, counts, total) |
| `payments` | Posted/reversed/corrected transactions, tagged with session |
| `receipts` | Immutable receipt snapshots (active or void) |
| `payment_reversals`, `payment_corrections` | Reversal and correction traceability |
| `audit_logs` | Append-only audit trail |
| `system_settings`, `counters` | Organization settings, generation defaults and document numbering |

Migrations are versioned and idempotent in `server/src/schema.js`. Upgrades add the new tables and columns in place and backfill session tags, so existing data is preserved.

---

## Project structure

```
rec_Contribution management/
├── api/                    Vercel serverless entry point for the Express API
├── client/                 React + Vite + Tailwind frontend (with standalone `vercel.json`)
│   ├── src/
│   │   ├── components/     Layout, UI kit, modals, charts, search, Contribution-structure panel
│   │   ├── context/        Auth and toast providers
│   │   ├── lib/            API client, types, formatting, nav config
│   │   └── pages/          Dashboard, students, classes, sessions, promotions, collection, reports, settings, admin
│   └── dist/               Production build (generated)
├── db/                     Database workspace (`@rec/db`)
│   ├── src/
│   │   ├── index.js        SQLite connection, WAL pragmas and `DB_PATH` resolution
│   │   ├── schema.js       Versioned migrations
│   │   ├── migrate.js      Migration runner
│   │   ├── seed.js         Config-only initializer (no students, payments or Contribution amounts)
│   │   └── backup.js       Database backup helper
│   └── data/               Live SQLite database (`Contribution.db`) and backups
├── scripts/
│   └── deploy-vercel.mjs   Env-only Vercel deploy helper (no secrets in code)
├── server/                 Express backend API (links to `db/`)
│   ├── api/                Vercel serverless entrypoint (`index.js`)
│   ├── src/
│   │   ├── db.js           Re-exports `@rec/db` (`db/src/index.js`)
│   │   ├── routes/         REST route modules (students, sessions, promotions, Contributions, reports, …)
│   │   ├── services/       Contribution engine, effective Contributions, sessions, promotions, payments, reports
│   │   ├── export/         PDF, Excel, CSV document renderers
│   │   └── app.js          App wiring, CORS and static serving
│   └── test/               33-scenario integration suite
├── vercel.json             Vercel build, rewrites, headers and function config
├── .vercelignore           Keeps the live DB, backups and `.env` out of the upload
├── README.md
└── TESTING.md
```

---

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3001` | API / production UI port |
| `HOST` | `0.0.0.0` | Bind address |
| `NODE_ENV` | — | Set to `production` for CSP and origin checks |
| `COOKIE_SECURE` | `false` | Set to `true` behind HTTPS |
| `COOKIE_SAME_SITE` | `lax` | Session cookie policy; use `lax` with the same-origin API proxy |
| `LOG_REQUESTS` | — | Set to `1` to log API requests |
| `APP_ORIGIN` | — | Allowed frontend origin(s) for CORS and write checks (comma-separated) |
| `DATABASE_URL` | — | PostgreSQL/Neon connection string |
| `ADMIN_USERNAME` | — | Initial administrator account username |
| `ADMIN_PASSWORD` | — | Initial administrator account password; private server variable, 12+ characters |

---

## Security notes

- Passwords are hashed with bcrypt (cost 10).
- Sessions are server-side, stored as SHA-256 token hashes, sent in an `httpOnly`, `SameSite=Lax` cookie.
- Login attempts are throttled per IP + username.
- Production mode adds a strict Content Security Policy and same-origin checks for mutating requests.
- Every sensitive action is permission-checked on the server and written to the audit log.
- Deactivating a user revokes their sessions immediately.

For production, run behind HTTPS, set `COOKIE_SECURE=true` and `NODE_ENV=production`, provide private admin environment variables, and back up the PostgreSQL database regularly.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `EADDRINUSE` on 3001 | Stop the existing Node process or set `PORT` to another value |
| UI shows the API JSON at `/` | Build the client (`npm run build`) and restart the server |
| `database is locked` | Ensure only one writer process is running; SQLite WAL allows concurrent readers |
| `better-sqlite3` install fails | Use Node 20.19+ and reinstall dependencies (`npm rebuild better-sqlite3`) |
| Want a clean database again | `npm run db:reset` (deletes and reinitializes `server/data/Contribution.db` with configuration only) |
| Tests fail after changing dates | The seed is date-aware; rerun `npm test`, which creates its own fresh database |

---

## Documentation

- [TESTING.md](./TESTING.md) — the 33-scenario test matrix, how to run it, and the manual UI smoke checklist.
