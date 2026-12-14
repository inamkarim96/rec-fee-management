# Testing Documentation

This document describes how the REC Contribution Management system is tested, the 33 automated scenarios, the manual UI smoke checklist, and the financial invariants that must hold after every change.

---

## 1. Test strategy

The backend suite is an **HTTP-level integration test**, not a unit test with mocks. For every run it:

1. Creates a temporary SQLite database in the OS temp directory.
2. Runs `server/test/seed-demo.js` in a separate Node process to build deterministic test fixtures (classes, students, Contribution structures, class days, payments, receipts, reversals, corrections, audit entries).
3. Starts the real Express application on an ephemeral port.
4. Exercises the API through `fetch` with real session cookies.
5. Asserts on HTTP status codes, response shapes, money values, report reconciliation and audit rows.
6. Closes the server, closes the database and deletes the temporary directory.

Because the database is isolated and freshly seeded, the suite never touches the developer's `server/data/Contribution.db` and can be run repeatedly.

### Run the suite

```bash
npm test
```

Expected result:

```
tests 33
pass 33
fail 0
```

The command is defined in the root `package.json` and runs `server/test/scenarios.test.js` with `node --test --test-concurrency=1`.

---

## 2. Automated scenario matrix

| # | Scenario | What is verified |
| --- | --- | --- |
| 01 | Health endpoint | `/api/health` returns `ok: true` and the service name |
| 02 | Valid login | Correct credentials return a user and set an `httpOnly`, `SameSite=Lax` `rec_session` cookie; `/auth/me` works |
| 03 | Invalid login | Wrong password returns `401 INVALID_CREDENTIALS` and writes an `auth.login_failed` audit row |
| 04 | Anonymous access | Students, dashboard, payments and audit endpoints return `401` without a session |
| 05 | Viewer RBAC | Viewer can read students/reports/receipts; cannot create payments, view audit, manage users/settings or export reports |
| 06 | Accountant RBAC | Accountant can record a payment; cannot reverse/correct, view audit, manage users or change settings |
| 07 | Bootstrap metadata | 10 classes, 4 payment methods, full permission list, business date, current period and public organization metadata |
| 08 | Money precision | Rupee strings (`1,250.50`, `0.01`, `999999.99`, numbers) convert to integer paisa; 3-decimal, negative and text amounts are rejected |
| 09 | Student creation | Creates a student; duplicate registration returns `409`; future admission returns `422`; `student.create` is audited |
| 10 | Student listing | Pagination, registration search and class filter return the expected rows and totals |
| 11 | Student financials | Detail exposes one obligation, class history, empty ledger and correct unpaid balances |
| 12 | Monthly Contribution calculation | The obligation equals the applicable class monthly Contribution structure for the current period |
| 13 | Class-day Contribution calculation | The obligation equals the class-day rate × scheduled class days in the period |
| 14 | Payment recording | A payment creates a posted payment, active receipt, snapshot, balance update and `payment.create` audit row atomically |
| 15 | Idempotency | Repeating the same idempotency key returns the original payment with `duplicate: true` and does not increase the payment count |
| 16 | Duplicate protection | A similar payment within the window returns `409 POSSIBLE_DUPLICATE`; `confirmDuplicate: true` allows it |
| 17 | Payment validation | Zero amount, three-decimal amount, future date and class mismatch are all rejected with the right codes |
| 18 | Reversal | Reversal marks the payment `reversed`, voids the receipt, restores the student balance, blocks a second reversal and audits the reason |
| 19 | Correction | Correction marks the original `corrected`, voids its receipt, creates a linked replacement payment and active receipt, updates the balance, blocks re-correction and audits both sides |
| 20 | Receipts | Listing works, active and void receipts remain retrievable, and both render valid PDFs (`%PDF`) |
| 21 | Daily report | Totals reconcile with posted payments for the day; class and method breakdowns sum to the grand total; voided payments are excluded; PDF, Excel and CSV exports are valid |
| 22 | Monthly report | Expected, collected and outstanding totals reconcile with the student rows and class summary; class student counts sum without double-counting; all three exports are valid |
| 23 | Class-wise report | Grand totals equal the sum of class rows; student totals are de-duplicated; all three exports are valid |
| 24 | Audit trail | Audit contains login, student, payment, reversal and correction actions; action filters work; facets work; detail includes before/after values and reason |
| 25 | Settings, users, roles, search | Settings update and affect new document prefixes; user create/login/reset/deactivate lifecycle; session revocation; admin-role immutability; self-lockout protection; global search by student and transaction number; short-query rejection |
| 26 | Academic sessions | Create, activate, close and report a session; one current session at a time; session financial totals and lifecycle outcomes |
| 27 | Monthly Contribution generation | A generation run is recorded with student/obligation counts and total; duplicate obligations are prevented; component totals are preserved |
| 28 | Effective Contribution resolution | Student override → class structure → institution default precedence; transport/discount/exemption components resolve to a balanced total |
| 29 | CSV student import | Valid rows import; duplicate registration numbers and invalid rows are reported per line without aborting the batch |
| 30 | Promotion preview/apply/revert | Preview classifies promote/repeat/graduate/withdraw; apply opens new-session enrollments and preserves history; revert restores prior class/enrollment and leaves no phantom class-history row |
| 31 | Smart student autocomplete | Autocomplete/options filter by class and active session, match partial name, registration number (case-insensitive), optional father name, and tolerate spacing/spelling variants |
| 32 | Quick Contribution Collection | Auto-filled financials show session and current-month expected/paid; partial payments (cash default, bank), idempotency, collector attribution and receipts update student ledger, daily, monthly and class-wise reports by the exact amounts |
| 33 | Quick Pay Transport | Transport-only autocomplete excludes students without transport; a student custom rate overrides the class transport rule; clearing the custom rate falls back to the class rate; component expected/remaining balances reflect the active rule |

