# Production Readiness Checklist — Istiak Ads Management

Last verified: 2026-11-25

## Summary Status

| Area | Status | Notes |
| :--- | :--- | :--- |
| Production Django settings (`prod.py` / `base.py`) | **OK** | `DEBUG=False`, `ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`, `SECRET_KEY` required from env, `SESSION_COOKIE_SECURE`, `CSRF_COOKIE_SECURE`, `SESSION_COOKIE_HTTPONLY`, `SameSite=Lax`, `SECURE_SSL_REDIRECT=True` |
| HSTS (`SECURE_HSTS_SECONDS`) | **NEEDS OWNER** | Defaults to `0` in `prod.py`; set `SECURE_HSTS_SECONDS=31536000` in production `.env` once all subdomains serve HTTPS |
| Two-Factor Authentication (`TWO_FACTOR_ENABLED`) | **FIXED** | Defaults to `True` in `prod.py`; `AccountsConfig.ready()` logs a startup `WARNING` if `TWO_FACTOR_ENABLED=False` while `DEBUG=False` |
| Database (`DATABASE_URL` / PostgreSQL) | **OK (NEEDS OWNER for prod DB)** | Local uses SQLite; `psycopg` is installed and `env.db("DATABASE_URL")` supports `postgres://user:pass@host:5432/dbname`. Owner must provision PostgreSQL and set `DATABASE_URL` |
| Frontend production build & mock-mode lock | **OK** | `npm run build` succeeds; `frontend/src/lib/api/mode.ts` forces `apiMode = "http"` and hides demo logins when `NODE_ENV === "production"` |
| `.env.example` (backend & frontend) | **FIXED** | All required variables listed with empty values and short comments, including `STELLAR_CLIENT`, `STELLAR_AUTH_USER`, `STELLAR_AUTH_CODE`, `STELLAR_DEVICE_IDS`, `TWO_FACTOR_ENABLED`, `NEXT_PUBLIC_API_MODE` |
| Static / media files for cPanel | **OK** | Django is API-only (no `staticfiles` app); Next.js `npm run build` produces static output (`out/`) served by cPanel/web server while `/api/*` proxies to Django |
| `sync_stellar` cron job (every 5 minutes) | **OK** | Documented below; uses `FileLock` to prevent overlapping runs and respects Stellar RAMS rate limits |
| No auto-seeded demo data in production | **OK** | `seed_demo` refuses to run when `DEBUG=False`; use `create_admin` for initial production admin setup |

---

## 1. Production Settings (`backend/config/settings/prod.py`)

- `DEBUG = False` (hardcoded in `prod.py`).
- `SECRET_KEY = env("DJANGO_SECRET_KEY")` — Django raises `ImproperlyConfigured` at startup if missing.
- `ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS")` — required in `prod.py`.
- `CSRF_TRUSTED_ORIGINS = env.list("CSRF_TRUSTED_ORIGINS")` — required in `prod.py`.
- **Cookies & HTTPS:**
  - `SESSION_COOKIE_SECURE = True`
  - `CSRF_COOKIE_SECURE = True`
  - `SESSION_COOKIE_HTTPONLY = True`
  - `SESSION_COOKIE_SAMESITE = "Lax"`
  - `CSRF_COOKIE_SAMESITE = "Lax"`
  - `SECURE_SSL_REDIRECT = env.bool("SECURE_SSL_REDIRECT", default=True)`
  - `SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")`
  - `X_FRAME_OPTIONS = "DENY"`, `SECURE_CONTENT_TYPE_NOSNIFF = True`, `SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"`
- **HSTS:** `SECURE_HSTS_SECONDS` defaults to `0`. Once HTTPS is verified on all subdomains, set `SECURE_HSTS_SECONDS=31536000` in production `.env`.
- **2FA:** `TWO_FACTOR_ENABLED` defaults to `True` in `prod.py`. If `TWO_FACTOR_ENABLED=False` while `DEBUG=False`, `accounts.apps.AccountsConfig.ready()` logs a startup `WARNING`.

## 2. Database (PostgreSQL via `DATABASE_URL`)

- Local development uses SQLite (`DATABASE_URL=sqlite:///db.sqlite3`).
- Production uses PostgreSQL via `DATABASE_URL=postgres://<user>:<password>@<host>:5432/<dbname>`.
- `psycopg` is included in the backend environment and parsed via `django-environ` (`env.db("DATABASE_URL")`).
- On first production deploy, run:
  ```bash
  DJANGO_SETTINGS_MODULE=config.settings.prod python manage.py migrate
  ```

## 3. Frontend Production Build & Mock Mode Guard

- `npm run build` (and `postbuild` RSC export) produces the static site in `frontend/out/`.
- In `frontend/src/lib/api/mode.ts`:
  - `apiMode` is forced to `"http"` whenever `process.env.NODE_ENV === "production"`.
  - `demoLoginsVisible()` returns `false` whenever `NODE_ENV === "production"`.
  - Mock mode and demo login cards are impossible in production builds.

## 4. Environment Files (`.env.example`)

- `backend/.env.example` and `frontend/.env.example` list every required variable with empty values and short comments.
- Never commit `.env` or `.env.local` to git.

## 5. cPanel Static Files & Reverse Proxy

- The Django backend serves JSON APIs under `/api/v1/*` only (`django.contrib.staticfiles` is not used).
- Deploy `frontend/out/` to the web root (`public_html/`) and configure Apache/Nginx/Passenger to proxy `/api/*` requests to the Django WSGI app (`config.wsgi:application` with `DJANGO_SETTINGS_MODULE=config.settings.prod`).

## 6. Stellar `sync_stellar` Cron Job (Every 5 Minutes)

Add this cron entry in cPanel Cron Jobs (adjust paths for your cPanel user and virtualenv):

```cron
*/5 * * * * DJANGO_SETTINGS_MODULE=config.settings.prod /home/<cpanel_user>/virtualenv/istiak-ads/backend/3.12/bin/python /home/<cpanel_user>/istiak-ads/backend/manage.py sync_stellar >> /home/<cpanel_user>/logs/sync_stellar.log 2>&1
```

- `sync_stellar` uses a file lock (`stellar_sync.lock`) so overlapping cron runs exit cleanly.
- Machine user list refresh (`sync_machine_users_for_company`) is throttled to at most once per hour during scheduled syncs.

## 7. Demo Data & Initial Admin Creation

- `python manage.py seed_demo` refuses to run when `DEBUG=False` (`CommandError`).
- To create the initial company and admin account in production:
  ```bash
  ADMIN_PASSWORD='<strong-password>' DJANGO_SETTINGS_MODULE=config.settings.prod python manage.py create_admin --username <admin.username> --full-name "<Full Name>"
  ```
  (Clear `ADMIN_PASSWORD` from the shell environment immediately afterward.)

## 8. Items Requiring Owner Action Before Go-Live

1. Provision production PostgreSQL database and set `DATABASE_URL` in production `backend/.env`.
2. Generate and set `DJANGO_SECRET_KEY`, `FIELD_ENCRYPTION_KEYS`, `IDENTIFIER_HMAC_KEY`, `DJANGO_ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`, and `STELLAR_*` credentials in production `backend/.env`.
3. Enable `SECURE_HSTS_SECONDS=31536000` once HTTPS is confirmed on all subdomains.
4. Configure cPanel static hosting (`frontend/out/`), Passenger WSGI (`config.wsgi:application`), and the 5-minute `sync_stellar` cron job.
5. Run `migrate` and `create_admin` on the production server.
