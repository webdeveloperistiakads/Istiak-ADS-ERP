# Deploy to cPanel (GotMyHost): team.istiakads.com + team-api.istiakads.com

No reverse proxy and no cPanel Terminal. The static frontend calls the API host directly with
cookies. **Deploy the backend first** and upload the frontend only after the API health check passes.

## Update the LIVE site (`https://team.istiakads.com`, API at `/api`)

For the running same-domain site: frontend in the domain's document root, Python app mounted at
`/api`. `APP_ROOT` is the *Application root* shown in *Setup Python App*. Rebuild with
`python scripts/build_release.py --api-base https://team.istiakads.com`.

1. **Back up first.** cPanel -> *Backup* (or `python manage.py backup_db --output <backup folder>`):
   download the PostgreSQL database. In *File Manager*, *Compress* `APP_ROOT` and the document root
   and download both. Keep the previous `backend.zip` and `frontend.zip`.
2. *Setup Python App* -> **Stop App**. Pause the cron jobs.
3. Upload `backend.zip` into `APP_ROOT` and **Extract** with overwrite. The zip holds no `.env`, so
   the server `.env`, `mediafiles` and `logs` stay. Check `.env` is still there.
4. If `requirements.txt` changed (or you are not sure), **Run Pip Install** -> `requirements.txt`.
5. Run `manage.py migrate --plan` (Terminal, or *Setup Python App* -> **Execute python script**);
   run `manage.py migrate` only if it lists something. The Stellar rate-limit update has
   **no migration**. `collectstatic` is not needed: the backend serves only
   the API.
6. In the document root delete the old `_next` folder only, upload `frontend.zip`, **Extract** with
   overwrite. Keep the `api` folder, `.well-known` and `cgi-bin`.
7. **Start App** / **Restart**, then re-enable the cron jobs.
8. Quick checks: `https://team.istiakads.com/api/v1/health` shows
   `{"status":"ok","database":"ok"}`; `/login/` loads without demo logins; after signing in,
   `/admin/fingerprint/` loads.

**Rollback:** Stop App, delete `_next`, extract the compressed copies (or the previous zips) over the
document root and `APP_ROOT`, run Pip Install if `requirements.txt` changed back, restart. Restore
the database backup only if this update ran a migration (it replaces data entered since).

The sections below describe the two-host layout (`team-api.istiakads.com`); do not follow their
addresses or `.env` values on the `/api` site.

## Two-host layout

| What | URL | Server folder |
| --- | --- | --- |
| Frontend (static files) | `https://team.istiakads.com/` | document root shown under *Domains* |
| Main API (Python app) | `https://team-api.istiakads.com/api/v1` | `/home/istiakads/team-backend` |
| Test API (reference, **leave it alone**) | `https://team-api.istiakads.com/pg13-test` | `/home/istiakads/team-backend-pg13-test` |

Server: Python 3.12, PostgreSQL 13.23, Django 5.1.15, DRF 3.16.1.

## Files (in `release/` on the build PC; check them against `CHECKSUMS.txt`)

| File | Upload to, then **Extract** |
| --- | --- |
| `cpanel-tools.zip` | `/home/istiakads/team-backend` (creates `cpanel_tools/`) |
| `backend.zip` | `/home/istiakads/team-backend` (overwrite) |
| `frontend.zip` | document root of `team.istiakads.com` |

The zips hold no `.env`, passwords, database dumps, tests or demo data. Your server `.env`,
`mediafiles` and `logs` are not touched by extracting.

## A. Backend (main app)

Scripts run from *Setup Python App* -> edit the **main** app -> **Execute python script**, using
the full path `/home/istiakads/team-backend/cpanel_tools/<name>.py`. Each ends with one line:
`RESULT: SUCCESS`, `ABORTED - reason` or `FAILED - error type`. **Stop at anything but SUCCESS.**

1. **Note the app settings** (screenshot): Python version **3.12**, application root
   `team-backend`, application URL `team-api.istiakads.com` with an empty path, startup file
   `passenger_wsgi.py`, entry point `application`, and any environment variables listed there
   (they override `.env`). Do not edit or delete the pg13-test app.
2. **Upload `cpanel-tools.zip`** to `/home/istiakads/team-backend` and Extract.
3. **Run `step1_check.py`** (changes nothing). It prints the database the main app really uses.
   If it fails with `ModuleNotFoundError`, the app has no packages yet: first *Compress* the
   `team-backend` folder into `/home/istiakads/backups/` and download it, then do steps 6 and 8
   and come back here.
4. **Confirm the database.** Compare the printed name with cPanel -> *PostgreSQL Databases*. It
   must be the production database, never `istiakads_rp_pg13_test`, and its user and company list
   must contain no demo or test accounts. If it is wrong, create or choose the production
   database, add the database user to it with all privileges, correct `DATABASE_URL` in `.env`,
   and run step 1 again. Never copy test users or test data into it.
   Then in *File Manager* create `cpanel_tools/expected_database.txt` with that name on one line.
