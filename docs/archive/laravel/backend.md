> Superseded — see [backend-plan.md](../../backend/backend-plan.md). Laravel content below is historical.

# Backend architecture and API contract

This document defines the future Laravel 12 REST JSON API, its application boundaries, authorization model, the full Phase 1 endpoint surface, and the planned endpoint groups for Phases 2–5. It is the shared contract for frontend and backend implementation and must be kept consistent with the schema in Database.md.

Last updated: 2026-10-21

## Table of contents

- [Architecture](#architecture)
- [Authentication and permissions](#authentication-and-permissions)
- [Tenant isolation](#tenant-isolation)
- [Response contract](#response-contract)
- [Endpoint inventory](#endpoint-inventory)
- [Business invariants](#business-invariants)
- [Events queues and logging](#events-queues-and-logging)
- [Testing and standards](#testing-and-standards)
- [Local setup](#local-setup)

## Architecture

Use Laravel 12 on PHP 8.3+ as a pure REST JSON API. Prefix application routes with `/api/v1`; the Sanctum CSRF endpoint is the documented `/sanctum/csrf-cookie` exception. Laravel serves no application UI. PostgreSQL 16+ is the system of record and also backs sessions, cache, rate limiting, and the queue (database drivers); there is no Redis. The API must run on cPanel shared hosting: no long-running processes, with queued work drained by the cron-driven scheduler (see [Server](Server.md#production-runtime)).

Request flow: middleware authenticates and resolves tenant context → thin controller uses a Form Request for validation and authorization → Service/Action performs business logic → Eloquent models persist data → API Resources serialize explicit fields. Laravel resolves Form Requests before the controller method executes. Policies apply to all protected reads and mutations, including list queries and nested resources.

Use Actions for focused operations such as `CreateEmployee`, `IssueTemporaryPassword`, `ChangePassword`, `ProvisionTotp`, `VerifySecondFactor`, `IssueBackupCodes`, `UpdateEmployeeSchedule`, and `DeactivateEmployee`. Introduce a Service only when related orchestration benefits from it. Do not add a generic repository abstraction by default. Wrap multi-record mutations in database transactions; dispatch side effects only after commit. Resource serializers must never expose passwords, TOTP secrets, backup-code hashes, session data, internal connection fields, or unrestricted model attributes.

## Authentication and permissions

Sanctum uses first-party stateful session authentication. Browser login uses cookie-based auth, CSRF protection, and a single origin (see [Server](Server.md#topology)). Configure Laravel 12's stateful API middleware deliberately; do not assume REST routing automatically enables sessions or CSRF. Login regenerates the session ID. Logout invalidates the session and rotates the CSRF token.

Validate login input, use generic credential failure messages, throttle by normalized login identifier plus IP, and use framework password hashing (configured bcrypt/Argon2, never custom hashing). Enforce `users.is_active` and `companies.is_active` on every protected request. There is no public registration and no email delivery.

**Temporary passwords and onboarding.** Admin sets a temporary password; first login requires password change, Google Authenticator TOTP confirmation and exactly eight one-use backup codes before business access. Every later login requires TOTP or an unused backup code. Restricted challenge steps and current SessionUser DTOs are defined in [api-contract.md](../../backend/api-contract.md), replacing the old onboarding flags.

**TOTP and backup codes.** Encrypt the TOTP secret and hash each random one-use code. Regeneration invalidates old codes and requires recent password/factor verification. Five wrong attempts lock for 15 minutes. Admin reset requires a written reason and revokes sessions/setup/codes. Do not build security-question catalogs or answers.

**Password recovery.** A generic public username request notifies the admin without disclosing account existence. Admin issues a temporary password through the controlled handoff process. No security-answer recovery or public recovery-token flow is planned; see the new contract's auth and supplemental endpoints.

Use spatie/laravel-permission with teams enabled and the team key configured as `company_id`. Use the `web` guard consistently for session-authenticated roles and permissions. Resolve tenant context and call the package's team-context setter before permission evaluation and route model binding. Reset context and cached role relations between requests/jobs.

Initial roles: `Company Admin`, `Employee`. Phase 1 permission catalog:

| Permission | Company Admin | Employee |
| --- | --- | --- |
| `dashboard.view` | Company summary | No |
| `employees.view`, `employees.create`, `employees.update`, `employees.deactivate` | Yes | No |
| `employees.issue-temporary-password` | Yes | No |
| `departments.manage`, `designations.manage` | Yes | No |
| `profile.view-own` | Optional for linked profile | Own profile and schedule |

Password change and second-factor management are self-service for every authenticated user and need no permission. The `.create`-style shorthand in other docs expands to full dotted names. Permissions grant actions; policies also enforce company membership and employee ownership. Creating an employee always assigns only `Employee`; reject role/permission fields in that payload. No privilege promotion or Super Admin bypass exists.

Planned permissions for later phases, added with each phase: `attendance.view`, `attendance.import`, `attendance.manage-devices`, `attendance.view-own` (Phase 2); `points.view`, `points.give`, `points.view-own`, `leaderboard.view` (Phase 3); `whatsapp.manage` (Phase 4); `agent.manage`, `agent.reports.view`, `agent.reports.view-own` (Phase 5).

## Tenant isolation

All tenant-owned business tables contain a non-null `company_id`, including relationship rows and audit records. Resolve it solely from the authenticated user's stored company membership; never from a payload, header, query string, or route-selected company. Reject submitted tenant ownership fields instead of silently accepting them.

Implement a fail-closed `TenantContext` and a `BelongsToCompany` model concern with a global scope: absent context must raise a controlled error, never return unscoped rows. An explicitly authorized setup process may create the initial company/admin; it is not a general API escape hatch. `companies`, the shared permission catalog, and framework infrastructure tables have the exceptions described in [Database](Database.md).

Set context before implicit route bindings. Bind employee and other resource IDs within the tenant scope, and return `404` for cross-company identifiers. Validate related IDs within the same company and enforce composite foreign keys as defense in depth. An Employee's own-resource routes derive employee identity from `auth()->user()`, never a client-provided user ID.

Raw SQL, joins, aggregates, exports, package queries, and unique-validation rules need explicit tenant constraints; Eloquent scopes alone do not cover them. Spatie tables require its team-aware behavior plus reviewed query wrappers because vendor models and pivots do not inherit the application's global scope. Add tenant scoping to audit integration explicitly. Cache keys, queue jobs, logs, and locks must carry company context. A future platform administrator needs a separately reviewed access path and audit trail.

## Response contract

All application API responses accept `Accept: application/json`. Use explicit Resource wrapping so framework defaults do not produce double `data` envelopes. Timestamps are ISO 8601 UTC strings; date-only fields use `YYYY-MM-DD`; IDs are decimal strings in JSON to avoid JavaScript bigint precision loss. Database IDs remain bigint. Numbers (working hours, later points and BDT amounts) are JSON numbers, not localized strings; local office times use `HH:MM`.

Single success (`200` or `201`):

```json
{
  "data": { "id": "101", "employee_code": "EMP-001" },
  "meta": { "request_id": "server-generated-request-id" }
}
```

Paginated collection (`200`):

```json
{
  "data": [],
  "meta": {
    "request_id": "server-generated-request-id",
    "current_page": 1,
    "per_page": 20,
    "last_page": 1,
    "total": 0
  },
  "links": { "first": "/api/v1/employees?page=1", "last": "/api/v1/employees?page=1", "prev": null, "next": null }
}
```

Use `page` and `per_page` (default 20, maximum 100), whitelisted sort/filter parameters, and stable tie-breaking by `id`. An empty collection has `data: []`, `total: 0`, and `last_page: 1`. Preserve validated filters in pagination links. Lists for employees support `search`, `status`, `onboarding` (`pending` or `complete`), `department_id`, and `designation_id`. Personal lists cannot filter another employee.

Error:

```json
{
  "message": "The submitted data is invalid.",
  "code": "VALIDATION_ERROR",
  "errors": { "email": ["This email is already in use."] },
  "meta": { "request_id": "server-generated-request-id" }
}
```

Always include `errors` as an object; use `{}` when no field errors apply. Normalize framework exceptions at the API boundary. Do not expose SQL, stack traces, or secret values. Return the request ID in `X-Request-ID` as well. Health checks and Sanctum's cookie endpoint are infrastructure exceptions to the JSON envelope.

| Status | Meaning / stable code |
| --- | --- |
| 200 / 201 | Read/update/action succeeded / resource created |
| 204 | Logout or successful deletion; no body |
| 401 | `UNAUTHENTICATED` (including invalid login credentials with generic message) |
| 403 | `FORBIDDEN` (including inactive account/company); `ONBOARDING_REQUIRED` until password change, confirmed TOTP and eight-code onboarding are complete |
| 404 | `NOT_FOUND`, including resources outside tenant/ownership scope |
| 409 | `CONFLICT`, such as referenced record deletion or a duplicate employee code |
| 419 | `CSRF_TOKEN_MISMATCH` |
| 422 | `VALIDATION_ERROR` |
| 429 | `RATE_LIMITED` (including recovery lockout); preserve `Retry-After` |
| 500 | `INTERNAL_ERROR`; safe message, request ID, server-side diagnostics |

## Endpoint inventory

Paths below are relative to `/api/v1`, except the CSRF endpoint. All business endpoints require an active company session, completed onboarding (except where noted), and policy authorization. `GET` list endpoints use the collection envelope; single reads use the resource envelope. Create endpoints return `201`; update and action endpoints return `200`; deletion and logout return `204`.

Phase 1:

| Method | Path | Purpose / access |
| --- | --- | --- |
| GET | `/sanctum/csrf-cookie` (no API prefix) | Initialize CSRF cookies; public, `204` |
| POST | `/auth/login` | Username + password login; public, throttled; `200` with current-user resource |
| POST | `/auth/logout` | End authenticated session; allowed during onboarding |
| GET | `/auth/me` | Identity, onboarding flags, company summary, role names, effective permissions; allowed during onboarding |
| POST | `/auth/password` | Change own password (`current_password`, `password`, `password_confirmation`); first-login step 1; allowed during onboarding |
| GET | `/auth/two-factor/setup` | Restricted authenticator provisioning; see current contract |
| POST | `/auth/two-factor/confirm` | Confirm TOTP, then issue eight hashed one-use codes |
| POST | `/auth/password-reset-requests` | Generic username request to admin; no account disclosure |
| POST | `/auth/verify` | Restricted every-login TOTP or one-use backup-code verification |
| POST | `/admin/employees/{employee}/two-factor/reset` | Admin reset with reason; current contract applies |
| GET | `/dashboard` | Admin company counts described in Project.md |
| GET, POST | `/employees` | Admin paginated list / atomic user + profile + schedule creation with temporary password |
| GET, PATCH | `/employees/{employee}` | Admin detail / allowed account, profile, and schedule fields |
| POST | `/employees/{employee}/temporary-password` | Admin issues a new temporary password; forces onboarding password step and revokes sessions |
| POST | `/employees/{employee}/deactivate` | Admin deactivation and session/token revocation |
| POST | `/employees/{employee}/activate` | Admin reactivation; restores active status |
| DELETE | `/employees/{employee}` | Retired proposal; no hard-delete endpoint in the current contract |
| GET, POST | `/departments` | Admin list / create |
| GET, PATCH, DELETE | `/departments/{department}` | Admin detail / update / soft-delete if unreferenced |
| GET, POST | `/designations` | Admin list / create |
| GET, PATCH, DELETE | `/designations/{designation}` | Admin detail / update / soft-delete if unreferenced |
| GET | `/me/employee` | Signed-in employee's own profile and schedule |
| GET, PUT | `/attendance/provider` | Admin read / update Stellar RAMS account configuration |
| POST | `/attendance/provider/test` | Admin test Stellar RAMS connection, read machines, check status |
| GET | `/attendance/devices` | Admin list imported attendance machines |
| PATCH | `/attendance/devices/{id}` | Admin update machine location or toggle is_enabled |
| GET | `/attendance/sync-status` | Admin get latest punch sync metrics and next refresh interval |

There is no employee hard-delete endpoint. Deactivation is idempotent. Reactivation is not exposed until the owner defines its account-restoration behavior. `PATCH /employees/{employee}` cannot change active status, password, or permissions; those use dedicated actions.
Attendance provider credentials (`auth_code`) are write-only and encrypted server-side; responses return `auth_code_last4` only. Upstream API details and limits are unknown. Historical integration notes are unverified; use the adapter and vendor-confirmation checklist in backend-plan.md, without contacting Stellar during planning.

Planned endpoint groups for later phases (finalized when each phase is authorized):

| Phase | Planned endpoints |
| --- | --- |
| 2 | `POST /attendance/sync` (device token, idempotent punch batch); `POST /attendance/imports` (admin Excel/CSV upload); `GET /attendance` (admin, filters by employee and date range); `GET, POST, PATCH /attendance/devices`; `GET, PUT /employees/{employee}/device-ids`; `GET /attendance/unmapped`; `GET /me/attendance` |
| 3 | `GET, POST /points` (admin list / give points with reason); `POST /points/{entry}/reverse`; `GET /leaderboard?period=`; `GET /me/points` |
| 4 | `GET, PATCH /whatsapp/settings`; `GET /whatsapp/messages`; `POST /webhooks/whatsapp` (signature-verified delivery status) |
| 5 | `POST /agent/register`, `POST /agent/activity`, `POST /agent/screenshots` (device token); `GET /agent/reports`; `GET /me/agent/reports`; `GET, PATCH /agent/settings` |

## Business invariants

- Employee creation reserves a globally unique normalized username and company-unique employee code, creates user and profile with schedule, sets `must_change_password = true`, and assigns the company Employee role in one transaction.
- The temporary password is never persisted in plaintext or returned after the creating/issuing response. A new password must differ from the current one.
- An account cannot reach business endpoints until onboarding is complete; this is enforced server-side, never only in the UI.
- Second factor: confirmed encrypted TOTP secret, exactly eight hashed one-use backup codes, recent reauthentication for regeneration, and reasoned admin reset; five failures lock for 15 minutes.
- Recovery requests never reveal whether a username exists; durable account lock and independent IP limits apply.
- Office schedule: `office_end_time` after `office_start_time` on the same day; `working_hours` greater than 0 and at most 24. Schedule changes are audited.
- Department/designation IDs must belong to the current company and be active for new assignments. Deletion is blocked while any retained employee references the record.
- Deactivation does not delete history. Revoke database sessions and any existing Sanctum tokens in addition to checking active status per request.
- Later phases: point entries are append-only with reason and giver; leaderboard and BDT totals are computed by the server, never accepted from clients; the desktop agent API rejects any payload field carrying keystroke content.
- Enforce the defaults marked pending in Project.md only after owner confirmation; do not expand workflows implicitly.

## Events queues and logging

Write critical audit entries synchronously in the same transaction as business mutations. Domain events such as `EmployeeCreated`, `PasswordChanged`, `PasswordRecovered`, and `EmployeeDeactivated` are dispatched after commit. Slow work (Phase 2 punch processing, Phase 4 WhatsApp sends) runs on the database queue, drained each minute by the cron-driven scheduler, with bounded retries, backoff, timeouts shorter than one cron cycle, and failed-job handling. Never queue a job without explicit `company_id`; restore and clear tenant context around its execution, and make handlers idempotent.

Use structured application logs with request ID, actor ID, company ID, action, duration, and outcome. Redact passwords, temporary passwords, TOTP secrets/codes, cookies, authorization headers, recovery and device tokens, and screenshot contents. `activity_logs` is a minimal application-owned audit table, not an assumption that another Spatie package is installed. Include safe changed-field names or identifiers rather than unrestricted model dumps.

## Testing and standards

Use Pest for unit and feature tests. Run integration tests against PostgreSQL so composite constraints, case normalization, and transaction behavior match deployment. Required scenarios include unauthenticated requests, role denial, same-company ownership, two-company read/write attempts (including nested IDs), inactive user/company access, login throttling, onboarding enforcement on every business endpoint, password change rules, TOTP verification/replay, hashed eight-code one-use consumption, step enforcement and lockout, session revocation after reset and temporary-password issue, schedule validation, validation envelopes, pagination, and employee transaction rollback.

Use PSR-12 and Laravel Pint; follow Laravel naming conventions and explicit parameter/return types. Run `php artisan test` and `vendor/bin/pint --test` once scaffolded. Never disable scopes or policies just to make a test pass. API contract changes require coordinated frontend, database, documentation, and tests.

## Local setup

The API is a Laravel 12 application in `backend/`. It requires PHP 8.3+ and stores and computes everything in UTC.

```bash
# 1. Start the local PostgreSQL 16 database (Docker Desktop required)
docker compose up -d db

# 2. Install PHP dependencies
cd backend
composer install

# 3. Create the local environment file, then generate the application key
cp .env.example .env          # PowerShell: Copy-Item .env.example .env
php artisan key:generate

# 4. Apply migrations
php artisan migrate

# 5. Run the API
php artisan serve
```

Without Docker Desktop, set `DB_CONNECTION=sqlite` and `DB_DATABASE=<repo>/backend/database/database.sqlite` in `backend/.env`. SQLite is a local-only fallback; PostgreSQL 16 remains the system of record. The `sessions`, `cache`/`cache_locks`, and `jobs`/`job_batches`/`failed_jobs` tables ship with Laravel's default migrations, so no extra artisan command is needed for the database queue, cache, or session drivers.

`backend/.env.example` is the only tracked environment template. It contains placeholders only; provider credentials use private server configuration/.env initially or are stored encrypted by the approved integration configuration action; never returned to the browser.

Health check: `GET http://127.0.0.1:8000/api/v1/health` is public and returns `200` with `{"status":"ok","app":"istiak-ads","db":"ok","time":"<ISO-8601 UTC>"}`. The `db` value is `ok` or `error` from a trivial `select 1` probe; error details are never returned.

Quality gates: `vendor/bin/pint --test` and `php artisan test` (Pest, SQLite in-memory).

