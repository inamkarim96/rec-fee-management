# REC Contribution Management — User Manual

**System version:** 2.0.0  
**Manual last reviewed:** 17 December 2026  
**Language:** English

---

## About this manual

This manual explains how to use every part of the REC Contribution Management system, including the left sidebar, each module, and the administrator controls that decide which sidebar items are active for each role.

It is written for school staff who use the application:

- Administrators
- Team Leads and Deputy Team Leads
- Finance users
- Accountants / Finance Officers
- Report Viewers and other read-only users

> **Important:** The application is permission-driven. The administrator activates or deactivates each sidebar item for a role by granting or removing the matching permission. There is no separate on/off switch for a menu item outside role permissions. See [Section 2.4](#24-how-the-administrator-activates-or-deactivates-sidebar-items).

### Conventions used

- **Bold** text is a button, tab, field, or page name you will see on screen.
- `Monospace` text is a value or code, such as `REC-2026-001`.
- **Who can do this** notes show the permission normally required.
- **Tip** and **Warning** boxes highlight useful or irreversible actions.
- “Current session” means the academic session marked active.
- “Contribution” means a fee or charge recorded against a student. The system stores money in integer paisa, so amounts never suffer floating-point rounding.

---

## Table of contents

1. [Introduction](#1-introduction)
2. [Getting started and the left sidebar](#2-getting-started-and-the-left-sidebar)
3. [Roles and permissions](#3-roles-and-permissions)
4. [Dashboard](#4-dashboard)
5. [Students](#5-students)
6. [Transport Students and transport contributions](#6-transport-students-and-transport-contributions)
7. [Classes](#7-classes)
8. [Academic Sessions](#8-academic-sessions)
9. [Promotions](#9-promotions)
10. [Contribution Structure](#10-contribution-structure)
11. [Quick Contribution Collection](#11-quick-contribution-collection)
12. [Receipts](#12-receipts)
13. [Reports and exports](#13-reports-and-exports)
14. [Corrections and reversals](#14-corrections-and-reversals)
15. [Users and Roles (Administrator)](#15-users-and-roles-administrator)
16. [Settings (Administrator)](#16-settings-administrator)
17. [Audit Logs](#17-audit-logs)
18. [Troubleshooting and FAQ](#18-troubleshooting-and-faq)
19. [Appendix](#19-appendix)

---

## 1. Introduction

### 1.1 What the system does

REC Contribution Management records and reports every contribution collected from students. It covers the complete financial lifecycle:

- Student admission, registration numbers, class placement, and status changes.
- Transport opt-in, vans, and transport contribution rates.
- Class contribution structures, student overrides, discounts, and exemptions.
- Monthly obligation generation and per-class-day contributions.
- Payment collection with receipts, duplicate protection, reversals, and corrections.
- Daily, monthly, class-wise, and student-statement reporting with PDF, Excel, CSV, and print output.
- Academic sessions, promotions, repeats, graduations, and withdrawals.
- Users, roles, permissions, login security, settings, and an append-only audit trail.

### 1.2 Key concepts

| Term | Meaning |
| --- | --- |
| **Contribution** | A charge or payment for tuition, transport, or another category. |
| **Obligation** | The amount a student is expected to pay for a month or class-day period. |
| **Receipt** | The document issued when a payment is posted. Every payment creates a receipt. |
| **Transaction** | The financial entry behind a payment, identified by a transaction number. |
| **Ledger / Payment history** | The full list of payments recorded for a student. |
| **Statement** | A downloadable summary of a student’s contributions and payments. |
| **Academic session** | A school year. Exactly one session is current at a time. |
| **Promotion** | Moving students from one session/class to the next, or graduating, repeating, or withdrawing them. |
| **Registration number** | The permanent student identifier, in the form `REC-YYYY-NNN`. |
| **Paisa / PKR** | Money is stored as integer paisa (1 PKR = 100 paisa) and displayed in PKR. |
| **Posted payment** | A payment that counts toward collection totals. Reversed and corrected payments do not. |
| **Void receipt** | A receipt kept for audit after its payment was reversed or corrected. It is never deleted. |

### 1.3 What the system never does

- It never deletes payment, receipt, or audit history. Reversals and corrections preserve the original entry.
- It never silently changes historical obligations when you edit current settings.
- It never allows two students to share the same registration number.
- It never allows a user to see or use a module their role does not permit, even by typing the URL directly.

---

## 2. Getting started and the left sidebar

### 2.1 Supported access

Use a current version of Chrome, Edge, Firefox, or Safari on a desktop, tablet, or phone. The interface adapts to small screens:

- On desktop, the left sidebar is always visible.
- On mobile, tap the **menu** icon to open the sidebar as a drawer.
- A bottom navigation bar provides quick access to the most-used pages on mobile.

### 2.2 Signing in

1. Open the application URL provided by your administrator.
2. Enter your **Username** and **Password**.
3. Select **Sign in**.

If Google Sign-In is configured, you can instead:

1. Select the Google button.
2. Choose the Gmail account that your administrator linked to your staff account.
3. The system signs you in automatically.

> **Note:** A Gmail account must be authorized by the administrator before Google Sign-In works. Unauthorized Gmail addresses are rejected and counted toward the login-security block described below.

Your session lasts up to **7 days**. You can sign out at any time from the account menu at the bottom of the sidebar.

### 2.3 The left sidebar at a glance

The sidebar is grouped into five sections. Each item is shown only when your role has the matching permission.

| Section | Menu item | What it is for | Permission required |
| --- | --- | --- | --- |
| **Overview** | Dashboard | Collection KPIs, trends, class and van performance, recent payments. | `dashboard.view` |
| **Students** | Students | Student list, search, add, edit, import, status changes, profiles. | `students.view` |
| **Students** | Transport Students | Only students who opted in to transport, with van and transport rate. | `students.view` |
| **Students** | Classes | Class list, class performance, add/edit/deactivate classes. | `classes.view` |
| **Students** | Academic Sessions | Create, activate, and close yearly sessions; session history. | `sessions.view` |
| **Students** | Promotions | Preview and apply promotions between sessions; revert batches. | `promotions.manage` |
| **Finance** | Quick Contribution Collection | Find a student, verify balance, and record a payment. | `payments.create` |
| **Finance** | Receipts | Search receipts, open details, print or download PDF. | `receipts.view` |
| **Finance** | Contribution Structure | Class/student contribution rules, discounts, exemptions, class days. | `fees.view` |
| **Reports** | Daily Collection | Every posted payment for one day, with breakdowns. | `reports.view` |
| **Reports** | Monthly Report | Expected, collected, outstanding, and per-student detail for a month. | `reports.view` |
| **Reports** | Class-wise Report | Compare classes over any date range. | `reports.view` |
| **Administration** | Users & Roles | Staff accounts, roles, permissions, login security unlocks. | `users.manage` |
| **Administration** | Audit Logs | Permanent trail of important actions. | `audit.view` |
| **Administration** | Settings | Organization, sessions, classes, promotion, contributions, generation, permissions. | `settings.manage` |

> **Section headers disappear too.** If a role has no permission for any item in a section, the whole section heading is hidden. For example, a role without `users.manage`, `audit.view`, or `settings.manage` will not see the **Administration** section at all.

### 2.4 How the administrator activates or deactivates sidebar items

The administrator controls the sidebar through **role permissions**. This is the activation/deactivation mechanism for every menu item.

**To activate or deactivate a sidebar item for a role:**

1. Sign in as an **Administrator**.
2. Open **Users & Roles**.
3. Select the **Roles & permissions** tab.
4. Find the role you want to change and select **Edit permissions**.
5. In the permission picker, select or clear the permission that matches the menu item.
6. Select **Save permissions**.

The change takes effect immediately on the server. Users with that role see the updated sidebar on their next page load or sign-in.

**Common mappings:**

| To show or hide… | Grant or remove… |
| --- | --- |
| Dashboard | `dashboard.view` |
| Students and Transport Students | `students.view` |
| Add/edit/transfer/deactivate students | `students.manage` |
| Classes | `classes.view` |
| Add/edit/deactivate classes | `classes.manage` |
| Academic Sessions | `sessions.view` |
| Create/activate/close sessions | `sessions.manage` |
| Promotions | `promotions.manage` |
| Quick Contribution Collection | `payments.create` |
| Correct a payment | `payments.correct` |
| Reverse a payment | `payments.reverse` |
| Contribution Structure | `fees.view` |
| Manage structures and class days | `fees.manage` |
| Generate monthly obligations | `fees.generate` |
| Receipts | `receipts.view` |
| Daily, Monthly, Class-wise reports | `reports.view` |
| PDF, Excel, CSV, and Print buttons | `reports.export` |
| Users & Roles | `users.manage` |
| Audit Logs | `audit.view` |
| Settings | `settings.manage` |

**Important behaviour:**

- The **Administrator** role always has every permission and cannot be reduced. Its card shows **Full access** and has no **Edit permissions** button.
- A user’s sidebar is the combination of the permissions of the role assigned to them in **Users & Roles → Users**.
- If you remove a permission, the menu item disappears. If the user types the page URL directly, the system shows the **Access restricted** page instead.
- To deactivate a person entirely, do not remove permissions one by one. Open **Users & Roles → Users** and deactivate the account, which also revokes their active sessions.
- **Settings → Permissions** is a reference list of every permission and its module. It does not toggle anything; use **Users & Roles → Roles & permissions** to make changes.

### 2.5 Global search

Press **Ctrl + K** (Windows/Linux) or **Cmd + K** (Mac), or select the search field in the top bar.

- Type at least 2 characters.
- Results include students, payments, and classes.
- Select a result to open the student profile, the receipt list filtered to that transaction, or the class page.
- Press **Esc** to close the search.

### 2.6 Signing out

1. Open the account menu at the bottom of the sidebar.
2. Select **Sign out**.

Always sign out on shared computers.

### 2.7 Login security and temporary blocks

The system protects accounts and the school network from repeated failed or unauthorized sign-in attempts.

**Default policy:**

- **5 failed attempts** block the targeted username or Gmail address for **15 minutes**.
- Repeated blocks escalate automatically, doubling each time up to a maximum of **24 hours**.
- **IP addresses** are also tracked, but with a **4× higher threshold** so one person’s mistakes do not lock an entire shared school or office network.

**What you will see:**

- After the threshold is reached, the sign-in page shows a red message with a live countdown, for example: “Try again in 14:59.”
- The **Sign in** button is disabled until the countdown ends.
- The response uses HTTP `429` with the code `ACCOUNT_TEMPORARILY_BLOCKED` and a `Retry-After` value.

**What to do:**

1. Wait for the countdown to finish and try again with the correct password.
2. If you cannot wait, contact an administrator.
3. An administrator can open **Users & Roles → Login security** and select **Unlock** on the blocked username, email, or IP record.

**Administrator configuration:**

1. Open **Settings → General**.
2. Find the **Login security** panel.
3. Set **Failed attempts before block** (1–100).
4. Set **Block duration (minutes)** (1–1440).
5. Select **Save settings**.

> **Tip:** The IP threshold is always four times the configured username/email threshold. If you set 5 attempts, an IP blocks after 20 failed attempts from that network.

> **Security note:** Failed attempts, unauthorized Gmail attempts, disabled accounts, and invalid Google tokens all count toward the block. Successful sign-in clears the username and email counters; IP counters are intentionally not cleared on success.

---

## 3. Roles and permissions

### 3.1 Default roles

The system is seeded with the following roles. An administrator may edit their permissions later, so treat this as the default starting point.

| Role | Typical use |
| --- | --- |
| **Administrator** | Full system access, users, settings, audit logs. Always full access. |
| **Team Lead** | Full operational access to students, contributions, payments, sessions, promotions, reports, and audit history. |
| **Deputy Team Lead** | Same as Team Lead but without payment reversal and audit access. |
| **Finance** | Collection, correction, contribution structures, generation, receipts, and financial reports. No session management, promotions, or audit. |
| **Accountant / Finance Officer** | Day-to-day collection, students, receipts, sessions, and reports. No corrections, reversals, structure changes, or generation. |
| **Other** | Read-only access to students, contributions, sessions, receipts, and reports. |
| **Report Viewer** | Read-only dashboards and reports. |

### 3.2 Default permission matrix

`✓` means the role has the permission by default. Administrators can change non-admin roles at any time.

| Permission | Admin | Team Lead | Deputy | Finance | Accountant | Other | Viewer |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `dashboard.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `students.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `students.manage` | ✓ | ✓ | ✓ | ✓ | ✓ | — | — |
| `classes.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `classes.manage` | ✓ | ✓ | ✓ | — | — | — | — |
| `payments.create` | ✓ | ✓ | ✓ | ✓ | ✓ | — | — |
| `payments.correct` | ✓ | ✓ | ✓ | ✓ | — | — | — |
| `payments.reverse` | ✓ | ✓ | — | — | — | — | — |
| `sessions.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `sessions.manage` | ✓ | ✓ | ✓ | — | — | — | — |
| `promotions.manage` | ✓ | ✓ | ✓ | — | — | — | — |
| `fees.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `fees.manage` | ✓ | ✓ | ✓ | ✓ | — | — | — |
| `fees.generate` | ✓ | ✓ | ✓ | ✓ | — | — | — |
| `reports.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `reports.export` | ✓ | ✓ | ✓ | ✓ | ✓ | — | — |
| `receipts.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `users.manage` | ✓ | — | — | — | — | — | — |
| `audit.view` | ✓ | ✓ | — | — | — | — | — |
| `settings.manage` | ✓ | — | — | — | — | — | — |

### 3.3 What happens when you lack permission

- The sidebar item is hidden.
- Direct URL access shows the **Access restricted** page.
- Action buttons inside a page are hidden or disabled. For example, a user with `students.view` but not `students.manage` can browse students but cannot add, edit, or change status.
- Export and print buttons appear only with `reports.export`.
- Reverse and correct actions appear only with `payments.reverse` and `payments.correct`.

> **Who can do this:** Only an Administrator can change roles and permissions.

---

## 4. Dashboard

**Permission:** `dashboard.view`

The Dashboard is the home page and the fastest way to see the school’s financial position.

### 4.1 Filters

At the top of the page:

- **Date** — the reference day for “today’s collection”.
- **Month** — the month used for monthly KPIs and charts.
- **Academic session** — optionally limit the view to one session; “All sessions” is the default.
- **Collect contributions** — a shortcut to Quick Contribution Collection, shown only with `payments.create`.

### 4.2 KPI cards

The first row shows:

- **Today’s collection** — amount, transaction count, and number of students.
- **Monthly collection** — amount, transaction count, and number of students for the selected month.
- **Outstanding balance** — net of overpayment.
- **Active students** — with class and total student counts.

The second row shows lifecycle counts for the period:

- **Newly registered**
- **Promoted**
- **Graduated**
- **Withdrawn** — including transferred students; history is kept.

### 4.3 Panels and charts

- **Collection trend** — the last 14 days of posted payments.
- **Overall position** — lifetime contribution position, including this year, active receipts, paid students, and inactive students.
- **Daily collection** — posted payments by day for the selected month.
- **Class and van performance** — month expected, collected, and outstanding for each class and each transport van.
- **Recent payments** — the latest transactions across all classes.

> **Note:** Only **posted** payments count. Reversed and corrected payments are excluded, and voided receipts are excluded from active-receipt counts.

> **Tip:** Van performance is shown on the Dashboard for operational visibility, but van breakdowns are intentionally excluded from downloadable PDF and Excel reports.

---

## 5. Students

**Permission:** `students.view` to browse; `students.manage` to add, edit, import, transfer, or change status.

### 5.1 Student list

The **Students** page shows every student with their contribution position.

**Columns include:**

- Student name, registration number, and father’s name
- Class
- Contribution method (monthly or per class day)
- Expected, paid, and outstanding amounts
- Status and fee status
- Actions

**Search and filters:**

- Search by name, registration number, father’s name, or contact.
- Filter by **Academic session**, **Class**, and **Status**.
- Active filters appear as removable chips.
- Use **Reset** to clear all filters.

**Statuses:**

| Status | Meaning |
| --- | --- |
| **Active** | Currently enrolled and expected to contribute. |
| **Inactive** | Temporarily not contributing; history preserved. |
| **Transferred** | Left for another school or branch. |
| **Graduated** | Completed the final class. |
| **Withdrawn** | Left before completion. |

### 5.2 Adding a student

**Who can do this:** `students.manage`

1. Select **Add student**.
2. Review the **Registration number** field. It is read-only and shows the next automatic number.
3. Enter the **Admission date**. Future dates are rejected.
4. Enter the **Student name** (required).
5. Enter the **Father’s name** (optional).
6. Enter a **Contact number** (optional).
7. Select the **Class** (required).
8. Select the **Status** (default **Active**).
9. Choose the **Contribution method**:
   - **Monthly contribution**
   - **Per class day**
10. Optionally enter a **Monthly contribution (Rs)** or **Class-day rate (Rs)** to override the class rate. Leave blank to use the class structure.
11. Optionally enter a **Transport contribution (Rs)** and select an **Assigned van**.
12. Tick **Student uses transport (opt-in)** if the student avails transport.
13. Add **Notes** if needed.
14. Select **Add student**.

#### Registration numbers

- New students receive sequential numbers in the form `REC-YYYY-NNN`, for example `REC-2026-001`.
- The sequence is global and continuous. It does not restart each year.
- The number is unique, permanent, and cannot be edited after saving.
- The Add Student form shows the next number before you save, but the server confirms and allocates the final unique number inside the database transaction.
- Legacy numeric registration numbers remain valid and continue to work.
- Imports may supply an existing registration number. Duplicate numbers are skipped automatically.

> **Tip:** If the preview shows `REC-2026-014` but another user saves first, your student may receive `REC-2026-015`. This is expected and guarantees uniqueness.

### 5.3 Editing a student

1. Find the student and select the **Edit** action.
2. Update the allowed fields.
3. Select **Save changes**.

The registration number remains read-only. Changes are recorded in the audit trail.

### 5.4 Changing status

1. Select the **Change status** action (or **Reactivate** for a non-active student).
2. Choose the **New status**.
3. Enter a **Reason** of at least 3 characters.
4. Confirm.

Historical contributions, payments, receipts, and reports are preserved. A status banner appears on the student profile for non-active students.

### 5.5 Removing a student from the active list

Select the **Remove student** action and confirm. The student is marked inactive; nothing is deleted. You can reactivate them later from the status filter.

### 5.6 Importing students

**Who can do this:** `students.manage`

1. Select **Import**.
2. Download the **Template** if needed.
3. Upload an Excel or CSV file.
4. Review the per-row result: imported, skipped, and errors.

**Required columns:**

- **Registration No**
- **Student Name**
- **Father’s Name**
- **Class**

**Optional columns:**

- **Admission Date**
- **Contact**
- **Monthly Contribution**
- **Transport Contribution**
- **Transport Enabled** (`yes` / `no`)
- **Status**

**Behaviour:**

- Existing registration numbers are skipped automatically.
- Valid rows are imported even when other rows fail.
- The result panel shows total rows, imported count, and error count with row-level messages.

### 5.7 Student profile

Select a student to open the profile. It contains:

- **Header** — name, status, registration number, class, admission date, and action buttons.
- **Stat cards** — expected to date, total paid, outstanding or overpaid, and current-month obligation.
- **Profile panel** — father, contact, class, transport, contribution method, override, admission date, and notes.
- **Contribution obligations** — month-by-month expected amounts and their basis.
- **Payment history** — every payment with transaction number, date, method, collector, amount, status, and receipt link. If you have permission, reverse and correct actions appear here.
- **Class history** — every class with start and end dates.
- **Academic history** — session-by-session enrolments and outcomes.
- **Promotion history** — every promotion, repeat, graduation, or withdrawal.

**Profile actions:**

- **Edit** — open the student form (`students.manage`).
- **Status** — change status (`students.manage`).
- **Collect contribution** — open Quick Collection preloaded with this student (`payments.create`).
- **Export buttons** — download the student statement as PDF, Excel, or CSV, or print it (`reports.export`).

---

## 6. Transport Students and transport contributions

**Permission:** `students.view` to view; `students.manage` to change transport settings.

### 6.1 Transport Students page

The **Transport Students** page is a filtered view of the student list showing only students who opted in to transport.

It shows:

- Student and registration number
- Class
- Van name or “Transport” badge
- Monthly transport rate, or “Default transport rate”
- Contribution position
- Status and actions

> **Rule:** Transport applies **only** to students marked **Student uses transport**. Students who do not opt in are charged Rs 0 and are excluded from transport totals.

### 6.2 Enabling transport from Quick Collection

Users with `payments.create` can update transport details while collecting:

1. Open **Quick Contribution Collection**.
2. Find and select the student.
3. In the transport panel, select **Enable transport** or **Edit transport / van**.
4. Tick **Student uses transport (opt-in)**.
5. Select a **Van**.
6. Optionally enter a **Custom Rs** rate. Leave blank to use the van, class, or institution default.
7. Select **Save**.

### 6.3 Transport rates and vans

Transport rates resolve in this order:

1. Student-specific transport override
2. Assigned van monthly rate
3. Class transport contribution
4. Institution-wide default transport contribution

An administrator configures these under **Settings → Transport contributions** and **Settings → Student contributions**. See [Section 16](#16-settings-administrator).

> **Note:** A full transport exemption can be set per student. Exempt students are excluded from transport totals.

---

## 7. Classes

**Permission:** `classes.view` to view; `classes.manage` to add, edit, deactivate, or reactivate.

### 7.1 Classes page

The **Classes** page shows:

- Total active students
- This month’s collection
- Outstanding across all classes
- A card for each class with its contribution performance

Select a class card to open **Class Detail**.

### 7.2 Adding or editing a class

**Who can do this:** `classes.manage`

1. Select **Add class**, or **Edit** on an existing class.
2. Enter the **Class name** (required).
3. Enter a **Code** (optional).
4. Enter a **Sort order**. Lower numbers appear first.
5. Enter a **Description** (optional).
6. Set the **Status** (active or inactive).
7. Select **Add class** or **Save changes**.

### 7.3 Deactivating a class

1. Select the **Deactivate class** action.
2. Confirm.

Deactivated classes remain available for history and reports. Reactivate them at any time.

### 7.4 Class Detail

The class detail page shows:

- Active students and month expected, collected, and outstanding amounts
- Month progress against expected contributions
- Student list with each student’s contribution position
- Payments recorded in the selected month

> **Tip:** Class order and next-class mapping drive promotions. Configure them carefully in **Settings → Classes** and **Settings → Promotion**.

---

## 8. Academic Sessions

**Permission:** `sessions.view` to view; `sessions.manage` to create, activate, edit, or close.

### 8.1 Why sessions matter

Every enrolment, obligation, and payment is tagged with an academic session. This keeps historical reports accurate even after settings change. Exactly one session is **current** at a time.

### 8.2 Sessions page

The page shows:

- Session count and closed count
- Enrolled students
- Session expected and outstanding amounts
- A list of all sessions, most recent first

If no session is active, a banner explains that you must create and activate one.

### 8.3 Creating a session

**Who can do this:** `sessions.manage`

1. Select **New session**.
2. Enter the **Session name**, for example `Session 2027`.
3. Enter the **Start date** and **End date**.
4. Add **Notes** if needed.
5. Select **Create session**.

New sessions start as **Planned**.

### 8.4 Activating a session

1. Select **Activate** on a planned session.
2. Confirm.

The selected session becomes the current session. The previous current session is no longer current, but its history remains intact.

### 8.5 Closing a session

1. Select **Close** on a session.
2. Optionally enter a **Reason**.
3. Select **Close session**.

Closing archives the session. It does not delete data, and closed sessions remain available for reporting.

### 8.6 Session Detail

The session detail page shows:

- **Lifecycle** — promotion outcomes recorded for the session.
- **Monthly breakdown** — expected, collected, and component split per month.
- **Class breakdown** — enrolment counts and finances per class.
- **Session students** — every enrolled student with class and outcome.

An **Enroll existing students?** action can add eligible students to the session when needed.

---

## 9. Promotions

**Permission:** `promotions.manage`

Promotions move students from a completed session into a target session. Every batch is previewed, applied, tracked, and reversible.

### 9.1 Previewing promotions

1. Open **Promotions**.
2. Select the **From session (completed)**.
3. Select the **To session (target)**.
4. Review the preview.

The preview classifies each student:

- **Promote** — move to the configured next class.
- **Repeat class** — stay in the same class.
- **Graduate** — completed the final class.
- **Withdraw** — leaving the school.

Students already promoted or already enrolled in the target session are marked and excluded from applying.

### 9.2 Overriding a decision

For each student you can:

- Change the **decision**.
- Choose a different **target class** when promoting.

### 9.3 Applying promotions

1. Select the eligible students, or keep the default selection.
2. Select **Apply promotion**.
3. Review the summary: promote, repeat, graduate, and withdraw counts.
4. Optionally add **Notes**.
5. Confirm with **Apply promotion**.

Applying updates current classes and records session enrolments. It never overwrites prior classes, sessions, or payments.

### 9.4 Promotion history and reverting

1. Open the **Promotion history** tab.
2. Find the batch.
3. Select **Revert**.
4. Optionally enter a **Reason**.
5. Confirm.

Reverting undoes the batch while preserving the audit trail. Batches that cannot safely be reverted are blocked by the server.

> **Warning:** Promotion affects classes and enrolments, not payments. Always preview carefully before applying.

---

## 10. Contribution Structure

**Permission:** `fees.view` to view; `fees.manage` to add, edit, or delete structures and class days; `fees.generate` to generate monthly obligations.

The **Contribution Structure** page explains and configures how expected contributions are calculated.

### 10.1 How amounts are resolved

The system applies this priority order:

1. **Student override** — a structure that applies to one student.
2. **Class structure** — a structure that applies to a class.
3. **Institution default** — configured in Settings.

For per-class-day contributions, the rate is multiplied by the number of scheduled class days for that class and month.

### 10.2 Tabs

**Overview**

- Month selector
- Expected, collected, outstanding, and collection rate
- Class contribution summary with method, overrides, class days, and performance

**Contribution structures**

- List of class and student structures
- Filter by **Category** (Tuition, Transport, Other) and **Target** (Class contributions, Student overrides)
- Add, edit, or delete a structure

**Class days**

- Schedule dates used for per-class-day calculations
- Add a class day with class, date, and optional label
- Edit or remove a class day

### 10.3 Adding a contribution structure

1. Open the **Contribution structures** tab.
2. Select **Add contribution structure**.
3. Choose **Applies to**:
   - **Class (default)**
   - **Student (override)**
4. Select the **Class**, and the **Student** if this is an override.
5. Choose the **Category**: Tuition, Transport, or Other.
6. Choose the **Method**: Monthly contribution or Per class day.
7. Enter the **Monthly contribution (Rs)** or **Rate per class day (Rs)**.
8. Optionally enter a **Discount (Rs)**. Discounts apply to the tuition component first.
9. Set **Effective from** (required) and **Effective to** (optional; blank means ongoing).
10. Tick **Full exemption** if the student should pay nothing for this category.
11. Add a **Note** explaining the reason.
12. Select **Add contribution structure** (or **Save changes** when editing).

> **Rules:** A discount cannot exceed the contribution amount. An exempt structure requires no amount. Effective dates prevent accidental retroactive changes.

### 10.4 Class days

Per-class-day contributions depend on scheduled dates.

1. Open the **Class days** tab.
2. Select the **Class**.
3. Select the **Date**.
4. Optionally add a **Label**, for example “Revision day”.
5. Select **Add class day**.

Removing a class day recalculates per-class-day contributions for that class and month.

### 10.5 Generating monthly obligations

**Who can do this:** `fees.generate`

1. Open **Settings → Monthly generation**.
2. Select the **Month**.
3. Optionally add **Notes**.
4. Select **Generate monthly obligations**.

The system creates expected contributions for eligible students and prevents duplicates. Generation history shows the month, session, students processed, obligations created, total, and timestamp.

> **Note:** Obligations older than the current month are frozen when configuration is rebuilt, so historical months do not silently change.

---

## 11. Quick Contribution Collection

**Permission:** `payments.create`

This is the main collection screen. It is optimized for fast, accurate entry.

### 11.1 Opening the page

- Use the sidebar item **Quick Contribution Collection**.
- Or select **Collect contributions** on the Dashboard.
- Or select **Collect contribution** on a student profile, which preloads that student.

### 11.2 Recording a payment

1. Select the **Payment date**. Future dates are rejected.
2. Select the **Class**.
3. Search for the student by name, registration number, or father’s name.
4. Select the student from the results.
5. Review the live balance panel:
   - Expected, paid, and outstanding or overpaid
   - Current-month obligation
   - Transport configuration and rate
6. Enter the **Amount received (Rs)**.
7. Select the **Payment method**. Only methods enabled by the administrator appear.
8. Optionally enter a **Reference**, such as a cheque or bank transaction reference.
9. Optionally enter **Remarks**.
10. Select **Record payment**.

**Shortcuts:**

- **Tuition** and **Transport** quick-fill buttons set the amount to the remaining tuition or transport balance and add a matching remark.
- After a successful payment, the class and payment date are kept, the student and amount are cleared, and focus returns to the search field for continuous entry.

### 11.3 Transport collection mode

The page includes a **Transport students only** toggle. It is on by default for quick transport collection.

- When on, only students who opted in to transport are listed.
- Turn it off to search all active students in the class.
- The transport panel shows whether transport is active, which van is assigned, the effective rate, and the source of the rate (student, van, class, or default).

### 11.4 Duplicate protection

If a payment looks like a possible duplicate, the system asks for confirmation:

- A dialog titled **Possible duplicate payment** explains the match.
- Select **Cancel** to review the entry.
- Confirm only if this is genuinely a separate payment.

The system also uses an idempotency key so retrying the same submission never double-posts.

### 11.5 After saving

A success panel shows:

- **Payment recorded successfully** (or **Payment already recorded**)
- Transaction number and receipt number
- Collector name and entry timestamp
- Payment date and remaining balance
- **Receipt PDF** download
- **View receipt** link

> **Note:** Every payment creates a receipt and an audit entry atomically. If any part fails, nothing is partially saved.

---

## 12. Receipts

**Permission:** `receipts.view` to view and print; `payments.reverse` or `payments.correct` for actions on a posted payment.

### 12.1 Receipt list

The **Receipts** page lists every receipt issued, including voided receipts kept for audit.

**Search and filters:**

- Search by receipt number, transaction number, student, or registration number.
- Filter by **From date**, **To date**, **Class**, and **Receipt status** (Active or Void).
- Active filters appear as chips and can be removed individually.

**Actions:**

- Select a receipt to open its detail page.
- Select **PDF** to download the receipt.

> **Note:** Voided receipts remain listed and clearly marked. They are never deleted.

### 12.2 Receipt detail

The detail page shows:

- Receipt number and student
- Payment date, method, reference, and amount
- Collector and entry timestamp
- Receipt status and payment status
- A snapshot of the balance at the time of payment
- **Download PDF** and **Print receipt**
- **Reverse / remove** and **Correct amount** actions when permitted

If the receipt is void, a banner explains the reason and shows when and by whom it was voided.

### 12.3 Printing and downloading

- **Download PDF** produces a formal receipt file.
- **Print receipt** opens the browser print dialog with a print-friendly layout.
- Receipt prefixes are configurable in **Settings → General → Document numbering**.

---

## 13. Reports and exports

**Permission:** `reports.view` to view; `reports.export` for PDF, Excel, CSV, and Print.

All report pages support a print-friendly layout. Export buttons appear only when your role has `reports.export`.

### 13.1 Daily Collection

**Filters:**

- **Report date**
- **Session**
- **Class**
- **Method**
- **Search** by student, registration, or transaction number

**Summary:**

- Total collection and transaction count
- Students paid
- Average payment
- Excluded (non-posted) transactions and amount

**Breakdowns:**

- By class
- By method
- Full payment table for the day

> **Note:** Reversed and corrected payments are excluded from posted totals and shown separately as excluded.

### 13.2 Monthly Report

**Filters:**

- **Month**
- **Session**
- **Class**
- **Search student** by name, registration, or father

**Summary:**

- Collected and transaction count
- Expected and student count
- Outstanding as of month end, with students who made no payment
- Collection rate, with paid and partial counts

**Detail:**

- Class summary table with expected, collected, outstanding, and rate
- Student detail table; select a row to see that student’s payments for the month

### 13.3 Class-wise Report

**Filters:**

- **From date** and **To date**
- **Session**
- **Class**

**Summary:**

- Collected
- Expected
- Remaining (all time)
- Collection rate

The report compares contribution performance across classes for any date range and includes student detail.

### 13.4 Student statement

Open a student profile and use the export buttons in the header to download or print the statement.

### 13.5 Export formats

| Button | Output |
| --- | --- |
| **PDF** | Print-ready document with organization header and report footer. |
| **Excel** | `.xlsx` workbook. |
| **CSV** | Plain comma-separated file for spreadsheets or data import. |
| **Print** | Browser print dialog using the print-friendly layout. |

> **Note:** Transport van breakdowns are shown on the Dashboard but are intentionally excluded from downloadable PDF and Excel reports.

---

## 14. Corrections and reversals

**Permissions:** `payments.correct` for corrections; `payments.reverse` for reversals.

These actions fix mistakes without deleting history.

### 14.1 Reverse a payment

Use when a payment should not count at all, for example a bounced cheque or an entry made against the wrong student.

1. Open the student profile or the receipt detail.
2. Select **Reverse** / **Reverse / remove**.
3. Enter a **Reason** of at least 5 characters.
4. Confirm.

**Result:**

- The original payment is marked **Reversed**.
- Its receipt becomes **Void**.
- The student’s balance is recalculated.
- The original record remains visible for audit.

### 14.2 Correct a payment

Use when the payment was real but the details were wrong, for example the wrong amount, date, method, or reference.

1. Open the student profile or the receipt detail.
2. Select **Correct** / **Correct amount**.
3. Update the **Payment date**, **Amount**, **Method**, **Reference**, and **Remarks** as needed.
4. Enter a **Correction reason** of at least 5 characters.
5. Confirm.

**Result:**

- The original payment is marked **Corrected**.
- Its receipt is voided.
- A corrected entry and replacement receipt are recorded.
- The audit trail keeps both the before and after values.

### 14.3 Which one should I use?

| Situation | Action |
| --- | --- |
| Payment never happened or was reversed by the bank | **Reverse** |
| Payment happened but amount/date/method was wrong | **Correct** |
| Payment was entered for the wrong student | **Reverse** the wrong entry, then collect again for the correct student |
| Duplicate entry | **Reverse** the duplicate |

> **Warning:** Reversal and correction are financially significant. Always enter a clear reason; it appears in the audit log and on the void receipt.

---

## 15. Users and Roles (Administrator)

**Permission:** `users.manage`

Open **Users & Roles** from the Administration section. The page has three tabs.

### 15.1 Users tab

**Search and filter:**

- Search by username or full name.
- Filter by **Active users**, **Inactive users**, or **All users**.

**Each row shows:**

- Name, username, and email
- Role
- Account status
- Super Admin badge where applicable
- Actions

**Adding a user:**

1. Select **Add user**.
2. Enter **Full name** (required).
3. Enter **Username** (required).
4. Optionally enter a **Gmail address** for Google Sign-In.
5. Enter an **Initial password** of at least 12 characters, or leave it blank when a Gmail address is provided.
6. Select a **Role** (required).
7. Set **Account status**.
8. Select **Create user**.

**Editing a user:**

1. Select **Edit**.
2. Update the name, Gmail, role, or status.
3. Save.

**Resetting a password:**

1. Select **Reset password**.
2. Enter and confirm the new password.
3. Save.

**Deactivating a user:**

1. Select **Deactivate**.
2. Confirm.

The user can no longer sign in, and their active sessions are revoked. History is preserved. You cannot deactivate yourself or the Super Admin.

### 15.2 Gmail and Super Admin rules

- The administrator sets the **Maximum Gmail accounts** limit in **Settings → General**.
- The limit includes the Super Admin Gmail.
- When the limit is reached, adding another Gmail requires **Super Admin approval**.
- The Super Admin is identified by the `ADMIN_GMAIL` configuration. Only that account can approve extra Gmail slots.
- Reaching the limit blocks new Gmail accounts; it does not disable existing users.

### 15.3 Roles & permissions tab

Each role card shows:

- Role label and description
- Permission count
- **Full access** badge for the Administrator role
- **Edit permissions** button for editable roles

**To edit a role:**

1. Select **Edit permissions**.
2. Use the grouped permission picker. Groups include Dashboard, Students, Classes, Payments, Academics, Contributions, Reports, Receipts, and Administration.
3. Use **Select all** or a group header to toggle a whole group.
4. Review the “selected of total” count.
5. Select **Save permissions**.

Changes take effect immediately on the server. This is also how you activate or deactivate sidebar items for that role. See [Section 2.4](#24-how-the-administrator-activates-or-deactivates-sidebar-items).

> **Note:** The Administrator role is immutable and always has every permission. Create or edit another role if you need a restricted administrator.

### 15.4 Login security tab

This tab lists active blocks on usernames, email addresses, and IP addresses.

**Each row shows:**

- Block type and value
- Blocked-until time
- Number of blocks
- Last failed attempt time

**To unlock:**

1. Find the record.
2. Select **Unlock**.
3. Confirm the success message.

Unlocking deletes the lockout record and resets the failure counter, so the account or network can sign in again. The unlock action is written to the audit log.

> **Tip:** If a whole school network is blocked, look for an `ip` row and unlock it. Username and email rows are usually the better target for a single person.

---

## 16. Settings (Administrator)

**Permission:** `settings.manage`

Open **Settings** from the Administration section. Settings are organized into tabs.

> **Warning:** Settings changes can affect future obligations, receipts, and reports. Review each change before saving.

### 16.1 General

**Organization**

- **Organization name** — shown on receipts, reports, and the sidebar.
- **Currency** — display label, for example PKR.
- **Address line** and **Contact line** — printed on documents.

**Institution-wide transport default**

- **Default transport contribution (Rs / month)** — applied only to opted-in transport students with no van, class, or student rate.

**Google Sign-In account limit**

- **Maximum Gmail accounts** — visible only to the Super Admin.
- Includes the Super Admin Gmail.
- Does not disable existing users.

**Monthly generation policy**

- **Proration policy**:
  - **Full month** — charge the full month for students who join or leave mid-month.
  - **Prorate by active days** — charge only for active days.
- **Auto-generate obligations** — preference switch for automatic monthly generation (shown as a setting in this release).
- The system also keeps expected obligations up to date for the current month whenever student, class, collection, report, or generation operations run. Historical months that already have obligations are frozen when configuration is rebuilt, so they do not silently change.
- Use **Settings → Monthly generation** to generate a specific month explicitly and record a run in generation history.

**Login security**

- **Failed attempts before block** — 1 to 100.
- **Block duration (minutes)** — 1 to 1440.
- Repeat blocks escalate automatically up to 24 hours.
- IP addresses use a 4× higher threshold.

**Document numbering**

- **Receipt prefix** — for example `RCP`.
- **Transaction prefix** — for example `TXN`.

**Payment methods**

- Enable or disable methods such as Cash, Bank Transfer, EasyPaisa, Online, and Other.
- At least one method must remain active.
- Choose the **Default payment method**.
- Add a custom payment method by label; the system generates its value.
- Methods with recorded payments cannot be removed; disable them instead.

**Report footer**

- **Footer text** — printed at the bottom of exported reports.

**System information**

- Business timezone: Asia/Karachi (PKT)
- Version
- Money precision: integer paisa

**Financial safeguards**

- A read-only summary of the safeguards that protect financial history.

### 16.2 Academic sessions

Lists sessions with name, period, student count, and status. Create, activate, edit, and close sessions here, or use the **Academic Sessions** page. See [Section 8](#8-academic-sessions).

### 16.3 Classes

Lists classes with name, sort order, next class, final flag, and status.

- **Add class** and **Edit class**
- **Deactivate class** and **Reactivate class**
- **Next class** — leave blank to use the next class by order.
- **Final class** — marks the end of progression for graduation.

### 16.4 Promotion

Shows the promotion mapping derived from class order and next-class configuration, plus the supported decisions: promote, repeat, graduate, and withdraw.

### 16.5 Transport contributions

- **Transport fleet (Vans)** — add and manage vans with:
  - Van code / number
  - Van name / route
  - Monthly rate (leave 0/blank to use class or default)
  - Seating capacity
  - Driver name
  - Active status
- **Transport contribution structures** — per-class or per-student transport contributions and exemptions.

> **Note:** Transport applies only to opted-in students. Van performance appears on the Dashboard but not in downloadable PDF/Excel reports.

### 16.6 Student contributions

**Individual student transport overrides** — student-specific transport rates and full exemptions, with effective dates and a remark.

> **Tip:** Student-level transport structures override class and institution defaults. Use them for a special rate or a full transport exemption.

### 16.7 Monthly generation

**Generate monthly obligations**

1. Select the **Month**.
2. Optionally add **Notes**.
3. Select **Generate monthly obligations**.

**Generation history**

Shows recent runs with month, session, students processed, obligations created, total, and timestamp. Duplicate obligations are prevented.

### 16.8 Permissions

A reference list of every permission, grouped by module, with its key. It explains that permissions are enforced server-side and links to **Users & Roles**.

> **Note:** This tab does not toggle permissions. Use **Users & Roles → Roles & permissions**.

---

## 17. Audit Logs

**Permission:** `audit.view`

The audit trail is append-only. Records are never updated or deleted by the application.

### 17.1 Searching and filtering

- **Search** by action, entity, reason, or user.
- **Action** — filter by a specific action type.
- **Entity type** — filter by the kind of record.
- **User** — filter by the staff member.
- **From date** and **To date**.

### 17.2 Reading an entry

Select an entry to open its detail. It shows:

- Action and timestamp
- User
- Entity type and ID
- Reason, where supplied
- Old values and new values

### 17.3 What is recorded

Examples include:

- Sign-in success and failure
- Google sign-in denials
- Login lockout unlocks
- Student creation, edits, status changes, and imports
- Payment creation, reversal, and correction
- Receipt voiding
- Session activation and closure
- Promotion application and reversal
- Contribution structure changes
- User, role, and permission changes
- Settings changes

> **Tip:** Use the audit log to answer “who changed this and why?” after a financial discrepancy.

---

## 18. Troubleshooting and FAQ

### I cannot sign in

1. Check the username and password. Passwords are case-sensitive.
2. If the page shows a countdown, the account or network is temporarily blocked. Wait for the countdown.
3. If you use Google Sign-In, confirm the administrator linked that exact Gmail address.
4. If the account is inactive, contact an administrator.
5. An administrator can unlock a block in **Users & Roles → Login security**.

### I see “Access restricted”

Your role does not have the permission for that page. The sidebar hides the item for the same reason. Ask an administrator to grant the permission in **Users & Roles → Roles & permissions**, or assign you a different role.

### A sidebar item disappeared

An administrator removed the matching permission from your role, or changed your role. Sign in again or refresh the page after the change. See [Section 2.4](#24-how-the-administrator-activates-or-deactivates-sidebar-items).

### A student is not in the list

- Check the **Status** filter; the student may be inactive, transferred, graduated, or withdrawn.
- Clear the session and class filters.
- Search by registration number instead of name.
- Confirm the student belongs to the selected session.

### The next registration number looks different from the preview

The preview is informational. The server allocates the final number when you save, so a concurrent save can advance the sequence. The saved number is always unique.

### I see “Possible duplicate payment”

The system found a similar recent payment. Select **Cancel** to review the student’s payment history. Confirm only if this is genuinely a separate payment.

### A payment was entered twice

Open the student profile or the receipt, select **Reverse** on the duplicate, and enter a reason. Do not delete anything; deletion is not available by design.

### I cannot correct or reverse a payment

Your role needs `payments.correct` or `payments.reverse`. Accountants normally have neither. Ask an administrator.

### A report total does not match what I expected

- Check the date range, month, session, and class filters.
- Remember that reversed and corrected payments are excluded from posted totals.
- Voided receipts are excluded from active receipt counts.
- Transport van breakdowns are not included in downloadable PDF/Excel reports.

### Exports are missing

Export and print buttons appear only with `reports.export`. Your role may have view-only report access.

### A class is missing from the promotion preview

The class may be inactive or have no next-class mapping. Check **Settings → Classes** and **Settings → Promotion**.

### A student cannot be promoted

The student may already be promoted or already enrolled in the target session. The preview marks these students and excludes them from applying.

### A month has no obligations

Generate the month in **Settings → Monthly generation**. Confirm the student is active, enrolled in the current session, and has a class contribution structure.

### My session expired

Sessions last up to 7 days. Sign in again. If your account was deactivated, contact an administrator.

### Who do I contact?

Contact your school administrator for account access, role changes, unlocks, settings, and corrections.

---

## 19. Appendix

### 19.1 Status reference

**Student status**

| Status | Meaning |
| --- | --- |
| Active | Currently enrolled and expected to contribute. |
| Inactive | Temporarily not contributing; history preserved. |
| Transferred | Left for another school or branch. |
| Graduated | Completed the final class. |
| Withdrawn | Left before completion. |

**Fee status**

| Status | Meaning |
| --- | --- |
| Paid | Fully paid for the relevant period. |
| Partial | Some payment recorded, balance remains. |
| Unpaid | Nothing paid for the relevant period. |
| Overpaid | Credit balance exists. |
| No dues | No obligation applies. |

**Payment status**

| Status | Meaning |
| --- | --- |
| Posted | Counts toward collection totals. |
| Reversed | Removed from the balance; original kept for audit. |
| Corrected | Replaced by a corrected entry; original kept for audit. |

**Receipt status**

| Status | Meaning |
| --- | --- |
| Active | Valid receipt for a posted payment. |
| Void | Receipt voided because its payment was reversed or corrected; kept for audit. |

**Session status**

| Status | Meaning |
| --- | --- |
| Planned | Created but not yet current. |
| Active | The current academic session. |
| Closed | Archived; history preserved. |

### 19.2 Student import template

| Column | Required | Example | Notes |
| --- | --- | --- | --- |
| Registration No | Yes | `REC-2027-001` | Existing numbers are skipped. |
| Student Name | Yes | `Example Student` | |
| Father's Name | Yes | `Example Father` | |
| Class | Yes | `Class 1` | Must match a configured class name. |
| Admission Date | No | `2027-01-05` | `YYYY-MM-DD`. Future dates are rejected. |
| Contact | No | `0300-0000000` | |
| Monthly Contribution | No | `500` | Rupees; blank uses the class structure. |
| Transport Contribution | No | `200` | Rupees; blank uses van/class/default. |
| Transport Enabled | No | `yes` | `yes` or `no`. |
| Status | No | `active` | Active, inactive, transferred, graduated, or withdrawn. |

### 19.3 Registration number format

- Format: `REC-<year>-<sequence>`
- Example: `REC-2026-001`
- Sequence: global and continuous, padded to at least 3 digits
- Unique and permanent
- Legacy numeric numbers remain valid
- Imported numbers are accepted if not already used

### 19.4 Permission keys

| Group | Key | Label |
| --- | --- | --- |
| Dashboard | `dashboard.view` | View dashboard |
| Students | `students.view` | View students & payment history |
| Students | `students.manage` | Add, edit, transfer & deactivate students |
| Classes | `classes.view` | View classes |
| Classes | `classes.manage` | Add & edit classes |
| Payments | `payments.create` | Enter contribution payments |
| Payments | `payments.correct` | Correct payments |
| Payments | `payments.reverse` | Reverse payments |
| Academics | `sessions.view` | View academic sessions & history |
| Academics | `sessions.manage` | Create, activate & close academic sessions |
| Academics | `promotions.manage` | Preview, apply & revert student promotions |
| Contributions | `fees.view` | View contribution structures |
| Contributions | `fees.manage` | Manage contribution structures & class days |
| Contributions | `fees.generate` | Generate monthly contribution obligations |
| Reports | `reports.view` | View reports |
| Reports | `reports.export` | Export & print reports |
| Receipts | `receipts.view` | View & print receipts |
| Administration | `users.manage` | Manage users & role permissions |
| Administration | `audit.view` | View audit logs |
| Administration | `settings.manage` | Manage system settings |

### 19.5 Security rules summary

- Sessions last up to 7 days and use an httpOnly cookie.
- Repeated failed or unauthorized sign-ins block the username/email after the configured threshold, and the IP after four times that threshold.
- Blocks escalate up to 24 hours and can be unlocked by an administrator.
- The Administrator role always has full access and cannot be reduced.
- Sidebar visibility and direct URL access are both enforced by permissions.
- Financial history is never deleted; reversals and corrections preserve the original entry.
- Every important action is written to the append-only audit trail.

### 19.6 Quick task index

| I want to… | Go to |
| --- | --- |
| See today’s collection | Dashboard |
| Add a student | Students → Add student |
| Import many students | Students → Import |
| Change a student’s class or status | Students → Edit / Change status |
| Record a payment | Quick Contribution Collection |
| Collect transport only | Quick Contribution Collection → Transport students only |
| Find a receipt | Receipts |
| Print or download a receipt | Receipts → open receipt → Print / PDF |
| See daily totals | Reports → Daily Collection |
| See monthly outstanding | Reports → Monthly Report |
| Compare classes | Reports → Class-wise Report |
| Create a school year | Academic Sessions → New session |
| Promote students | Promotions → preview → apply |
| Set a class contribution | Contribution Structure → Structures |
| Schedule class days | Contribution Structure → Class days |
| Generate a month | Settings → Monthly generation |
| Add a staff account | Users & Roles → Users → Add user |
| Activate or deactivate a sidebar item | Users & Roles → Roles & permissions → Edit permissions |
| Unlock a blocked account | Users & Roles → Login security → Unlock |
| Change organization details | Settings → General |
| Investigate a change | Audit Logs |

---

*End of manual.*
