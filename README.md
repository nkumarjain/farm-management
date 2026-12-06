# Farm Management

This project is a small farm ledger with a plain HTML/CSS/JavaScript frontend and a Go + Chi backend. The backend stores transactions in a remote TiDB Cloud database using its MySQL-compatible connection. The frontend is served locally by Python.

## What you need

Install these once on your Windows 10 or Windows 11 computer:

- **Go 1.22 or newer**. The required version is listed in `go.mod`.
- **Python 3**. It is used only to serve the frontend files locally.
- **Visual Studio Code** (VS Code) to open and edit the project.
- A **TiDB Cloud** cluster, database username, and password. The cluster must allow connections from your computer's network/IP address.
- Internet access the first time you start the backend, so Go can download the project's dependencies and connect to TiDB Cloud.

You do not need to install MySQL locally. The project already includes its MySQL-compatible Go driver. The database schema can be run in TiDB Cloud's SQL Editor.

## One-time setup

### 1. Open the project in VS Code

1. Start VS Code.
2. Choose **File > Open Folder...**.
3. Select the `farm-magnement` project folder (the folder containing `main.go`, `go.mod`, `index.html`, and `migrations`).
4. If VS Code asks whether you trust the folder, trust it only if you know this is your project.

You can also open PowerShell in the project folder and run `code .` if the VS Code command is installed.

### 2. Create the local environment file

In VS Code's Explorer, create a new file in the project folder named `.env`. Enter the settings below, then replace the sample host, username, and password with your own TiDB Cloud values. Do not copy real credentials from a shared example file. Keep `.env` private. Do not paste its contents into messages or commit it to source control.

Open `.env` and fill in these values using **Connect** details in your TiDB Cloud cluster:

```dotenv
DB_HOST=your-cluster-host-from-tidb
DB_PORT=4000
DB_USER=your-tidb-username
DB_PASSWORD=your-tidb-password
DB_NAME=farm_management
DB_TLS=true
SERVER_ADDR=:8080
```

Replace the example host, username, and password with the values shown by TiDB Cloud. Do not include angle brackets or quote the values. `DB_PORT` is normally `4000`; use the port shown by the cluster's **Connect** details. Keep `DB_TLS=true` for TiDB Cloud. The migration and application use the database name `farm_management`; make sure `DB_NAME` has exactly that value.

At startup, the backend reads `.env` from its current working folder. If a variable is already set in Windows or the terminal, that environment value takes precedence over `.env`.

### 3. Create and initialize the TiDB database

The schema file is `migrations/001_create_transactions.sql`. It creates the `farm_management` database and the `transactions` table used by the app.

