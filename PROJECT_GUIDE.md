# Farm Management — Project Guide

## 1. Our Mission

Build a practical, easy-to-use Farm Management app for Indian farmers to track income, expenses, crop profits, dairy sales, partnerships, and workers.

The app must solve real farming problems. It should be simple enough for a farmer who is not comfortable with technology.

Our first pilot farm is **Annapurna Prakritik Krishi Kendra**, Madhya Pradesh. The product must support many independent farmers in the future.

## 2. Working Principles

- Keep the interface mobile-friendly and simple.
- Use Hindi for farmer-facing labels where practical.
- Do not remove existing working features without a reason.
- Build and test one feature at a time.
- Never display fake data as real financial records.
- Preserve user records when improving the application.
- Prefer free tools and local development initially.
- Explain any important data-loss or security risks before changes.
- Keep farm rules independent from browser storage and page rendering so the app can move to another database or interface later.
- Prefer small, plain JavaScript files and native HTML forms; avoid adding a framework or build step until the project needs one.

## 2.1 Current Structure

- `index.html` is a small document shell that displays `views/dashboard.html`.
- `views/dashboard.html` contains the home dashboard and navigation.
- `views/ledger.html` contains the income and expense form, record list, filters, and CSV export.
- `public/views/parties.html`, `accounts.html`, and `crops.html` provide farmer-facing master-data screens for shared parties, chart of accounts, and crops/departments.
- `public/views/employees.html` provides employee management, optional login setup, and per-module permission controls.
- `styles.css` contains the responsive presentation.
- `js/app.js` connects the form and page interactions.
- `js/ledger.js` contains calculations, filtering, and CSV formatting.
- `worker/index.js` provides the authenticated Cloudflare Worker API, including farmer-scoped parties and accounts endpoints; `migrations/d1/` defines the D1 schema; `public/` contains the deployed static assets.
- `js/records.js` only reads the old `farm-management-ledger-v1` browser records when a signed-in farmer explicitly imports them. The permanent transaction store is D1.

The ledger rules should not read from the DOM or local storage. When replacing browser storage with a server or database, replace the persistence adapter while keeping record fields and ledger rules stable. Classic JavaScript files are used so the dashboard can be opened from `index.html` without a local web server.

## 3. Required Features

### A. Income and Expenses
- Record date, amount, income/expense type, category, crop/department, payer or recipient, and notes.
- View, edit, and delete transactions.
- Calculate total income, expenses, and net balance.
- Filter by date, category, and crop.

### B. Crop Accounting
- Maintain a separate account for each crop.
- Record seeds, fertilizer, irrigation, labour, transport, and other costs.
- Track harvest quantity, sales, and crop profit.

### C. Dairy and Customers
- Register customers with names and phone numbers.
- Record daily milk quantity and price for each customer.
- Generate monthly bills.
- Track payments and outstanding balances.
- Share bill messages through WhatsApp.

### D. Partnership Accounting
- Record expenses paid by each partner.
- Track crop responsibilities, sales, and agreed profit-sharing percentages.
- Calculate settlements transparently.

### E. Employees
- Maintain worker records, attendance, responsibilities, and payments.

### F. Reports and Backup
- Show income, expenses, outstanding payments, and profit/loss.
- Provide a way to export or back up records.

## 4. Multiple Farmers and Privacy

The long-term product must support independent farmer accounts.

Each farmer must only access their own authorized farm data. Authentication, authorization, server-side validation, backups, and secure database design are required before launching a shared multi-user service.

Browser storage is not used as the permanent database. Old prototype records can be explicitly imported into the signed-in farmer account.

## 5. Current Status

