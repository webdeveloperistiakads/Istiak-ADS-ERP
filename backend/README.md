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
