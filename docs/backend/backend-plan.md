# Backend implementation plan

Re-planned on 16 Nov 2026 (B0) for **Python/Django**, replacing the 14 Nov Laravel plan. This is a design and delivery
plan, not an installed backend. The [API contract](api-contract.md) is the live adapter's compatibility contract and is
unchanged by the stack switch: same endpoints, JSON, codes and access rules. Owner decisions are final; where the
Phase 8 prose and finished frontend differ, use the reconciliation register below. No external Stellar API was
contacted and no account/API details are assumed verified. Deployment/hosting is out of scope and will be planned later.

## Contents

- [Stack](#stack)
- [Architecture](#architecture)
- [Sessions, CSRF and access rules](#sessions-csrf-and-access-rules)
- [Authentication state machine](#authentication-state-machine)
- [Schema: every table](#database-schema)
- [MySQL fallback](#migration-ordering-integrity-and-mysql-fallback)
- [Server-owned rules/formula](#server-owned-rules)
- [Stellar adapter/sync](#stellar-rams-integration)
- [Scheduled jobs with cron](#scheduled-jobs-with-cron-and-management-commands)
- [Settings and .env](#settings-and-env)
- [AI/privacy](#ai-analysis-and-privacy)
- [Tests and lint](#testing-lint-and-contract-gates)
- [Live adapter](#switching-the-frontend-to-live)
- [B1-B13](#build-phases)
- [Code/spec differences](#frontendspec-reconciliation-register)
- [Open questions](#open-questions-and-external-confirmations)

## Stack

| Concern | Decision |
| --- | --- |
| Language | Python **3.12+** (Django 6.x minimum). |
| Framework | **Django 5.1.15** (pinned for the host's PostgreSQL 13.23; was 6.1) + **Django REST Framework 3.16.1**. Exact patch versions are resolved and locked in B1, not guessed here. |
| Code location | `backend/` at the repository root, beside `frontend/`. |
| Database | **PostgreSQL 16+**; MySQL 8.4 LTS only as the documented fallback. Never SQLite, not even as test evidence. |
| Tenancy | `company_id` on every table (exceptions listed in the schema section). |
| Auth | Django session cookie + CSRF, `pyotp` TOTP, exactly eight hashed backup codes, reusable for five years. No tokens/JWT. |
| Jobs | Host **cron** calling Django **management commands**; a database `jobs` table. No Celery, Redis, RQ or daemon. |
| Quality | **pytest** (+ pytest-django) and **ruff** (lint + format). |
| Config | `.env` file read at startup; `.env.example` with placeholders only. |

Runtime libraries: Django and djangorestframework (the chosen stack), plus owner-approved on 16 Nov 2026: **pyotp**
(TOTP), **segno** (SVG QR), **cryptography** (Fernet field encryption), **argon2-cffi** (password hasher),
**django-environ** (.env) and **psycopg 3** (PostgreSQL). mysqlclient only if the MySQL fallback is approved. django-cors-headers only if the
frontend and API end up on different hosts. Dev only: pytest, pytest-django, ruff. Nothing else without approval.

## Architecture

One Django project, one database, database-backed sessions/cache/locks/job queue and minute cron. No Node server,
Docker, Redis, WebSockets, Celery or persistent worker. No permission package for two roles: `users.role` is
admin/employee; job titles are `job_roles`. Permission classes combine role, authenticated company and ownership. Keep
business actions in explicit service functions with `transaction.atomic()`, not a generic repository layer or fat views.
Auth resolves a username before tenant context exists; that narrow lookup must not become a general unscoped business
query. Every subsequent business query, job, lock, cache entry and audit carries company ID.

```text
backend/
  manage.py
  pyproject.toml                 ruff + pytest config, project metadata
  requirements/{base,dev}.lock   exact pinned versions (committed in B1)
  .env.example                   placeholders only
  config/
    settings.py                  reads .env; no secrets in code
    urls.py                      /api/v1/ routes (incl. /api/v1/auth/csrf)
    exceptions.py                DRF exception handler -> contract error JSON
  core/                          companies, settings, policy versions, tenant context, base models (T/A/P),
                                 audit, outbox, idempotency, cache backend, locks, jobs, heartbeats
  accounts/                      users, sessions, challenges, TOTP, backup codes, attempts/lockouts, resets
  people/                        departments, job roles, employees, schedule versions, 2FA resets
  attendance/                    integrations, devices, mappings, sync runs, punches, records, correction flags,
                                 leave, meetings, breaks; integrations/stellar.py provider adapter only
  tasks/                         owned tasks and task events
  kpi/                           rules, versions, automatic events, candidates, decisions, point ledger, overtime
  payroll/                       increments, payroll months, employee snapshots
  reports/                       daily, period, productivity
  complaints/                    complaints, messages, mentions, status events, drafts
  notifications/                 notifications and per-user receipts
  analysis/                      PeriodSummaryProvider + analysis runs
  dashboards/                    read models: admin, work, me, dashboard, shell, company settings
  <app>/{models,serializers,views,services,selectors,permissions,urls}.py
  <app>/management/commands/     scheduled/ops commands owned by that app
  <app>/tests/                   pytest unit, API and concurrency tests
```

Layer rules:

- **views.py** are thin DRF `APIView`s: authenticate, check permission, call a selector/service, return a serializer.
  No payroll/formula logic in views or serializers.
- **serializers.py** are explicit camelCase projections (`fieldName = serializers.X(source="field_name")`).
  No `ModelSerializer` with `fields="__all__"`, no model dumping, separate public/private serializers.
- **services.py** own mutations: validate, lock in the common lock order, write, audit, outbox, all in one transaction.
- **selectors.py** own reads, always starting from the tenant-scoped manager.
- **Tenant scope fails closed.** Tenant models use a manager whose default queryset raises unless a tenant context
  (a `contextvars` value set by middleware from the authenticated user, or explicitly by a command) is active.
  Commands and jobs set and clear that context in `try/finally`. No `.objects.all()` bypass outside the auth lookup.
- No `django.contrib.admin`, no DRF browsable API, no DRF token/JWT auth. JSON renderer/parser only.
- DRF default pagination is off; the contract's `{items,total,page,pageSize}` Page shape is a project helper.

## Sessions, CSRF and access rules

**Session.** `django.contrib.sessions` with a custom `AbstractBaseSession` model stored in the `sessions` table
(adds company_id/user_id) and a matching `SessionStore`. Cookie: Secure, HttpOnly, SameSite=Lax, host-only by default,
limited path. `SESSION_SAVE_EVERY_REQUEST=True` and a 7200-second age give the inherited 120-minute inactivity timeout.
Call `cycle_key()` on password login and on each completed verification step; `flush()` on logout/reset; revoke by
deleting a user's/company's session rows on security events. Credentials never enter browser storage.

**CSRF.** Django's CSRF middleware plus DRF `SessionAuthentication` (which enforces CSRF on unsafe methods). To keep
the contract unchanged, set `CSRF_COOKIE_NAME="XSRF-TOKEN"`, `CSRF_HEADER_NAME="HTTP_X_XSRF_TOKEN"`,
`CSRF_COOKIE_HTTPONLY=False` (the SPA must read it) and exact `CSRF_TRUSTED_ORIGINS`. `GET /api/v1/auth/csrf`
is the CSRF bootstrap: a Django view with `ensure_csrf_cookie` returning 204. Login rotates the token
(`rotate_token`). CSRF applies to login and every mutation. If the frontend and API are ever split across sibling
hosts, add django-cors-headers with the exact HTTPS frontend origin, credentials allowed, never a wildcard.

**Access rules (unchanged from the contract).** Labels A/E/S/O/P as in [the contract](api-contract.md#access-and-errors).

1. Authenticate before validation or lookup. Signed out, incomplete auth step or expired challenge -> **401**
   `unauthenticated`. DRF returns 403 for `NotAuthenticated` by default; the exception handler maps it to 401.
2. Wrong role, disabled account/company or missing recent reauth -> **403** `forbidden`, decided in
   `has_permission()` **before** any object lookup.
3. Unknown ID, foreign-company ID, or another owner's ID on own-or-admin routes -> **404** `not_found`, the same response
   as a missing row. Lookups always filter by company (and owner for E callers); nested references too.
4. Then validation: **422** `validation` (DRF's 400 is remapped) with camelCase field paths in `errors`.
5. 409/423/419/429/500/503 exactly as listed in the contract. A CSRF failure (DRF `PermissionDenied` "CSRF Failed"
   or Django's `CSRF_FAILURE_VIEW`) returns **419** `csrf_token_mismatch`. Unknown `/api/` paths return JSON 404.

The exception handler always returns `{message, code, details, errors, requestId}` and an `X-Request-ID` header;
it never leaks SQL, stack traces or model names. Unique-constraint races are caught and mapped to contract codes.

## Authentication state machine

Admin-created temporary credential -> password-verified restricted challenge -> new_password -> two_factor_setup ->
backup_codes -> done. Later password login -> verify -> done using TOTP or a current backup code. Welcome is a
client page, not another authentication state. AuthStep and SessionUser stay exactly as typed. Partial sessions cannot
read business data, skip setup or call another step. Password login is never sufficient for full access.

Store Django password hashes (Argon2 first, PBKDF2 kept as a fallback hasher), Fernet-encrypted TOTP secrets
(`FIELD_ENCRYPTION_KEYS`, a key list so `MultiFernet` can rotate), the confirmed time step and hashed backup
codes; never store plaintext passwords/codes or log QR URIs. Exactly eight codes from `secrets`, hashed with Django's
hasher; a code is reusable for five calendar years from its set's issue; a new generation invalidates the old one;
checking and replacing are serialized by a `select_for_update()` lock on the user row. TOTP uses `pyotp.TOTP` with a one-step window and rejects a step `<= last_used_step` (replay).
Setup must be confirmed with its new TOTP, never a backup code. The one-time code display payload is held only
Fernet-encrypted inside the short-lived server session and removed by the first authorized GET; canonical code rows
contain hashes only. Lost display/reload needs explicit TOTP-confirmed replacement, not replay. The QR is an SVG made by
segno from the otpauth URI, served privately to the setup step only.

Every login requires a factor even if remember/trustDevice is true. Initially accept and ignore these flags with clear
live UI copy; do not create a trusted-device bypass. Retain 120-minute inactivity timeout unless owner changes it.
Use 10-minute auth challenges and purpose-bound 5-minute reauth grants for backup regeneration/authenticator move
and credential administration. Password/OTP failures increment durable counters; fifth failure locks for 15 minutes.
Unknown accounts receive indistinguishable errors/timing (run a dummy hash) and a keyed HMAC identifier counter, with
independent IP limits. TOTP and backup failures share one verify counter per account; switching input mode or starting
another challenge must not reset or split that counter. Setup/reauth failures are throttled and locked too.
Admin 2FA reset requires a reason, clears credentials/codes/challenges and revokes sessions; record before/after audit.
Password-reset request is generic and privately notifies admins; credential handoff remains an in-person process.
No security questions, public registration, emailed default passwords or reusable plaintext recovery token archive.
Password rules match the frontend (8+ characters with uppercase, digit and symbol) through a custom Django validator.

## Database schema

All tables, including infrastructure, explicitly include **company_id**. The root `companies` table uses `company_id`
itself as its UUID primary key (a Django `UUIDField(primary_key=True)` named company_id); it has no fictional parent tenant. Tenant-owned
rows have non-null company_id FK -> companies.company_id. Pre-auth sessions, unknown-account attempts/lockouts and
global framework maintenance rows are the only nullable-company cases; they are not business-query bypasses.
No cross-company sharing, billing or tenant switching is implemented now. Username is globally unique because current
login has no tenant selector; employee codes and all other business uniqueness are company-scoped.

Schema notation used in every table below:

- **T** adds `id bigint identity PK`, `company_id uuid NOT NULL FK`, `created_at timestamptz(3) NOT NULL`,
  `updated_at timestamptz(3) NOT NULL`, `UNIQUE(company_id,id)`. **A** is T without updated_at: append-only.
  **P** additionally adds `public_id varchar(200) NOT NULL`, `UNIQUE(company_id,public_id)` for wire IDs.
- All stated foreign IDs are bigint with a same-company composite FK `(company_id, foreign_id)` -> parent
  `(company_id,id)`, and an index on that pair. A reference to company uses the UUID root key instead.
  Foreign-user references follow this rule too. No hard-delete cascade for retained business/audit history.
- `?` is nullable; unspecified columns are required. `jsonb` columns have an explicit object/array shape validated by
  the Action; the schema describes their content below. No unrestricted client JSON/model dumping. All instants UTC;
  dates and time(0) are Dhaka business dates/wall times. Money is PostgreSQL numeric, API serialized as a finite number. Preserve validated input precision; round only where the frontend formula rounds, not automatically to two decimals on insert.
- Every state column is varchar plus CHECK of its listed values; every count/duration/version has nonnegative/positive
  CHECK as appropriate. Named UQ/IX below are additional to common keys/FK indexes. Every tenant scan starts company_id.
  No speculative extension or database superuser privileges are required.
- Append-only means no update/delete route and application/restricted DB privileges protecting it; a unique transaction
  controls corrections. Small state rows explicitly called mutable (attempts, sessions, candidates) remain mutable.

The inventory below is the migration specification. It includes audit/history and operational tables; there are no
implicit django.contrib.admin, permission-package, security-question, desktop-agent, WhatsApp, PDF-file or API-token tables in this scope.

### Table `companies`

| Part | Specification |
| --- | --- |
| Base | Root |
| Columns | company_id uuid PK; name varchar(80); slug varchar(100); timezone varchar(64) = Asia/Dhaka; currency char(3) = BDT; locale varchar(16) = en; is_active boolean = true; created_at/updated_at timestamptz(3) |
| Keys, indexes, constraints | UQ slug. CHECK timezone/currency for this release. RESTRICT company deletion. |

### Table `company_settings`

| Part | Specification |
| --- | --- |
| Base | T |
| Columns | phone varchar(30); address varchar(250); office_start/office_end time; grace_minutes smallint = 10; lates_per_deduction smallint = 3; salary_day_divisor smallint = 30; point_value numeric(14,2) = 100; late_kpi_enabled boolean; sync_interval_minutes smallint; notify_points/notify_complaints/notify_overtime boolean; version integer |
| Keys, indexes, constraints | UQ company_id. Name/timezone/currency are joined from companies; settings name updates that root row in the same transaction. CHECK office_end > office_start, grace 0..60, lates 1..31, divisor=30, point value integer 1..10000, interval in 1/5/10/15/30. Secrets excluded. |

### Table `company_policy_versions`

| Part | Specification |
| --- | --- |
| Base | A |
| Columns | version integer; settings_snapshot jsonb (validated AdminSettings minus secret); changed_by bigint FK users; reason varchar(200)? |
| Keys, indexes, constraints | UQ company_id/version. IX company_id/created_at. Final payroll references its version and stores a copy. |

### Table `users`

| Part | Specification |
| --- | --- |
| Base | T |
| Columns | username varchar(80); full_name varchar(80); password varchar(255); role varchar(16) admin/employee; avatar_tone varchar(16); is_active boolean; credential_ready boolean; must_change_password boolean; password_changed_at timestamptz?; onboarding_completed_at timestamptz?; last_login_at timestamptz?; remember_token varchar(100)? |
| Keys, indexes, constraints | Global UQ lower-normalized username for current username-only login. CHECK username grammar and role/tone enums. IX company_id/role/is_active. No plaintext temporary credential. |

### Table `auth_challenges`

| Part | Specification |
| --- | --- |
| Base | T |
| Columns | user_id bigint FK users; session_id varchar(255); purpose varchar(32) login/onboarding/move/reauth; step varchar(32) new_password/two_factor_setup/backup_codes/verify/done; expires_at timestamptz; completed_at timestamptz?; reauth_purpose varchar(32)?; reauth_expires_at timestamptz?; last_totp_step bigint? |
| Keys, indexes, constraints | UQ company_id/session_id/purpose. IX expires_at. Restricted session only; validated monotonic step transitions. |

### Table `totp_credentials`

| Part | Specification |
| --- | --- |
| Base | T |
| Columns | user_id bigint FK users; secret_encrypted text; pending_secret_encrypted text?; pending_expires_at timestamptz?; confirmed_at timestamptz?; last_used_step bigint?; version integer |
| Keys, indexes, constraints | UQ company_id/user_id. Confirmed secret replaced only after verifying pending secret. Fernet (FIELD_ENCRYPTION_KEYS) encryption, never serialized except restricted setupKey/otpauthUri. |

### Table `backup_code_generations`

| Part | Specification |
| --- | --- |
| Base | T |
| Columns | user_id bigint FK users; generation_uuid uuid; issued_at timestamptz; invalidated_at timestamptz?; display_consumed_at timestamptz? |
| Keys, indexes, constraints | UQ company_id/generation_uuid. IX company_id/user_id/issued_at. Lock user while replacing generation. Canonical rows have no raw code payload. |

### Table `backup_codes`

| Part | Specification |
| --- | --- |
| Base | T |
| Columns | generation_id bigint FK backup_code_generations; user_id bigint FK users; position smallint; code_hash varchar(255); used_at timestamptz? |
| Keys, indexes, constraints | UQ company_id/generation_id/position. CHECK position 1..8. Exactly eight per generation written transactionally. Reusable until the set expires (issued_at + 5 calendar years) or is replaced; used_at only marks codes consumed by one-use releases. Lock the user row to check or replace. |

### Table `login_attempts`

| Part | Specification |
| --- | --- |
| Base | Audit, nullable company |
| Columns | id bigint PK; company_id uuid? FK; user_id bigint?; identifier_hmac char(64); ip_hmac char(64); stage varchar(16) password/totp/backup/setup/reauth; succeeded boolean; request_id uuid; occurred_at timestamptz |
| Keys, indexes, constraints | IX identifier_hmac/occurred_at and company_id/user_id/occurred_at. Unknown account company null; no raw username/password/code or session cookie. Known user requires composite company FK. |

### Table `auth_lockouts`

| Part | Specification |
| --- | --- |
| Base | Mutable, nullable company |
| Columns | id bigint PK; company_id uuid? FK; user_id bigint?; identifier_hmac char(64); stage varchar(16) password/verify/setup/reauth; failed_count smallint; locked_until timestamptz?; updated_at timestamptz |
| Keys, indexes, constraints | Global UQ identifier_hmac/stage. CHECK failed_count>=0. Serialize failure updates. Unknown identifiers use keyed HMAC; company is set once identified, never client-provided. |

### Table `two_factor_resets`

| Part | Specification |
| --- | --- |
| Base | A P |
| Columns | user_id bigint FK users; employee_id bigint? FK employees; reset_by bigint FK users; reason varchar(200); reset_at timestamptz |
| Keys, indexes, constraints | IX company_id/user_id/reset_at. Reset record immutable; completion recorded in audit_events and pending projected from confirmed setup. |

### Table `password_reset_requests`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | user_id bigint? FK users; requested_at timestamptz; status varchar(16) pending/handled; handled_by bigint? FK users; handled_at timestamptz? |
| Keys, indexes, constraints | IX company_id/status/requested_at. Store only requests for known tenant users; unknown public requests return same 204 without a row. No recovery answers/tokens. |

### Table `departments`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | name varchar(80); normalized_name varchar(80); short_name varchar(80)?; lead_employee_id bigint? FK employees; archived_at timestamptz? |
| Keys, indexes, constraints | UQ company_id/normalized_name. No deletion API; retain historical references. Department lead nullable breaks migration cycle. |

### Table `job_roles`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | name varchar(80); normalized_name varchar(80); department_id bigint FK departments; archived_at timestamptz? |
| Keys, indexes, constraints | UQ company_id/normalized_name, matching frontend duplicate rule. This is a job title, not users.role. |

### Table `employees`

| Part | Specification |
| --- | --- |
| Base | T |
| Columns | employee_code varchar(7); user_id bigint FK users; department_id bigint FK departments; job_role_id bigint FK job_roles; joining_date date; base_salary numeric; office_start/office_end time; working_hours double precision; grace_minutes smallint; weekly_off jsonb array weekday strings; fingerprint_id varchar(50)?; reports_to_id bigint? FK employees; status varchar(16) active/on_leave |
| Keys, indexes, constraints | UQ company_id/employee_code; UQ company_id/user_id. CHECK code IA-4digits, salary 0..10000000, hours 1..24 and <= same-day span, grace 0..60, reports_to != id. IX company_id/department_id/status. Wire id=employee_code, not bigint. |

### Table `employee_schedule_versions`

| Part | Specification |
| --- | --- |
| Base | A |
| Columns | employee_id bigint FK employees; effective_from date; schedule_snapshot jsonb (office times, hours, weeklyOff, grace, role/department IDs); changed_by bigint FK users |
| Keys, indexes, constraints | UQ company_id/employee_id/effective_from/created_at. IX company_id/employee_id/effective_from. Historical records reference the version used; no retroactive rewrite of locked snapshots. |

### Table `salary_increments`

| Part | Specification |
| --- | --- |
| Base | A P |
| Columns | employee_id bigint FK employees; amount numeric(14,2); effective_date date; reason varchar(200); created_by bigint FK users |
| Keys, indexes, constraints | CHECK amount integer >0 and <=1000000. IX company_id/employee_id/effective_date. No past-closed-month insertion; current salary projection is reproducible from baseline plus increments. |

### Table `attendance_integrations`

| Part | Specification |
| --- | --- |
| Base | T |
| Columns | provider varchar(32) stellar_rams; account_identifier varchar(200); credential_encrypted text; credential_last4 varchar(4)?; configured boolean; enabled boolean; cursor_encrypted text?; last_success_at timestamptz?; last_attempt_at timestamptz?; last_error_code varchar(80)? |
| Keys, indexes, constraints | UQ company_id/provider. No unvalidated API URL accepted from users. Pin allowed HTTPS host after provider confirmation. Credential never in AdminSettings responses. |

### Table `attendance_devices`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | integration_id bigint FK attendance_integrations; provider_device_id varchar(150); name varchar(150); serial varchar(150); location varchar(200); enabled boolean; provider_seen_at timestamptz?; last_punch_at timestamptz? |
| Keys, indexes, constraints | UQ company_id/integration_id/provider_device_id. IX company_id/integration_id/enabled. Imported identities, not direct WiFi machine connections from the server. |

### Table `fingerprint_mappings`

| Part | Specification |
| --- | --- |
| Base | T |
| Columns | integration_id bigint FK attendance_integrations; device_id bigint? FK attendance_devices; provider_person_id varchar(150); employee_id bigint FK employees; valid_from timestamptz; valid_to timestamptz?; mapped_by bigint FK users |
| Keys, indexes, constraints | IX company_id/integration_id/provider_person_id/valid_from. Prevent overlapping active mappings under integration/employee row lock; namespace global/device-specific IDs only after Stellar confirms semantics. |

### Table `attendance_sync_runs`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | integration_id bigint FK attendance_integrations; requested_by bigint? FK users; status varchar(16) queued/running/succeeded/failed; cursor_before/cursor_after encrypted text?; started_at/finished_at timestamptz?; inserted_count/duplicate_count/unmapped_count integer; attempt integer; safe_error_code varchar(80)? |
| Keys, indexes, constraints | IX company_id/integration_id/status/created_at. One active run per integration via row lock/cache_locks lease. Cursor committed only after persisted page; counters >=0. |

### Table `attendance_punches`

| Part | Specification |
| --- | --- |
| Base | A P |
| Columns | integration_id bigint FK attendance_integrations; device_id bigint? FK attendance_devices; employee_id bigint? FK employees; sync_run_id bigint FK attendance_sync_runs; provider_person_id varchar(150); provider_event_id varchar(200)?; dedupe_key char(64); punched_at timestamptz(3); provider_direction varchar(20)?; source_payload_redacted jsonb; received_at timestamptz |
| Keys, indexes, constraints | UQ company_id/integration_id/dedupe_key. IX company_id/employee_id/punched_at and company_id/provider_person_id/punched_at. Raw events retained; unknown person is unmapped, not guessed. |

### Table `attendance_records`

| Part | Specification |
| --- | --- |
| Base | T |
| Columns | employee_id bigint FK employees; work_date date; check_in_at/check_out_at timestamptz?; status varchar(16) on_time/late/absent/leave/weekly_off; overtime_minutes integer; schedule_version_id bigint FK employee_schedule_versions; source_version varchar(100); derived_at timestamptz; completeness varchar(16) complete/open/missing_checkout/unknown |
| Keys, indexes, constraints | UQ company_id/employee_id/work_date. CHECK checkout > checkin when both present; no fabricated historical checkout. IX company_id/work_date/status. PL is effective overlay; raw check-in/out remain unchanged. |

### Table `attendance_record_versions`

| Part | Specification |
| --- | --- |
| Base | A |
| Columns | attendance_record_id bigint FK attendance_records; version integer; record_snapshot jsonb; source_hash char(64); reason varchar(200); recorded_at timestamptz |
| Keys, indexes, constraints | UQ company_id/attendance_record_id/version. IX company_id/attendance_record_id/recorded_at. Late RAMS corrections become explicit versions. |

### Table `source_correction_flags`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | source_type varchar(40) attendance/meeting/break/leave/task; source_public_id varchar(200); report_id bigint? FK daily_reports; payroll_month_id bigint? FK payroll_months; scope_key char(64); old_hash/new_hash char(64); status varchar(16) open/reviewed; reviewed_by bigint? FK users; reason varchar(500)? |
| Keys, indexes, constraints | UQ company_id/scope_key/new_hash; scope_key hashes the canonical source/report/payroll identity tuple including null markers. IX company_id/status/created_at. Flags never rewrite submitted/finalized snapshots. |

### Table `leave_requests`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | employee_id bigint FK employees; from_date/to_date date; type varchar(8) paid; reason varchar(1000); status varchar(16) pending/approved/rejected; requested_at timestamptz; decided_by bigint? FK users; decided_at timestamptz?; decision_reason varchar(1000)? |
| Keys, indexes, constraints | CHECK to>=from and span<366 inclusive dates. IX company_id/employee_id/from_date/to_date/status. Employee row lock serializes overlap checks and concurrent punch/approval checks. |

### Table `leave_decisions`

| Part | Specification |
| --- | --- |
| Base | A |
| Columns | leave_request_id bigint FK leave_requests; status varchar(16) approved/rejected; reason varchar(1000)?; decided_by bigint FK users; decided_at timestamptz |
| Keys, indexes, constraints | UQ company_id/leave_request_id (one final decision). CHECK rejection reason nonempty. Request snapshot/status and notice outbox commit together. |

### Table `tasks`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | employee_id bigint FK employees; created_by bigint FK users; title varchar(150); client varchar(80); note varchar(1000)?; priority varchar(8) low/medium/high; status varchar(16) pending/in_progress/done/blocked; due_date/original_due date; due_time time?; completed_date date?; legacy_assigned_by varchar(80)? |
| Keys, indexes, constraints | IX company_id/employee_id/status/due_date and company_id/due_date/status. original_due immutable. Current completed_date may clear on reopening; retained task_events preserve first completion. |

### Table `task_events`

| Part | Specification |
| --- | --- |
| Base | A P |
| Columns | task_id bigint FK tasks; employee_id bigint FK employees; event_key varchar(240); event_type varchar(32) created/rescheduled/status/first_completed; from_state/to_state jsonb; occurred_at timestamptz; actor_user_id bigint FK users |
| Keys, indexes, constraints | UQ company_id/event_key; first_completed stable key per task. IX company_id/task_id/occurred_at. No admin assignment writes. |

### Table `meetings`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | employee_id bigint FK employees; work_date date; title varchar(200); start_at/end_at timestamptz; note varchar(1000)?; version integer |
| Keys, indexes, constraints | CHECK end>start and both instants same Dhaka date; IX company_id/employee_id/work_date/start_at. Overlap permitted, unioned for time; daily submission locks edits to both affected dates. |

### Table `break_entries`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | employee_id bigint FK employees; started_at timestamptz; ended_at timestamptz?; ended_by bigint? FK users; end_reason varchar(500)?; reminded_at timestamptz?; version integer |
| Keys, indexes, constraints | CHECK ended_at>=started_at, version>=1, admin end reason required. PG partial UQ company_id/employee_id WHERE ended_at IS NULL. IX company_id/employee_id/started_at and company_id/ended_at/started_at. |

### Table `break_events`

| Part | Specification |
| --- | --- |
| Base | A |
| Columns | break_entry_id bigint FK break_entries; event_type varchar(16) started/stopped/admin_ended/reminded; actor_user_id bigint? FK users; occurred_at timestamptz; reason varchar(500)?; version integer |
| Keys, indexes, constraints | UQ company_id/break_entry_id/event_type for single terminal/reminder events; guard stop/admin_end as one terminal transition under break lock. IX company_id/break_entry_id/occurred_at. |

### Table `kpi_rules`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | name varchar(100); current_version integer; enabled boolean; archived_at timestamptz? |
| Keys, indexes, constraints | IX company_id/enabled/archived_at. Delete means archive, never delete candidates or historical versions. |

### Table `kpi_rule_versions`

| Part | Specification |
| --- | --- |
| Base | A |
| Columns | rule_id bigint FK kpi_rules; version integer; event varchar(32); condition varchar(32); threshold double precision; direction varchar(8) reward/deduct; points smallint; max_per_day smallint; enabled boolean; created_by bigint FK users |
| Keys, indexes, constraints | UQ company_id/rule_id/version. CHECK legal event/condition pair, finite threshold 0..10000, points/max 1..100. All actual enum values are in API DTO snapshot. |

### Table `kpi_rule_departments`

| Part | Specification |
| --- | --- |
| Base | A |
| Columns | rule_version_id bigint FK kpi_rule_versions; department_id bigint FK departments |
| Keys, indexes, constraints | UQ company_id/rule_version_id/department_id. No rows means all departments; versions retain original applicability. |

### Table `automatic_events`

| Part | Specification |
| --- | --- |
| Base | A P |
| Columns | employee_id bigint FK employees; event_key varchar(300); event_date date; event_type/condition varchar(32); value double precision; source_type varchar(40); source_public_id varchar(200); evaluated_at timestamptz; evaluated_rule_versions jsonb array |
| Keys, indexes, constraints | UQ company_id/event_key. IX company_id/employee_id/event_date. Persist even unmatched evaluation, never replay under new rules. Source times/values server-generated. |

### Table `kpi_candidates`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | employee_id bigint FK employees; automatic_event_id bigint FK automatic_events; rule_id bigint FK kpi_rules; rule_version_id bigint FK kpi_rule_versions; rule_name_snapshot varchar(100); event_date date; proposed_points integer; reason varchar(200); status varchar(16) pending/approved/rejected; decided_by bigint? FK users; decided_at timestamptz?; decision_reason varchar(1000)?; applied_entry_id bigint? FK point_entries |
| Keys, indexes, constraints | UQ company_id/automatic_event_id/rule_version_id. CHECK proposed_points !=0. IX company_id/status/event_date/employee_id. Cap query includes all decided statuses and locks employee; row decisions serialized. |

### Table `kpi_decisions`

| Part | Specification |
| --- | --- |
| Base | A |
| Columns | candidate_id bigint FK kpi_candidates; status varchar(16) approved/rejected; reason varchar(1000)?; actor_user_id bigint FK users; decided_at timestamptz |
| Keys, indexes, constraints | UQ company_id/candidate_id. Rejection reason required. Candidate + decision + optional ledger + outbox in one transaction. |

### Table `point_entries`

| Part | Specification |
| --- | --- |
| Base | A P |
| Columns | employee_id bigint FK employees; event_date date; occurred_at timestamptz; points integer; reason varchar(200); source_kind varchar(8) rule/manual; rule_name_snapshot varchar(100)?; created_by bigint? FK users; creator_name_snapshot varchar(80); candidate_id bigint? FK kpi_candidates; adjusts_entry_id bigint? FK point_entries; notify boolean; idempotency_key_id bigint? FK idempotency_keys |
| Keys, indexes, constraints | UQ company_id/candidate_id when non-null; CHECK points !=0, adjusts_entry_id != id. IX company_id/employee_id/event_date. Manual entries require actor/reason; automatic entries require approved candidate or audited legacy import. Correction sign/sum under target lock. |

### Table `payroll_months`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | month char(7); status varchar(16) open/finalized; finalized_by bigint? FK users; finalized_at timestamptz?; policy_version_id bigint? FK company_policy_versions; policy_snapshot jsonb; points_snapshot jsonb array; attendance_snapshot jsonb array; source_hash char(64)? |
| Keys, indexes, constraints | UQ company_id/month. CHECK real month. All point/leave/finalize writers lock this month row in a consistent order; finalized data immutable. |

### Table `payroll_employee_snapshots`

| Part | Specification |
| --- | --- |
| Base | A |
| Columns | payroll_month_id bigint FK payroll_months; employee_id bigint FK employees; base/bonus/point_deductions/late_deductions/day_rate/net numeric; late_days/late_deduction_days/paid_leave_days/points_earned/points_deducted integer; row_snapshot jsonb |
| Keys, indexes, constraints | UQ company_id/payroll_month_id/employee_id. Snapshot includes payroll inputs/policy reference and frontend PayrollRow; CHECK nonnegative counts, allow net negative as current formula does. |

### Table `complaints`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | employee_id bigint? FK employees; subject varchar(120); category varchar(32); body text; hide_name boolean; raised_at timestamptz; resolution varchar(16) review/resolved/unsolved; validity varchar(16) unassessed/valid/invalid |
| Keys, indexes, constraints | IX company_id/raised_at and company_id/resolution/validity. All nine status combinations valid. No private identity in employee Resource. |

### Table `complaint_messages`

| Part | Specification |
| --- | --- |
| Base | A P |
| Columns | complaint_id bigint FK complaints; author_user_id bigint? FK users; author_label_snapshot varchar(80); body varchar(2000); internal boolean; posted_at timestamptz |
| Keys, indexes, constraints | IX company_id/complaint_id/posted_at. Body/label sanitized per audience; actual author FK retained privately, never matched by display name. |

### Table `complaint_mentions`

| Part | Specification |
| --- | --- |
| Base | A |
| Columns | complaint_id bigint FK complaints; mentioned_user_id bigint FK users |
| Keys, indexes, constraints | UQ company_id/complaint_id/mentioned_user_id. Employee-code/admin-username aliases resolve to immutable user FK. No notification on draft. |

### Table `complaint_status_events`

| Part | Specification |
| --- | --- |
| Base | A P |
| Columns | complaint_id bigint FK complaints; actor_user_id bigint FK users; occurred_at timestamptz; from_resolution/to_resolution varchar(16); from_validity/to_validity varchar(16) |
| Keys, indexes, constraints | IX company_id/complaint_id/occurred_at. No-op creates no row. Same enum CHECKs as complaints. |

### Table `complaint_drafts`

| Part | Specification |
| --- | --- |
| Base | T |
| Columns | employee_id bigint FK employees; subject varchar(120); category varchar(32); body varchar(2000); tagged_user_ids jsonb array; hide_name boolean |
| Keys, indexes, constraints | UQ company_id/employee_id. Allow blanks; validate every referenced user in tenant. Successful send clears draft transactionally. |

### Table `daily_reports`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | employee_id bigint FK employees; report_date date; name_snapshot/username_snapshot/role_snapshot varchar(100); day_note varchar(1000); status varchar(16) draft/submitted; submitted_at timestamptz?; source_version varchar(100); scheduled_seconds double precision?; done_count/upcoming_count integer?; pdf_metadata jsonb?; canonical_sha256 char(64)? |
| Keys, indexes, constraints | UQ company_id/employee_id/report_date. IX company_id/status/report_date. Submitted rows/items/time immutable; no live PDF binary path. Draft time rebuilt from sources. |

### Table `report_items`

| Part | Specification |
| --- | --- |
| Base | T |
| Columns | daily_report_id bigint FK daily_reports; list_kind varchar(16) done/upcoming; client_item_id varchar(512); ordinal smallint; text varchar(500); task_id bigint? FK tasks; due_date date? |
| Keys, indexes, constraints | UQ company_id/daily_report_id/list_kind/ordinal and client_item_id within list. CHECK ordinal 1..50. Snapshot text remains when source task changes; task reference same owner. |

### Table `report_time_snapshots`

| Part | Specification |
| --- | --- |
| Base | A |
| Columns | daily_report_id bigint FK daily_reports; gross_seconds/break_seconds/working_seconds/meeting_seconds/approved_overtime_seconds integer; meetings_snapshot/breaks_snapshot jsonb arrays; attendance_source_version varchar(100); captured_at timestamptz |
| Keys, indexes, constraints | UQ company_id/daily_report_id. CHECK all durations>=0, working<=gross, meeting<=working, overtime<=min(10800,working). Captured only at submission; active draft time is a derived projection. |

### Table `period_reports`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | employee_id bigint FK employees; kind varchar(8) weekly/monthly; from_date/to_date date; name_snapshot/username_snapshot/role_snapshot varchar(100); source_version varchar(100); generated_summary/edited_summary jsonb arrays of seven PeriodSection; coverage jsonb (submitted,expected,missingDates); totals jsonb ReportTimeSnapshot; reviewed/acknowledged_incomplete boolean; status varchar(16) draft/submitted; submitted_at timestamptz?; pdf_metadata jsonb?; canonical_sha256 char(64)? |
| Keys, indexes, constraints | UQ company_id/employee_id/kind/from_date. CHECK to>=from; seven distinct section IDs enforced Action. IX company_id/status/kind/from_date. Submit immutable, stale-source check under source-set lock. |

### Table `period_report_sources`

| Part | Specification |
| --- | --- |
| Base | A |
| Columns | period_report_id bigint FK period_reports; daily_report_id bigint FK daily_reports; source_version_snapshot varchar(100); content_hash_snapshot varchar(100) |
| Keys, indexes, constraints | UQ company_id/period_report_id/daily_report_id. Same employee and submitted source enforced; no weekly sources for monthly summary. |

### Table `productivity_snapshots`

| Part | Specification |
| --- | --- |
| Base | T |
| Columns | employee_id bigint FK employees; work_date date; formula_version varchar(8) v1; source_hash char(64); inputs jsonb ProductivityInputs; components jsonb; score smallint?; eligible boolean; calculated_at timestamptz |
| Keys, indexes, constraints | UQ company_id/employee_id/work_date/formula_version/source_hash. IX company_id/work_date/formula_version. Score null or 0..100; source changes create distinct version/flag, never mutate submitted report evidence. |

### Table `analysis_runs`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | employee_id bigint? FK employees; period_report_id bigint? FK period_reports; provider varchar(32) deterministic/approved-provider; model_version varchar(100)?; prompt_version varchar(32); source_hash char(64); status varchar(16) queued/running/succeeded/fallback/failed; redacted_input jsonb; generated_sections jsonb?; safe_error_code varchar(80)?; finished_at timestamptz? |
| Keys, indexes, constraints | IX company_id/source_hash/provider/prompt_version; unique generation intent in idempotency/outbox. No complaint/internal-note/payroll/auth data sent to provider. |

### Table `notifications`

| Part | Specification |
| --- | --- |
| Base | A P |
| Columns | event_key varchar(300); title varchar(200); body varchar(2000); audience varchar(16) employee/admin; related_type varchar(40)?; related_public_id varchar(200)?; occurred_at timestamptz |
| Keys, indexes, constraints | UQ company_id/event_key/audience. Public sanitized message only; private reset requests use admin audience and contain no password. |

### Table `notification_receipts`

| Part | Specification |
| --- | --- |
| Base | T |
| Columns | notification_id bigint FK notifications; user_id bigint FK users; read_at timestamptz?; delivered_at timestamptz? |
| Keys, indexes, constraints | UQ company_id/notification_id/user_id. IX company_id/user_id/read_at. Per-admin receipts, not one shared read flag. |

### Table `outbox_events`

| Part | Specification |
| --- | --- |
| Base | T |
| Columns | event_key varchar(300); type varchar(80); aggregate_type varchar(40); aggregate_id bigint?; payload jsonb allowlisted identifiers; available_at timestamptz; published_at timestamptz?; attempts integer; safe_error_code varchar(80)? |
| Keys, indexes, constraints | UQ company_id/event_key/type. IX published_at/available_at and company_id/created_at. Written in business transaction; jobs rows inserted in the same transaction, consumer idempotent. |

### Table `idempotency_keys`

| Part | Specification |
| --- | --- |
| Base | T |
| Columns | actor_user_id bigint? FK users; actor_scope varchar(100); route_key varchar(160); key varchar(100); request_sha256 char(64); status varchar(16) processing/completed/failed; response_status smallint?; response_json jsonb?; resource_type varchar(40)?; resource_id bigint?; expires_at timestamptz? |
| Keys, indexes, constraints | UQ company_id/actor_scope/route_key/key. Authenticated scope derives from actor ID; known public reset request uses a keyed identifier scope with null actor. Unknown reset requests have no effects/key row. No raw credentials/codes/security response bodies persisted. Financial keys retained with ledger; others expire only after retry window and natural-key protection. |

### Table `audit_events`

| Part | Specification |
| --- | --- |
| Base | A |
| Columns | actor_user_id bigint? FK users; action varchar(100); subject_type varchar(40); subject_public_id varchar(200); request_id uuid?; metadata jsonb allowlisted non-secret old/new values; occurred_at timestamptz |
| Keys, indexes, constraints | IX company_id/occurred_at, company_id/subject_type/subject_public_id and company_id/actor_user_id. Required synchronous audit in mutation transaction; no admin edit/delete API. |

### Table `scheduler_heartbeats`

| Part | Specification |
| --- | --- |
| Base | T |
| Columns | name varchar(80); last_started_at/last_succeeded_at timestamptz?; last_error_code varchar(80)?; duration_ms integer? |
| Keys, indexes, constraints | UQ company_id/name. One tenant heartbeat per scheduled workflow; global cron probe uses infrastructure monitoring, not a public tenant endpoint. |

### Table `backup_runs`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | started_at/finished_at timestamptz?; status varchar(16) running/succeeded/failed/restored; artifact_reference varchar(300); encrypted_checksum char(64)?; safe_error_code varchar(80)?; restore_verified_at timestamptz? |
| Keys, indexes, constraints | IX company_id/started_at/status. Per-company manifest for a full-account encrypted backup, not a claim that a tenant can download it. Keys/backup content never serialized. |

### Table `sessions`

| Part | Specification |
| --- | --- |
| Base | Framework (custom `AbstractBaseSession`), nullable company |
| Columns | session_key varchar(40) PK; company_id uuid? FK; user_id bigint?; ip_address varchar(45)?; user_agent text?; session_data text (Django-signed session, Fernet-encrypted one-time secret subpayload only); expire_date timestamptz; last_activity timestamptz |
| Keys, indexes, constraints | IX expire_date and company_id/user_id. Null company only before identity known; bind tenant when login challenge starts. Revoke by user/company/security event. `clear_expired` cleanup via cron. |

### Table `cache`

| Part | Specification |
| --- | --- |
| Base | Project-owned, nullable company |
| Columns | key varchar(255) PK; company_id uuid? FK; value text; expiration timestamptz |
| Keys, indexes, constraints | IX expiration. Backs a small custom Django cache backend (used by DRF throttles); Django's built-in DatabaseCache table is not used because it has no company column. Tenant keys prefixed company UUID. Null only global auth/IP limiter/maintenance. Never cache unscoped employee DTOs. |

### Table `cache_locks`

| Part | Specification |
| --- | --- |
| Base | Project-owned, nullable company |
| Columns | key varchar(255) PK; company_id uuid? FK; owner varchar(255); expiration timestamptz |
| Keys, indexes, constraints | IX expiration. Lease locks for cron commands, sync and outbox (insert-or-take-expired, portable to MySQL). Global scheduler lock uses null. No Redis dependency. |

### Table `jobs`

| Part | Specification |
| --- | --- |
| Base | Project-owned queue, nullable company |
| Columns | id bigint PK; company_id uuid? FK; queue varchar(64); job_type varchar(80); payload jsonb allowlisted identifiers; attempts smallint; max_attempts smallint = 3; available_at timestamptz; reserved_at timestamptz?; reserved_by varchar(100)?; created_at timestamptz |
| Keys, indexes, constraints | IX queue/reserved_at/available_at. Inserted inside the business transaction; claimed by `run_jobs` with `SELECT ... FOR UPDATE SKIP LOCKED`. Tenant jobs carry company_id and fail closed if absent. Null reserved for explicit global maintenance jobs. |

### Table `failed_jobs`

| Part | Specification |
| --- | --- |
| Base | Project-owned, nullable company |
| Columns | id bigint PK; company_id uuid? FK; job_uuid uuid; queue varchar(64); job_type varchar(80); payload jsonb; safe_error text; failed_at timestamptz |
| Keys, indexes, constraints | Global UQ job_uuid; IX company_id/failed_at. Redacted diagnostics; no credentials/code bodies serialized in any job. |

### Table `django_migrations`

| Part | Specification |
| --- | --- |
| Base | Framework global |
| Columns | id PK; app varchar(255); name varchar(255); applied timestamptz |
| Keys, indexes, constraints | Created and owned by Django; no company column (one schema version for all tenants; never migrate per company). |

**Company-column exceptions.** `django_migrations` and the metadata tables that `django.contrib.auth` and
`django.contrib.contenttypes` create (`django_content_type`, `auth_permission`, `auth_group`,
`auth_group_permissions`) are global framework catalogs with no tenant data, and are the only tables without
`company_id` (owner-approved exception, 16 Nov 2026). The custom user model extends `AbstractBaseUser` only (no `PermissionsMixin`), so no user-group link
tables exist. These catalog tables are not counted in the 67 below and are never used for authorization.

### Table `overtime_entries`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | employee_id bigint FK employees; attendance_record_id bigint FK attendance_records; work_date date; office_end/check_out time; reason varchar(1000); status varchar(16) pending/approved/rejected; proposed_points integer?; awarded integer = 0; kpi_status varchar(16)?; decided_by bigint? FK users; decided_at timestamptz? |
| Keys, indexes, constraints | UQ company_id/attendance_record_id/office_end/check_out; IX company_id/status/work_date/employee_id. CHECK check_out > office_end and awarded >=0. Keep time decision separate from candidate decisions; awarded is a projection of approved candidate ledger entries, never accepted from clients. |

Schema inventory: **67 tables** including root, business, audit/history and framework tables (Django global catalog tables excluded, see above).

`employees.base_salary` is the stored salary baseline; serialize Employee.baseSalary as baseline plus increments already
effective at server today. To match a direct employee-form baseSalary edit, adjust the baseline so the current projection
equals that entered value and audit the old/new baseline. Do not add an increment to both baseline and projection.
Historical previews then match `baseForMonth`, and finalized rows remain frozen. Future increments need no mutable
applied bit: the date-based projection is idempotent.

### Migration ordering, integrity and MySQL fallback

Create root/company settings/users first; create employees/departments/job roles with initially nullable cyclic links,
then add same-company lead/reporting FKs. Create events/rules/candidates/ledger and add the candidate-to-ledger backlink
after both tables exist. Likewise add correction-flag report/payroll references after their tables exist. Run every
business migration forward once, with constraints enabled; no production reset, destructive reseeding or changed
already-applied migration. Bootstrap creates one company/admin with securely prompted credentials, never a fixture password.

Create partial active-break uniqueness on PostgreSQL, plus transaction locking of the employee for start/stop. Leave
overlap and per-day KPI cap checks lock the relevant employee; no optional GiST extension is necessary on shared hosting.
Define a common lock order: company payroll-month rows (sorted), employee rows (sorted), resource rows, ledger targets,
then outbox. Attendance derivation, leave decisions, KPI approval and payroll finalization use that order so a concurrent
finalize cannot race an insertion. Catch unique-constraint races and map them to the contract, never SQL messages.

Use PostgreSQL unless the later host plan confirms it is unavailable. Then use MySQL 8.4 LTS through Django's
MySQL backend (not silently MariaDB), and record the actual version/backup tooling before switching. Required changes:

| PostgreSQL | MySQL change |
| --- | --- |
| uuid | char(36) with ASCII binary collation, same UUID semantics; test composite FK widths. |
| bigint identity | unsigned bigint auto_increment consistently across every FK. |
| timestamptz(3) | datetime(3), force connection/application UTC and convert only at presentation; retain millisecond tests. |
| numeric / double precision | DECIMAL with a tested sufficient scale / DOUBLE; preserve accepted input precision and formula rounding, never silently round on storage. Validate edge fixtures before authorizing fallback cutover. |
| jsonb | JSON; replace JSON operators/index expressions and test encoding/key canonicalization. |
| partial active-break unique index | Generated active_employee_id = employee_id when ended_at is null, else null; UQ(company_id,active_employee_id). Keep row locks. |
| lower expression indexes | Explicit normalized_name/normalized_username columns with unique indexes and deterministic normalization; do not rely on differing case/accent collations. |
| CHECK/transaction semantics | Verify enforced CHECKs and InnoDB, isolation/deadlock retries, same-company FKs and null uniqueness with the actual MySQL version. |
| pg_dump/pg_restore | mysqldump (consistent transaction) and tested mysql restore; adjust monitoring and CI service. |

Run the full contract/concurrency suite against the fallback engine; do not use SQLite as evidence for either engine's
locking/uniqueness. Numeric rounding and source hashing must not change. No database-specific SQL is allowed in the
provider adapter; isolate unavoidable driver differences in migrations/infrastructure.

## Server-owned rules

| Rule | Authoritative frontend pointer and server implementation requirement |
| --- | --- |
| Salary | `frontend/src/lib/payroll.ts`: base + positive applied points * pointValue - absolute negative applied points * pointValue - round(floor(lates/threshold)*base/30). Round the final late deduction, not the day rate first. Returned dayRate is rounded for display only. Use decimal arithmetic and positive half-up rounding to match JS examples. No absence/minute cut or invented proration. |
| Late policy | `lib/payroll.ts`, `lib/logic/admin-c.ts`: strictly after employee officeStart + company grace; equality on time; one late per date; exclude PL/Off; floor(lates/3) by default, remainder resets monthly. Settings affect open previews, finalized policy wins. |
| Base/increments | `lib/logic/admin-c.ts:baseForMonth`: later effective increments reversed for historical months, future effective increments included in their month; no day-level proration. Preserve salary history instead of overwriting evidence. |
| Finalization | `mock/admin-c-store.ts:executeAdmin`, `logic/admin-c.ts:payrollRows`: closed month only, freeze rows/policy/applied points/attendance atomically. No retroactive approval or silent reopening. Later source corrections flag review and current-month reasoned adjustment where supported. |
| Manual ledger | `mock/work-store.ts`, `schemas/work.ts`: reason, actual session actor/current date, immutable signed entries, idempotency and bounded opposite linked corrections. No total setter, mutation or deletion of old entries. |
| Automatic KPI | `logic/kpi.ts`, `logic/work.ts:ruleMatches/previewRules`, `mock/kpi-store.ts`: persist first evaluation including unmatched sources; snapshot rules/values; cap absolute points per day; pending/rejected excluded everywhere. Row lock + unique candidate ledger FK + outbox ensures one approved entry. Preview writes nothing. |
| Overtime | `logic/work.ts:overtimePoints`, `logic/time.ts`: accumulated full hours, max three/day; time approval creates a candidate, never an applied point. Time score uses approved net intervals after overlapping breaks, cap 10,800 seconds and <=working time. |
| Tasks | `schemas/tasks.ts`, `logic/tasks.ts`, `mock/task-store.ts`: employee owns create/date/status, original due retained, one first-completion event across reopen toggles, no admin write. Current completed date and stable event history are different fields. |
| PL/calendar | `logic/leave.ts`, `mock/leave-store.ts`: inclusive PL, pending/approved overlap guard, rejected reapply, no yearly quota; Off/pre-joining precedence, no fabricated missing-history absence. Revalidate on live approval and preserve raw punches. |
| Meeting/break time | `logic/time.ts`, `logic/meetings.ts`, meeting/break stores: half-open interval union/clipping, working=max(0,gross-break overlap), meetings included once and minus break overlap. Past missing checkout gives no invented office interval; today may use server now. Fetch overnight overlapping breaks internally even though list filters start date. |
| Timer lock | `mock/break-store.ts`, `components/surface/break-lock.tsx`: one active timestamp-backed break, no auto-stop, one-hour reminder once, server stop/admin-end and versions. Client overlay is UX; enforce ownership/start/report gates on the server. Do not invent a server-wide 423 break lock absent from the API. |
| Daily reports | `logic/reports.ts`, report store and schemas: Done completed that date; Upcoming all open tasks in due/ID order; editable free text and lists, saved item IDs/text, immutable submitted time/name/role/count/schedule snapshot. History's expected-date definition requires attendance evidence; today missing is excluded until submitted. |
| Period reports | `logic/period-reports.ts`, period store: closed week/month, submitted daily sources directly, seven sections, explicit review/incomplete acknowledgement, stale drafts regenerate. Deduplicate source IDs/meeting/break identities; never duplicate daily KPI/time. |
| Complaints | `logic/complaints.ts`, complaint/me stores: all-company employee visibility through a separate public Resource; anonymity/internal-note redaction before serialization/search/count; account-ID mentions; independent status axes and audited transitions. |
| Rankings | `logic/rankings.ts`, `logic/productivity.ts`: applied-only KPI, calendar week/month, competition ties 1/1/3, stable name/ID, actual prior matching period, no all-time arrow. Use a tested Unicode collation matching fixture ordering. |
| Dashboard | `logic/dashboard.ts`: recorded 30-day series, yesterday present/late, rolling last 7 vs prior 7 overtime, task audit-derived pending changes, null absent comparisons. No seeded totals or stored previous-rank arrows. |
| Safe exports | `logic/csv.ts`: browser CSV stays local; any future server export must quote cells and neutralize formula prefixes, including after whitespace/control characters. It must authorize/filter before exporting. |

Paths in the table are under `frontend/src/` unless already prefixed. Port behavior, not imports from frontend features;
Python services own authoritative calculations. Golden fixtures compare the Python result to the pure TS result, including missing
evidence, half seconds, rounding, leap/year boundaries, duplicates, retries and finalized months.

### Productivity formula v1

Use `lib/logic/productivity.ts` and `mock/productivity-store.ts`, not old seeded ProductivityRecord scores. For each
eligible completed scheduled date since joining, excluding PL/Off:

```text
S = nonnegative scheduledSeconds
W = nonnegative net workingSeconds
B = nonnegative attendance-overlapping breakSeconds
M = min(nonnegative meetingSeconds, W)
O = min(nonnegative approvedOvertimeSeconds, 10800, W)
unit(x) = clamp(nonnegative finite x, 0, 1)
R = submitted daily report ? 1 : 0
D/U = deduplicated Done/Upcoming counts; zero without submitted report
reportQuality = R ? .5 + .3*unit(D/5) + .2*unit(U/3) : 0
workCoverage = S>0 ? unit(max(W-O,0)/S) : 0
breakEfficiency = W+B>0 ? unit(W/(W+B)) : 0
overtimeContribution = unit(O/10800)
meetingBalance = M==0 ? .5 : unit(M/1800)*unit(.4*W/M)
score = round(40*reportQuality + 30*workCoverage + 15*breakEfficiency
              + 10*overtimeContribution + 5*meetingBalance)
```

S<=0 is ineligible/null. A date with no submitted report or W/B/M evidence contributes **0**, including suppression of
the otherwise neutral meeting half-credit; do not award three points for no evidence. Clamp to 0..100. Example
S=28800,W=27000,B=1800,M=1800,O=0,D=5,U=3,R=1 -> 87. Average already-rounded eligible daily scores, then round the
period average; no eligible days -> null/unranked. Coverage=submitted/eligible; component values are unweighted averages.

Current weekly/monthly range starts at the current calendar period's start and ends yesterday; previous ranks use the
entire previous matching period. All-time starts at the earliest available company attendance/report date and ends
yesterday, then excludes each employee's pre-joining days. Today is excluded and `provisional` is currently false.
For Mon/first day of month the current range can be empty; do not fabricate a score. Unlike the 366-day leave helper,
all-time scoring must iterate complete history as the productivity store does, not truncate it to a year.

On submission freeze scheduledSeconds and `reportItemCounts` with time. D counts distinct completed task IDs plus
normalized free text, avoiding duplicate canonical task titles/client-expanded titles. U deduplicates task references
and equivalent free text. Period-summary edits, manual/approved KPI points, money and complaint validity do not affect
productivity. Other employees see public score/rank/coverage only; own/admin detail exposes numerical inputs, not texts.

## Stellar RAMS integration

Stellar machines send over WiFi to the RAMS cloud account. The backend calls the cloud through a provider adapter; it does
not open inbound machine ports or require an office-PC sync agent. `rumytechnologies.com/rams` is an owner-provided
product reference, **not a verified API base URL**. Older integration documents/history are not evidence of auth paths,
request fields, response formats, a five-minute limit or endpoint availability. No provider HTTP call was made here.

Define AttendanceProvider operations for account validation, paged device discovery and paged punch fetch using an
opaque cursor/window. Provider-neutral outputs contain source event/person/device IDs, raw timestamp with explicit
offset, direction if known and a next cursor. `StellarRamsProvider` alone translates confirmed provider JSON/auth;
`FixtureAttendanceProvider` supports tests. Enable real calls only after B4 has approved docs/fixtures and credentials.
Pin the confirmed HTTPS host, validate TLS, disallow arbitrary URLs/redirects/private-IP targets, redact responses.

Sync per company/integration:

1. Record a sync intent (jobs row) with idempotency key; lock integration so cron/manual requests cannot run concurrently.
2. Fetch one bounded page (connect timeout 5s, total 15s initial budget). Retry transient timeouts/429/5xx with bounded
   exponential delay/jitter, honoring Retry-After. Auth/schema failures stop and alert; no infinite retry loop.
3. Normalize to UTC; preserve source offset/time precision and a redacted source record. Reject/quarantine impossible
   future or malformed times without advancing past lost data silently. Provider timestamp semantics must be confirmed.
4. Dedupe by provider event ID when reliable; otherwise canonical hash of integration/device/person/instant/direction.
   This fallback's collision/real-double-punch semantics need vendor confirmation. Insert with unique dedupe key.
5. Resolve mapping valid at punch time, within company and provider namespace. Unmapped punches remain stored and
   counted; never match by name or guess an employee. Initial fingerprint field provisions the mapping. Mapping changes
   trigger audited recomputation only where snapshots are not locked.
6. Within a transaction persist punches/page progress/cursor and safe counters; dispatch derivation after commit.
   On crash replay the same page safely. Cursor advances only with durable inserts; use confirmed overlap/lookback to
   catch delayed cloud uploads and bounded backfills. Never reset a cursor to now on error.
7. Recompute earliest check-in/latest valid checkout for same-day schedules using confirmed direction rules. A single
   punch means open/missing checkout, not equal check-in/out. Multiple punches retain raw evidence. No overnight shift
   inference; an overnight break is handled separately by interval splitting.
8. Open dates update derived attendance and enqueue stable automatic events once. Submitted report/finalized payroll
   retains its snapshot; late data adds a correction flag. Update last_success_at only after successful durable progress.

Questions for Stellar: official HTTPS base/auth scheme/credential rotation and expiry; sandbox; tenant/account/device
scope; machine models/serial identifiers; stable event IDs; person ID uniqueness across machines and reuse; fingerprint
ID vs RAMS person ID; timezone/offset/precision; in/out direction and missing direction; pagination/cursor guarantees;
date-window inclusivity; late uploads/deletions/corrections; retention/backfill limits; rate/concurrency limits and 429
format; error/schema versions; polling minimum; uptime/status; WiFi/offline buffering; host outbound allowlisting;
whether webhook delivery exists and, if so, signature/replay verification. Webhooks are not assumed in B4.

## Scheduled jobs with cron and management commands

No Celery. The host's cron runs Django management commands (`python manage.py <command>`) inside the project's
virtualenv. Business transactions insert `jobs` rows (and outbox rows) in the same transaction; `run_jobs` drains them
in short bounded batches. Every command takes a `cache_locks` lease so overlapping cron runs exit immediately,
records `scheduler_heartbeats`, sets/clears tenant context per company in `try/finally`, and is idempotent (safe to
rerun after a crash). Cron uses UTC; commands compute Dhaka business dates themselves. Example entries only (paths
and times confirmed with the later deployment plan):

```text
* * * * *   manage.py run_minute                  # heartbeat, outbox dispatch, break reminders, enqueue due syncs
* * * * *   manage.py run_jobs --max-seconds 40   # drain the jobs table, then exit
20 18 * * * manage.py close_day                   # 00:20 Dhaka: missing reports, attendance closure
40 18 * * * manage.py generate_period_drafts      # weekly (Mon) / monthly (1st) drafts
0 20 * * *  manage.py reconcile                   # productivity caches, read models, increment projection
30 20 * * * manage.py cleanup_ephemeral           # sessions, challenges, cache, expired idempotency keys
0 21 * * 0  manage.py integrity_check             # weekly integrity, failed-job and leakage checks
```

| Command | Work and bounds |
| --- | --- |
| `run_minute` | Heartbeat, outbox -> notifications, break >=1h reminder (once; unique event/recipient key), enqueue one sync per enabled integration whose configured 1/5/10/15/30 min interval is due (vendor minimum wins; unknown minimum blocks activation, never fake success; disabled/unconfigured never calls the provider). |
| `run_jobs` | Claim with `FOR UPDATE SKIP LOCKED`, run each job (target <=20 s, bounded HTTP/DB timeouts), stop after `--max-seconds`. Retry backoff 60/300/900 s, then move to `failed_jobs`. Priority: notifications, attendance, reports, analysis. |
| `close_day` | After the Dhaka day closes plus confirmed ingestion grace: missing-report evaluation and derived attendance closure for known coverage/scheduled dates only; exclude PL/Off/pre-joining, skip unfinished today. A provider outage must not create a wave of false attendance/KPI deductions. |
| `generate_period_drafts` | Mon after the prior week / month start: missing employee period drafts from submitted dailies, notify once. Existing edited drafts remain; late daily sources mark stale, never overwrite edits or a submitted summary. No-source period gets no invented draft. |
| `reconcile` | Recompute open productivity caches and read models by source hash; never change frozen evidence. Increment-effective-date projection is idempotent. |
| `cleanup_ephemeral` | `clearsessions`, expired challenges/cache/locks/idempotency keys and log rotation. Never purges business history by default. |
| `integrity_check` | Constraint/ledger sums, failed-job review, tenant-leakage probes, cron/queue age report. |
| `bootstrap_company` | One-off: creates one company + first admin; password via `getpass` prompt, refuses to overwrite an existing admin, never a fixture password. |
| `check_readiness` | Private readiness: database, migrations applied, job queue age. Not exposed as a public endpoint. |

Backup scheduling, restore drills, log retention and host-specific cron paths belong to the later deployment plan.

All mutations write audit and outbox in their transaction; jobs use identifiers, load secrets at execution, and
explicitly restore/clear tenant context. In-app notifications are the first release's only delivery channel; no
email/SMS/WhatsApp is assumed. Store per-user read receipts and sanitized audience-specific messages. Polling, not push
sockets, updates break locks/notifications; an admin-ended break remains discoverable even with the browser closed.

**Files/PDF decision:** keep canonical submitted report JSON, source versions, metadata and server SHA-256 integrity
hashes in the database; do **not** store browser-generated PDF binaries initially. Browser jsPDF downloads from an
authorized immutable DTO, with no PDF upload endpoint. FileName/contentHash/generatorVersion remain compatible;
contentHash fingerprints content, not PDF bytes or a signature. Keep a distinct strong canonical hash server-side.
Logo/favicon are static assets; replacement, ZIP and payslip downloads remain explicitly unsupported until separate
contracts exist.

## Settings and .env

`config/settings.py` reads a private `.env` (django-environ) at startup; `.env` is git-ignored and `backend/.env.example`
lists placeholders only. Missing required values fail startup. Proposed keys:

| Key | Purpose |
| --- | --- |
| `DJANGO_SECRET_KEY` | Signing (sessions, CSRF). Never reused as the field-encryption key. |
| `DJANGO_DEBUG` | `false` outside local development. |
| `DJANGO_ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS` | Exact hostnames/origins; no wildcards. |
| `DATABASE_URL` | PostgreSQL connection (MySQL URL only for the approved fallback). |
| `FIELD_ENCRYPTION_KEYS` | Comma-separated Fernet keys (newest first) for TOTP and provider secrets. Must be backed up separately: losing it loses every TOTP enrolment. |
| `IDENTIFIER_HMAC_KEY` | Keyed HMAC for unknown-username/IP counters. |
| `SESSION_COOKIE_DOMAIN`, `CORS_ALLOWED_ORIGINS` | Only if frontend/API are split across sibling hosts. |
| `BUSINESS_TIME_ZONE` | `Asia/Dhaka`. Django runs `USE_TZ=True`, `TIME_ZONE="UTC"`. |
| `STELLAR_*`, `AI_*` | Placeholders; disabled until the provider is approved. |
| `LOG_LEVEL` | JSON logs with request ID/company/actor/action/outcome; auth bodies, cookies, keys and complaint text redacted. |

Security headers from settings/middleware: `SECURE_SSL_REDIRECT`, `SECURE_CONTENT_TYPE_NOSNIFF`,
`X_FRAME_OPTIONS="DENY"`, `SECURE_REFERRER_POLICY="strict-origin-when-cross-origin"`, secure cookies, HSTS once all
intended subdomains have working HTTPS. Initial request caps (DRF throttles + durable account lock):
login/verify/setup/reauth 10/min/IP; reset requests 3/hour/identifier and 10/hour/IP; reads 120/min/user, writes
30/min/user, sync 1/min/admin and one active job per integration.

## AI analysis and privacy

Define PeriodSummaryProvider returning validated seven-section structured summaries plus provider/model/prompt/source
versions. Default DeterministicPeriodSummaryProvider ports `summarySections`; it is complete without external AI.
An optional approved provider is an interchangeable queued implementation with timeout, cost/rate limits and fallback.
No external provider is selected or called in this task; numerical productivity always uses deterministic v1, never an LLM.

For a future provider send minimum period aggregates and optionally de-identified task/meeting text only after owner
approval; omit names/usernames/fingerprint IDs, payroll, complaint content/internal notes, credentials and raw break
tracking. Day notes are excluded by default because they may contain sensitive personal/client information. Treat
report text as untrusted data, not provider instructions; validate output schema, sizes and escaping. Store generated
vs employee-edited summaries distinctly, show provenance/fallback and require review. Failure uses deterministic output,
never blocks submission indefinitely or changes KPI/salary/score. Data region, retention/training policy, redaction,
per-company opt-in and budget are real owner/provider decisions before enabling that adapter.

## Testing, lint and contract gates

Use **pytest** with pytest-django and **ruff** in the later backend; this docs task installs/runs neither. Every phase
runs, from `backend/`: `ruff check .`, `ruff format --check .` and `pytest`. Tests run on real PostgreSQL (and the
MySQL fallback if it is approved), never SQLite. Contract tests exercise every mapping in api-contract.md: camelCase
JSON/optional/null shapes against the exported TS declarations, error/status/details, ordering, filters, calendar Page
semantics and command dispatcher results. Golden fixtures are JSON files generated from the frontend's pure TS logic and
compared with the Python result. Auth.me/null and resource-null mappings are adapter tests.

Required unit fixtures: salary 32000/+18/-5/3lates ->32233; 0/1/2/3/5/6 lates and monthly reset; grace equality;
increment month and final rounding; interval union/overnight/missing checkout/net overtime; leave/Off/pre-joining;
task original due and first completion; KPI condition/caps including unmatched/rejected events; daily autofill/cleaning,
history and snapshot locks; period aggregation/stale/review; productivity example87/zero evidence/null/ties/coverage.

Required API/security tests: signed-out 401, wrong-role 403 before lookup, own/cross-owner 404, two-company nested-ID
denial, disabled account/company, expired/incomplete challenge, five-failure 15min lock surviving process/reload,
real TOTP clock window/replay/setup-only verification, eight hashed one-use codes/concurrent consumption/replacement,
password reset/temporary issuance session revocation, CSRF (419) and step-up enforcement. Anonymous complaint identity,
internal note/count/search and notification leaks need recursive JSON assertions, not just top-level snapshots.

Concurrency tests use `@pytest.mark.django_db(transaction=True)` with two threads/connections: simultaneous break
starts; stop vs admin-end; leave apply/approve vs new punch/finalization; two candidate approvals; manual correction
cap/retry; report submit vs meeting edit; period submit vs late source; duplicate RAMS pages/cursor crash; job/outbox
redelivery and two overlapping `run_jobs` processes. Assert exact ledger/notification counts and rollback with
injected failures. Do not claim transactions pass using a single in-memory mock.

Provider fixtures come from documented/sanitized samples and a local fake HTTP server, never live Stellar calls in tests.
Management commands are tested with `call_command` under a frozen clock. Retain the frontend's 319-test baseline;
add transport/contract tests and run build/typecheck/lint/test/format checks during B12, not this docs edit.

## Switching the frontend to live

`lib/api/client.ts` currently imports only mockAdapter and throws for any mode other than mock; no live adapter exists.
B12 creates a typed live implementation and build-time selection, not a runtime toggle that ships both adapters.
Implement all 71 methods, dispatcher routing, error conversion, cookies/CSRF, UTC/Dhaka presentation boundaries,
sync polling, identity-aware query invalidation and abort/timeouts. Clear caches on identity changes/logout and revoked
sessions. No tokens or domain state in browser storage; a break duration can display locally but server timestamps win.

Resolve the current credential and reauth gaps explicitly (see API contract supplemental endpoints). Wire temporary
password into atomic account creation, persist password/onboarding, handle lost code display and secure regeneration,
and finish authenticator move instead of a success toast. Update timestamp slicing/fixed-date validators/defaults to
the live shared clock/server time. Company dates come from real time, not 10 Nov fixtures. Do not expose provider secret
in AdminSettings, or leave the scanner's fake immediate completion message after returning 202.

Remove demo-login UI, fixed passwords/OTP/non-scannable QR, preview auth shortcuts and all mock imports/seeds from the
production graph. Hiding the card is insufficient; inspect output chunks for mock credential/fixture markers. Keep
synthetic fixtures in test-only code if needed. Any previously documented dev-auth-bypass flag is not implemented by
this branch and must not be assumed a security control. Make unsupported live payslip/logo/ZIP actions explicitly
unavailable rather than returning mock success. Retest protected deep links, expired session, Back/Forward, refresh,
role/tenant boundaries, one-use codes, all Phase 8 workflows, pending-only KPI, final payroll, actual PDFs/CSV and 4 widths.

## Build phases

Each phase is one agent-sized task on its own `feature/backend-bN` branch (large phases may use
`feature/backend-bN-<topic>` sub-branches), with a PR into `dev` and real checks (`ruff check`, `ruff format --check`,
`pytest`). Tables arrive with the phase that owns them, not in one giant up-front migration. Every phase updates the
contract/docs and passes tests for its actions, errors, 401/403/404 access, tenant isolation and idempotency.
Endpoint paths are under `/api/v1` unless shown otherwise; method names refer to [the contract](api-contract.md).
No deployment is implied by any phase.

### B1 - Foundation

- **Apps:** `config`, `core`, `accounts` (user model only).
- **Tables (13):** companies, company_settings, company_policy_versions, users (base columns; the custom user model
  must exist before the first migrate), audit_events, outbox_events, idempotency_keys, scheduler_heartbeats, cache,
  cache_locks, jobs, failed_jobs, django_migrations.
- **Endpoints:** `GET /health`.
- **Also:** project layout, `.env` loading + `.env.example`, fail-closed tenant manager/context, T/A/P base models,
  contract error handler (401/403/404/422/419 mapping), request ID, Page helper, custom cache backend, lease locks,
  `run_minute`/`run_jobs` skeletons, `bootstrap_company`, pinned lock files, ruff/pytest config.
- **Done when:** migrations apply on a disposable PostgreSQL with all constraints; two-company scope tests prove a
  missing tenant context raises; health returns only `{"status":"ok"}`; a job enqueued in a rolled-back transaction
  never runs; no secrets or default admin; ruff and pytest pass.

### B2 - Auth

- **Apps:** `accounts`.
- **Tables (8):** sessions, auth_challenges, totp_credentials, backup_code_generations, backup_codes, login_attempts,
  auth_lockouts, password_reset_requests.
- **Endpoints:** `GET /auth/csrf`; `GET /auth/me`; `POST /auth/login`, `/auth/logout`, `/auth/password`;
  `GET /auth/two-factor/setup`, `/auth/two-factor/qr`; `POST /auth/two-factor/confirm`; `GET /auth/backup-codes`;
  `POST /auth/backup-codes/reissue`, `/auth/onboarding/finish`, `/auth/verify`, `/auth/password-reset-requests`,
  `/auth/reauthenticate`; `POST /me/password`, `/me/security/authenticator/move`, `/me/security/backup-codes/regenerate`.
- **Done when:** full first login (new password -> TOTP -> eight codes -> done) and later login (TOTP or backup code)
  work; partial sessions get 401 on business routes; wrong/unknown credentials are indistinguishable; fifth failure
  locks 15 minutes across processes; real pyotp vectors, replay and concurrent backup-code replacement tests pass; codes
  are shown once; CSRF failures return 419; no fixed demo accounts.

### B3 - People

- **Apps:** `people`.
- **Tables (5):** departments, job_roles, employees, employee_schedule_versions, two_factor_resets.
- **Endpoints:** `GET/POST /admin/departments`, `PATCH /admin/departments/{id}`; `GET/POST /admin/roles`,
  `PATCH /admin/roles/{id}`; `GET/POST /admin/employees`, `GET/PATCH /admin/employees/{id}`,
  `GET /admin/employees/username-available`; `POST /admin/employees/{id}/temporary-password`,
  `POST /admin/employees/{employeeId}/two-factor/reset`.
- **Done when:** exact Employee/Department/JobRole DTOs; case-insensitive uniqueness including races; cross-company
  references rejected with 422 without disclosure; credential-pending atomic creation; schedule history versioned;
  2FA reset clears credentials, revokes sessions and audits.

### B4 - Attendance

- **Apps:** `attendance`.
- **Tables (13):** attendance_integrations, attendance_devices, fingerprint_mappings, attendance_sync_runs,
  attendance_punches, attendance_records, attendance_record_versions, source_correction_flags (report/payroll FKs
  added in B7/B8), leave_requests, leave_decisions, meetings, break_entries, break_events.
- **Endpoints:** `GET /employees/{employeeId}/attendance`, `GET /me/attendance`, `GET /admin/attendance`;
  `POST /admin/attendance/sync`, `GET /admin/attendance/sync-status`, `PUT /admin/integrations/stellar`;
  `GET/POST /me/leave`, `GET /admin/leave`, `POST /admin/leave/{id}/decision`; `GET/POST /me/meetings`,
  `PATCH /me/meetings/{id}`, `GET /admin/meetings`; `GET /me/breaks`, `GET /me/breaks/active`,
  `POST /me/breaks/start`, `POST /me/breaks/{id}/stop`, `GET /admin/breaks/active`, `GET /admin/breaks`,
  `POST /admin/breaks/{id}/end`.
- **Done when:** fixture provider drives sync through `jobs` with cursor/crash/duplicate-page/429 tests; unmapped punches
  retained; no invented past checkout; duplicate/late/Off/pre-joining/UTC tests; leave overlap and approval races; one
  active break enforced under two connections; reminder sent once; disabled integration is honest. Real Stellar calls
  only after separate authorization and vendor answers.

### B5 - Tasks

- **Apps:** `tasks`.
- **Tables (2):** tasks, task_events.
- **Endpoints:** `GET/POST /me/tasks`, `PATCH /me/tasks/{id}/date`, `PATCH /me/tasks/{id}/status`
  (also used by `me.execute:taskStatus`).
- **Done when:** employee owns create/date/status; original due immutable; reopen toggles give one first-completion
  event; no admin write path; foreign task IDs 404.

### B6 - KPI & Points

- **Apps:** `kpi`.
- **Tables (8):** kpi_rules, kpi_rule_versions, kpi_rule_departments, automatic_events, kpi_candidates, kpi_decisions,
  point_entries, overtime_entries.
- **Endpoints:** `POST /admin/kpi/rules`, `PUT/DELETE /admin/kpi/rules/{id}`; `GET /admin/kpi/candidates`,
  `GET /me/kpi/candidates`, `POST /admin/kpi/candidates/{id}/decision`; `POST /admin/points/manual`;
  `POST /admin/overtime/decision`; `GET /employees/{employeeId}/points`.
- **Done when:** matching/cap/unmatched-event golden tests; evaluator applies no points; rule edits never replay
  history; concurrent approvals produce exactly one ledger entry; manual entries idempotent with bounded corrections;
  two-stage overtime; pending/rejected excluded from totals and ranks; audit/outbox written.

### B7 - Salary

- **Apps:** `payroll`.
- **Tables (3):** salary_increments, payroll_months, payroll_employee_snapshots.
- **Endpoints:** `POST /admin/employees/{employeeId}/increments`, `POST /admin/payroll/{month}/finalize`,
  `GET /employees/{employeeId}/salary`.
- **Done when:** formula fixture 32233 and rounding/reset/history tests pass with `Decimal`; finalization freezes rows,
  policy, points and attendance atomically; finalize-vs-writer race tests pass; locked-month corrections are flagged,
  never rewritten.

### B8 - Reports

- **Apps:** `reports`.
- **Tables (6):** daily_reports, report_items, report_time_snapshots, period_reports, period_report_sources,
  productivity_snapshots.
- **Endpoints:** `GET /me/reports/daily/{date}/draft`, `PUT /me/reports/daily`, `POST /me/reports/daily/{id}/submit`,
  `POST /me/reports/periods/generate`, `PUT /me/reports/periods/{id}`, `POST /me/reports/periods/{id}/submit`,
  `GET /me/reports`, `GET /admin/reports`, `GET /reports/{id}`; `GET /me/productivity`,
  `GET /admin/employees/{employeeId}/productivity`, `GET /leaderboards/productivity`.
- **Done when:** report/meeting edit races and active-break gate; on-time KPI candidate created once; immutable
  snapshots; stale/review/incomplete period tests; no duplicate daily credit; productivity example 87, zero evidence,
  null, ties and all-time parity; private inputs hidden from colleagues; DTO renders the current browser PDF.

### B9 - Complaints & Notifications

- **Apps:** `complaints`, `notifications`.
- **Tables (7):** complaints, complaint_messages, complaint_mentions, complaint_status_events, complaint_drafts,
  notifications, notification_receipts.
- **Endpoints:** `GET /complaints`, `GET /complaints/{id}`, `GET /accounts/mentions`, `PUT /me/complaint-draft`,
  `POST /me/complaints`, `POST /admin/complaints/{id}/messages`, `PATCH /admin/complaints/{id}/status`;
  `GET /notifications`, `POST /notifications/read-all`.
- **Done when:** all nine status combinations; hidden author and internal-note recursive leak tests (including counts
  and search); mention dedupe; drafts never notify; outbox delivers once with per-user receipts.

### B10 - AI

- **Apps:** `analysis`.
- **Tables (1):** analysis_runs.
- **Endpoints:** none new; `POST /me/reports/periods/generate` calls the `PeriodSummaryProvider`.
- **Done when:** deterministic provider matches `summarySections`; an external provider stays disabled by default;
  timeout/failure falls back to deterministic output; redaction tests prove no names, payroll, complaint or auth
  data leave the server; productivity never uses an LLM.

### B11 - Dashboards & Settings

- **Apps:** `dashboards` (read models), `core` (settings writes).
- **Tables:** none new (writes company_settings and company_policy_versions).
- **Endpoints:** `GET /admin/settings/company`, `PUT /admin/settings`, `GET /admin/shell/status`,
  `GET /admin/dashboard`, `GET /admin`, `GET /admin/work`, `GET /me`.
- **Done when:** every AdminData/WorkData/MyData/DashboardData field comes from real sources (no fixture totals);
  settings changes create policy versions and only affect open previews; secrets are never serialized; full contract
  coverage of all 71 frontend methods.

### B12 - Connect frontend

- **Apps:** none new; changes `frontend/src/lib/api/` (live adapter) in this phase only.
- **Tables / endpoints:** none new.
- **Done when:** typed live adapter for all 71 methods with build-time mode selection; cookies/CSRF/419 retry, error
  conversion, sync polling and identity-aware cache clearing; mock graph and demo credentials absent from the
  production build; existing frontend tests plus transport contract tests pass; three-user, two-tenant browser pass at
  four widths against a local Django server.

### B13 - Security + QA

- **Apps:** all.
- **Tables (1):** backup_runs (manifest only; backup scheduling is planned with deployment).
- **Endpoints:** none new.
- **Done when:** full pytest suite (unit, API, concurrency, contract) and ruff pass on PostgreSQL (and MySQL if
  approved); OWASP review of access control, CSRF, injection, XSS, secrets and logs; dependency audit; security
  headers/throttles verified; recursive leak tests across every DTO; Sadia/Rahim/Ayesha end-to-end workflows pass on
  synthetic accounts. Release readiness and deployment remain a separate, later plan.

Table total: 13 + 8 + 5 + 13 + 2 + 8 + 3 + 6 + 7 + 1 + 1 = **67**.

## Frontend/spec reconciliation register

This records code reality at the baseline, including mock limitations, not an assertion that every spec proposal was built.

| Spec/older claim | Finished code / v1 decision |
| --- | --- |
| C-9 setTemporaryPassword and security.regenerateBackupCodes methods | Absent from ApiClient. employees.save strips credentials; current demo-only auth cannot authenticate new roster entries. Add coordinated secure creation/issuance/reauth during live integration. |
| C-9 completed onboarding persists for new credentials | Fixed demo account firstLogin flag restarts Ayesha flow; changePassword only advances state. Real hashes/flags/challenges must persist server-side. Some living-doc prose overstates the mock; QA checklist and code win. |
| C-9 backup codes shown once, reauth regeneration | Setup GET returns fixed demo codes repeatedly; bare me.execute regeneration needs no password/OTP; moveAuthenticator is a no-op. Live uses one-time display/explicit replacement, step-up and confirmed new TOTP. |
| Original 10-code/security-question/password-email flows | Finished frontend is username login, eight one-use codes, 8-character uppercase/digit/symbol password policy and TOTP steps; no security-question endpoints. |
| C-12 forbids meeting/meeting or meeting/break overlap | Save validates attendance/date/lock but permits overlap; UI warns. Preserve overlap warnings and interval union/subtraction. Break start still cannot occur during a meeting. |
| C-1 active-break/finalization checks at every leave decision | Apply checks range/overlap/punch/finalization; decide only checks pending/retry and does not revalidate. Live adds transaction-time race checks, preserving intended PL rules, not blindly copying a vulnerability. |
| C-2 PublicEmployee calendar roster | Actual CalendarEmployee also includes weeklyOff/joiningDate/officeStart needed for Off/pre-joining calendar; Page has one month item and roster total. |
| C-3 raster-only dependency-free PDF / downloadPdf / server binary | Owner authorized jsPDF 4.2.1 and username filename. No ReportsApi.downloadPdf exists. Browser renders authorized snapshot; no binary archive initially. |
| C-3 PDF failure leaves draft | Actual owner-approved sequence submits/locks first, then downloads; failed download is retried from frozen snapshot without a new KPI candidate. |
| C-3 DailyReport alias replaces all legacy records | AdminData.reports still legacy DailyReport pages/sizeMb; canonical report API uses DailyReportV2 with kind, usernameSnapshot and productivitySnapshot. Keep compatibility projection, never a competing source. |
| C-4 stale draft may acknowledge instead of regenerate | Actual submit requires sourceVersion match; regeneration required. Incomplete coverage acknowledgement does not override stale sources. |
| C-6 taggedAccountIds | Actual input is taggedIds; employee aliases are employee IDs and admins are usernames. Public sanitization is shared and all employees can read. |
| C-6 inactive directory entries | Mock marks every directory record active. Live uses real account is_active; employee on_leave is not deactivation. |
| C-7 five statuses as one enum | Actual two axes: three resolutions plus unassessed/valid/invalid; all nine combinations valid, unresolved=review+unsolved. |
| C-14 today provisional / complete calendar period | Actual current period stops yesterday and provisional=false. Previous ranks compare entire previous matching period. Missing evidence gives zero; today is excluded. |
| C-14 source snapshots always exist | New reports freeze schedule/counts; old seed reports fall back to current tasks/schedule. Live records explicit snapshot provenance, never fabricates historical evidence. |
| Reports employeeId filter forbidden | Current mine ignores supplied employeeId and derives owner. Preserve safe owner-only output; direct foreign report IDs still 404. |
| New conflict code always conflict | Period locked/stale 409 uses code validation. Keep exact lowercase codes, including this exception; normalize raw Zod exceptions. |
| Scheduler/clock/fixed scanner and seed ranks | Mock writes reminders/evaluates events on reads/sync, uses a frozen date and fake status/device values. Live performs scheduled jobs with server clock and actual success/device evidence; GETs don't drive new business mutations. |
| Schedule/settings immutability and fixed monetary policy | Current settings allow grace/late threshold/point value changes for open previews; divisor stays30, defaults3/100. Record policy versions; finalized snapshots win. |
| All expected-report denominators identical | Daily history requires attendance evidence for missing dates; period coverage expects scheduled dates; productivity expects all eligible completed dates from available-history start. Preserve each defined denominator. |
| Old backend has CRUD/deletion, office-PC integration, Spatie, WhatsApp/desktop agent | Not in current ApiClient/owner backend scope. Do not implement those old roadmap endpoints or packages now; RAMS cloud adapter replaces office-PC default. |
| Dashboard fields are typed as MessageKey | Baseline titles/when/reasons include translation keys for fixtures. Live business task/reason text cannot be an arbitrary MessageKey union. B12 widens those content fields to strings and uses text-aware rendering; wire JSON remains strings. Do not cast real names/titles into invented translation keys. |
| Every named KPI condition has a real event source | on_time_days and first_review currently receive synthetic fixture events; operationalEvents does not produce them. Keep evaluator/schema support, configure those production rules disabled until verified source definitions exist, and do not fabricate review/streak evidence. |
| Report item references are validated against owned tasks | The mock schema accepts taskId strings without loading the task. Live must validate owned task references/tenant scope before saving; no private expansion from an untrusted reference. |

Additional live differences: cookies/CSRF/server authorization replace sessionStorage guards; credentials/OTP/backup hashes
use production cryptography; no browser seed migrations or fabricated legacy approved audits on reads; real DB transactions
replace rollback of sessionStorage writes; UTC timestamps replace local/no-zone mixed display strings; nullable/secret DTO
projections and real notification delivery replace static snippets. These are documented integration changes, not app edits here.

## Open questions and external confirmations

Only decisions/capabilities that cannot be inferred from the finished frontend remain:

1. Database availability on the future host: PostgreSQL 16+ (preferred) or the MySQL 8.4 fallback, plus Python 3.12+
   and cron access. Answered with the later deployment plan; a host without these blocks deployment.
2. Stellar documentation/sandbox/credentials and the sync questions above, especially timestamp/person-ID semantics,
   stable event IDs and polling/rate limits. No invented five-minute vendor rule is approved by this plan.
3. Keep the inherited 120-minute inactivity timeout? Should remember affect session persistence while still requiring
   TOTP on every new login? Trust-device must never bypass the owner's every-login factor rule.
4. Confirm the in-person identity check/temporary-password handoff and recovery process, including how a sole admin
   recovers after losing both authenticator and backup codes. No insecure public recovery bypass is proposed.
5. Business/auth/audit retention and privacy deletion policy. Preserve records until decided; do not automatically
   purge payroll/history.
6. External AI provider/model/region/budget and data-processing/retention/training terms, with permitted de-identified
   text fields. Deterministic fallback allows all other phases without this answer.
7. Define verifiable source evidence for the existing on_time_days/perfect-week and first_review conditions. The mock
   only supplies fictional aggregate events; there is no first-review task workflow. These rules can remain disabled
   while the other automatic rules ship; adding a new review workflow would need explicit scope.

The no-binary-PDF-storage policy, Django architecture, schema, formula and phase boundaries are concrete plan
decisions, not questions handed back to the owner. Future legal signed-PDF archival or extra modules require new scope.