### Mapping to requirements

| Requirement area | Covered by scenarios |
| --- | --- |
| Authentication and sessions | 02, 03, 04 |
| RBAC and configurable rights | 05, 06, 25 |
| Students and classes | 07, 09, 10, 11, 29, 31 |
| Contribution calculation (monthly and class-day) | 12, 13, 28, 33 |
| Contribution collection and receipts | 14, 15, 16, 17, 20, 32 |
| Corrections and reversals | 18, 19, 24 |
| Reports and exports | 21, 22, 23, 26, 32 |
| Audit and compliance | 03, 09, 14, 18, 19, 24 |
| Administration and settings | 25 |
| Money precision and validation | 08, 17 |
| Academic sessions and promotion | 26, 30 |
| Monthly generation and effective Contributions | 27, 28, 33 |
| Search and quick collection | 31, 32, 33 |

---

## 3. Financial invariants verified

The suite asserts these invariants, directly or indirectly:

1. **Integer money** — every stored amount is an integer number of paisa.
2. **Atomicity** — a payment cannot exist without its receipt and audit row.
3. **Idempotency** — a repeated request never creates a second payment.
4. **No double-charging** — similar payments require explicit confirmation.
5. **Balance correctness** — after a payment, `paid` increases and `outstanding` decreases by exactly the payment amount.
6. **Reversal correctness** — after a reversal, the payment is excluded from paid totals and the receipt is void.
7. **Correction correctness** — the replacement amount is used in balances; the original remains visible with status `corrected`.
8. **Report reconciliation** — report totals equal the sum of their detail rows and the underlying posted payments.
9. **De-duplication** — class-wise and monthly grand totals do not double-count students or money.
10. **History preservation** — voided receipts, reversed payments and corrected originals remain retrievable.
11. **Audit completeness** — every sensitive action has an audit row with actor, action, entity, values and reason where applicable.

---

## 4. Manual UI smoke checklist

The automated suite covers the backend. The following UI flows were exercised in a production build served by Express on `http://localhost:3001`.

### Authentication

- [x] Sign-in page renders with demo account shortcuts.
- [x] Admin, accountant and viewer can sign in.
- [x] Invalid credentials show an inline error.
- [x] Sign-out returns to the login page.
- [x] Session persists across a page refresh.

### Navigation and layout

- [x] Responsive sidebar on desktop, drawer on mobile.
- [x] Top bar shows the current page title and business date.
- [x] `Ctrl/Cmd + K` opens the global search palette.
- [x] Permission-gated navigation hides pages the role cannot access.
- [x] Direct navigation to a forbidden page shows the access-restricted screen.
- [x] Unknown routes show the not-found screen.

### Pages

- [x] **Dashboard** — KPI cards, 14-day trend, daily chart, class cards, recent payments.
- [x] **Students** — search, class filter, session filter, status filter, pagination, add/edit modal, status change, transfer, Excel/CSV import with per-row error display.
- [x] **Student detail** — profile, transport status, Contribution override, obligations, ledger, class history, academic (session) history, promotion history, statement, payment actions.
- [x] **Classes** — list, add/edit, next-class mapping, final-class flag, class detail.
- [x] **Academic sessions** — list with expected/collected/outstanding, create session, activate, close, open session detail.
- [x] **Session detail** — KPIs, lifecycle outcomes, monthly breakdown with component split, students tab with class filter, PDF/Excel/CSV exports.
- [x] **Promotions** — session pair selection, preview (promote/repeat/graduate/withdraw), per-student overrides, apply batch, history and guarded revert.
- [x] **Contribution collection** — class filter, smart student autocomplete (partial name, reg no, father name, spelling-tolerant), live balance preview, payment submission with idempotency, duplicate confirmation, collector attribution, receipt success panel.
- [x] **Quick Pay Transport** — transport-only student search, custom transport rate override, fallback to class transport rule, component balance display.
- [x] **Receipts** — list, filters, receipt detail, print layout, PDF download.
- [x] **Contribution structure** — overview, structures tab (tuition/transport/other, discounts, exemptions), class-days tab, add/edit/delete modals.
- [x] **Daily report** — date/session/class/method filters, breakdowns, exports.
- [x] **Monthly report** — month/session/class filters, summary, class summary, student rows, exports.
- [x] **Class-wise report** — date range/session/class filters, totals, detail, exports.
- [x] **Users & roles** — user list, add/edit, reset password, deactivate, role permission editor.
- [x] **Audit logs** — filters, facets, detail modal with before/after JSON.
- [x] **Settings** — 10 tabs: General, Academic sessions, Classes, Promotion, Tuition Contributions, Transport Contributions, Student Contributions, Discounts & exemptions, Monthly generation, Permissions; save and reload.