- Production deployment completed on 2026-12-07 after checking the remote D1 state, exporting a pre-migration SQL backup to the OS Temp folder, and confirming the remote farmer, transaction, and session counts were zero. Applied D1 migrations `0002`–`0009`; Wrangler then reported no migrations pending. Deployed Worker version `97644a03-4682-4741-a2ce-caa9468f5fa6`. Read-only checks returned HTTP 200 for `/api/health`, `/`, dashboard, vouchers, settlements, and reports. No production test farmer or transaction was created.
- Current accounting work now includes Purchase/Sales vouchers, Payment/Receipt settlements, paise DR/CR postings, immutable invoice allocation history, allocation releases on settlement reversal, farmer-scoped reports and party ledgers, and linked cancellation/reversal for posted vouchers. See dated implementation notes in sections 8–10 for tested coverage and remaining limits.
- Local disposable-D1 verification currently passes for reversing a partially allocated payment and a receipt allocated across two sales invoices; each reversal restored the invoice balances, and the invoices could then be reversed. Reversal retry returned the existing reversal, and Trial Balance totals matched. The latest migration is `0009_allocation_reversals.sql`; do not apply it to production without first verifying the remote migration state and an approved backup/rollout plan.
- Remaining work includes opening balances, draft editing, UI visual/mobile checks, additional reversal edge cases, the full security/audit acceptance suite, and production migration verification. Do not deploy automatically or describe the accounting system as production-ready.

- The local D1 database initially had no application tables and migration `0001_initial.sql` was pending. After applying that existing migration locally, API verification passed for farmer registration, transaction insert, repeated list reads, logout/login, and reading the saved transaction again. No remote database was modified.
- Local farmer-isolation verification passed with two synthetic test farmers: each saw only their own ledger row; cross-farmer transaction read, update, and delete requests returned 404. Local tests also verified shared-party create/filter/reload behavior, invalid type rejection, cross-farmer party isolation, 18 farmer-owned default accounts, and duplicate custom-account rejection.
- Additive local migrations `0002_party_account_foundation.sql` and `0003_default_accounts_on_registration.sql` create the shared `parties` master and separate `accounts` chart. New farmers receive 18 default accounts. Authenticated `/api/parties` and `/api/accounts` list/create routes are farmer-scoped; party detail read/update is also scoped. No production database was modified.
- The shared-party screen at `public/views/parties.html` supports create, edit, active/inactive status, and customer/vendor filters. The account screen at `public/views/accounts.html` lists the default accounts in Hindi and allows farmers to add custom accounts.
- Additive local migration `0004_crops_departments.sql` creates the farmer-scoped crop/department master and a default “सामान्य खेती का खर्च” department. Authenticated `/api/crops` routes support list, create, edit, status, and filtering. The screen at `public/views/crops.html` is linked from the dashboard. Historical free-text crop values were left untouched and were not auto-converted.
- Additive local migration `0005_employees_permissions.sql` creates farmer-scoped employee records and per-module view/create/edit/approve/delete permissions. Existing farmers get an owner employee and existing sessions are linked to it; new owner registrations are seeded by a trigger. Optional employee login uses the existing PBKDF2 password hashing, and sessions now carry the active employee ID. Owner-managed employee and permission APIs are scoped to the owner’s farmer; data APIs enforce the matching employee permission. Deactivating an employee revokes their sessions.
- Local employee checks passed for employee login, default role permissions, owner permission changes, API permission enforcement, cross-farmer employee isolation, and inactive-session revocation. The employee screen is available at `public/views/employees.html`.
- Parties, accounts, and crop/department API checks passed locally, including cross-farmer isolation, invalid-type rejection, duplicate prevention, create/edit/filter behavior, and UTF-8 page delivery. No production database was modified.
- Transaction entry audit snapshots are not yet attached to transaction records; they will be added with the new voucher tables. Existing transactions remain the legacy income/expense ledger. Purchase, Sales, Payment, Receipt, double-entry posting, and allocation flows are still pending.
- Production D1 migration status is still unverified because the configured Wrangler token is expired and cannot be refreshed. Do not declare live saving fixed or deploy schema changes until remote status is checked.
- The accounting design now uses one common farmer-scoped `parties` master (`CUSTOMER`, `VENDOR`, `BOTH`) and keeps receivable and payable ledgers separate. See the approved design and acceptance checks below.
- The Hindi home dashboard and income/expense ledger remain separate HTML pages with styles, UI behavior, and ledger rules kept in separate files.
- Existing local prototype records can be explicitly imported from the same browser after sign-in; the old copy is retained. D1 is the permanent transaction store.
- The ledger supports add, edit, delete, totals, crop/category/date filters, and CSV export.
- Crop/department, party, chart-of-accounts, and employee master screens are available. Crop-wise transaction accounting, dairy, partnership, and reports remain unimplemented; do not describe them as complete.
- The Cloudflare app uses plain HTML, CSS, and JavaScript for its frontend, with Wrangler for local Worker/D1 development. Run `npm install` and `npm run dev` as described in `README.md`.
- The Go + MySQL backend remains in the repository as a migration fallback until the Worker deployment has been verified.
- Inspect the actual project files before making changes.

