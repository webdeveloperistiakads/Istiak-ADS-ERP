# Deploy to cPanel (GotMyHost)

Two uploads: `frontend.zip` (static website) and `backend.zip` (Django API).
Replace `erp.example.com` with your domain and `USER` with your cPanel user name.

## Update the LIVE site (`https://team.istiakads.com`, API at `/api`)

For the running same-domain site: frontend in the domain's document root, Python app mounted at
`/api`. `APP_ROOT` is the *Application root* shown in *Setup Python App*. On your PC, from a clean
checkout: `python scripts/build_release.py --api-base https://team.istiakads.com`.

1. **Back up first.** cPanel -> *Backup* (or `python manage.py backup_db --output <backup folder>`):
   download the PostgreSQL database. In *File Manager*, *Compress* `APP_ROOT` and the document root
   and download both. Keep the previous `backend.zip` and `frontend.zip`.
2. *Setup Python App* -> **Stop App**. Pause the cron jobs.
3. Upload `backend.zip` into `APP_ROOT` and **Extract** with overwrite. The zip holds no `.env`, so
   the server `.env`, `mediafiles` and `logs` stay. **Never overwrite or replace the server `.env`**
   (`.env.example` in the zip is only a template).
4. **Run Pip Install** -> `requirements.txt`. The pins are Django 5.1.15 and DRF 3.16.1, which
   PostgreSQL 13 needs.
5. Run `manage.py migrate --plan` (Terminal, or *Setup Python App* -> **Execute python script**);
   run `manage.py migrate` only if it lists something. The Stellar rate-limit update adds
   **no migration**.
6. `collectstatic`: nothing to do, the backend serves only the API and has no static files app.
7. In the document root delete the old `_next` folder only, upload `frontend.zip`, **Extract** with
   overwrite. Keep the `api` folder, `.well-known` and `cgi-bin`.
8. **Start App** / **Restart**, then re-enable the cron jobs.
9. Quick checks: `https://team.istiakads.com/api/v1/health` shows
   `{"status":"ok","database":"ok"}`; `/login/` loads without demo logins; after signing in,
   `/admin/fingerprint/` loads.

**Rollback:** Stop App, delete `_next`, extract the compressed copies (or the previous zips) over the
document root and `APP_ROOT`, Run Pip Install -> `requirements.txt`, restart. Restore the database
backup only if this update ran a migration (it replaces data entered since).

## Layout

| What | URL | Server folder |
| --- | --- | --- |
| Frontend (static files) | `https://erp.example.com/` | the domain's document root, e.g. `/home/USER/public_html` |
| Backend (Python app) | `https://erp.example.com/api` | `/home/USER/istiak-ads-erp/backend` (outside `public_html`) |

Both must use **the same domain**: sign-in cookies and CSRF protection depend on it, and the backend
has no cross-origin (CORS) setting. The frontend is a static export (no server-side code), so it
needs **no Node.js app**.

## Check first (ask GotMyHost if unsure)

- *Setup Python App* offers **Python 3.12 or newer**.
- **PostgreSQL 15 or newer** is available (cPanel -> *PostgreSQL Databases*). MySQL/MariaDB is not
  supported.
- Terminal or SSH access, and SSL (AutoSSL) on the domain. Turn on **Force HTTPS Redirect** under
  *Domains*.

## Before every deploy: back up

**Back up the production database before migrating**, and keep the previous two zips.

```bash
cd /home/USER/istiak-ads-erp/backend
python manage.py backup_db --output /home/USER/backups/istiak-ads
```

(First deploy: nothing to back up yet.)

## Backend

1. cPanel -> *PostgreSQL Databases*: create a database and a user, and give the user all privileges.
2. cPanel -> *Setup Python App* -> *Create Application* (do this **before** uploading, so cPanel's
   placeholder `passenger_wsgi.py` gets overwritten):
   - Python version: 3.12+
   - Application root: `istiak-ads-erp/backend`
   - Application URL: your domain, with `api` in the path box
   - Startup file: `passenger_wsgi.py`, entry point: `application`