5. **Run `step2_backup.py`** (before any file is replaced). It writes to
   `/home/istiakads/backups/team-backend/`: `app-<time>.zip` (code and `.env`),
   `packages-<time>.txt` and `database-<time>.dump`. Download all three. Also *Compress*
   `mediafiles` (the `MEDIA_ROOT` folder in `.env`) if it exists, and download it.
   - If it says the database was **not** backed up: use cPanel -> *Backup* (or *Backup Wizard*) to
     download that database, then create `cpanel_tools/manual_database_backup.txt` with the
     database name.
   - If the database already holds data, test the migration on a copy first: see section E.
6. Press **Stop App**. Upload **`backend.zip`** to `/home/istiakads/team-backend` and Extract with
   overwrite.
7. **Edit `.env`** (*File Manager* -> *Show Hidden Files*). **Keep every existing secret and
   `DATABASE_URL`.** Changing `FIELD_ENCRYPTION_KEYS` breaks saved authenticators. Set exactly:

   ```
   DJANGO_ALLOWED_HOSTS=team-api.istiakads.com
   CSRF_TRUSTED_ORIGINS=https://team.istiakads.com
   CORS_ALLOWED_ORIGINS=https://team.istiakads.com
   DJANGO_DEBUG=false
   SECURE_SSL_REDIRECT=true
   TWO_FACTOR_ENABLED=true
   IRIS_ENABLED=false
   ```

   Leave `IRIS_ENABLED` as it is if a model server is already connected. Do not add cookie-domain
   settings: cookies stay scoped to the API host.
8. **Install packages.** *Setup Python App* -> *Configuration files*: type `requirements.txt`,
   **Add**, then **Run Pip Install** -> `requirements.txt`. This moves Django down to 5.1.15 and
   DRF to 3.16.1. Use only this file (not `requirements-voice.txt`).
9. **Run `step3_plan.py`.** It checks the pins, `pip check`, `.env`, `check --deploy`, CORS and
   CSRF, and prints `migrate --plan`. The only expected warning is `security.W004` (HSTS).
10. **Run `step4_migrate.py`.** It re-checks the database name and the backup, runs the normal
    `migrate` (nothing is faked), confirms nothing is left unapplied and checks health.
11. **Admin account.** If step 1 showed no users: create `cpanel_tools/new_admin.txt` with two
    lines (your username, then a strong password of 12+ characters) and run
    `step5_create_admin.py`. The script deletes the file; check that it is gone.
12. Press **Start App** / **Restart**.
13. **Health check** (PowerShell on your PC):

    ```powershell
    curl.exe -s https://team-api.istiakads.com/api/v1/health
    ```

    It must print `{"status":"ok","database":"ok"}`. Otherwise do not deploy the frontend: read
    `logs/app.log` (the `LOG_DIR` folder in `.env`) or roll back.

Then check the browser rules:

```powershell
curl.exe -si -X OPTIONS https://team-api.istiakads.com/api/v1/auth/login -H "Origin: https://team.istiakads.com" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type,x-xsrf-token,idempotency-key"
curl.exe -si https://team-api.istiakads.com/api/v1/auth/csrf -H "Origin: https://team.istiakads.com"
```

First: `204`, `Access-Control-Allow-Origin: https://team.istiakads.com`,
`Access-Control-Allow-Credentials: true`, `X-XSRF-TOKEN` allowed. Second: `200`, a `csrfToken` in
the body, and an `XSRF-TOKEN` cookie marked `Secure` with no `Domain`. Don't paste that output
anywhere (it contains a token).

## B. Frontend

1. *Domains*: note the **document root** of `team.istiakads.com` and turn on **Force HTTPS
   Redirect** (an `http://` page is not an allowed origin).
2. *File Manager* -> *Settings* -> **Show Hidden Files**. In the document root select everything,
   **Compress** to `/home/istiakads/backups/team-frontend-<date>.zip` (outside the document root)
   and download it.
3. Delete the old `_next` folder only. Keep `.well-known`, `cgi-bin` and any folder cPanel made
   for an app.
4. Upload **`frontend.zip`** there and Extract (overwrite). Confirm `index.html` and `.htaccess`
   exist, then delete the uploaded zip.

The API address `https://team-api.istiakads.com/api/v1` is built into the files; editing
anything on the server cannot change it.

## C. Acceptance checks

Stop any local `next dev` server first. Use a private window with DevTools -> *Network*.

1. `http://team.istiakads.com/` redirects to `https://`.
2. `https://team.istiakads.com/login/` loads with no demo login buttons.
3. Sign in with your admin account (you type the password and the authenticator code). The first
   sign-in sets up the authenticator and shows backup codes: save them.