## 6. Development Roadmap

1. Verify the existing D1 migration state and fix the current ledger save/persistence flow.
2. Verify farmer registration, login, sessions, and per-farmer data isolation.
3. Add the accounting foundation with a shared, farmer-scoped `parties` table and a separate chart of `accounts`.
4. Add employees, roles, crops/departments, and entry audit metadata.
5. Implement Purchase, Sales, Payment, and Receipt vouchers using shared parties.
6. Implement balanced DR/CR transaction entries, invoice allocations, and advance balances.
7. Implement party ledgers, registers, outstanding reports, and financial statements.
8. Improve the Hindi-first mobile UI, backups, and account recovery.
9. Verify the complete workflow with isolated test farmers before deployment.

## 6.1 Approved Party and Accounting Design

- Use exactly one `parties` master for a farmer's customers and vendors. Do not add separate `customers` or `vendors` tables.
- Scope every party row and every party lookup by the authenticated session's `farmer_id`; never accept ownership from a client field.
- Store `party_type` as `CUSTOMER`, `VENDOR`, or `BOTH`, with active/inactive status. Purchases and payments accept `VENDOR` or `BOTH`; sales and receipts accept `CUSTOMER` or `BOTH`.
- Keep customer receivables and vendor payables separately identifiable for a `BOTH` party through their respective control accounts and ledger entries. Do not collapse them into one net balance.
- Keep `accounts` as the chart of accounts, separate from `parties`.
- Keep `transaction_entries` as `transaction_type` (`DR` or `CR`) plus a positive integer-paise `amount`; do not add debit/credit amount columns.
- Party detail views should show Purchase History, Sales History, Payment History, Receipt History, Customer Ledger, and Vendor Ledger only where applicable.
- No vendor/customer tables exist in the inspected D1 migrations today. The party migration is therefore additive. If such tables exist in a target database later, inspect and back them up first; migrate with explicit source-ID mappings and reconciliation. Never auto-merge by name alone.

### Party Acceptance Tests

1. Create two farmers and verify each can create and see only their own parties.
2. Create a `CUSTOMER`, a `VENDOR`, and a `BOTH` party; reject any other party type.
3. Verify a purchase and payment accept `VENDOR` and `BOTH`, and reject `CUSTOMER`.
4. Verify a sale and receipt accept `CUSTOMER` and `BOTH`, and reject `VENDOR`.
5. Verify a `BOTH` party's customer receivable and vendor payable ledgers remain separate and independently reconcile to their control accounts.
6. Verify all party detail histories and filters return only records owned by the signed-in farmer.
7. Attempt cross-farmer party reads and mutations by changing IDs; expect not-found/unauthorized responses and no data disclosure.
8. If migrating pre-existing vendor/customer data, verify every source row maps to a party or a documented duplicate candidate, with source IDs retained in a mapping and totals reconciled before cutover.

## 9. Reporting and Party Ledger Progress (2026-12-07)

