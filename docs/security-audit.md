# Data Access Security Audit & Route Protection Inventory

Date: 2026-11-23  
Scope: Istiak Ads Management (Backend API & Data Access Layer)

---

## 1. Executive Summary

A comprehensive data access security audit and IDOR vulnerability assessment was conducted across all API routes in Istiak Ads Management. The audit confirmed strict tenant isolation and owner-level authorization:
- **Authentication**: Unauthenticated requests are rejected with `401 Unauthorized` across all protected endpoints.
- **Role Enforcement**: All `/api/v1/admin/*` routes reject employee tokens with `403 Forbidden`.
- **Ownership Scoping (IDOR Prevention)**: Employee endpoints never trust client-provided IDs or query parameters (e.g. `?employee_id=...`). All employee data operations resolve directly from `request.user` via the authenticated session. Probing another employee's records returns `404 Not Found` (matching non-existent records to prevent ID enumeration).
- **Public & Shared Resources**: Leaderboards (`/api/v1/leaderboards/kpi`, `/api/v1/leaderboards/productivity`) and public complaint feeds are accessible to authenticated employees and admins without leaking confidential salary, password, or security data.
- **Secrets Management**: Repository and git history scans verified that no production secrets, database credentials, or biometric authentication codes are committed.

---

## 2. Complete Route Inventory & Protection Matrix

