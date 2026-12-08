# REC Islamabad (JK) — School Fee Collection & Financial Management

A complete, production-oriented fee collection and financial management system for **REC Islamabad (JK)**. It is a real full-stack application — every list, filter, calculation, report, receipt and export is backed by SQLite data and server-side business logic, not mock UI state.

---

## Highlights

- **Real financial engine** — integer-paisa money, atomic payment + receipt + audit writes, idempotency, duplicate protection, reversals and corrections that never delete history.
- **Two fee methods** — fixed monthly fees and per-class-day fees derived from scheduled class dates.
- **Complete workflow** — students, classes, fee structures, fee collection, receipts, daily/monthly/class-wise reports, student statements, users, roles, audit logs and settings.
- **Exports everywhere** — PDF, Excel (`.xlsx`), CSV and print-friendly layouts generated from one shared report model so screen and export totals always match.
- **Role-based access control** — administrator, accountant and report-viewer roles, with configurable correction/reversal rights.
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
npm run db:reset     # create a clean configuration-only server/data/fee.db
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

### Deploy the frontend on Vercel

The repository includes `vercel.json` and an `/api/*` proxy function. Vercel builds and serves the React app, then forwards API requests to the backend URL in `BACKEND_URL`.

The backend must run on a host with persistent storage. This app uses SQLite for student, fee and payment records; Vercel Functions have a read-only filesystem apart from temporary storage, so deploying the SQLite database inside a Vercel Function would not safely preserve financial data across restarts. See [Vercel Functions runtimes](https://vercel.com/docs/functions/runtimes).

1. Deploy the Express backend on a persistent host and attach durable storage for its SQLite database.
2. On that backend, set `DB_PATH` to the database file on the durable volume, `APP_ORIGIN` to the exact Vercel site origin (for example `https://rec-fee-management.vercel.app`), and `COOKIE_SECURE=true`.
3. Import this repository as a Vercel project. Keep the project root at the repository root; `vercel.json` supplies the client build command and output directory.
4. In Vercel project environment variables, set `BACKEND_URL` to the backend origin only (for example `https://rec-fee-api.example.com`, without `/api`). Redeploy after saving it.
5. Initialize the backend database once with the project’s setup process, then configure the admin account and school settings before entering real student or payment data.

`/api/[...path].js` proxies requests through the Vercel site so the browser uses same-origin API and session-cookie requests. `APP_ORIGIN` restricts backend write requests to the configured Vercel site. The sample environment variable names are in [.env.example](./.env.example).

### Run the automated tests

```bash
npm test
```

This seeds an isolated temporary database and runs the 25 end-to-end backend scenarios. See [TESTING.md](./TESTING.md).

---

## Demo accounts

| Role | Username | Password | Access |
| --- | --- | --- | --- |
| Administrator | `admin` | `admin123` | Full access, users, settings, audit, corrections and reversals |
| Accountant / Finance Officer | `accountant` | `accountant123` | Students, collection, receipts, fee viewing, reports and exports |
| Report Viewer | `viewer` | `viewer123` | Read-only dashboards, students, classes, receipts and reports |

> Change these passwords before deploying to a real environment.

---

## Configuration baseline

`npm run db:reset` initializes a clean configuration-only database with no students or payments:

| Item | Value |
| --- | --- |
| Classes | 10 (Class 1–10) |
| Academic session | Current year session (`active`) |
| Fee structures | 10 class-level tuition rules |
| Students & payments | 0 (starts clean) |

---

## Modules

| Module | What it does |
| --- | --- |
| **Dashboard** | Today/month collection, outstanding balance, active students, 14-day trend, daily chart, class performance cards, recent payments |
| **Students** | Search, filter by class/status, pagination, add/edit, transfer classes, activate/deactivate, view profile, obligations, ledger and statement |
| **Classes** | Class list with month collection, outstanding and student counts; class detail with fee performance |
| **Fee collection** | Student picker, live balance preview, amount/method/reference/remarks, duplicate confirmation, receipt success panel |
| **Receipts** | Every receipt including voided ones; searchable list, receipt detail, print layout, PDF download |
| **Fee structure** | Overview, class/student structures, monthly vs class-day methods, student overrides, scheduled class days |
| **Daily report** | Posted payments for a date, class and method breakdowns, PDF/Excel/CSV/print |
| **Monthly report** | Month expected/collected/outstanding, cumulative outstanding, class summary, per-student detail, exports |
| **Class-wise report** | Date-range comparison by class with de-duplicated grand totals and student detail, exports |
| **Users & roles** | Create/edit users, reset passwords, deactivate, edit role permissions (including correction/reversal rights) |
| **Audit logs** | Append-only trail with filters, facets, before/after JSON detail |
| **Settings** | Organization identity, currency, receipt/transaction prefixes, report footer |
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

- Fee obligations are derived on the server from fee structures and scheduled class days.
- The client never computes balances, totals or report figures; it renders API values.
- Obligations are recalculated lazily when fee configuration, class assignment, admission or status changes. Payments never reference obligations directly, so recalculation is safe.

---

## Fee calculation

For each student and period the system resolves the applicable fee configuration in this order:

1. **Student-specific fee structure** (concession/override)
2. **Class fee structure** for that period
3. **Legacy per-student default** (`monthly_fee_paisa` or `class_day_rate_paisa`)

### Monthly method

```
obligation = monthly fee amount
```

### Class-day method

```
obligation = per-day rate × number of scheduled class days in the period
```

- Class days are stored per class in `scheduled_class_dates`.
- If a period has no scheduled days, no class-day obligation is created.
- A student's class on any date is resolved from `student_class_history`, so historical periods use the class the student was actually in at that time.
- Inactive/transferred students stop accruing obligations after their status date.

---

## Reports and exports

All reports are built once by the backend (`buildDailyReport`, `buildMonthlyReport`, `buildClassWiseReport`, `buildStudentStatement`) and converted to a single shared document model (`buildReportDocument`). PDF, Excel and CSV are rendered from that same model, so totals cannot drift between the screen and an export.

| Report | Filters | Exports |
| --- | --- | --- |
| Daily collection | date, class, method, student, search | PDF, Excel, CSV, print |
| Monthly fee | month, class, search | PDF, Excel, CSV, print |
| Class-wise | date range, class | PDF, Excel, CSV, print |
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
| `payments.create` | ✓ | ✓ | — |
| `payments.reverse` | ✓ | — | — |
| `payments.correct` | ✓ | — | — |
| `fees.view` | ✓ | ✓ | — |
| `fees.manage` | ✓ | — | — |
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
| Classes | `GET /classes`, `POST /classes`, `PUT /classes/:id`, `DELETE /classes/:id`, `GET /classes/:id` |
| Students | `GET /students`, `POST /students`, `GET /students/:id`, `PUT /students/:id`, `POST /students/:id/transfer`, `POST /students/:id/status`, `GET /students/:id/financials`, `GET /students/:id/payments`, `GET /students/:id/statement` |
| Payments | `POST /payments`, `GET /payments`, `GET /payments/:id`, `POST /payments/:id/reverse`, `POST /payments/:id/correct` |
| Receipts | `GET /receipts`, `GET /receipts/:id`, `GET /receipts/:id/pdf` |
| Reports | `GET /reports/daily`, `GET /reports/monthly`, `GET /reports/class-wise`, `GET /reports/student/:id` (`?format=pdf\|excel\|csv`) |
| Fees | `GET/POST/PUT/DELETE /fees/structures`, `GET/POST/DELETE /fees/class-days`, `GET /fees/fee-summary` |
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
| `classes` | Dynamic class list (10 seeded) |
| `students` | Student profile, current class, fee method, status |
| `student_class_history` | Effective-dated class assignment and transfers |
| `fee_structures` | Class-level and student-level fee rules by period |
| `scheduled_class_dates` | Class-day calendar for per-day fees |
| `fee_obligations` | Derived expected fees per student per period |
| `payments` | Posted/reversed/corrected transactions |
| `receipts` | Immutable receipt snapshots (active or void) |
| `payment_reversals`, `payment_corrections` | Reversal and correction traceability |
| `audit_logs` | Append-only audit trail |
| `system_settings`, `counters` | Organization settings and document numbering |

Migrations are versioned and idempotent in `server/src/schema.js`.

---

## Project structure

```
rec_fee management/
├── client/                 React + Vite + Tailwind frontend
│   ├── src/
│   │   ├── components/     Layout, UI kit, modals, charts, search
│   │   ├── context/        Auth and toast providers
│   │   ├── lib/            API client, types, formatting, nav config
│   │   └── pages/          Dashboard, students, classes, collection, reports, admin
│   └── dist/               Production build (generated)
├── server/                 Express + SQLite backend
│   ├── src/
│   │   ├── routes/         REST route modules
│   │   ├── services/       Fee engine, payments, reports
│   │   ├── export/         PDF, Excel, CSV document renderers
│   │   ├── schema.js       Migrations
│   │   ├── seed.js         Configuration initializer (roles, users, classes, settings)
│   │   └── app.js          App wiring and static serving
│   └── test/               25-scenario integration suite
├── README.md
└── TESTING.md
```

---

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3001` | API / production UI port |
| `HOST` | `0.0.0.0` | Bind address |
| `DB_PATH` | `server/data/fee.db` | SQLite database file (use `:memory:` for ephemeral runs) |
| `NODE_ENV` | — | Set to `production` for CSP and origin checks |
| `COOKIE_SECURE` | `false` | Set to `true` behind HTTPS |
| `LOG_REQUESTS` | — | Set to `1` to log API requests |

---

## Security notes

- Passwords are hashed with bcrypt (cost 10).
- Sessions are server-side, stored as SHA-256 token hashes, sent in an `httpOnly`, `SameSite=Lax` cookie.
- Login attempts are throttled per IP + username.
- Production mode adds a strict Content Security Policy and same-origin checks for mutating requests.
- Every sensitive action is permission-checked on the server and written to the audit log.
- Deactivating a user revokes their sessions immediately.

For production, run behind HTTPS, set `COOKIE_SECURE=true`, set `NODE_ENV=production`, change all demo passwords, and back up the SQLite database regularly.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `EADDRINUSE` on 3001 | Stop the existing Node process or set `PORT` to another value |
| UI shows the API JSON at `/` | Build the client (`npm run build`) and restart the server |
| `database is locked` | Ensure only one writer process is running; SQLite WAL allows concurrent readers |
| `better-sqlite3` install fails | Use Node 20.19+ and reinstall dependencies (`npm rebuild better-sqlite3`) |
| Want a clean database again | `npm run db:reset` (deletes and reinitializes `server/data/fee.db` with configuration only) |
| Tests fail after changing dates | The seed is date-aware; rerun `npm test`, which creates its own fresh database |

---

## Documentation

- [TESTING.md](./TESTING.md) — the 25-scenario test matrix, how to run it, and the manual UI smoke checklist.