3. *File Manager*: upload `backend.zip` into `istiak-ads-erp/backend` and **Extract** (overwrite).
4. Terminal: activate the environment (cPanel shows the exact `source ...` command at the top of
   the app page), then:

   ```bash
   cd /home/USER/istiak-ads-erp/backend
   mkdir -p ../mediafiles ../logs
   pip install --upgrade pip
   pip install -r requirements.txt
   cp .env.example .env && chmod 600 .env
   python generate_secrets.py      # paste the three lines into .env
   ```

5. Edit `.env`: fill every `<FILL: ...>` value. To connect the scanner, also fill
   `STELLAR_AUTH_USER`, `STELLAR_AUTH_CODE`, `STELLAR_DEVICE_IDS` and set `STELLAR_CLIENT=rams`.
6. Check, create the tables and the first admin:

   ```bash
   python manage.py check --deploy      # only the HSTS warning is expected at first
   python manage.py migrate
   python manage.py create_admin --username your.name --full-name "Your Name"
   ```

   `create_admin` asks for the password and creates the company "Istiak Ads" if missing.
   There is **no `collectstatic` step**: the backend serves only the API.
7. *Setup Python App* -> **Restart**.

## Frontend

1. *File Manager*: upload `frontend.zip` into the document root and **Extract**.
2. Turn on *Show Hidden Files* and confirm `index.html` and `.htaccess` are there. Do not delete the
   `api` folder that cPanel created for the Python app.

## Scheduled jobs (cPanel -> *Cron Jobs*)

Set once at the top of each command:
`cd /home/USER/istiak-ads-erp/backend && /home/USER/virtualenv/istiak-ads-erp/backend/3.12/bin/python manage.py`

| Schedule | Command | Purpose |
| --- | --- | --- |
| `*/5 * * * *` | `sync_stellar --company istiak-ads >> <log file> 2>&1` | Import fingerprint punches (needs `STELLAR_CLIENT=rams`) |
| `*/5 * * * *` | `remind_breaks` | Long-break notices |
| `*/15 * * * *` | `send_reminders` | Task and meeting reminders |
| `10 0 * * *` | `auto_report_drafts` | Weekly/monthly report drafts (server clock may differ from Dhaka) |
| `20 0 * * *` | `queue_kpi` | Propose KPI items for approval |
| `15 2 * * *` | `backup_db --output /home/USER/backups/istiak-ads` | Nightly backup (keeps 14) |
| `0 3 * * *` | `cleanup_iris_attachments --days 30` | Delete old Iris uploads |

The full Stellar line:

```cron
*/5 * * * * cd <app root> && <venv python> manage.py sync_stellar --company istiak-ads >> <log file> 2>&1
```

Run only **one** Stellar sync schedule: stop the scheduler on your PC once the server cron is on.

## Test

1. `https://erp.example.com/api/v1/health` shows `{"status":"ok","database":"ok"}`.
2. `https://erp.example.com/login/` loads, with no demo login buttons.
3. Sign in, set up Google Authenticator, save the backup codes.
4. *Fingerprint* page: check the status and press **Sync Now** once.
5. Refresh a deep page such as `/admin/employees/`: it must load, not show 404.

If the API shows an error, read `istiak-ads-erp/logs/app.log` and the Passenger log.

## After 1-2 days of working HTTPS

Set `SECURE_HSTS_SECONDS=31536000` in `.env` and restart.

## Update

Back up the database, move the old zips aside, upload and extract the new ones over the old files
(`.env`, `mediafiles` and `logs` are not in the zips), then run
`pip install -r requirements.txt` and `python manage.py migrate`, and restart. For the frontend,
delete the old `_next` folder before extracting.

## Rollback

1. Extract the previous `backend.zip` and `frontend.zip` over the folders, then restart.
2. If the failed release ran migrations, restore the backup taken before it. This **replaces** the
   database and loses anything entered since:

   ```bash
   pg_restore --clean --if-exists --no-owner -d "<DATABASE_URL>" /home/USER/backups/istiak-ads/backup-YYYYMMDD-HHMMSS.dump
   ```

## Rebuilding the zips

On your PC, from the repository root, with changes committed: `python scripts/build_release.py`.
It writes both zips and `release/CHECKSUMS.txt`.
