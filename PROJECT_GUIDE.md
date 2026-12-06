# Farm Management â€” Project Guide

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
- `styles.css` contains the responsive presentation.
- `js/app.js` connects the form and page interactions.
- `js/ledger.js` contains calculations, filtering, and CSV formatting.
- `worker/index.js` provides the authenticated Cloudflare Worker API; `migrations/d1/` defines the D1 schema; `public/` contains the deployed static assets.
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

- The Hindi home dashboard and income/expense ledger remain separate HTML pages with styles, UI behavior, and ledger rules kept in separate files.
- Existing local prototype records can be explicitly imported from the same browser after sign-in; the old copy is retained. D1 is the permanent transaction store.
- The ledger supports add, edit, delete, totals, crop/category/date filters, and CSV export.
- Crop, dairy, partnership, employee, and report dashboard cards remain navigation placeholders; do not describe them as implemented.
- The Cloudflare app uses plain HTML, CSS, and JavaScript for its frontend, with Wrangler for local Worker/D1 development. Run `npm install` and `npm run dev` as described in `README.md`.
- The Go + MySQL backend remains in the repository as a migration fallback until the Worker deployment has been verified.
- Inspect the actual project files before making changes.

## 6. Development Roadmap

1. Inspect and document the current project.
2. Verify farmer registration, login, sessions, and per-farmer transaction isolation on Cloudflare D1.
3. Verify ledger add, edit, delete, refresh, totals, filters, and CSV export on the Worker deployment.
4. Implement crop-wise accounts.
5. Implement dairy customers, daily milk sales, monthly bills, and payments.
6. Implement partnership accounting.
7. Implement employee records and reports.
8. Add backup/export.
9. Add D1-backed account recovery, backup, and remaining farm modules.
10. Test with the pilot farm before wider release.

## 7. Instructions for Codex

Work directly in the existing project folder. First inspect the code and identify the current technology. Make small, coherent changes, run the application, and test the result.

Do not rebuild everything unnecessarily. Do not claim a feature works unless it has been implemented and tested. If a decision is unclear, explain the options briefly and recommend the simplest safe solution.

This guide is the persistent project context. Update its Current Status section when significant features are completed.