- Added farmer-scoped `GET /api/party-ledger?party_id=&side=CUSTOMER|VENDOR` with date filters. It checks party ownership and role, calculates a running balance against the correct receivable or payable control account, and returns the historical employee name. A BOTH party can open either side independently from `public/views/party-ledger.html`.
- Added `GET /api/reports` for Purchase, Sales, Payment, Receipt, vendor/customer outstanding, Trial Balance, Profit & Loss by account, Balance Sheet by account, crop profitability, Cash/Bank Book, and Employee Entries. Queries use only posted vouchers and scope to the authenticated farmer. Date, party, crop, and employee-ID filters are supported where relevant; report screen supports CSV download.
- Added `public/views/reports.html` and `public/js/reports.js`; dashboard links to Reports are hidden when the signed-in employee lacks REPORTS view permission. Party rows now link to their separate ledger screen.
- Verified on the disposable local D1 Worker that all report endpoints return successfully for a new farmer, all 12 report choices render empty-state data as expected, a BOTH party's customer and vendor ledgers return separate balances, and a test purchase + sale produce a balanced trial balance (DR ₹400 / CR ₹400). Register and outstanding reports returned the expected test rows. Cross-farmer party lookup is checked to return not found. Local syntax checks and `git diff --check` pass.
- These financial statements are account-ledger summaries. Inventory valuation, formal closing entries, reversal/cancellation workflow, and complete period-close treatment are still pending; do not use these reports as audited statements yet. No production data or schema was changed, and no deployment was run.

## 10. Posted Transaction Reversal Progress (2026-12-07)

- Added additive migration `migrations/d1/0008_transaction_reversals.sql` with reversal-to-original links, uniqueness constraints, and D1 guards that require a posted, exactly balanced inverse before a posted transaction can be marked CANCELLED. Reversal rows preserve links to the original party and crop even if those masters later become inactive.
- Added authenticated `POST /api/transactions/:id/reverse`. It requires the employee's approve permission, a reason, same-farmer ownership, and an eligible POSTED source. It creates the REVERSAL header and opposite DR/CR rows, then marks the original CANCELLED in one D1 batch. Repeated requests return the existing reversal; original ledger rows are retained.
- Added cancellation controls to Purchase, Sales, Payment, and Receipt registers for employees with approval permission. Registers retain cancelled rows and show the reversal number; cancelled settlements cannot be selected for later advance allocation.
- Added additive migration `migrations/d1/0009_allocation_reversals.sql`. It keeps allocation rows immutable and records their release in separate payment/receipt allocation reversal tables, linked to the posted reversal transaction. D1 guards validate farmer, settlement, reversal, and remaining allocation amount.
- Reversing an allocated Payment or Receipt now writes a balanced REVERSAL plus allocation release rows in the same atomic D1 batch. Reversing a Purchase or Sales invoice is allowed after its linked settlements have been reversed; outstanding invoice queries subtract active allocations and add releases. Original allocation history is retained.
- Disposable-local-D1 integration check passed for a partial purchase settlement: reversing the payment restored the full invoice balance; reversing that invoice then succeeded; the invoice no longer appeared open; and Trial Balance totals remained equal. Migration `0009` applied successfully to the disposable D1. Syntax and whitespace checks pass. No production migration or deployment was run; the project's `.wrangler` database was not changed.

## 7. Instructions for Codex

Work directly in the existing project folder. First inspect the code and identify the current technology. Make small, coherent changes, run the application, and test the result.

Do not rebuild everything unnecessarily. Do not claim a feature works unless it has been implemented and tested. If a decision is unclear, explain the options briefly and recommend the simplest safe solution.

This guide is the persistent project context. Update its Current Status section when significant features are completed.

## 8. Accounting Foundation Progress (2026-12-07)

