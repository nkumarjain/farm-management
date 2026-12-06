# Farm Management

Farm Management is a Hindi-first farm ledger hosted on Cloudflare Workers. The Worker handles the API, D1 stores farmer accounts and transactions, and Workers Static Assets serves the frontend from `public/`. The existing Go/MySQL implementation remains in the repository as a fallback while the Cloudflare version is introduced.

Implemented screens and actions include farmer registration/login, income and expense entries, edit/delete, totals, date/category/crop filters, and CSV export. The dashboardâ€™s crop and reports links currently point to the ledger; dairy, partnership, and employee cards remain roadmap placeholders.

## Requirements on Windows

- Windows 10 or 11 with PowerShell.
- Node.js 20 or newer (includes npm).
- A Cloudflare account for remote D1 and deployment. Local development uses Wrangler and a local SQLite D1 database.
- Git and a GitHub repository for GitHub Actions deployment (optional for local development).

Open PowerShell in this project folder. Confirm tools are available:

```powershell
node --version
npm --version
git --version
```

Install the project tooling:

```powershell
npm install
```

## Local development with D1

1. Create the local database and apply its migrations:

   ```powershell
   npx wrangler d1 migrations apply farm-management --local
   ```

2. Configure `wrangler.jsonc`. The all-zero placeholder `database_id` is sufficient for local development. Cloudflare account credentials are not needed for the local database.

3. Start the Worker and frontend together:

   ```powershell
   npm run dev
   ```

4. Open the local URL Wrangler prints (normally `http://localhost:8787`). Register a farmer account, then create and manage ledger records. Local development uses local D1 data, separate from the remote Cloudflare database.

Reset local development data by deleting `.wrangler/state` only after you are sure you no longer need that local data, then reapply the migration:

```powershell
Remove-Item -Recurse -Force .wrangler\state
npx wrangler d1 migrations apply farm-management --local
```

## Create and configure remote D1

1. Authenticate Wrangler in this folder:

   ```powershell
   npx wrangler login
   ```

2. Create the database:

   ```powershell
   npx wrangler d1 create farm-management
   ```

3. Copy the `database_id` printed by Wrangler into `wrangler.jsonc`, replacing the all-zero placeholder. Keep the binding name `DB`, database name, and migrations directory as written.

4. Apply the schema remotely:

   ```powershell
   npx wrangler d1 migrations apply farm-management --remote
   ```

5. Confirm the migration status:

   ```powershell
   npx wrangler d1 migrations list farm-management --remote
   ```

The D1 migration creates farmer, session, and transaction tables. It does not import records from the old MySQL database. Export any MySQL records and plan a separate, farmer-account mapping before importing them.

## Deploy from Windows

After configuring the remote D1 database and applying migrations:

```powershell
npx wrangler deploy
```

Wrangler prints the deployed URL. Open it over HTTPS, create a farmer account, and verify registration/login and ledger actions.

## GitHub deployment

1. In Cloudflare, create an API token with permission to deploy Workers and edit the target D1 database. Note your Cloudflare Account ID.
2. In the GitHub repository, open **Settings â†’ Secrets and variables â†’ Actions** and add repository secrets named `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
3. Set the real D1 `database_id` in the committed `wrangler.jsonc`.
4. Push to `main`. The included workflow at `.github/workflows/deploy.yml` installs dependencies and deploys the Worker and static assets.

Remote schema changes should be applied deliberately before deployment. From a trusted local terminal, run `npx wrangler d1 migrations apply farm-management --remote`; do not put production database changes behind an unreviewed automatic migration step.

## Accounts, sessions, and data privacy

- Passwords are salted and hashed with PBKDF2-SHA-256. The Worker never stores plaintext passwords.
- Login issues a random opaque session cookie marked `HttpOnly`, `Secure`, `SameSite=Strict`, and `Path=/`. The database stores only its SHA-256 hash and expiration.
- Transaction queries, updates, and deletes always include the authenticated farmer ID. A farmer cannot select or mutate another farmerâ€™s records by changing a record ID.
- Registration requires a valid email, a 2â€“100 character name, and a password of 12â€“128 characters. Transaction inputs are validated server-side.
- Existing browser prototype records are not imported automatically. When signed in on the same browser, the dashboard offers an explicit import action if old records are present. The browser copy is retained, and each imported record uses its legacy ID to make retries safe after a partial import.
- Existing TiDB/MySQL records are not automatically migrated because they have no trustworthy account mapping. Map records to farmer accounts before importing them.
- Local D1 files and Cloudflare credentials are not frontend storage. Never commit API tokens, passwords, or `.env` secrets.

## Project layout

- `worker/index.js` â€” Worker API, password hashing, session handling, validation, and farmer-scoped data access.
- `migrations/d1/0001_initial.sql` â€” D1 SQLite schema.
- `wrangler.jsonc` â€” Worker, static assets, and D1 configuration.
- `public/` â€” deployed static frontend; keep its UI sources aligned with `views/`, `js/`, and `styles.css`.
- `js/`, `views/`, `styles.css`, `index.html` â€” existing frontend source files.
- `main.go`, `go.mod`, `go.sum`, `main_test.go`, `migrations/001_create_transactions.sql` â€” retained Go/MySQL implementation during migration.

## Troubleshooting

- **`npm` or `node` is not recognized:** install Node.js 20+, reopen PowerShell, then check `node --version`.
- **Local API returns a D1/table error:** run `npx wrangler d1 migrations apply farm-management --local` and restart `npm run dev`.
- **Remote D1 says database not found:** check that the database ID in `wrangler.jsonc` matches the database created in the same Cloudflare account.
- **Remote API returns a database/table error:** apply remote migrations using the command above and confirm Wrangler is logged in to the intended account.
- **Ledger says to sign in:** open the home page, sign in, and return to the ledger. The session cookie is scoped to the site.
- **Cloudflare deploy fails in GitHub:** check the two repository secrets, API token permissions, `database_id`, and workflow run logs.
