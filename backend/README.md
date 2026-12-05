# Backend (Django)

Python 3.12+, Django 5.1 + DRF (pinned for PostgreSQL 13.23, see `release/DEPLOY.md`). Plan: [docs/backend/backend-plan.md](../docs/backend/backend-plan.md); wire contract: [docs/backend/api-contract.md](../docs/backend/api-contract.md).

> **Current local database: SQLite** (`DATABASE_URL=sqlite:///db.sqlite3` in `.env`), for local dev/tests only.
> PostgreSQL is the real target; switch with the steps below as soon as the database role exists.

## Run locally (Windows PowerShell, from `backend/`)

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\pip install -r requirements-dev.txt
Copy-Item .env.example .env        # then set DJANGO_SECRET_KEY and DATABASE_URL
.\.venv\Scripts\python manage.py migrate
.\.venv\Scripts\python manage.py seed_demo      # dev only: sadia.karim / rahim.uddin / ayesha.siddika
.\.venv\Scripts\python manage.py runserver      # http://127.0.0.1:8000/api/v1/health
.\.venv\Scripts\python -m pytest
.\.venv\Scripts\ruff check . ; .\.venv\Scripts\ruff format --check .
```

## Sign in locally (demo users)

`seed_demo` prints each demo user's password and, for Sadia and Rahim, a fixed authenticator key and
`otpauth://` link. In Google Authenticator choose **Add a code -> Enter a setup key**, account
`sadia.karim`, key `LAOQIEEV7CBLUYFANHGY3ZIM3UR6R63Y` (time-based). Then sign in with `Glass@Sky7` and the
six-digit code. Rahim's key is `NV5FSWL4JH7PV5VFBJW3CSQFTRXXAYUT`. Ayesha is a first login: new password,
then scan the setup QR (`/api/v1/auth/two-factor/qr`). These keys are public dev fixtures; rerunning
`seed_demo` resets the three users.

## Run with the frontend (HTTP mode)

Two terminals. `next dev` proxies `/api` to Django, so session and XSRF cookies stay same-origin:

```powershell
# terminal 1, from backend/
.\.venv\Scripts\python manage.py runserver 127.0.0.1:8000
# terminal 2, from frontend/
$env:NEXT_PUBLIC_API_MODE="http"; npm run dev      # open http://localhost:3000/login/
```

Connected so far: sign-in, 2FA, first-login setup and logout (B12a); dashboard, admin/work/me reads and
employees, departments, roles (B12b); other screens show
"This screen is not connected to the server yet." The static export (`npm run build`) has no proxy.

## Attendance sync (Stellar RAMS)

`.\.venv\Scripts\python manage.py sync_stellar --company istiak-ads` runs one import (`--company` is
required when several companies exist). With `STELLAR_CLIENT=rams` it sends at most one RAMS request
per 5 minutes (docs/backend/integrations/stellar-rams.md).
The API route `POST /api/v1/admin/attendance/sync` instead records a `SyncRun` and database `Job`,
returns 202 with a `SyncReceipt`, and lets `run_jobs` do the import. Poll
`GET /api/v1/admin/attendance/sync-status?id=<sync-public-id>`; GET never triggers a sync. At most one
queued/running run exists per company, a queued run older than 10 minutes expires, and an
`Idempotency-Key` replays the same run. `lastSyncAt` reports the newest succeeded run.

Drain the queue every minute from cron/cPanel (`--limit` defaults to 10):

```cron
* * * * * cd /path/to/Istiak-ADS-ERP/backend && ./.venv/bin/python manage.py run_jobs --queue=integrations
```

On Windows, run the same drain manually with
`.\.venv\Scripts\python manage.py run_jobs --queue=integrations`. Development uses
`STELLAR_CLIENT=fake` and `attendance/fixtures/stellar_fake.json`; the queued runner always uses that
deterministic fake client. The real RAMS client (`STELLAR_CLIENT=rams`) is not implemented until the
vendor confirms its API (see `attendance/stellar.py`), so no queue path can reach it yet.

## API speed limits

B14 adds company-scoped, per-user limits: 120/minute for safe reads, 30/minute for writes and
1/minute for attendance-sync POSTs. The first excess request returns `429 rate_limited` with an
integer `Retry-After`. Auth, CSRF, health and public `POST /api/v1/complaints` stay exempt from these
business scopes; the existing per-IP auth caps still apply. Test settings raise the limits, and
specific tests override one scope to prove the 429 contract.

## Salary and KPI follow-ups (B7)