- Added `migrations/d1/0006_accounting_vouchers.sql` locally. It preserves the former income/expense `transactions` table as `legacy_transactions`, creates canonical voucher headers, positive-paise DR/CR entries, item rows, and payment/receipt allocation tables. Existing ledger rows are imported as balanced posted journal entries; no source rows are deleted.
- The migration was applied to the local D1 database only. The existing legacy ledger Worker endpoints now read and write `legacy_transactions`, preserving that page's save/list/edit/delete path.
- Added authenticated `GET /api/vouchers?type=PURCHASE|SALES` and `POST /api/vouchers` for Purchase and Sales. The backend validates farmer ownership, party role, crop, expense account, dates, quantities and paise amounts; it saves the header, item rows and balanced ledger entries as one D1 batch, then posts the voucher. Employee identity is snapshotted from the session.
- Added `public/views/vouchers.html` and `public/js/vouchers.js` as one responsive Hindi entry/register screen for Purchase and Sales.
- Added `migrations/d1/0007_settlement_safety.sql`. It copies existing allocation rows into rebuilt allocation tables so later partial allocations can be appended, adds immutable allocation history triggers, and adds transaction/allocation idempotency keys. Wrangler applied migrations 0001–0007 to a disposable D1 under the OS Temp directory. The project's existing `.wrangler` D1 returned `SQLITE_READONLY`; it remains at migration 0006 and was not modified by migration 0007.
- Added authenticated `GET /api/open-invoices`, `GET/POST /api/settlements`, and `POST /api/settlement-allocations` for vendor Payments and customer Receipts. The writes use paise, derive employee/farmer from the session, accept partial or multiple allocations, allow unallocated advances and later invoice adjustment, and use idempotency keys. Added `public/views/settlements.html` and `public/js/settlements.js`; dashboard links now open these pages.
- Previous local Worker checks passed for a two-line partial-payment purchase (₹3,000 total, ₹1,000 settled, ₹2,000 payable), a partial-receipt sale (₹2,000 total, ₹1,200 received, ₹800 receivable), register reads, and rejecting a vendor as a Sales party. The posting trigger enforces equal positive DR and CR totals.
- The local Worker served the new voucher page as `text/html; charset=utf-8` with its UTF-8 Hindi text intact. JavaScript syntax and `git diff --check` pass.
- Disposable-D1 Worker integration checks passed for payment against multiple invoices, repeated partial payment to one invoice, advance payment adjusted to a later invoice, receipt against multiple invoices, repeated partial receipt, duplicate voucher/adjustment replay, customer/vendor type enforcement, a second farmer's isolated invoice query, and payment-record persistence after logout/login. A read-only SQL audit found zero unbalanced posted transactions; `PRAGMA foreign_key_check` found no violations. Both Hindi voucher screens were served as UTF-8 HTML.
- Still pending: browser-driven/mobile visual checks, invoice/party ledgers, reports, cancellation/reversal, refresh/logout/login persistence checks, and the full security/audit acceptance suite. The new settlement APIs require migration 0007, so do not use them against the existing `.wrangler` D1 until that migration can be applied. Do not call accounting complete yet.
- All changes and tests in this progress section are local. No remote migration or deployment was run. Production migration status remains unverified because the configured Wrangler token is expired.

## 9. Authenticated UI Redesign Progress (2026-12-07)

- Kept the public landing page unchanged. Added a shared responsive authenticated shell and navigation across dashboard, transaction, party, employee, report, account, crop, legacy ledger, and party-ledger pages.
- Replaced the old dashboard shortcut cards with live daily purchase/sales/payment/receipt totals, receivable/payable balances, a recent transaction register, and a date filter. Values are fetched from existing authenticated Worker APIs; inaccessible figures remain unavailable rather than using demo values.
- Added grouped report choices and name/mobile party search. Added shared desktop sidebar, compact mobile navigation, consistent form/table styling, and a farmer/employee header with logout.
- Local Wrangler served all authenticated pages and new assets successfully. Local registration, authenticated session, logout, and session invalidation checks passed. JavaScript syntax and `git diff --check` pass.
- A browser is not installed in the development environment, so desktop/mobile screenshot inspection and browser-driven form interaction remain unverified. No backend, schema, data, or production deployment changes were made for this UI work.

## 10. Mobile Daily Entry, Milk Delivery, and Attendance Progress (2026-12-07)

