> Superseded — see [backend-plan.md](../../backend/backend-plan.md). Laravel content below is historical.

# Database design and data lifecycle

This document specifies the planned PostgreSQL schema, company isolation constraints, relationships, migration rules, and backup expectations. Phase 1 tables are specified in full; Phases 2–5 have outline tables that are finalized when each phase is authorized. It is a design contract for later Laravel migrations; no database or migrations exist yet.

Last updated: 2026-10-17

## Table of contents

- [Conventions](#conventions)
- [Tenant integrity](#tenant-integrity)
- [Phase 1 schema](#phase-1-schema)
- [Relationships](#relationships)
- [ER diagram](#er-diagram)
- [Later phase tables](#later-phase-tables)
- [Migrations and seed data](#migrations-and-seed-data)
- [Backups and retention](#backups-and-retention)

## Conventions

Use PostgreSQL 16+ with plural snake_case tables and snake_case columns. Choose **bigint identity primary keys**, implemented through Laravel-compatible bigint keys, for compact indexes, efficient joins, and straightforward compatibility with Spatie pivots. UUIDs add storage and integration complexity without a Phase 1 need for distributed ID generation. IDs are not secrets: tenant scopes and policies enforce access. Serialize bigint IDs as decimal strings in JSON to avoid JavaScript precision loss.

Unless noted otherwise, every entity table has `id bigint PK`, `created_at timestamptz`, and `updated_at timestamptz`, all non-null. Use UTC timestamps, SQL `date` for calendar dates, `time` for local office times, `boolean` for flags, and `numeric(12,2)` for money amounts. Nullable fields are explicitly marked `?`; other fields are required. Use bounded strings for identifiers and text for descriptions/comments. Use check constraints for time ordering, value ranges, and known states, mirrored by API validation.

Index every foreign key and common company-scoped filter. PostgreSQL does not automatically index the referencing side of a foreign key. Name composite indexes explicitly and keep names within identifier limits. Add `deleted_at timestamptz?` only where soft deletion is documented. Avoid cascade deletion of employee, attendance, or point history. Query plans and index usefulness should be measured before adding speculative indexes.

## Tenant integrity

Every tenant-owned table has non-null `company_id → companies.id`. Phase 1 users have exactly one company and cannot switch company through an API request. Company-agnostic `companies` and the shared `permissions` and `security_questions` catalogs are not tenant-owned tables. Spatie `role_has_permissions` derives ownership from its role; this design deliberately adds `company_id` to it as defense in depth. Framework sessions/cache/queue/token tables are infrastructure exceptions and must not expose business queries without authenticated owner checks.

Enforce a fail-closed Eloquent global scope for application-owned tenant models. Package tables use verified team-aware access and explicit tenant-constrained wrappers; do not assume an app model trait changes vendor package behavior. See [backend](backend.md#tenant-isolation).

Tenant references require both a normal foreign key and a same-company constraint. Add `UNIQUE(company_id, id)` on referenced tenant entities and composite foreign keys such as `(company_id, employee_id) → employees(company_id, id)`. Apply this to employee/user/department/designation links, security answers and recovery tokens, audit actors, role assignments, and later attendance, point, message, and agent rows. Nullable department/designation/actor fields allow a null reference while `company_id` remains required. Use `RESTRICT` for retained relationships; deactivate/archive instead of deleting referenced records.

The referenced `users`/`employees` uniqueness also enforces one-to-one identity links. Cross-company assignments must fail even if an application scope is bypassed. Use transactions for user/profile/role creation, security-answer replacement, and password recovery. Spatie extensions must preserve its expected pivot keys and relationships while adding tenant columns and constraints; publish and inspect the installed version's migrations before implementation.

## Phase 1 schema

### companies

| Column | Type / rule |
| --- | --- |
| `id` | bigint PK |
| `name` | varchar(160) |
| `slug` | varchar(100), globally unique |
| `timezone` | varchar(64), default `Asia/Dhaka`, valid IANA identifier |
| `currency` | char(3), default `BDT`, ISO currency code |
| `locale` | varchar(16), default `en` |
| `is_active` | boolean, default true |
| `created_at`, `updated_at` | timestamptz |

No parent `company_id`. Deletion is restricted while dependent data exists. SaaS billing fields are future work.

### users

| Column | Type / rule |
| --- | --- |
| `id`, `company_id` | bigint PK; company FK |
| `name` | varchar(160), full name; authoritative name shared with employee profile |
| `username` | varchar(80), normalized lowercase, globally unique for the current username-only login |
| `email_verified_at` | timestamptz?, reserved for a later verification flow |
| `password` | varchar(255), framework hash only |
| `remember_token` | varchar(100)?, framework-managed, never serialized |
| `is_active` | boolean, default true; sole account/employee active-status authority |
| `must_change_password` | boolean, default true; set when an admin issues a temporary password, cleared by a successful password change |
| `password_changed_at` | timestamptz? |
| `two_factor_confirmed_at` | timestamptz?; null until TOTP setup is confirmed; eight backup-code hashes are stored separately in the new schema |
| `first_login_at` | timestamptz?; supports the Phase 4 first-login welcome message |
| `last_login_at` | timestamptz? |
| `created_at`, `updated_at` | timestamptz |

> Decision pending — default assumed: Login usernames are globally unique and each login belongs to one company in Phase 1. A person needing accounts at multiple companies uses distinct usernames. Shared identities, memberships, tenant discovery, and company switching require a later approved authentication redesign.

Index `(company_id, is_active)` and add `UNIQUE(company_id, id)`. Phase 1 does not hard-delete users. Employee deactivation updates this flag, avoiding two conflicting active-status sources. A user is onboarded when `must_change_password` is false and TOTP is confirmed and eight-code onboarding is acknowledged; until then the API allows only onboarding endpoints. Future Super Admin identities may need a separately reviewed model; nullable company membership is not enabled now.

### Roles and permissions (Spatie teams mode)

Enable teams before generating/running permission migrations, set team foreign key to `company_id`, and use `guard_name = web` consistently. Permission names and grants are defined in [backend](backend.md#authentication-and-permissions).

| Table | Columns and constraints |
| --- | --- |
| `roles` | `id bigint PK`, `company_id bigint FK NOT NULL`, `name varchar(125)`, `guard_name varchar(125)`, standard timestamps; unique `(company_id, name, guard_name)` and `(company_id, id)` |
| `permissions` | `id bigint PK`, `name varchar(125)`, `guard_name varchar(125)`, standard timestamps; unique `(name, guard_name)`; shared global action catalog |
| `model_has_roles` | `company_id`, `role_id`, `model_type varchar(125)`, `model_id bigint`; composite PK `(company_id, role_id, model_id, model_type)`; index `(model_id, model_type)`; same-company role FK |
| `model_has_permissions` | `company_id`, `permission_id`, `model_type varchar(125)`, `model_id bigint`; composite PK `(company_id, permission_id, model_id, model_type)`; permission FK and model index |
| `role_has_permissions` | `company_id`, `role_id`, `permission_id`; package-compatible PK `(permission_id, role_id)`, company and permission FKs; composite `(company_id, role_id)` FK |

Pivots do not require surrogate IDs or timestamps. Phase 1 assignments target `User` only; enforce a stable morph-map alias such as `user`, and add a database check limiting `model_type` to that alias plus a composite `(company_id, model_id) → users(company_id, id)` FK. Supporting another assignable model later requires a migration and authorization review.

Spatie teams commonly permits global roles; this project uses only company-owned roles in Phase 1. Customize the published migration and role-permission attach/sync path so the additional `role_has_permissions.company_id` is always populated and matches the role. Standard package methods must not be assumed to populate this extra column automatically. Test role creation, permission sync, cache invalidation, and cross-company denial using the installed package version. Do not add direct user permissions to normal workflows; retain the package table for compatibility.

### departments

| Column | Type / rule |
| --- | --- |
| `id`, `company_id` | bigint PK; company FK |
| `name` | varchar(120), unique normalized name within company |
| `description` | text? |
| `is_active` | boolean, default true |
| `created_at`, `updated_at`, `deleted_at` | standard timestamps, soft-delete timestamp nullable |

Use a company-scoped unique index on a normalized name (for example `lower(name)`). Keep names reserved after soft deletion in Phase 1 to avoid ambiguous history. Deletion is allowed only if no retained employee references the record; archival through `is_active=false` is available instead.

### designations

| Column | Type / rule |
| --- | --- |
| `id`, `company_id` | bigint PK; company FK |
| `name` | varchar(120), company-unique normalized name |
| `description` | text? |
| `is_active` | boolean, default true |
| `created_at`, `updated_at`, `deleted_at` | standard timestamps, nullable soft-delete timestamp |

Designations are independent of departments in Phase 1, allowing the same job title in several departments. Use the same uniqueness, reference restrictions, and archival rules as departments.

### employees

| Column | Type / rule |
| --- | --- |
| `id`, `company_id` | bigint PK; company FK |
| `user_id` | bigint, unique globally, same-company user FK |
| `employee_code` | varchar(50), unique `(company_id, employee_code)` |
| `phone` | varchar(32)?; normalize without assuming every future company uses Bangladesh numbers; required for Phase 4 WhatsApp delivery |
| `department_id` | bigint?, same-company department FK |
| `designation_id` | bigint?, same-company designation FK |
| `joining_date` | date |
| `office_start_time` | time without time zone, interpreted in the company timezone |
| `office_end_time` | time without time zone; check `office_end_time > office_start_time` (no overnight shifts) |
| `working_hours` | numeric(4,2); check `> 0 AND <= 24`; total daily working hours set by admin, stored independently of start/end |
| `created_at`, `updated_at` | timestamptz |

Name, login username, and active status come from the linked user; do not duplicate them here. Index `(company_id, department_id)` and `(company_id, designation_id)`. Keep profile history after deactivation; no hard deletion or soft-delete workflow for employees. Schedule changes are audited and apply to future attendance evaluation only.

### security_questions (retired proposal; do not build)

| Column | Type / rule |
| --- | --- |
| `id` | bigint PK |
| `question` | varchar(200), globally unique |
| `is_active` | boolean, default true |
| `display_order` | integer, default 0 |
| `created_at`, `updated_at` | timestamptz |

Retired historical table definition. No question catalog is part of the final owner decisions; use totp_credentials, backup_code_generations and backup_codes in backend-plan.md.

### user_security_answers (retired proposal; do not build)

| Column | Type / rule |
| --- | --- |
| `id`, `company_id` | bigint PK; company FK |
| `user_id` | bigint, same-company user FK |
| `security_question_id` | bigint, FK to `security_questions` |
| `answer_hash` | varchar(255), framework password hash of the normalized answer; never plaintext |
| `created_at`, `updated_at` | timestamptz |

Retired historical definition; do not create or collect security answers. Confirmed TOTP and eight hashed one-use backup codes replace this onboarding step.

### password_recovery_tokens (retired security-answer recovery proposal)

| Column | Type / rule |
| --- | --- |
| `id`, `company_id` | bigint PK; company FK |
| `user_id` | bigint, same-company user FK |
| `token_hash` | char(64), SHA-256 of a random token; the raw token is returned once and never stored |
| `expires_at` | timestamptz, 15 minutes after issue |
| `used_at` | timestamptz?, set on successful reset; single use |
| `created_at` | timestamptz |

Retired historical recovery design. Generic username reset requests go to the admin; temporary-password issuance and reasoned 2FA resets revoke sessions, with five wrong attempts producing a 15-minute lock.

### activity_logs

| Column | Type / rule |
| --- | --- |
| `id`, `company_id` | bigint PK; company FK |
| `actor_user_id` | bigint?, same-company user FK; null only for controlled system activity |
| `action` | varchar(100), e.g. `employee.deactivated` |
| `subject_type` | varchar(100)?, allowlisted domain type |
| `subject_id` | bigint?, referenced subject identifier |
| `request_id` | varchar(64)?, correlates API logs |
| `metadata` | jsonb, default `{}`, allowlisted non-secret fields |
| `created_at` | timestamptz; append-only, no `updated_at` |

Typical actions include `employee.created`, `employee.temporary_password_issued`, `user.password_changed`, `user.password_recovered`, `user.security_questions_set`, `employee.schedule_updated`, and later `points.given`. Index `(company_id, created_at)`, `(company_id, subject_type, subject_id)`, and `(company_id, actor_user_id)`. Polymorphic subject references cannot have a generic relational FK: validate type and same-company subject in the logging Action and preserve IDs after archival. Logs have no public browsing endpoint and are not editable by Company Admin. This is an application-owned table; spatie/laravel-activitylog is not selected.

### Framework infrastructure

Laravel also needs its migration ledger, database-backed `sessions` for revocation, `cache` and `cache_locks` (cache and rate limiter), `jobs`, `job_batches`, and `failed_jobs` (database queue), and Sanctum's `personal_access_tokens` table. There is no Redis. Browser login does not issue personal access tokens; Phase 2 and Phase 5 device credentials are the only planned token use. No public management APIs are exposed for these tables; session/token operations are tied to an authenticated user and protected by ownership. Failed job payloads and serialized jobs must not contain credentials or unnecessary employee content.

## Relationships

- Company owns users/employees and their TOTP/backup-code records, reset audit, attendance, applied points and other domain records; see backend-plan.md for the current inventory.
- User has zero or one employee profile; each employee must have one user. Initial Company Admin need not have an employee profile.
- User has confirmed TOTP and a generation of exactly eight hashed one-use backup codes; the historical security-answer diagram below is superseded.
- Password reset requests and reasoned 2FA reset audit replace the historical public security-answer recovery flow.
- Department/designation each has many employees; employee belongs to zero or one of each.
- Company roles attach to company users through Spatie pivots; global permissions attach to roles. Direct permission assignments remain exceptional and are not exposed.

## ER diagram

This historical diagram includes retired security-answer/recovery tables; do not build it. The current tenant schema and relationships are specified in backend-plan.md.

```mermaid
erDiagram
    companies ||--o{ users : owns
    companies ||--o{ employees : owns
    companies ||--o{ departments : owns
    companies ||--o{ designations : owns
    companies ||--o{ roles : owns
    companies ||--o{ user_security_answers : owns
    companies ||--o{ password_recovery_tokens : owns
    companies ||--o{ activity_logs : owns
    companies ||--o{ model_has_roles : scopes
    companies ||--o{ model_has_permissions : scopes
    companies ||--o{ role_has_permissions : scopes
    users ||--o| employees : has_profile
    users ||--o{ user_security_answers : answers
    security_questions ||--o{ user_security_answers : asked_in
    users ||--o{ password_recovery_tokens : recovers_with
    departments o|--o{ employees : groups
    designations o|--o{ employees : titles
    users o|--o{ activity_logs : acts
    users ||--o{ model_has_roles : assigned
    roles ||--o{ model_has_roles : grants
    users ||--o{ model_has_permissions : assigned
    permissions ||--o{ model_has_permissions : grants
    roles ||--o{ role_has_permissions : includes
    permissions ||--o{ role_has_permissions : allows
```

## Later phase tables

Outlines only; columns, indexes, and constraints are finalized and reviewed in the task that authorizes each phase. All are tenant-owned with `company_id` and same-company composite foreign keys.

| Phase | Table | Outline |
| --- | --- | --- |
| 2 | `attendance_devices` | Device name, serial/identifier, location, `last_synced_at`, active flag; is discovered from the Stellar RAMS cloud account; adapter details await vendor confirmation |
| 2 | `employee_device_ids` | `employee_id`, `attendance_device_id?`, `device_user_id varchar(32)`; unique `(company_id, attendance_device_id, device_user_id)` so one device user ID maps to one employee |
| 2 | `attendance_punches` | RAMS-cloud raw events: `device_user_id`, `employee_id?` (null while unmapped), `punched_at timestamptz`, `source` (`device` or `import`), `attendance_import_id?`; unique `(company_id, device_user_id, punched_at)` for idempotent re-sync. Append-only |
| 2 | `attendance_imports` | Excel/CSV fallback: uploaded file reference (private storage), uploader, row counts, status, error summary |
| 2 | `attendance_records` | Derived per employee per `work_date date`: `check_in_at?`, `check_out_at?`, `status` (`present`, `late`, `absent`, `incomplete`), worked minutes, schedule snapshot (`office_start_time`, `office_end_time`, `working_hours`); unique `(company_id, employee_id, work_date)`. Recomputed from punches |
| 3 | `point_entries` | `employee_id`, `points integer` (non-zero, positive or negative), `point_value_bdt numeric(12,2)` snapshot (100.00), `amount_bdt numeric(12,2)` = points × value, `reason text` (required), `given_by` user, `reverses_point_entry_id?`, `created_at`; append-only, no `updated_at`, corrections are reversing entries. Each insert also writes `activity_logs` |
| 4 | `whatsapp_settings` | Sender configuration reference (secrets stay in environment), welcome and daily template names, editable daily text, send time (default 12:00) |
| 4 | `whatsapp_messages` | `employee_id`, `type` (`welcome`, `daily`), rendered text snapshot, provider message ID, `status`, timestamps, error code; at most one welcome per employee |
| 5 | `agent_devices` | Employee's installed agent, OS, version, revocable token, `consented_at`, `last_seen_at` |
| 5 | `activity_samples` | Per employee and time bucket (for example 5 minutes): active seconds only; **no keystroke content** |
| 5 | `screenshots` | Private storage path, `taken_at`, size; deleted by the scheduled retention job |
| 5 | `agent_settings` | Company/employee daily screenshot count and idle threshold |

Leaderboards and reports are computed from `point_entries`, `attendance_records`, and `activity_samples` by queries or cached summaries; no ranking table is assumed. The dropped KPI performance review tables (`kpi_criteria`, `performance_reviews`, `performance_review_scores`) are not part of any approved phase.


## Migrations and seed data

Create Phase 1 tables in dependency order: companies → users → TOTP/backup-code and auth audit tables → departments/job roles/employees → domain tables; follow the new plan for exact dependencies rather than the retired question tables; include framework session/cache/queue infrastructure. Run PostgreSQL-backed tests for constraints and team context. Inspect vendor migrations before publication; adapt them before first application to meet the documented team schema.

Never edit, reorder, delete, or squash a migration already applied in production. Create new forward migrations. Prefer expand/contract changes that remain compatible with the previous application release; separate backfills and removal steps. Document locks, duration, data impact, and reversibility. `migrate:fresh`, reset, and destructive seeders are restricted to disposable local/test databases.

Production seed/setup operations are explicit and idempotent: create Istiak Ads with defaults, configure admin/employee roles and second-factor onboarding, and establish the first Company Admin using securely supplied credentials. Never ship a default password. Do not overwrite existing credentials on rerun. Development factories create synthetic companies, employees, and later attendance and points only; no real employee data becomes a fixture.

## Backups and retention

> Decision pending — default assumed: Take encrypted daily PostgreSQL backups (`pg_dump` by cron) and copy them off the hosting account, retain 7 daily, 4 weekly, and 6 monthly copies, and test a restore at least monthly. Initial recovery targets are RPO 24 hours and RTO 4 hours, subject to owner approval of storage, cost, and operational capability.

> Decision pending — default assumed: Retain employee profiles, attendance, and point entries after deactivation; retain activity logs for 12 months. Phase 5 screenshot retention is covered in [Project](../../product/Project.md#phase-5--desktop-activity-agent). Legal retention, employee privacy requests, backup expiry, and eventual purge/anonymization require owner-approved policy before production; do not implement automatic business-record deletion now.

Take an additional verified backup before risky migrations or releases. Back up private files (attendance imports, screenshots) separately from code. Restrict backup credentials and access, record backup success/failure, and rehearse restoration in an isolated environment without sending real WhatsApp messages. Queue tables are not the authoritative business record. See [Server](Server.md#backups-monitoring-and-rollback) for the recovery runbook.