Salary reads: `GET /api/v1/employees/{employeeId}/salary?month=YYYY-MM` (admin or own employee)
and `GET /api/v1/me/salary?month=YYYY-MM` (employee only; defaults to the current Dhaka month).
Admins create increments at `POST /api/v1/admin/employees/{employeeId}/increments`, with an
`Idempotency-Key` and `{amount,effectiveDate,reason}`. Increments apply to the whole effective month
for payroll; the Employee projection adds only increments effective by today.
`POST /api/v1/admin/payroll/{month}/finalize` freezes closed-month rows, policy, ledger and attendance.
An original key replays success; a fresh finalization gives 422. Both mutations currently return
`{increments,finalized}`, the payroll slice of AdminData, until its B11 aggregate exists.

All salary calculations use Decimal; the day rate is base / 30, and only the total late deduction
is rounded half-up to whole BDT (the displayed day rate is rounded separately). Paid leave has no cut.
Finalized months reject new leave, KPI approvals and point writes with 409; KPI rejection remains allowed
as required by the contract. Late provider corrections retain raw punches and create
`source_correction_flags`, preserving finalized payroll and its source attendance.

Run `.\.venv\Scripts\python manage.py queue_kpi` daily from cron (optional `--company SLUG`)
to queue late-check-in and overdue-task candidates. Stellar sync also evaluates new check-ins.
Neither path applies points. Overdue evaluation is once per original task deadline, including no-match
evaluations; editing rules or rerunning cron cannot replay it. `seed_demo` resets only the demo company,
including payroll, and loads ten increments plus Rahim's mock salary history; DEBUG is required.

`.\.venv\Scripts\python -m pytest tests/test_payroll_races.py` checks finalization against leave,
KPI and manual writers in both orderings on PostgreSQL. These six tests explicitly skip on SQLite.

## Daily reports and Meeting Zone (B8a)

Employee routes under `/api/v1`: `GET /me/reports/daily/{date}/draft` auto-fills from owned tasks
and refreshes current meeting/time data; it does not persist a new draft. `PUT /me/reports/daily`
replaces `{date,done,upcoming,dayNote}` (items have `id,text` and optional `taskId,dueDate`).
`POST /me/reports/daily/{id}/submit` takes `{}` and freezes identity, role, time, schedule and
deduplicated task counts exactly once. Name/role/timestamps and totals are server-owned.
Empty reports need a note; any running break starting on/before the report date blocks submission.
PDF metadata is returned with the report; PDF generation and download stay in the browser.

`GET /me/reports` returns own drafts and submissions; `GET /admin/reports` returns company
submissions only. Both return `{items,total,page,pageSize:50}`, with `kind`, `from`, `to`,
`departmentId`, `employeeId` (admin only) and `page` filters; pages clamp to the last page.
`GET /reports/{id}` is owner-only or admin for submitted reports. B8a implements daily reports;
period report generation and productivity endpoints remain later B8 work.

Employees use `GET/POST /me/meetings` and `PATCH /me/meetings/{id}`. Writes take
`{date,title,startTime,endTime,note?}` with Dhaka `HH:mm` times; POST also accepts `id` for an edit.
A create with an `Idempotency-Key` replays the same meeting and rejects different content with 409.
Range reads require `from`/`to`; `GET /admin/meetings` also requires `employeeId` and is read-only.
Meetings must be in recorded attendance, after joining, and end by server now. Overlaps are allowed
and counted once. Both old and new dates must be free of submitted reports and finalized payroll.

Report submission, meeting writes and finalization share company/month/employee locks. Source
corrections referencing a submitted report are flagged instead of rewriting its attendance.
The break source table supports report snapshots and the active-break gate; break action routes
are outside B8a. `seed_demo` resets 93 submitted reports, 11 Meeting Zone entries and their mock
break data. October's synthetic evidence stays embedded in report snapshots, as in the mock.

Daily `manage.py queue_kpi` now also proposes R7 missing-report candidates for past scheduled
dates with attendance evidence, excluding PL/Off/submitted/finalized dates. On-time submission
proposes R6 once in the submission transaction. Neither hook applies points.
`tests/test_report_races.py` verifies submission versus meeting edit in both orders on PostgreSQL;
its two tests explicitly skip on SQLite.

## Switch to PostgreSQL

1. In a PowerShell window (asks for the `postgres` superuser password):

   ```powershell
   & "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h localhost -c "CREATE ROLE istiak LOGIN CREATEDB PASSWORD '<choose-a-password>';" -c "CREATE DATABASE istiak_ads OWNER istiak;"
   ```

   `CREATEDB` lets pytest create its `test_istiak_ads` database.
2. In `.env`: `DATABASE_URL=postgres://istiak:<that-password>@localhost:5432/istiak_ads`
3. `.\.venv\Scripts\python manage.py migrate`, `seed_demo`, then `python -m pytest` (all tests must pass on PostgreSQL).

If the postgres password is lost: as Windows administrator, temporarily set the `127.0.0.1/32` and `::1/128`
lines in `C:\Program Files\PostgreSQL\16\data\pg_hba.conf` to `trust`, restart service `postgresql-x64-16`,
run step 1 without a password, then restore the file and restart again.