4. The admin dashboard opens. Requests go to `https://team-api.istiakads.com/api/v1/...`, none to
   `localhost` or `/pg13-test`.
5. Press F5, and open `https://team.istiakads.com/admin/employees/` directly: still signed in,
   no 404.
6. Save one harmless setting (proves CSRF on a write), sign out, sign in again.
7. `https://team-api.istiakads.com/pg13-test/api/v1/health` still answers ok.

Afterwards delete the `cpanel_tools` folder and the uploaded zips from the server.
After 1-2 days of working HTTPS, set `SECURE_HSTS_SECONDS=31536000` in `.env` and restart.

## D. Rollback

**Frontend:** delete `_next`, then extract `team-frontend-<date>.zip` over the document root.

**Backend:**

1. **Stop App.**
2. Extract the **first** `app-<time>.zip` from `/home/istiakads/backups/team-backend/` over
   `/home/istiakads/team-backend` (overwrite; restores code, `.env` and `requirements.txt`).
3. **Run Pip Install** -> `requirements.txt` (restores the old package versions;
   `packages-<time>.txt` lists what was installed).
4. **Database, only if migrations changed one that held data:** create a **new empty** database in
   cPanel, add the app's database user to it, write its name into
   `cpanel_tools/restore_into.txt`, run `rollback_restore_database.py`, then set that name in
   `DATABASE_URL`. Nothing is overwritten; anything entered after the backup is not in the copy.
   If `cpanel_tools` was deleted, upload `cpanel-tools.zip` again, or restore with cPanel ->
   *Backup*. If the database was empty before, leave it.
5. **Restart.**

Before this deployment the main API could not reach its database (it answered `503`), so rolling
the backend back returns it to that state. The test app keeps working either way.

## E. Testing the migration on a copy (only when production already holds data)

1. Create a second database (for example `istiakads_rp_copy`), add the database user to it, and
   restore the step 2 dump into it: write that name into `cpanel_tools/restore_into.txt` and run
   `rollback_restore_database.py` (after steps 6 to 8, with the app stopped).
2. Change the database name in `DATABASE_URL` to the copy, put the copy's name in
   `expected_database.txt`, run `step3_plan.py`, then create
   `manual_database_backup.txt` with the copy's name and run `step4_migrate.py`.
3. Put the production name back in `DATABASE_URL` and `expected_database.txt`, delete
   `manual_database_backup.txt`, and continue at step 9.

A copy of production data is real personal data: use a copy only with the owner's permission and
delete it afterwards.

## Scheduled jobs (cPanel -> *Cron Jobs*)

Start each command with
`cd /home/istiakads/team-backend && /home/istiakads/virtualenv/team-backend/3.12/bin/python manage.py`
(check the exact Python path at the top of the app page).

| Schedule | Command | Purpose |
| --- | --- | --- |
| `*/5 * * * *` | `sync_stellar --company istiak-ads >> <log file> 2>&1` | Fingerprint punches (needs `STELLAR_CLIENT=rams`) |
| `*/5 * * * *` | `remind_breaks` | Long-break notices |
| `*/15 * * * *` | `send_reminders` | Task and meeting reminders |
| `10 0 * * *` | `auto_report_drafts` | Weekly/monthly report drafts |
| `20 0 * * *` | `queue_kpi` | Propose KPI items for approval |
| `15 2 * * *` | `backup_db --output /home/istiakads/backups/team-backend-nightly` | Nightly backup (keeps 14) |
| `0 3 * * *` | `cleanup_iris_attachments --days 30` | Delete old Iris uploads |

The full Stellar line:

```cron
*/5 * * * * cd <app root> && <venv python> manage.py sync_stellar --company istiak-ads >> <log file> 2>&1
```

Cron times use the server clock (the business day is Asia/Dhaka). Run only **one** Stellar sync
schedule, and never point these at the test app's database.

## Known maintenance risk (accepted for this host)

- **Django 5.1 is unsupported** (security fixes ended December 2025; 5.1.15 is its last release).
- **PostgreSQL 13 is unsupported** (final release 13.23, November 2025).
- New vulnerabilities in either will not be patched. DRF is held at 3.16.1 to match.
- Mitigation: keep HTTPS and 2FA on, back up nightly and keep copies off the server, and ask
  GotMyHost for PostgreSQL 15 or newer (or move host). Then upgrade Django and DRF together and
  test before deploying. Review this every few months.

## Updating later

Repeat sections A and B with the new zips. Delete the old `_next` folder before extracting the
frontend.

## Rebuilding the zips

From the repository root on the build PC: `python scripts/build_release.py` (add `--worktree` to
include uncommitted changes). The API address defaults to `https://team-api.istiakads.com`.