1. Sign in to the [TiDB Cloud console](https://tidbcloud.com/).
2. Open the cluster used by this app and choose **SQL Editor**, if it is available for that cluster.
3. Open `migrations/001_create_transactions.sql` in VS Code, copy its full contents, and paste them into TiDB Cloud's SQL Editor.
4. Run all statements in order. In the TiDB Cloud SQL Editor on Windows, **Shift+Ctrl+Enter** runs all statements, as described in the [TiDB Cloud SQL Editor guide](https://docs.pingcap.com/tidbcloud/explore-data-with-sql-editor/). Confirm the editor reports success.
5. Confirm that `farm_management` contains the `transactions` table. The app expects this table when listing or saving records.

TiDB Cloud SQL Editor availability depends on the cluster type. If SQL Editor is unavailable, use a MySQL-compatible SQL client configured with the cluster's host, port, username, password, and required TLS connection. Run the statements in `migrations/001_create_transactions.sql` in order. If the cluster account cannot create databases, create `farm_management` in the TiDB Cloud console first and then run the table creation statement while connected to that database.

### 4. Download Go dependencies (one time, or after dependencies change)

In VS Code choose **Terminal > New Terminal**. Make sure the terminal is in the project folder, then run:

```powershell
go mod download
```

## Start the application (each time)

The backend and frontend run in two separate PowerShell terminals. Leave both terminals open while using the app.

### Terminal 1: Go + Chi backend

From the project folder, run:

```powershell
go run .
```

The backend reads `.env`, checks the TiDB connection at startup, and listens on `http://localhost:8080`. Keep this terminal open. A successful start prints a message that the Farm Management API is listening. If startup exits with an error, check the database settings and connection before starting the frontend.

### Terminal 2: frontend

Open another VS Code terminal with **Terminal > New Terminal**. Make sure it is also in the project folder, then run:

```powershell
python -m http.server 8000
```

If the `python` command is not recognized, try:

```powershell
py -3 -m http.server 8000
```

Use one of these commands, not both. Keep the terminal open.

### Open the app

In your browser, open:

**http://localhost:8000**

The frontend is served on port 8000 and sends API requests to the backend on port 8080. Opening the HTML file directly from File Explorer will not run the Python web server.

## Check the database connection

Open **http://localhost:8080/api/health** in a browser. A successful response is:

```json
{"status":"ok"}
```

The backend only starts its HTTP server after its database ping succeeds, so this response confirms that the backend connected to the configured database at startup. It does not confirm that the schema exists; open **http://localhost:8080/api/transactions/** to check the transaction table. A successful response is a JSON list (it can be empty). If that endpoint returns an error, check that the migration ran against the same cluster and that `DB_NAME` is `farm_management`.

## Stop and restart

- To stop a server, click its terminal and press **Ctrl+C**.
- Stop both the frontend and backend terminals to close the whole app.
- To restart, run `go run .` in the backend terminal and `python -m http.server 8000` (or the `py -3` version) in the frontend terminal again. You do not need to rerun the migration each time.
- If you edit `.env`, stop and restart the backend so it reads the updated values.

## Common problems

| Problem | What to check |
| --- | --- |
| `go` is not recognized | Install Go 1.22 or newer, then close and reopen VS Code so Windows refreshes `PATH`. Check with `go version`. |
| `python` is not recognized | Install Python 3 and enable its PATH option during setup, or use `py -3 -m http.server 8000`. Check with `py -3 --version`. |
| Backend says `DB_HOST must be set` (or another `DB_* must be set`) | Confirm `.env` is named exactly `.env`, is in the project folder, and has a value for each required setting: `DB_HOST`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME`. |
| Backend says it could not load `.env` | Check that `.env` is saved as plain text in the project folder and that each non-comment line uses `NAME=value` format. |
| `MySQL connection failed` or connection timeout | Check the host and port against TiDB Cloud's **Connect** details, verify your network/IP is allowed by the cluster, check internet access and cluster status, and make sure `DB_TLS=true`. |
| Authentication or access denied error | Re-enter the TiDB username and password in `.env` carefully. Use the database credentials from the cluster connection details, not your TiDB Cloud website login. Restart the backend after changing `.env`. |
| `mysql_native_password` authentication error | The Go connection is configured to allow this MySQL authentication method. If the error continues, confirm the credentials and authentication method in TiDB Cloud's connection details, then restart the backend. |
| API health works but transactions return an error | Run `migrations/001_create_transactions.sql` against the same cluster and confirm `.env` has `DB_NAME=farm_management`. |
| `listen tcp :8080` or `:8000` says address already in use | Another process is using that port. Stop the earlier app/server terminal with Ctrl+C, then start it again. |
| Browser page does not load | Confirm the Python server terminal is still running, then open exactly `http://localhost:8000`. |
| Page opens but reports the API is offline | Confirm the Go backend terminal is still running and `http://localhost:8080/api/health` returns `{"status":"ok"}`. |

## Project files

- `main.go` — Go + Chi API and database connection.
- `go.mod` and `go.sum` — Go dependency information.
- `.env.example` — environment settings example; use the safe template above to create your private `.env` file.
- `migrations/001_create_transactions.sql` — database and table setup.
- `index.html`, `views/`, `styles.css`, and `js/` — frontend files.
