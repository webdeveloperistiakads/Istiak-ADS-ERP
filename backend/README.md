# Backend (Django)

Python 3.12+, Django 6.1 + DRF. Plan: [docs/backend-plan.md](../docs/backend-plan.md); wire contract: [docs/api-contract.md](../docs/api-contract.md).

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

## Attendance sync (Stellar RAMS)

`.\.venv\Scripts\python manage.py sync_stellar` imports punches and is safe to rerun. In development
`STELLAR_CLIENT=fake` reads `attendance/fixtures/stellar_fake.json`; the real RAMS client
(`STELLAR_CLIENT=rams`) is not implemented until the vendor confirms its API (see `attendance/stellar.py`).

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
