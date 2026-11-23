> Superseded — see [backend-plan.md](../../backend/backend-plan.md). Laravel content below is historical.

# Runtime, deployment, and operations plan

This document defines the planned local Docker environment, the cPanel shared-hosting production target, configuration boundaries, and operational procedures. All service definitions, commands, CI workflows, and runbooks below are implementation targets; nothing here is installed, configured, or deployed until a separately authorized task does so.

Last updated: 2026-10-17

## Table of contents

- [Topology](#topology)
- [Local development](#local-development)
- [Environments](#environments)
- [Environment variables](#environment-variables)
- [Production runtime](#production-runtime)
- [Deployment and CI plan](#deployment-and-ci-plan)
  - [Preview deployment (Vercel)](#preview-deployment-vercel)
- [Backups monitoring and rollback](#backups-monitoring-and-rollback)
- [Future VPS move](#future-vps-move)
- [Future integrations](#future-integrations)

## Topology

> Decision pending — default assumed: Production runs on GotMyHost cPanel shared hosting (plan unconfirmed), with a possible later move to a VPS. Before provisioning, confirm that the plan provides PHP 8.3+ with the required extensions, PostgreSQL 16+ (preferred; MySQL fallback is authorized only if this host cannot provide PostgreSQL; see backend-plan.md), SSH and Composer access, cron jobs, AutoSSL, and enough disk for backups and Phase 5 screenshots. The owner is confirming PostgreSQL availability with GotMyHost; PostgreSQL remains preferred; the final owner decision permits the documented MySQL fallback if unavailable.

Production has no Docker, no Redis, and no Node.js server. Apache (cPanel) serves the Next.js **static export** as plain files and routes API paths to Laravel's front controller. Only Laravel's `public/` directory is web-accessible; the Laravel application, `.env`, and storage live outside the document root.

```text
Browser → cPanel Apache (HTTPS via AutoSSL), one origin
          ├── / and UI assets → Next.js static export files (public_html)
          ├── /api/v1/* → Laravel public/index.php (PHP 8.3+)
          └── /sanctum/csrf-cookie → Laravel session/CSRF middleware
Laravel → PostgreSQL (database sessions, cache, and queue tables)
cron (every minute) → php artisan schedule:run → also drains the database queue
Attendance: cron/database queue → Stellar RAMS cloud adapter (API details pending)
Phase 4: Laravel queue job → WhatsApp Business Cloud API
```

> Decision pending — default assumed: Frontend and API share one origin per environment (local `http://localhost:8080`), using Sanctum stateful session cookies. In production, `.htaccess` rewrite rules send `/api/*` and `/sanctum/*` to Laravel and serve every other path from the static export. The production domain must be confirmed before provisioning.

This same-origin baseline avoids broad CORS rules. Configure trusted proxy headers and Sanctum stateful hosts for each actual deployment. Company identity comes from the signed-in user, never the hostname.

## Local development

Docker and Docker Compose are used **for local development only**. The local stack mirrors production drivers (database-backed sessions, cache, and queue; no Redis) so behavior matches shared hosting.

| Compose service | Purpose | Exposure |
| --- | --- | --- |
| `nginx` | Single local entry point; routes `/api/*` and `/sanctum/*` to Laravel and everything else to the Next.js dev server | Host port 8080 by default |
| `php-fpm` | Laravel API, PHP 8.3+, required PHP extensions | Private port 9000, never HTTP public |
| `frontend` | Next.js development server | Private port 3000, proxied by Nginx including HMR |
| `postgres` | PostgreSQL 16+, named durable volume | Private port 5432; optional loopback-only debug mapping |
| `scheduler` | Runs `php artisan schedule:run` every minute, as production cron does | No public port |

Later setup will provide reviewed `compose.yaml`, Dockerfiles, health checks, and `.env.example` templates. Verify compatible pinned base-image versions during scaffolding. Do not rely only on container startup order: use readiness checks and bounded application connection retries. The frontend can also run without Docker against its mock API adapter (see [frontend](../../frontend/frontend.md#api-and-server-state)).

Planned local sequence once those files exist:

1. Copy root, backend, and frontend `.env.example` templates to their respective local `.env` files; fill local-only values.
2. Build/start services with `docker compose up -d --build`.
3. Generate the local Laravel key with `docker compose exec php-fpm php artisan key:generate`; initialize it once per local environment and ensure the chosen env mount persists it securely.
4. Run `docker compose exec php-fpm php artisan migrate`, then the documented controlled company/admin setup command implemented in that phase. Supply initial credentials securely; no default account/password.
5. Open the configured Nginx origin, verify login/CSRF, first-login onboarding, and role-specific navigation, and run the implementation's documented test/lint commands.

These commands are a plan and will not work until the applications exist. Never use `docker compose down -v` against data that must be retained.

## Environments

| Environment | Data and configuration |
| --- | --- |
| Local | Developer machine, Docker, synthetic data, local credentials, optional debug, no real device or WhatsApp integrations |
| Staging | Separate database, secrets, and subdomain or hosting account, HTTPS, production build, sanitized or synthetic data |
| Production | cPanel hosting, real company data, strict access, HTTPS, debug off, backups and monitoring enabled |

Keep environment keys and service credentials separate. Never connect tests to production. Staging must not send real WhatsApp messages or receive real attendance data by accident.

## Environment variables

Names below are the planned configuration inventory. Map them to framework configuration explicitly when scaffolding; changing an environment file alone does not guarantee the framework reads it. Use safe placeholder values in templates, never real secrets.

### Root Compose template (later `.env.example`, local only)

| Variable | Purpose |
| --- | --- |
| `COMPOSE_PROJECT_NAME` | Stable service/volume namespace, e.g. `istiak-ads-management` |
| `NGINX_HTTP_PORT` | Local entry port, default 8080 |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Container initialization; align with backend DB configuration |

### Frontend template (later `frontend/.env.example`)

| Variable | Visibility / purpose |
| --- | --- |
| `NEXT_PUBLIC_APP_NAME` | Public product label |
| `NEXT_PUBLIC_API_BASE_URL` | Public relative path `/api/v1` |
| `NEXT_PUBLIC_API_MODE` | `mock` or `live`; selects the API adapter at build time. Production builds must use `live` |

The static export has no server: every frontend variable is `NEXT_PUBLIC_`, inlined at build time, and therefore public. Never place secrets in frontend configuration. Company timezone/currency/locale come from the API, not build-time values. Build once per environment.

### Backend template (later `backend/.env.example`)

| Variable(s) | Purpose / baseline |
| --- | --- |
| `APP_NAME`, `APP_ENV`, `APP_KEY`, `APP_DEBUG`, `APP_URL` | Framework identity; production debug false; durable secret key; public origin |
| `APP_TIMEZONE` | `UTC`, explicitly read by app config; company presentation uses stored timezone |
| `APP_LOCALE`, `APP_FALLBACK_LOCALE` | `en` initially |
| `COMPANY_DEFAULT_TIMEZONE`, `COMPANY_DEFAULT_CURRENCY`, `COMPANY_DEFAULT_LOCALE` | App-owned setup defaults `Asia/Dhaka`, `BDT`, `en`; map through a dedicated config file |
| `DB_CONNECTION`, `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD` | `pgsql`; local host `postgres`, production host from cPanel (usually `localhost`); least-privilege runtime credentials |
| `CACHE_STORE` | `database` (no Redis) |
| `QUEUE_CONNECTION` | `database` |
| `SESSION_DRIVER`, `SESSION_LIFETIME` | `database` for user-level revocation; lifetime minutes |
| `SESSION_DOMAIN`, `SESSION_SECURE_COOKIE`, `SESSION_HTTP_ONLY`, `SESSION_SAME_SITE` | Host-only cookie (unset domain), secure true on HTTPS, HttpOnly true, `lax` same-site |
| `SANCTUM_STATEFUL_DOMAINS` | Actual browser hosts with local port where applicable, without URL schemes |
| `FRONTEND_URL` | App-owned allowed frontend origin; no wildcard credentialed CORS |
| `TRUSTED_PROXIES` | App-owned explicit proxy setting mapped into Laravel middleware |
| `LOG_CHANNEL`, `LOG_LEVEL`, `LOG_DAILY_DAYS` | Rotated daily files in `storage/logs` on shared hosting; info/warning baseline in production |
| `HASH_DRIVER`, `BCRYPT_ROUNDS` | Explicitly mapped hashing configuration and measured work factor; used for passwords and one-use backup-code hashes |
| `WHATSAPP_*` (Phase 4) | Cloud API access token, phone number ID, and webhook verify token; added when Phase 4 is authorized |

Laravel and Sanctum config must verify these mappings against installed versions. `APP_KEY`, database passwords, deployment credentials, device sync credentials, WhatsApp tokens, and backup credentials are secrets. Do not put initial admin passwords in tracked templates or permanent shell commands. Keep `APP_KEY` stable across releases and securely backed up; accidental rotation can invalidate encrypted data and sessions.

> Updated (14 Nov 2026): Password policy: match the finished frontend, at least 8 characters with uppercase, digit and symbol, different from the temporary/current password. First login then confirms TOTP and eight one-use backup codes.

> Resolved (owner, 2026-10-17): Authenticated sessions expire after 120 minutes of inactivity, as the initial policy. Remember/trust-device fields must never bypass TOTP on every login; persistence behavior needs owner confirmation.

Templates are committed when their configuration is implemented. On any new variable, update the appropriate template and this inventory. Validate required values at startup. Never print resolved secret values in CI or support output.

## Production runtime

**Layout on the hosting account.** Upload the Laravel application to a directory outside `public_html` (for example `~/apps/istiak-ads-api`) and expose only its `public/` directory under the API paths through rewrite rules or a symlink. Upload the Next.js static export (`out/`) into `public_html`. Restrict file permissions so only `storage/` and `bootstrap/cache/` are writable by PHP. Never place `.env`, `vendor/`, or the repository inside the document root.

**Apache and `.htaccess`.** Rewrite `/api/*` and `/sanctum/*` to Laravel's `index.php`. Serve exported files directly; because the export uses trailing-slash directories (`/login/index.html`), unknown paths fall back to the exported 404 page, never to an index that hides errors. Force HTTPS, set security headers (test CSP before enforcing), enable HSTS only after HTTPS is stable, and deny access to dotfiles.

**PHP.** Select PHP 8.3+ in cPanel's PHP selector with the required extensions (`pdo_pgsql`, `mbstring`, `openssl`, `intl`, `fileinfo`, `bcmath`). Run `php artisan config:cache`, `route:cache`, and `event:cache` after each deployment; use optimized Composer autoloading.

**Queue and scheduler via cron.** Shared hosting cannot run persistent workers. Add a single cPanel cron entry that runs every minute:

```text
* * * * * cd ~/apps/istiak-ads-api && php artisan schedule:run >> /dev/null 2>&1
```

The Laravel scheduler then runs `queue:work --stop-when-empty --max-time=50` each minute with `withoutOverlapping()`, so the database queue drains without a long-lived process, plus Phase 4's 12:00 PM message and other scheduled jobs. Set queue `retry_after` longer than the longest job timeout. Run exactly one cron entry per environment, protect long tasks with overlap locks, and alert on failed jobs.

**TLS.** Use cPanel AutoSSL (or Let's Encrypt through cPanel) and monitor certificate expiry.

## Deployment and CI plan

GitHub Actions is planned, not configured. PR checks should run frontend dependency installation from the lockfile, lint, strict typecheck, meaningful frontend tests, and the static export build; backend Composer install from the lockfile, Pint, and Pest against an isolated PostgreSQL service. Documentation-only changes need Markdown/link/consistency checks.

Keep CI permissions minimal; do not expose deployment secrets to untrusted PR code. Production deployment needs an owner-approved release.

> Resolved (owner, 2026-10-17): Deployment is manual from a release build until automation is approved: the frontend `out/` folder and the backend release are uploaded over SFTP/SSH (or cPanel Git Version Control), with Composer and migrations run through SSH. If the plan lacks SSH, the owner must approve an alternative before production.

Planned release runbook:

1. Merge reviewed changes through `dev` to `main` with required checks passing. Record the release commit, migrations, and configuration changes.
2. Take a fresh verified database backup and confirm disk space.
3. Build the frontend with `NEXT_PUBLIC_API_MODE=live` and the production base URL; build the backend with `composer install --no-dev --optimize-autoloader`.
4. Enable maintenance mode if needed (`php artisan down`), upload the backend release to a new release directory, link shared `storage/` and `.env`, and switch the active release.
5. Run `php artisan migrate --force` through SSH, then rebuild config/route/event caches. Never run destructive reseeding.
6. Upload the new static export, keeping the previous export for rollback.
7. Verify HTTPS, login/CSRF, first-login onboarding, password recovery, admin employee flows, tenant denial, and that cron is draining the queue. Use approved synthetic smoke-test identities.
8. End maintenance mode, record the outcome, and monitor errors closely. If verification fails, use the rollback process below.

### Preview deployment (Vercel)

For stakeholder review and design verification before backend integration is complete, the frontend can be deployed as a static preview on Vercel:

- **Root Directory:** Set to `frontend` in the Vercel project settings.
- **Environment variables:**
  - `NEXT_PUBLIC_API_MODE=mock`
  - `NEXT_PUBLIC_DEV_AUTH_BYPASS=admin` (or `employee` to preview the employee portal directly).
- **Security & guardrails:**
  - `NEXT_PUBLIC_DEV_AUTH_BYPASS` is **strictly for preview/development only** and is forbidden in production.
  - The build system enforces this at compile time: if `NEXT_PUBLIC_API_MODE=live` and `NEXT_PUBLIC_DEV_AUTH_BYPASS` is anything other than `off`, the build will fail immediately with an explicit fatal error (`NEXT_PUBLIC_DEV_AUTH_BYPASS must be 'off' when NEXT_PUBLIC_API_MODE=live`).
- **Redeploy requirement:** Because Next.js bakes `NEXT_PUBLIC_*` environment variables into the client bundle at build time during static export (`next build`), changing environment variables in the Vercel dashboard requires triggering a new deployment (Redeploy) to take effect.
- **State persistence:** The preview runs against the in-memory mock API adapter. Changes (e.g. creating/editing employees or changing passwords) persist in memory across client-side navigation within the active session, but reset on a hard page reload.
- **Sharing:** Use Vercel's preview deployment URL or Share link to share with stakeholders for design review across devices.
- **No `vercel.json` required:** With Next.js configured for static export (`output: "export"`) and `trailingSlash: true` in `next.config.ts`, pages build to index HTML files in subdirectories (e.g., `out/admin/index.html`). Vercel natively routes these clean URLs without requiring custom rewrites or configuration in `vercel.json`.

## Backups monitoring and rollback

Follow the pending backup schedule, retention, and recovery targets in [Database](Database.md#backups-and-retention). cPanel account backups alone are not sufficient: also run an encrypted `pg_dump` by cron and copy it off the hosting account. Include private uploaded files (attendance imports, Phase 5 screenshots) and keep `APP_KEY` stored securely and separately. Never commit backups to Git.

Monitor uptime from an external checker, HTTP error rates in Laravel logs, disk quota, database size, queue backlog and failed jobs, the scheduler heartbeat (a scheduled task that records its last run), TLS expiry, and backup age. Route alerts to an owner-approved channel. Log structured request IDs and release identifiers; redact credentials and personal data.

Rollback procedure:

1. Determine whether failure is application-only, configuration-related, or a schema/data incident; enable maintenance mode and pause cron if needed to protect data.
2. Switch back to the previous backend release directory and previous static export if schema changes are backward compatible. Rebuild caches.
3. Do not automatically run `migrate:rollback`: destructive down migrations can lose new data. Prefer a reviewed forward fix when practical.
4. If restore is unavoidable, obtain owner approval for data loss/downtime, preserve a snapshot of the failed state, restore the verified backup into an isolated database, validate integrity/tenant constraints, and perform a controlled cutover.
5. Re-run critical smoke tests, restore traffic and cron, monitor closely, and record the incident, recovery point, and follow-up corrections.

Exercise restore procedures at least monthly under the proposed policy. Actual recovery promises must be confirmed through measured restore tests before production.

## Future VPS move

A later move to a VPS is possible but not planned. Because production uses only PHP, PostgreSQL, database-backed queues, cron, and static files, the same release runs on a VPS with Nginx, PHP-FPM, and system cron without code changes. Redis, persistent queue workers, or containers in production would be a separate owner-approved change.

## Future integrations

- **Attendance:** Stellar WiFi machines sync to the RAMS cloud account; Laravel pulls through a scheduled adapter. No office-PC tool is assumed. Confirm unknown API/auth/rate/timestamp details with Stellar before enabling calls.
- **Phase 4 WhatsApp:** outgoing calls run in queued jobs; an incoming webhook endpoint (for delivery status) verifies Meta's signature.
- **Phase 5 desktop agent:** uploads activity and screenshots over HTTPS with a per-device credential; screenshots go to private storage outside the document root.
- **AI service:** `ai-service/` is reserved for an optional Python FastAPI service, possible only after the hosting allows it and the owner approves privacy and processing requirements. It is not part of any approved phase.
