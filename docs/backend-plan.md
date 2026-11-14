# Backend implementation plan

Planned on 14 Nov 2026 from frontend commit `0cf79dc`. This is a design and delivery plan, not an installed backend.
The [API contract](api-contract.md) is the live adapter's compatibility contract. Owner decisions in this task are final;
where the Phase 8 prose and finished frontend differ, use the reconciliation register below. No external Stellar API
was contacted and no account/API details are assumed verified.

## Contents

- [Architecture/auth](#architecture)
- [Schema: every table](#database-schema)
- [MySQL fallback](#migration-ordering-integrity-and-mysql-fallback)
- [Server-owned rules/formula](#server-owned-rules)
- [Stellar adapter/sync](#stellar-rams-integration)
- [cPanel jobs/storage/operations](#jobs-storage-and-operations-on-cpanel)
- [AI/privacy](#ai-analysis-and-privacy)
- [Tests](#testing-and-contract-gates)
- [Deployment runbook](#gotmyhost-cpanel-deployment-runbook)
- [Live adapter](#switching-the-frontend-to-live)
- [B1-B19](#build-phases)
- [Code/spec differences](#frontendspec-reconciliation-register)
- [Open questions](#open-questions-and-external-confirmations)

## Architecture

Use **Laravel 13.x**, Sanctum first-party cookie sessions and PostgreSQL 16+ on GotMyHost cPanel shared hosting.
Target PHP 8.4 where the plan provides it; Laravel 13's minimum is PHP 8.3. Resolve supported patches and commit
`composer.lock` in B1; do not pin a guessed patch in this planning task. Laravel 12 in the old docs is superseded.
The release line and PHP floor were checked in the [official release notes](https://laravel.com/docs/13.x/releases).

One PHP application, one PostgreSQL database, database-backed sessions/cache/queue, private storage and one minute
cron. No production Node server, Docker, Redis, WebSockets, Octane, Horizon, Python service or persistent worker.
Do not add permission-package complexity for two roles: `users.role` is admin/employee; job titles are `job_roles`.
Policies combine role, authenticated company and ownership. Keep transactions/actions explicit rather than introducing
a generic repository layer. Auth resolves a username before tenant context exists; that narrow lookup must not become
a general unscoped business query. Every subsequent business query, job, lock, cache entry and audit carries company ID.

```text
backend/
  app/Actions/{Auth,People,Attendance,Tasks,Leave,Meetings,Breaks,Kpi,Payroll,Complaints,Reports}/
  app/Contracts/{AttendanceProvider,PeriodSummaryProvider,Clock}.php
  app/Http/Controllers/Api/V1/       thin controllers, no payroll/formula logic
  app/Http/Requests/                per-action validation + authorization
  app/Http/Resources/               explicit camelCase/private/public projections
  app/Http/Middleware/              tenant, auth-step, active account, recent reauth
  app/Models/Concerns/              fail-closed tenant scope
  app/Policies/                    role + tenant + ownership, before bindings
  app/Services/{Time,Payroll,Productivity,Reports,Attendance}/
  app/Integrations/Stellar/         provider adapter only, no UI coupling
  app/Jobs/                        small resumable tenant-aware jobs
  app/Console/Commands/             setup, diagnostics and scheduled orchestration
  bootstrap/app.php                middleware, JSON exception normalization
  routes/api.php                   /api/v1 resource/actions; no generic execute route
  routes/console.php               bounded schedule definitions
  config/{auth,sanctum,cors,session,queue,integrations,productivity}.php
  database/{migrations,factories,seeders}/
  tests/{Unit,Feature,Contract}/
  storage/app/private/             outside every web document root
```

### Static frontend and Sanctum

Preferred topology is one HTTPS origin, e.g. `https://ads.example.com`. Set its cPanel document root to a release's
Laravel `public/`; copy the static `frontend/out/` files there, **excluding its standalone .htaccess**. A reviewed combined
rewrite file reserves `/api/v1/*` and `/sanctum/*` for Laravel, serves existing exported files/directories directly,
and serves `404.html` with actual status 404 for unknown UI paths. API misses must be JSON 404, not Next's HTML 404.
Do not put the Laravel project, vendor, .env or storage beneath public/. No symlink access to private files is needed.
If the primary domain must use public_html, put only the equivalent public payload/front controller there and point
its bootstrap paths at the private release; prefer a configurable subdomain root to avoid that custom bootstrap.

Enable Sanctum's stateful API middleware in bootstrap/app.php, use `auth:sanctum` on business routes, and keep auth-step
middleware in addition to authentication. The browser first requests `/sanctum/csrf-cookie`, then sends decoded
XSRF-TOKEN as `X-XSRF-TOKEN` with cookie credentials. Regenerate session on password login and completed verification;
invalidate on logout/reset. Cookies are Secure, HttpOnly for the session, SameSite=Lax, limited path/domain.
CSRF protection applies to login and every mutation; credentials never enter localStorage.
See [Sanctum SPA documentation](https://laravel.com/docs/13.x/sanctum).

For sibling hosts, e.g. `app.example.com` and `api.example.com`, use the same registrable domain, list the exact frontend
host (and local port in development) in SANCTUM_STATEFUL_DOMAINS, set credentialed CORS to the exact HTTPS frontend
origin and appropriate API/CSRF paths, and use `.example.com` cookie domain only when shared subdomain cookies are
necessary. Host-only cookies are preferred for one origin. No wildcard CORS or unrelated-domain cookie auth.
Treat all cookie-sharing subdomains as trusted. Static frontend environment values are public and fixed at build time.

### Authentication state machine

Admin-created temporary credential -> password-verified restricted challenge -> new_password -> two_factor_setup ->
backup_codes -> done. Later password login -> verify -> done using TOTP or an unused backup code. Welcome is a
client page, not another authentication state. AuthStep and SessionUser stay exactly as typed. Partial sessions cannot
read business data, skip setup or call another step. Password login is never sufficient for full access.

Store Laravel password hashes, encrypted TOTP secrets, confirmed time step and hashed one-use backup codes; never
store plaintext passwords/codes or log QR URIs. Exactly eight cryptographically random codes, generation invalidation
and atomic consumption. TOTP setup must be confirmed using its new TOTP, never a backup code. A one-time display
payload is held only encrypted in the short-lived server-side session and removed by the first authorized GET; its
canonical code rows contain hashes only. Lost display/reload needs explicit TOTP-confirmed replacement, not replay.
No raw codes in the database session payload: encrypt that temporary payload separately with APP_KEY and a short TTL.

Every login requires a factor even if remember/trustDevice is true. Initially accept and ignore these flags with clear
live UI copy; do not create a trusted-device bypass. Retain 120-minute inactivity timeout unless owner changes it.
Use 10-minute auth challenges and purpose-bound 5-minute reauth grants for backup regeneration/authenticator move
and credential administration. Password/OTP failures increment durable counters; fifth failure locks for 15 minutes.
Unknown accounts receive indistinguishable errors/timing and a keyed identifier counter, with independent IP limits.
TOTP and backup failures share one verify counter per account; switching input mode or starting another challenge must
not reset or split that counter. Setup/reauth failures are throttled and locked too, rather than the mock's uncounted setup failures.
Admin 2FA reset requires a reason, clears credentials/codes/challenges and revokes sessions; record before/after audit.
Password-reset request is generic and privately notifies admins; credential handoff remains an in-person process.
No security questions, public registration, emailed default passwords or reusable plaintext recovery token archive.

## Database schema

All tables, including infrastructure, explicitly include **company_id**. The root `companies` table uses `company_id`
itself as its UUID primary key (configure that Eloquent primary key); it has no fictional parent tenant. Tenant-owned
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
implicit Spatie, security-question, desktop-agent, WhatsApp, PDF-file or Sanctum personal-access-token tables in this scope.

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
| Keys, indexes, constraints | UQ company_id/user_id. Confirmed secret replaced only after verifying pending secret. APP_KEY encryption, never serialized except restricted setupKey/otpauthUri. |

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
| Keys, indexes, constraints | UQ company_id/generation_id/position. CHECK position 1..8. Exactly eight per generation written transactionally. Lock user/generation for compare-and-consume. |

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
| Keys, indexes, constraints | UQ company_id/integration_id/provider_device_id. IX company_id/integration_id/enabled. Imported identities, not direct WiFi machine connections from cPanel. |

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
| Keys, indexes, constraints | IX company_id/integration_id/status/created_at. One active run per integration via row lock/queue lock. Cursor committed only after persisted page; counters >=0. |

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
| Keys, indexes, constraints | UQ company_id/event_key/type. IX published_at/available_at and company_id/created_at. Written in business transaction; jobs after commit, consumer idempotent. |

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
| Base | Framework, nullable company |
| Columns | id varchar(255) PK; company_id uuid? FK; user_id bigint?; ip_address varchar(45)?; user_agent text?; payload text (framework session, encrypted one-time secret subpayload only); last_activity integer |
| Keys, indexes, constraints | IX last_activity and company_id/user_id. Null company only before identity known; bind tenant when login challenge starts. Revoke by user/company/security event. |

### Table `cache`

| Part | Specification |
| --- | --- |
| Base | Framework, nullable company |
| Columns | key varchar(255) PK; company_id uuid? FK; value text; expiration integer |
| Keys, indexes, constraints | IX expiration. Tenant keys prefixed company UUID; custom database store fills company_id. Null only global auth/IP limiter/maintenance. Never cache unscoped employee DTOs. |

### Table `cache_locks`

| Part | Specification |
| --- | --- |
| Base | Framework, nullable company |
| Columns | key varchar(255) PK; company_id uuid? FK; owner varchar(255); expiration integer |
| Keys, indexes, constraints | IX expiration. Scoped locks for sync/outbox; global scheduler lock uses null. Database lock driver, no Redis dependency. |

### Table `jobs`

| Part | Specification |
| --- | --- |
| Base | Framework, nullable company |
| Columns | id bigint PK; company_id uuid? FK; queue varchar(255); payload text; attempts smallint; reserved_at integer?; available_at integer; created_at integer |
| Keys, indexes, constraints | IX queue/reserved_at/available_at. Custom database connector populates tenant column; tenant jobs also carry company ID in safe payload and must fail closed if absent. Null reserved for explicit global maintenance jobs. |

### Table `failed_jobs`

| Part | Specification |
| --- | --- |
| Base | Framework, nullable company |
| Columns | id bigint PK; company_id uuid? FK; uuid varchar(255); connection text; queue text; payload text; exception text; failed_at timestamptz |
| Keys, indexes, constraints | Global UQ uuid; IX company_id/failed_at. Redacted diagnostics; no credentials/code bodies serialized in any job. |

### Table `migrations`

| Part | Specification |
| --- | --- |
| Base | Framework global |
| Columns | id integer PK; company_id uuid? FK (always null for shared schema migrations); migration varchar(255); batch integer |
| Keys, indexes, constraints | IX batch. Add nullable company column after root table creation. All tenants use one schema version; do not run schema migrations independently per company. |

### Table `overtime_entries`

| Part | Specification |
| --- | --- |
| Base | T P |
| Columns | employee_id bigint FK employees; attendance_record_id bigint FK attendance_records; work_date date; office_end/check_out time; reason varchar(1000); status varchar(16) pending/approved/rejected; proposed_points integer?; awarded integer = 0; kpi_status varchar(16)?; decided_by bigint? FK users; decided_at timestamptz? |
| Keys, indexes, constraints | UQ company_id/attendance_record_id/office_end/check_out; IX company_id/status/work_date/employee_id. CHECK check_out > office_end and awarded >=0. Keep time decision separate from candidate decisions; awarded is a projection of approved candidate ledger entries, never accepted from clients. |

Schema inventory: **67 tables** including root, business, audit/history and framework tables.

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

Use PostgreSQL unless GotMyHost confirms this account cannot run it. Then use MySQL 8.4 LTS if available (not silently
MariaDB), and record the actual supported patch/backup tooling before B1. Required changes:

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
PHP owns authoritative calculations. Golden fixtures compare the PHP result to the pure TS result, including missing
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

Stellar machines send over WiFi to the RAMS cloud account. cPanel calls the cloud through a provider adapter; it does
not open inbound machine ports or require an office-PC sync agent. `rumytechnologies.com/rams` is an owner-provided
product reference, **not a verified API base URL**. Older integration documents/history are not evidence of auth paths,
request fields, response formats, a five-minute limit or endpoint availability. No provider HTTP call was made here.

Define AttendanceProvider operations for account validation, paged device discovery and paged punch fetch using an
opaque cursor/window. Provider-neutral outputs contain source event/person/device IDs, raw timestamp with explicit
offset, direction if known and a next cursor. `StellarRamsProvider` alone translates confirmed provider JSON/auth;
`FixtureAttendanceProvider` supports tests. Enable real calls only after B6 has approved docs/fixtures and credentials.
Pin the confirmed HTTPS host, validate TLS, disallow arbitrary URLs/redirects/private-IP targets, redact responses.

Sync per company/integration:

1. Queue an intent with idempotency key; lock integration so cron/manual requests cannot run concurrently.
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
format; error/schema versions; polling minimum; uptime/status; WiFi/offline buffering; cPanel outbound allowlisting;
whether webhook delivery exists and, if so, signature/replay verification. Webhooks are not assumed in B6.

## Jobs, storage and operations on cPanel

Use one cPanel cron each minute invoking the installed CLI PHP binary and private release directory. Example only,
with paths replaced after host verification:

```text
* * * * * cd /home/CPUSER/apps/istiak-api/current && /opt/cpanel/ea-php84/root/usr/bin/php artisan schedule:run >> /home/CPUSER/logs/istiak-scheduler.log 2>&1
```

This is POSIX cron syntax on the host, not a PowerShell command to run locally. `schedule:run` is a minute runner;
scheduled overlap locks prevent duplicate work. See [Laravel scheduling](https://laravel.com/docs/13.x/scheduling).

| Cadence | Work and bounds |
| --- | --- |
| Every minute | Scheduler heartbeat, outbox dispatch and break >=1h reminders. Unique event/recipient keys prevent repeat reminders. |
| Every minute, one bounded worker | database queue `queue:work database --stop-when-empty --max-time=40 --timeout=20 --tries=3`; no background daemon. Separate small pages/jobs; priorities notifications, attendance, reports, analytics. |
| Configured 1/5/10/15/30 min, vendor minimum wins | Enqueue one cloud sync per enabled integration; disabled/unconfigured never calls provider. Unknown vendor minimum blocks activation, not fake success. |
| After Dhaka day closes, with confirmed ingestion grace | Missing-report evaluation and derived attendance closure; process only known coverage/scheduled dates, exclude PL/Off/pre-joining, skip unfinished today. Provider outage must not create a wave of false attendance/KPI deductions. |
| Mon after prior week closes / month start | Generate missing employee period drafts from submitted dailies, notify once. Existing edited draft remains; late daily sources mark stale, never overwrite edits or submitted summary. No-source period gets no invented draft. |
| On source change / nightly reconciliation | Recompute open productivity caches and read models by source hash; do not change frozen evidence. Increment-effective-date projection runs idempotently. |
| Daily off-peak | Encrypted DB backup, off-account copy and manifest/checksum; session/challenge/expired ephemeral-key cleanup, log rotation; never purge business history by default. |
| Weekly/monthly | Integrity checks, failed-job review, backup rotation and isolated restore rehearsal; tenant leakage and queue/cron age alarms. |

Queue retry_after must exceed the longest execution/termination window (initial 120s); a 40s worker can overrun its
max-time by one job, so reserve enough cron/host budget and keep jobs <=20s. Confirm pcntl/CLI timeouts or use an
available OS timeout wrapper; if neither can terminate work reliably, deploy only jobs bounded by their own HTTP/DB
timeouts and measure their worst case. Schedule overlap lease > worker worst case (initial 3 min). Configure backoff
60/300/900s and a finite retry-until window. No `runInBackground` dependency, continuous schedule:work or unsupported
long-running scheduler. [Laravel queue documentation](https://laravel.com/docs/13.x/queues) describes the worker options;
these limits are this project's proposed cPanel budget, not a promise about GotMyHost quotas.

All mutations write audit and outbox in their transaction; after-commit jobs use identifiers, load secrets at execution,
and explicitly restore/clear tenant context in finally. In-app notifications are first release's delivery channel; no
email/SMS/WhatsApp is assumed. Store per-user read receipts and sanitized audience-specific messages. Polling, not push
sockets, updates break locks/notifications; an admin-ended break remains discoverable even with the browser closed.

**Files/PDF decision:** keep canonical submitted report JSON, source versions, metadata and server SHA-256 integrity
hashes in PostgreSQL; do **not** store browser-generated PDF binaries initially. Browser jsPDF interaction downloads
from an authorized immutable DTO, with no PDF upload endpoint. FileName/contentHash/generatorVersion remain compatible;
contentHash fingerprints content, not PDF bytes or a signature. Keep a distinct strong canonical hash server-side;
preserve the existing display fingerprint if a consumer compares it. Generated-time footer can differ on later downloads.
Latin text is selectable and Unicode uses the current canvas fallback. If legal byte-identical signed archives become
required, approve a private archival/rendering feature separately. Logo/favicon are deployed static assets; replacement,
ZIP and payslip downloads remain explicitly unsupported/mock until separate contracts exist.

**Backups:** initial proposal encrypted daily full database dump + private files/manifests, off-account copy, 7 daily,
4 weekly and 6 monthly copies; RPO 24h/RTO 4h are targets pending owner/storage approval and measured restore. Back up
APP_KEY separately in secure custody, since it decrypts TOTP/provider secrets. Avoid pg_dump inside a 20s queue job;
use bounded/host-supported backup cron with a separate lock and quota budget, or a tested provider backup service.
Do not log secrets or expose artifacts under public/. Take an extra verified backup before migrations; rollback favors
previous compatible code/static assets or a forward fix, not automatic destructive migrate:rollback.

**Monitoring/security:** JSON request ID/company/actor/action/outcome logs, redacted auth bodies/cookies/provider keys
and no complaint/note text; daily rotation and owner-approved retention. Alert on cron heartbeat age >3 min, sync
staleness, growing queue/failed jobs, DB/storage quota, failed backup/restore and TLS expiry. Public health is liveness
only; private readiness checks database/queue. Initial request caps: login/verify/setup/reauth 10/min/IP plus durable
account lock; reset requests 3/hour/identifier and 10/hour/IP; ordinary reads 120/min/user, writes 30/min/user, sync
1/min/admin and one active job/integration. Tune without weakening account lock or vendor limits.

Use HTTPS, no debug, nosniff, frame-ancestors none (and X-Frame-Options DENY), Referrer-Policy strict-origin-when-cross-origin,
restricted Permissions-Policy and tested CSP compatible with Next's exported inline payloads/jsPDF blob downloads.
Start CSP report-only, then hashes/nonces appropriate for the static build; never invent a server nonce for static HTML.
Enable HSTS after all intended subdomains have working HTTPS. Same-origin CSRF/CORS, trusted proxies, output escaping,
SQL parameters, bounded inputs and role/tenant binding are mandatory.

Secrets stay private in `.env`: APP_KEY, DB credentials, backup encryption/remote credentials, future AI key and the
initial Stellar credential (then encrypted tenant config if rotated through the admin endpoint). Public `.env.example`
contains placeholders only. APP_ENV=production, APP_DEBUG=false, APP_TIMEZONE=UTC, DB_CONNECTION=pgsql,
SESSION_DRIVER=database, CACHE_STORE=database, QUEUE_CONNECTION=database, HTTPS cookie flags, exact frontend/stateful
domains, redacted log settings. Company configuration never exposes secret values. No default production/demo password.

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

## Testing and contract gates

Use PHPUnit/Pest feature/unit tests and Pint in the later backend; current docs task installs/runs neither. Test on real
PostgreSQL and the chosen MySQL fallback if used. Contract tests instantiate every mapping in api-contract.md, validate
camelCase JSON/optional/null shapes against the exported TS declarations, error/status/details, ordering, filters,
calendar Page semantics and command dispatcher results. Auth.me/null and resource-null mappings are adapter tests.

Required unit fixtures: salary 32000/+18/-5/3lates ->32233; 0/1/2/3/5/6 lates and monthly reset; grace equality;
increment month and final rounding; interval union/overnight/missing checkout/net overtime; leave/Off/pre-joining;
task original due and first completion; KPI condition/caps including unmatched/rejected events; daily autofill/cleaning,
history and snapshot locks; period aggregation/stale/review; productivity example87/zero evidence/null/ties/coverage.

Required API/security tests: signed-out 401, wrong-role 403 before lookup, own/cross-owner 404, two-company nested-ID
denial, disabled account/company, expired/incomplete challenge, five-failure 15min lock surviving process/reload,
real TOTP clock window/replay/setup-only verification, eight hashed one-use codes/concurrent consumption/replacement,
password reset/temporary issuance session revocation, CSRF/CORS and step-up enforcement. Anonymous complaint identity,
internal note/count/search and notification leaks need recursive JSON assertions, not just top-level snapshots.

Concurrency tests use two DB connections/processes: simultaneous break starts; stop vs admin-end; leave apply/approve
vs new punch/finalization; two candidate approvals; manual correction cap/retry; report submit vs meeting edit; period
submit vs late source; duplicate RAMS pages/cursor crash; queue/outbox redelivery. Assert exact ledger/notification counts
and rollback with injected failures. Do not claim transactions pass using a single in-memory mock.

Provider fixtures come from documented/sanitized samples and a local fake HTTP server, never live Stellar calls in CI.
Deployment smoke tests repeat Sadia/Rahim/Ayesha workflows with synthetic **real-backend test accounts**, two tenants,
server-clock boundaries, actual client PDFs/CSV, mobile refresh/deep links, loader and guards. Retain the frontend's
316-test baseline; add transport/contract tests and run build/typecheck/lint/test/format checks during B18, not this docs edit.

## GotMyHost cPanel deployment runbook

These are future operational steps, not actions executed here. Confirm actual account capabilities first.

1. Confirm PostgreSQL access/version/backup tools (or the approved MySQL fallback), PHP 8.3+ web **and CLI**, PDO driver,
   Composer/SSH, cron minimum interval/CPU/process/time quotas, outbound TLS access and configurable subdomain root.
   Extensions: PDO/pgsql (or mysql), OpenSSL, mbstring, tokenizer, XML/DOM, ctype, fileinfo, filter, session, hash,
   curl, intl and bcmath; measure memory and process limits. pcntl affects reliable worker timeouts. No VPS assumption.
2. Create production/staging subdomains, separate databases/users, storage and secrets. Least-privilege runtime DB role;
   migration credentials controlled separately where hosting permits. Set PHP 8.4 if available, otherwise >=8.3.
   Verify CLI binary with php -v and extension list, not just cPanel's web selector.
3. Build a release outside the host or through Composer-capable SSH using the committed lock, production dependencies,
   optimized autoload and composer platform checks. If no Composer on host, build against the exact target PHP/extensions
   and upload vendor; host still needs a reliable CLI/cron/migration path. Lack of that capability blocks deployment.
4. Upload to `/home/CPUSER/apps/istiak-api/releases/<release-id>` outside public_html. Share private .env/storage across
   releases with controlled permissions; only storage/bootstrap cache writable. Set subdomain root to current/public.
   Follow Laravel's [public-directory deployment requirements](https://laravel.com/docs/13.x/deployment).
5. Configure production .env privately; generate APP_KEY once, preserve it on later releases, verify DB connectivity and
   HTTPS settings without printing secrets. Debug false, database drivers, exact origins/stateful hosts and queue limits.
6. Take/verify the pre-migration backup. Run reviewed `php artisan migrate --force`; no migrate:fresh/db:wipe/destructive
   seeder. Run the idempotent company/admin bootstrap command with an interactive secret prompt or approved secret
   input channel. It refuses overwriting an existing admin password. First admin also changes temporary password and
   enrolls real TOTP/eight codes; no fixed demo OTP/account is seeded in production.
7. Generate the live static frontend on the build machine with NEXT_PUBLIC_API_MODE=live and correct public base URL,
   then upload out/ into the selected public root excluding its standalone .htaccess. Install the reviewed combined
   Laravel/static rewrite rules described above. Deny dotfiles/private paths; preserve existing files, deep links,
   trailing-slash directories and 404 status. Test API unknown paths return JSON, UI unknown paths HTML 404.
8. Configure AutoSSL/HTTPS redirects, cookie flags, headers/CSP and secure writable permissions; ensure no .env/vendor/
   logs/backup/private storage can be downloaded. Avoid broad public symlinks and recursive 777 permissions.
9. Cache config/routes/events for the installed framework and run platform/readiness checks. Add the single scheduler
   cron with the verified PHP path; drain a synthetic tenant job, check heartbeat/reminder/outbox and failed-job reporting.
   Enable Stellar only after provider confirmation; initial deployment may run with integration disabled, visibly labeled.
10. Run both-role/first-login/security smoke tests and a backup restore rehearsal; record release ID, schema version,
    measured queue/runtime/backups and rollback route. Go live only after blockers in the open-question list are answered.
    Roll back compatible code/assets on failure; keep new data and repair forward, with owner approval before any restore
    that loses data. Monitor queue/cron, auth failures, errors, TLS and disk after the change.

## Switching the frontend to live

`lib/api/client.ts` currently imports only mockAdapter and throws for any mode other than mock; no live adapter exists.
B18 creates a typed live implementation and build-time selection, not a runtime toggle that ships both adapters.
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

One phase is one agent-sized implementation task, with its own branch/reviewable commit and actual checks. Schema
tables are introduced with the owning phase, not a giant up-front migration. Every phase updates contract/docs and
must pass tests for its actions, errors, tenant isolation and idempotency; no production deployment is implied.

| Phase | Name and tasks | Dependencies | Done criteria |
| --- | --- | --- | --- |
| B1 | Laravel/tenant foundation: Laravel 13, PostgreSQL, company/settings/users skeleton, database drivers, tenant scope, JSON errors, audit/outbox/idempotency infrastructure and safe bootstrap. | Host capability confirmation | Disposable PG migrations/constraints, two-company scope tests, public health only, no secrets/default admin; Composer lock/Pint/tests. |
| B2 | Password sessions: username/temp credentials, restricted challenge, CSRF/logout, password changes, reset requests, durable attempts/15min lock and revocation. | B1 | Wrong/unknown credentials indistinguishable; fifth attempt locks, business data unavailable to partial session; no fixed demos. |
| B3 | TOTP and recovery codes: encrypted Google Authenticator provisioning/QR, confirm, eight hashes, once-only display/reissue/consumption, step-up, admin reset audit. | B2 | Real TOTP vectors/replay and concurrent code tests, no onboarding skip, full first/later login, reset/revoke/reauth. |
| B4 | People/catalogs/settings: exact Employee/Department/JobRole DTOs, salary baseline/schedule history, username availability and credential-pending/atomic creation path. | B3 | All people/settings contract rows, validation/uniqueness races/cross-company references; secrets masked. |
| B5 | Attendance core: devices/mappings/raw punches/derived records/version history, month calendar and own/admin reads using fixture provider. | B4 | Duplicate/missing/late/Off/history/UTC tests; no invented past checkout or cross-tenant mapping. |
| B6 | RAMS adapter and resumable sync: approved provider mapping, queue pages/cursors/retries/status, secrets, observability and correction flags. | B5 + Stellar answers/fixtures | Fixture HTTP integration/replay/crash/429 tests; bounded cron sync, unmapped retained, disabled mode honest. Real connection only separately authorized. |
| B7 | Owned tasks: create/date/status, original deadlines, immutable events and read-only admin view. | B4 | All task methods/access/tests; reopen toggles produce one source event, no admin writer. |
| B8 | PL and effective calendars: requests/decision audit, overlap/punch/finalized guards, notifications outbox and Off/PL projection. | B5 | Concurrent requests/approval checks, both calendars, paid semantics, exact decision retries. |
| B9 | Meetings and breaks: owner intervals/validation, active constraint, server stop/admin end, reminders, union/net-time service. | B5/B8 | Overnight/missing checkout/overlap/one-hour tests, restart-safe timer, multiple-worker one-active enforcement. |
| B10 | Versioned rules and event evaluation: rule CRUD/archive, typed conditions/scopes, first-event evaluation/caps and read-only preview parity. | B5/B7 | Matching/cap/unmatched-event golden tests; no points applied by evaluator; rule edits never replay history. |
| B11 | KPI candidates and immutable ledger: approvals/rejections, manual idempotency/corrections, overtime time decisions and approved-only ranks. | B9/B10 | Concurrent approve exactly once, corrections bounded, no pending money/rank, two-stage overtime and audit/outbox. |
| B12 | Payroll and locks: increments, monthly preview, policy/source snapshots and atomic finalization guards across all writers. | B8/B11 | Formula fixture32233, rounding/reset/history tests, finalization race tests, locked-month corrections flagged. |
| B13 | Complaints/mentions: shared public/private projections, draft/send/reply/status histories and sanitized notices. | B4 | All nine statuses, hidden author/internal-note recursive leak tests, tagged/admin dedupe, draft no send. |
| B14 | Daily reports: autofill/drafts, immutable time/identity/count snapshots, submission events, own/admin history DTOs and PDF metadata. | B7/B9/B11/B12 | Report/meeting edit races, active-break gate, on-time KPI candidate once; authorized DTO generates current browser PDF. |
| B15 | Period drafts: deterministic weekly/monthly generation, scheduled readiness, source links/coverage, editable seven sections/review/stale/lock. | B14 | Closed-period/no-source/review/incomplete/stale tests; never overwrite employee edits or grant duplicate daily credit. |
| B16 | Productivity and analysis interface: numerical v1 scorer/cache, current/prior public ranks, own/admin details, deterministic summary provider. | B12/B14/B15 | Example87, zero/null/coverage/all-time/tie parity, private inputs protected; provider disabled/fallback tested. |
| B17 | Read models/notifications: complete AdminData/WorkData/MyData/DashboardData, per-user receipts, outbox delivery and canonical dashboard/rank rollups. | B6/B13/B16 | Every aggregate field/access projection, full 71-method contract coverage, no fixture totals/secrets or silent pagination truncation. |
| B18 | Live frontend adapter/cutover integration: dispatcher mappings, cookies/CSRF/errors, credential/reauth/clock/QR gaps and removal of production mock graph. | B3/B17 | All existing frontend tests + transport contracts + real-backend three-user/two-tenant browser pass at four widths; no demo bytes in export. |
| B19 | cPanel rehearsal/release readiness: private public-root deployment, rewrite/HTTPS/cron/queue, backup/restore, metrics and rollback drill. | B18 + host/domain/backup decisions | Staging runbook proven, cron/queue/vendor limits measured, restore verified, production blockers explicit. Production release requires separate authorization. |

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
| Dashboard fields are typed as MessageKey | Baseline titles/when/reasons include translation keys for fixtures. Live business task/reason text cannot be an arbitrary MessageKey union. B18 widens those content fields to strings and uses text-aware rendering; wire JSON remains strings. Do not cast real names/titles into invented translation keys. |
| Every named KPI condition has a real event source | on_time_days and first_review currently receive synthetic fixture events; operationalEvents does not produce them. Keep evaluator/schema support, configure those production rules disabled until verified source definitions exist, and do not fabricate review/streak evidence. |
| Report item references are validated against owned tasks | The mock schema accepts taskId strings without loading the task. Live must validate owned task references/tenant scope before saving; no private expansion from an untrusted reference. |

Additional live differences: cookies/CSRF/server authorization replace sessionStorage guards; credentials/OTP/backup hashes
use production cryptography; no browser seed migrations or fabricated legacy approved audits on reads; real DB transactions
replace rollback of sessionStorage writes; UTC timestamps replace local/no-zone mixed display strings; nullable/secret DTO
projections and real notification delivery replace static snippets. These are documented integration changes, not app edits here.

## Open questions and external confirmations

Only decisions/capabilities that cannot be inferred from the finished frontend remain:

1. Exact production/staging frontend and API hostnames, and whether to use the recommended single-origin subdomain root.
2. GotMyHost account capabilities: PostgreSQL/version/extensions/CLI/Composer/cron quotas, backup tools/off-account
   storage and outbound HTTPS. If PostgreSQL is unavailable, confirm the offered MySQL version so the authorized fallback
   can be tested. A host that lacks required PHP/cron capability is a deployment blocker, not a reason to assume a VPS.
3. Stellar documentation/sandbox/credentials and the sync questions above, especially timestamp/person-ID semantics,
   stable event IDs and polling/rate limits. No invented five-minute vendor rule is approved by this plan.
4. Keep the inherited 120-minute inactivity timeout? Should remember affect session persistence while still requiring
   TOTP on every new login? Trust-device must never bypass the owner's every-login factor rule.
5. Confirm the in-person identity check/temporary-password handoff and recovery process, including how a sole admin
   recovers after losing both authenticator and backup codes. No insecure public recovery bypass is proposed.
6. Approve backup destination/custodian/cost, retention and measured RPO/RTO, plus business/auth/audit retention and
   privacy deletion policy. Preserve records until decided; do not automatically purge payroll/history.
7. External AI provider/model/region/budget and data-processing/retention/training terms, with permitted de-identified
   text fields. Deterministic fallback allows all other phases without this answer.
8. Define verifiable source evidence for the existing on_time_days/perfect-week and first_review conditions. The mock
   only supplies fictional aggregate events; there is no first-review task workflow. These rules can remain disabled
   while the other automatic rules ship; adding a new review workflow would need explicit scope.

The chosen no-binary-PDF-storage policy, Laravel architecture, schema, formula and phase boundaries are concrete plan
decisions, not questions handed back to the owner. Future legal signed-PDF archival or extra modules require new scope.