### Responsive and print

- [x] Tables scroll horizontally on narrow screens.
- [x] Modals fit the viewport and close on backdrop click/Escape.
- [x] Receipt print layout hides the sidebar and top bar (`no-print`).
- [x] Export buttons download files with sensible names.

---

## 5. API smoke checklist

These calls were also verified manually against the running server:

| Check | Result |
| --- | --- |
| `GET /api/health` | `200 { ok: true }` |
| `POST /api/auth/login` | Sets `rec_session`; returns user |
| `GET /api/meta/bootstrap` | 10 classes, payment methods, today, current period |
| `GET /api/dashboard/overview` | KPIs, class cards, trends |
| `GET /api/students?page=1&pageSize=5` | Paged students with Contribution status |
| `GET /api/students/autocomplete?classId=…&search=…&transportOnly=1` | Smart, class/session-scoped student autocomplete |
| `GET /api/students/:id/financials` | Expected, paid, outstanding, status |
| `GET /api/reports/daily?date=…` | Summary, rows, class and method breakdowns |
| `GET /api/reports/monthly?month=…` | Summary, class summary, student rows |
| `GET /api/reports/class-wise?from=…&to=…` | Classes, totals, detail |
| `GET /api/receipts/:id/pdf` | `%PDF` document |
| `GET /api/reports/daily?format=pdf\|excel\|csv` | Valid PDF, XLSX (`PK`), UTF-8 CSV |
| `GET /api/audit` | Paged audit rows and facets |
| `GET /api/Contributions/Contribution-summary?month=…` | Per-class structures and totals |
| `GET /api/Contributions/structures?category=tuition` | Tuition structures by scope |
| `GET /api/sessions` | Session list with financial rollups |
| `POST /api/sessions` | Creates a planned session (`201`) |
| `GET /api/sessions/:id/report` | Monthly and class breakdown with lifecycle counts |
| `GET /api/sessions/:id/report/export?format=pdf\|excel\|csv` | Valid session report in all formats |
| `GET /api/promotions/preview?fromSessionId=…&toSessionId=…` | Classified promotion preview |
| `POST /api/promotions/apply` | Applies a batch (`201`) and preserves history |
| `POST /api/promotions/batches/:id/revert` | Reverts a batch (`200`); blocked when target-session payments exist |
| `POST /api/Contributions/generate` | Records a generation run; prevents duplicate obligations |
| `POST /api/students/import` | Bulk CSV/XLSX import with per-row results |

---

## 6. Seed baseline used by the suite

The test fixture (`server/test/seed-demo.js`) is deterministic for a given business date and adds the base class Contribution structures the production config-only seed intentionally omits. At the time of writing (December 2026) the fixture database contained:

| Metric | Value |
| --- | --- |
| Classes | 10 |
| Students | 80 (78 active) |
| Contribution structures | 13 |
| Scheduled class days | ~164 |
| Posted payments | ~470 |
| Total payment rows | ~473 (including reversed/corrected originals) |
| Receipts | ~473 (2 voided) |
| Expected Contributions | Rs ~2,855,600 |
| Collected | Rs ~1,489,000 |
| Outstanding | Rs ~1,366,500 |
| Audit rows | 475+ |

The exact payment counts can shift by a few rows with the calendar date, so tests assert relationships (reconciliation, status transitions) rather than hard-coded totals.

---

## 7. Adding new tests

1. Add a `test('NN · Scenario name', async () => { … })` block to `server/test/scenarios.test.js`.
2. Use the shared clients (`state.admin`, `state.accountant`, `state.viewer`) or `loginAs()` for a new session.
3. Use `assertError(result, status, code)` for expected failures.
4. Keep tests independent where possible; if a test depends on a previous one, name it explicitly and store shared data on `state`.
5. Run `npm test` from the repository root.

For UI end-to-end automation, the current suite intentionally stops at HTTP level; a Playwright/Cypress layer can be added later without changing the backend tests.

---

## 8. Known limitations

- The automated suite covers the backend and document generation. UI flows are smoke-tested manually rather than through a browser automation framework.
- The seed is date-aware; totals in this document are illustrative and may shift slightly with the current month.
- SQLite is a single-writer database. The system is designed for a single school deployment behind one Node process; horizontal scaling would require a different database.
- Demo passwords must be changed before production use.