| Method | Route Path | Authorized Roles | Protection Mechanism / Scoping | Audit Status |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Public | None (`AllowAny`) | OK |
| `GET` | `/api/v1/auth/csrf` | Public | None (`AllowAny`) | OK |
| `POST` | `/api/v1/auth/login` | Public | Rate-limited IP + lockout check | OK |
| `GET` | `/api/v1/auth/me` | Authenticated | `IsSignedInAnyStep`, returns session user DTO | OK |
| `POST` | `/api/v1/auth/logout` | Authenticated | `IsSignedInAnyStep`, destroys session | OK |
| `POST` | `/api/v1/auth/password` | In onboarding | `in_auth_step(new_password)` | OK |
| `GET` | `/api/v1/auth/two-factor/setup` | In onboarding | `in_auth_step(two_factor_setup)` | OK |
| `GET` | `/api/v1/auth/two-factor/qr` | In onboarding | `in_auth_step(two_factor_setup)` | OK |
| `POST` | `/api/v1/auth/two-factor/confirm` | In onboarding | `in_auth_step(two_factor_setup)` | OK |
| `GET` | `/api/v1/auth/backup-codes` | In onboarding | `in_auth_step(backup_codes)` | OK |
| `POST` | `/api/v1/auth/backup-codes/reissue` | In onboarding | `in_auth_step(backup_codes)` | OK |
| `POST` | `/api/v1/auth/onboarding/finish` | In onboarding | `in_auth_step(backup_codes)` | OK |
| `POST` | `/api/v1/auth/verify` | In 2FA step | `in_auth_step(verify)` | OK |
| `POST` | `/api/v1/auth/reauthenticate` | Authenticated | `IsFullyAuthenticated`, step-up verification | OK |
| `POST` | `/api/v1/auth/password-reset-requests` | Public | `AllowAny`, rate limited | OK |
| `POST` | `/api/v1/me/password` | Employee | `IsEmployee`, verifies current password | OK |
| `POST` | `/api/v1/me/security/backup-codes/regenerate` | Employee | `IsEmployee`, generates new hashes | OK |
| `POST` | `/api/v1/me/security/authenticator/move` | Authenticated | `IsFullyAuthenticated`, requires step-up reauth | OK |
| `GET` | `/api/v1/company/branding` | Authenticated | `IsFullyAuthenticated`, company-scoped | OK |
| `GET` | `/api/v1/company/logo` | Authenticated | `IsFullyAuthenticated`, company-scoped | OK |
| `GET` | `/api/v1/me` | Employee | `IsEmployee`, loads caller's aggregate only | OK |
| `GET` | `/api/v1/me/productivity` | Employee | `IsEmployee`, scoped to `request.user` | OK |
| `GET` | `/api/v1/leaderboards/productivity` | Authenticated | `IsFullyAuthenticated`, public metric totals | OK |
| `GET` | `/api/v1/leaderboards/kpi` | Authenticated | `IsFullyAuthenticated`, public metric totals | OK |
| `GET` | `/api/v1/accounts/mentions` | Authenticated | `IsFullyAuthenticated`, mention directory | OK |
| `GET` | `/api/v1/complaints` | Authenticated | `IsEmployee`, sanitized public view (anonymous author protected) | OK |
| `GET` | `/api/v1/complaints/<str:complaint_id>` | Authenticated | `IsEmployee`, company-scoped, sanitized DTO | OK |
| `POST` | `/api/v1/me/complaints` | Employee | `IsEmployee`, sets author to `request.user` | OK |
| `GET` | `/api/v1/me/complaint-draft` | Employee | `IsEmployee`, filtered by `user=request.user` | OK |
| `PUT` | `/api/v1/me/complaint-draft` | Employee | `IsEmployee`, saves for `request.user` | OK |
| `GET` | `/api/v1/me/tasks` | Employee | `IsEmployee`, filters `employee__user=request.user` | OK |
| `POST` | `/api/v1/me/tasks` | Employee | `IsEmployee`, assigns strictly to caller | OK |
| `PATCH` | `/api/v1/me/tasks/<str:task_id>` | Employee | `IsEmployee`, `_my_task` raises 404 on others' tasks | OK |
| `PATCH` | `/api/v1/me/tasks/<str:task_id>/date` | Employee | `IsEmployee`, `_my_task` raises 404 on others' tasks | OK |
| `PATCH` | `/api/v1/me/tasks/<str:task_id>/status` | Employee | `IsEmployee`, `_my_task` raises 404 on others' tasks | OK |
| `DELETE` | `/api/v1/me/tasks/<str:task_id>` | Employee | `IsEmployee`, `_my_task` raises 404 on others' tasks | OK |
| `POST` | `/api/v1/tasks/<str:task_id>/start` | Authenticated | `IsFullyAuthenticated`, 403 if not assignee | OK |
| `POST` | `/api/v1/tasks/<str:task_id>/decline` | Authenticated | `IsFullyAuthenticated`, 403 if not assignee/admin | OK |
| `GET` | `/api/v1/iris/task-drafts/<str:draft_batch_id>` | Authenticated | `IsFullyAuthenticated`, filters `user=request.user` | OK |
| `POST` | `/api/v1/iris/task-drafts/<str:draft_batch_id>/confirm` | Authenticated | `IsFullyAuthenticated`, employee restricted to self | OK |
| `POST` | `/api/v1/iris/task-drafts/<str:draft_batch_id>/discard` | Authenticated | `IsFullyAuthenticated`, filters `user=request.user` | OK |
| `GET` | `/api/v1/me/attendance` | Employee | `IsEmployee`, resolves caller's employee profile | OK |
| `GET` | `/api/v1/employees/<str:employee_id>/attendance` | Authenticated | `get_owned_or_404(..., owner_field="user")` (404 for other employees) | OK |
| `GET` | `/api/v1/me/overtime` | Employee | `IsEmployee`, filters `employee__user=request.user` | OK |
| `POST` | `/api/v1/me/overtime` | Employee | `IsEmployee`, creates for caller's employee record | OK |
| `GET` | `/api/v1/me/leave` | Employee | `IsEmployee`, filters `employee__user=request.user` | OK |
| `POST` | `/api/v1/me/leave` | Employee | `IsEmployee`, applies strictly for caller | OK |
| `GET` | `/api/v1/me/breaks` | Employee | `IsEmployee`, filters by caller's employee profile | OK |
| `GET` | `/api/v1/me/breaks/active` | Employee | `IsEmployee`, returns caller's running break or null | OK |
| `POST` | `/api/v1/me/breaks/start` | Employee | `IsEmployee`, creates break for caller | OK |
| `POST` | `/api/v1/me/breaks/<str:break_id>/stop` | Employee | `IsEmployee`, `get_scoped_or_404(..., employee=my_employee)` | OK |
| `GET` | `/api/v1/me/meetings` | Employee | `IsEmployee`, filters by caller's employee profile | OK |
| `POST` | `/api/v1/me/meetings` | Employee | `IsEmployee`, saves meeting for caller | OK |
| `PATCH` | `/api/v1/me/meetings/<str:meeting_id>` | Employee | `IsEmployee`, `get_scoped_or_404(..., employee=my_employee)` | OK |
| `GET` | `/api/v1/me/salary` | Employee | `IsEmployee`, caller's salary breakdown | OK |
| `GET` | `/api/v1/me/salary/payslip` | Employee | `IsEmployee`, caller's payslip content | OK |
| `GET` | `/api/v1/employees/<str:employee_id>/salary` | Authenticated | Scoped to caller if not admin (404 on others) | OK |
| `GET` | `/api/v1/employees/<str:employee_id>/salary/payslip` | Authenticated | Scoped to caller if not admin (404 on others) | OK |
| `GET` | `/api/v1/me/points` | Employee | `IsEmployee`, filters by caller's employee profile | OK |
| `GET` | `/api/v1/employees/<str:employee_id>/points` | Authenticated | Scoped to caller if not admin (404 on others) | OK |
| `GET` | `/api/v1/me/kpi/candidates` | Employee | `IsEmployee`, filters `employee__user=request.user` | OK |
| `GET` | `/api/v1/me/reports` | Employee | `IsEmployee`, filters `employee__user=request.user` | OK |
| `GET` | `/api/v1/me/reports/daily/<str:date>/draft` | Employee | `IsEmployee`, daily draft for caller | OK |
| `PUT` | `/api/v1/me/reports/daily` | Employee | `IsEmployee`, saves caller's draft | OK |
| `POST` | `/api/v1/me/reports/daily/<str:report_id>/submit` | Employee | `IsEmployee`, `get_scoped_or_404(..., employee=my_employee)` | OK |
| `POST` | `/api/v1/me/reports/periods/generate` | Employee | `IsEmployee`, generates period report for caller | OK |
| `PUT` | `/api/v1/me/reports/periods/<str:report_id>` | Employee | `IsEmployee`, `get_scoped_or_404(..., employee=my_employee)` | OK |
| `POST` | `/api/v1/me/reports/periods/<str:report_id>/submit` | Employee | `IsEmployee`, `get_scoped_or_404(..., employee=my_employee)` | OK |
| `GET` | `/api/v1/reports/<str:report_id>` | Authenticated | Scoped to `employee__user=request.user` if not admin | OK |
| `GET` | `/api/v1/notifications` | Authenticated | `IsFullyAuthenticated`, filters `user=request.user` | OK |
| `GET` | `/api/v1/notifications/unread-count` | Authenticated | `IsFullyAuthenticated`, filters `user=request.user` | OK |
| `POST` | `/api/v1/notifications/read-all` | Authenticated | `IsFullyAuthenticated`, updates `user=request.user` | OK |
| `POST` | `/api/v1/notifications/<str:notice_id>/read` | Authenticated | `get_scoped_or_404` on caller's receipts (404 on others) | OK |
| `POST` | `/api/v1/assistant/chat` | Authenticated | `IsFullyAuthenticated`, caller's conversations & context | OK |
| `GET` | `/api/v1/assistant/voice` | Authenticated | `IsFullyAuthenticated`, status query | OK |
| `POST` | `/api/v1/assistant/transcribe` | Authenticated | `IsFullyAuthenticated`, in-memory audio transcribe | OK |
| `POST` | `/api/v1/assistant/tasks/optimize` | Authenticated | `IsFullyAuthenticated`, LLM task optimizer | OK |
| `POST` | `/api/v1/assistant/meetings/optimize` | Authenticated | `IsFullyAuthenticated`, LLM meeting optimizer | OK |
| `GET` | `/api/v1/assistant/conversations` | Authenticated | `IsFullyAuthenticated`, filters `user=request.user` | OK |
| `GET` | `/api/v1/assistant/conversations/<str:conversation_id>` | Authenticated | `IsFullyAuthenticated`, `own_conversation` raises 404 | OK |
| `PATCH` | `/api/v1/assistant/conversations/<str:conversation_id>` | Authenticated | `IsFullyAuthenticated`, `own_conversation` raises 404 | OK |
| `DELETE` | `/api/v1/assistant/conversations/<str:conversation_id>` | Authenticated | `IsFullyAuthenticated`, `own_conversation` raises 404 | OK |
| `GET` | `/api/v1/admin/dashboard` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/work` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/shell/status` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/settings/company` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/settings` | Admin | `IsAdmin` (403 for employees) | OK |
| `PUT` | `/api/v1/admin/settings` | Admin | `IsAdmin` (403 for employees) | OK |
| `PUT` | `/api/v1/admin/integrations/stellar` | Admin | `IsAdmin` + step-up reauthentication check | OK |
| `POST` | `/api/v1/admin/settings/logo` | Admin | `IsAdmin` (403 for employees) | OK |
| `DELETE` | `/api/v1/admin/settings/logo` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/departments` | Admin | `IsAdmin` (403 for employees) | OK |
| `POST` | `/api/v1/admin/departments` | Admin | `IsAdmin` (403 for employees) | OK |
| `PATCH` | `/api/v1/admin/departments/<str:public_id>` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/roles` | Admin | `IsAdmin` (403 for employees) | OK |
| `POST` | `/api/v1/admin/roles` | Admin | `IsAdmin` (403 for employees) | OK |
| `PATCH` | `/api/v1/admin/roles/<str:public_id>` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/employees` | Admin | `IsAdmin` (403 for employees) | OK |
| `POST` | `/api/v1/admin/employees` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/employees/username-available` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/employees/<str:employee_id>` | Admin | `IsAdmin` (403 for employees) | OK |
| `PATCH` | `/api/v1/admin/employees/<str:employee_id>` | Admin | `IsAdmin` (403 for employees) | OK |
| `POST` | `/api/v1/admin/employees/<str:employee_id>/temporary-password` | Admin | `IsAdmin` (403 for employees) | OK |
| `POST` | `/api/v1/admin/employees/<str:employee_id>/two-factor/reset` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/employees/<str:employee_id>/productivity` | Admin | `IsAdmin` (403 for employees) | OK |
| `POST` | `/api/v1/admin/employees/<str:employee_id>/increments` | Admin | `IsAdmin` (403 for employees) | OK |
| `POST` | `/api/v1/admin/payroll/<str:month>/finalize` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/attendance` | Admin | `IsAdmin` (403 for employees) | OK |
| `POST` | `/api/v1/admin/attendance/sync` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/attendance/sync-status` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/leave` | Admin | `IsAdmin` (403 for employees) | OK |
| `POST` | `/api/v1/admin/leave/<str:leave_id>/decision` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/tasks` | Admin | `IsAdmin`, read-only (mutations are 403) | OK |
| `GET` | `/api/v1/admin/tasks/<str:task_id>` | Admin | `IsAdmin`, read-only (mutations are 403) | OK |
| `GET` | `/api/v1/admin/overtime` | Admin | `IsAdmin` (403 for employees) | OK |
| `POST` | `/api/v1/admin/overtime/decision` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/kpi/rules` | Admin | `IsAdmin` (403 for employees) | OK |
| `POST` | `/api/v1/admin/kpi/rules` | Admin | `IsAdmin` (403 for employees) | OK |
| `PUT` | `/api/v1/admin/kpi/rules/<str:rule_id>` | Admin | `IsAdmin` (403 for employees) | OK |
| `DELETE` | `/api/v1/admin/kpi/rules/<str:rule_id>` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/kpi/candidates` | Admin | `IsAdmin` (403 for employees) | OK |
| `POST` | `/api/v1/admin/kpi/candidates/<str:candidate_id>/decision` | Admin | `IsAdmin` (403 for employees) | OK |
| `POST` | `/api/v1/admin/points/manual` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/reports` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/meetings` | Admin | `IsAdmin`, read-only (mutations are 403) | OK |
| `GET` | `/api/v1/admin/breaks/active` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/breaks` | Admin | `IsAdmin` (403 for employees) | OK |
| `POST` | `/api/v1/admin/breaks/<str:break_id>/end` | Admin | `IsAdmin` (403 for employees) | OK |
| `GET` | `/api/v1/admin/complaints` | Admin | `IsAdmin` (403 for employees) | OK |
| `POST` | `/api/v1/admin/complaints/<str:complaint_id>/messages` | Admin | `IsAdmin` (403 for employees) | OK |
| `PATCH` | `/api/v1/admin/complaints/<str:complaint_id>/status` | Admin | `IsAdmin` (403 for employees) | OK |

---

## 3. Database Security & Secrets Audit

1. **Database Access & Networking**:
   - PostgreSQL runs as a dedicated non-superuser role (`istiak`), which owns the database `istiak_ads`.
   - In production, PostgreSQL must be bound to `localhost` (`127.0.0.1` / `::1`) or isolated inside an internal private VPC subnet, and blocked from the public internet via firewall / security groups.
2. **Secrets Scan Results**:
   - `STELLAR_AUTH_CODE`: Verified absent from git commits and repository files. Read solely from `backend/.env`.
   - `DATABASE_URL`: `backend/.env.example` and `backend/README.md` contain documentation placeholders only (`postgres://istiak:change-me@...`). No live credentials exist in repository history.
   - `DJANGO_SECRET_KEY`: Set via `.env`; template contains generic placeholder.
3. **Cryptographic Standards**:
   - Passwords: Argon2 (`Argon2PasswordHasher`) primary, BCrypt fallback.
   - 2FA Secrets: Fernet symmetric encryption (`secret_encrypted`, `pending_secret_encrypted`).
   - Backup Codes: Cryptographically hashed (`code_hash` with Argon2 / SHA-256).
   - Session Tokens: Django session framework with secure cookies and CSRF tokens rotated upon authentication.

---

## 4. Verification Suite

The access rules and IDOR protections are continuously verified by:
- `backend/tests/test_access_sweep.py`: Verifies `401 Unauthorized` on unauthenticated requests and `403 Forbidden` on every admin route for employees across 200+ checks.
- `backend/tests/test_data_access_security.py`: Comprehensive multi-tenant and multi-employee (Alice vs Bob) fixture verifying:
  - Cross-employee IDOR resistance (404/403) across all resources.
  - List endpoint isolation.
  - Admin cross-reading authorization.
  - Public resource accessibility.