- Added responsive Milk Delivery and Attendance pages, linked them from the first-level daily actions and the shared navigation. The public landing page and login/register routes were not changed.
- Added migrations `0010_milk_attendance.sql` through `0013_attendance_permissions.sql` for customer milk rates, employee daily wage rates, farmer-scoped work activities, attendance, milk delivery snapshots, audit history, invoice links, and a separate ATTENDANCE permission module. Added `0014_crop_composite_foreign_key.sql` and `0015_party_composite_foreign_key.sql` to provide the composite candidate keys required by SQLite for farmer-scoped foreign keys. Added `0016_default_work_activities.sql` so new farms get the starter activity choices too. All are additive; no database was reset and no remote migration was run.
- Milk entries save morning/evening quantity and rate in paise-based value calculations. A selected customer’s unbilled delivery period can be posted as one balanced Sales invoice; delivery links prevent billing the same deliveries twice, and billed rows are locked from editing. Customer defaults can supply the per-litre rate. This is still a simple billing path: it does not yet support correcting a billed delivery through a credit/reversal workflow, and does not yet expose complete party purchase/sales/payment/receipt history from the milk screen.
- Attendance saves daily present/half-day/absent status, work activity, optional crop, rate method, wage estimate, notes, and actor snapshots. A separate ATTENDANCE permission lets a data-entry employee record attendance without granting employee-master administration rights. The week view is an earned-wage estimate only: wage liability journal posting, advances, wage payment settlement, and net payable calculations are not implemented yet.
- Local disposable-D1 Worker flow passed registration, customer creation, daily milk save/read, posting a ₹140 milk invoice, blocking duplicate billing, blocking edits to billed deliveries, attendance save/read, and the presence of the ATTENDANCE permission. Worker and frontend JavaScript syntax checks and `git diff --check` passed. No production D1 was changed and nothing was deployed.
- Browser-based desktop/mobile visual checks remain pending because no browser automation/browser is available in this environment. Crop profitability and employee wage payment reports also remain pending; do not describe these as completed.

## 11. Employee Wage Posting and Settlement Progress (2026-12-07)

- Added additive migrations `0017_employee_wages.sql` and `0018_employee_advance_composite_key.sql`. They seed Employee Wages Payable and Employee Advances accounts, add wage-sheet/attendance links, employee wage payment allocations, and advance-use records. Attendance rows included in a posted sheet are locked against silent edits.
- `POST /api/wage-sheets` posts one balanced journal per employee for unposted attendance in the chosen 1–31 day period. It debits Labour, credits Employee Wages Payable, and automatically applies available advances by crediting Employee Advances. Each attendance row is linked once to prevent double accrual.
- `POST /api/employee-wage-payments` settles wage payable first and records any amount above the payable as an employee advance. Later wage sheets apply available advances. `GET /api/wage-summary` returns days, earned wages, advance applied, cash paid, payable balance, and unused advance balance. Employee wage payments are kept out of the vendor Payment register.
- Local Worker integration passed for a ₹200 wage accrual, attendance edit lock, ₹100 partial payment, ₹150 follow-up payment (₹100 liability settlement plus ₹50 advance), and applying that ₹50 advance against the next ₹200 wage sheet. Trial Balance debit/credit both totalled ₹400; Labour expense remained ₹400, confirming wage settlement did not book expense twice. Employee wage reversal requests are safely blocked because a payroll-specific reversal and attendance unlock workflow is not implemented.
- Crop Profitability now includes labour costs from wage-linked attendance, grouped by the crop selected on each day. Unposted attendance is not counted as a cost; no-crop attendance remains under the general/unspecified row. A local report check returned ₹175 labour and ₹175 total cost for a crop with a one-day ₹175 wage sheet.
- All wage migrations and checks used a disposable local D1. No production migration/deployment was run. Employee wage reversals and visual browser testing remain outstanding; do not call the complete mobile redesign finished.

## 12. Mobile Navigation Usability Pass (2026-12-07)

- Replaced the authenticated mobile shell's sideways-scrolling primary navigation with a touch-friendly Hindi “मेनू” disclosure. The menu opens as a two-column, vertically scrollable panel; desktop navigation remains expanded. This applies to every authenticated page using the shared shell and leaves the public landing page unchanged.
- `node --check public/js/app-shell.js` and `git diff --check` passed. Browser-based phone and desktop visual checks are still needed; no backend, D1, or production deployment changes were made.

## 13. Product and Unit Master Foundation (2026-12-07)

- Added additive migration `0019_products_and_units.sql`: farmer-scoped products and units, standard unit seeds for existing/new farms, conversion factors, and an optional product link on voucher item rows. Product names and unit text remain stored on each voucher row as historical snapshots.
- Added the Hindi Products & Units screen with standard units, custom unit creation/editing, product categories and default rates. Purchase/Sales item entry now offers product and unit suggestions, fills the selected product's default unit/rate, and saves its product link. Free-text items continue to work.
- Product and unit APIs validate farmer ownership and use existing CROPS permissions for management. Voucher creators can read the active product/unit lists through their Purchase or Sales view permission. Units from another farm are rejected.
- Applied migration 0019 to local D1 and to a disposable D1 for integration checks. Tested standard unit seeding, creating a product and customer, posting/listing a product-linked ₹120 Sales voucher, and confirming a second farmer sees no products and cannot use the first farm's unit. Worker and frontend syntax checks and `git diff --check` passed. No production migration or deployment was run.
- Product-wise reports, product price history, multiple selectable units per product with validated conversions, and browser visual inspection remain outstanding.

## 14. Sales Entry Usability Pass (2026-12-07)

- Simplified the shared Purchase/Sales voucher screen for Sales entry: customers are searchable by name and must resolve to an active farmer-scoped party before submission; Sales now hides the purchase-only expense-account field.
- Reworked the item rows into touch-friendly cards on narrow screens, enabled decimal input hints for quantity/rate, retained product default unit and selling-rate fill, and placed optional reference/description fields under a disclosure.
- Corrected mojibake in the Sales/Purchase voucher screen text and script, and set the default voucher date from local calendar time to prevent UTC date shifts.
- Verified JavaScript syntax, `git diff --check`, and local Wrangler serving the Sales page, voucher script, and stylesheet with UTF-8 content types. No database, worker API, production data, or deployment changed in this pass.
- A browser is unavailable for visual/mobile interaction verification. Automated end-to-end form submission and Sales balance checks for this UI pass remain pending; existing voucher API accounting behavior was left intact.

## 15. Complete Sales Module and Production Release (2026-12-12)

- Added the Sales Overview with date periods, total/received/outstanding figures, and recent invoices; added a date/customer/product/crop/status filtered, paginated Sales Register with mobile transaction cards; and added farmer-scoped invoice details with item and receipt-allocation history plus print support.
- Improved the Sales form with name/mobile customer search, active-product selection, compatible unit choices, configured rate/unit hints, optional details, local-date default, duplicate-submit idempotency, clear saved-invoice actions, and responsive item cards. Posted invoices remain read-only; correction uses the existing reversal path. Sales queries and detail lookups derive farmer ownership from the authenticated session.
- Added authenticated `GET /api/sales` overview/register filters and `GET /api/sales/:id` invoice detail APIs. Search includes customer mobile; totals use posted invoices and active receipt allocations. Sales entry now permits Sales-only employees to read their farm's customer and crop selectors. Added safe, additive `0020_hundred_piece_unit.sql` for 100 नग.
- Local disposable-D1 checks passed for cash, credit, partial, multi-product, mixed compatible units, later receipt allocation, date/search/status filters including customer mobile, invoice detail, totals, equal DR/CR trial balance, cross-farmer 404, and persistence after logout/login. New routes/assets served locally as UTF-8. Automated JavaScript syntax and whitespace checks passed. Browser-driven desktop/mobile screenshot inspection was unavailable.
- Production D1 had migrations 0010–0020 pending. A pre-migration export was saved to OS Temp; all 11 versioned migrations applied successfully without resetting the database. Worker and static assets were deployed to `https://farm-management.annapurna-farm.workers.dev` as final version `3d2b13ed-1804-47af-a05b-64396db09926`; health and Sales page routes returned HTTP 200.
- Remaining Sales limitations: no crop-cycle master exists, no customer-specific product-rate table exists (the form uses product defaults), and no PDF exporter exists (browser print is available). Visual browser testing is still needed.
