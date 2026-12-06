# Security Data-Isolation Matrix

Auto-generated inventory of all **141** backend URL patterns.

| Endpoint | Method | What Data | Who May Call It | How It Filters By User |
|---|---|---|---|---|
| ^api/ | GET | API 404 catch-all | Public (404) | Returns 404 JSON for unknown /api/* paths |
| api/iris/task-drafts/<str:draft_batch_id> | GET | Iris task draft batch & confirm/discard | Owner only (IsFullyAuthenticated) | Filtered by user=request.user & company_id; employee confirm restricted to self |
| api/iris/task-drafts/<str:draft_batch_id>/confirm | POST | Iris task draft batch & confirm/discard | Owner only (IsFullyAuthenticated) | Filtered by user=request.user & company_id; employee confirm restricted to self |
| api/iris/task-drafts/<str:draft_batch_id>/discard | POST | Iris task draft batch & confirm/discard | Owner only (IsFullyAuthenticated) | Filtered by user=request.user & company_id; employee confirm restricted to self |
| api/tasks/<str:task_id>/decline | POST | Task start / decline action | Assignee (or admin for decline) | Checks task.employee.user_id == request.user.id (403 otherwise) |
| api/tasks/<str:task_id>/start | POST | Task start / decline action | Assignee (or admin for decline) | Checks task.employee.user_id == request.user.id (403 otherwise) |
| api/v1/accounts/mentions | GET | Mention directory (id, username, displayName, role, active) | Authenticated (IsFullyAuthenticated) | Tenant-scoped minimal directory; no salary/phone/email/device_id |
| api/v1/admin | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/attendance | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/attendance/<str:employee_id>/<str:work_date> | PATCH | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/attendance/corrections | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/attendance/corrections/<str:correction_id>/approve | POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/attendance/corrections/<str:correction_id>/reject | POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/attendance/sync | POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/attendance/sync-status | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/breaks | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/breaks/<str:break_id>/end | POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/breaks/active | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/complaints | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/complaints/<str:complaint_id>/messages | POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/complaints/<str:complaint_id>/status | PATCH | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/dashboard | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/departments | GET,POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/departments/<str:public_id> | PATCH | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/employees | GET,POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/employees/<str:employee_id> | GET,PATCH | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/employees/<str:employee_id>/increments | POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/employees/<str:employee_id>/productivity | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/employees/<str:employee_id>/salary-changes | GET,POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/employees/<str:employee_id>/temporary-password | POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/employees/<str:employee_id>/two-factor/reset | POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/employees/username-available | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/fingerprint/add-to-machine | POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/fingerprint/employees | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/fingerprint/import-history | POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/fingerprint/link | POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/fingerprint/machine-users | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/fingerprint/remove-from-machine | POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/fingerprint/status | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/fingerprint/sync-now | POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/fingerprint/today | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/fingerprint/unmatched | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/integrations/stellar | PUT | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/kpi/candidates | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/kpi/candidates/<str:candidate_id>/decision | POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/kpi/rules | GET,POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/kpi/rules/<str:rule_id> | PUT,DELETE | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/leave | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/leave/<str:leave_id>/decision | POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/meetings | GET,POST,PUT,PATCH,DELETE | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/overtime | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/overtime/decision | POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/payroll/<str:month>/finalize | POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/points/manual | POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/reports | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/roles | GET,POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/roles/<str:public_id> | PATCH | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/salary-changes/bulk | POST | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/salary-changes/<str:change_id> | PUT,DELETE | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/settings | GET,PUT | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/settings/company | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/settings/logo | POST,DELETE | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/shell/status | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/tasks | GET,POST,PUT,PATCH,DELETE | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/tasks/<str:task_id> | GET,POST,PUT,PATCH,DELETE | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/admin/work | GET | Company-wide admin data/settings | Admin only (IsAdmin -> 403 for employee) | Tenant-scoped (company_id); employee role blocked at permission layer |
| api/v1/assistant/attachments | POST | Iris private media upload/serve/status | Owner or same-company admin | Attachment.user == request.user or role == admin (404 otherwise) |
| api/v1/assistant/attachments/<str:attachment_id> | GET | Iris private media upload/serve/status | Owner or same-company admin | Attachment.user == request.user or role == admin (404 otherwise) |
| api/v1/assistant/attachments/<str:attachment_id>/status | GET | Iris private media upload/serve/status | Owner or same-company admin | Attachment.user == request.user or role == admin (404 otherwise) |
| api/v1/assistant/capabilities | GET | Iris chat / voice / optimize / capabilities | Authenticated (IsFullyAuthenticated) | Scoped to request.user & company_id; employee context/tools own-only |
| api/v1/assistant/chat | POST | Iris chat / voice / optimize / capabilities | Authenticated (IsFullyAuthenticated) | Scoped to request.user & company_id; employee context/tools own-only |
| api/v1/assistant/conversations | GET | Iris private chat history | Owner only (even admins cannot read others) | own_conversation: Conversation(public_id, user=request.user) -> 404 |
| api/v1/assistant/conversations/<str:conversation_id> | GET,PATCH,DELETE | Iris private chat history | Owner only (even admins cannot read others) | own_conversation: Conversation(public_id, user=request.user) -> 404 |
| api/v1/assistant/meetings/optimize | POST | Iris chat / voice / optimize / capabilities | Authenticated (IsFullyAuthenticated) | Scoped to request.user & company_id; employee context/tools own-only |
| api/v1/assistant/tasks/optimize | POST | Iris chat / voice / optimize / capabilities | Authenticated (IsFullyAuthenticated) | Scoped to request.user & company_id; employee context/tools own-only |
| api/v1/assistant/transcribe | POST | Iris chat / voice / optimize / capabilities | Authenticated (IsFullyAuthenticated) | Scoped to request.user & company_id; employee context/tools own-only |
| api/v1/assistant/voice | GET | Iris chat / voice / optimize / capabilities | Authenticated (IsFullyAuthenticated) | Scoped to request.user & company_id; employee context/tools own-only |
| api/v1/auth/backup-codes | GET | Auth challenge / session step | InAuthStep_backup_codes | Scoped to session AuthChallenge + request.user |
| api/v1/auth/backup-codes/reissue | POST | Auth challenge / session step | InAuthStep_backup_codes | Scoped to session AuthChallenge + request.user |
| api/v1/auth/csrf | GET | Public auth/health endpoint | Public (AllowAny) | No tenant user data returned; login/CSRF/health/reset-request |
| api/v1/auth/login | POST | Public auth/health endpoint | Public (AllowAny) | No tenant user data returned; login/CSRF/health/reset-request |
| api/v1/auth/logout | POST | Auth challenge / session step | IsSignedInAnyStep | Scoped to session AuthChallenge + request.user |
| api/v1/auth/me | GET | Auth challenge / session step | IsSignedInAnyStep | Scoped to session AuthChallenge + request.user |
| api/v1/auth/onboarding/finish | POST | Auth challenge / session step | InAuthStep_backup_codes | Scoped to session AuthChallenge + request.user |
| api/v1/auth/password | POST | Auth challenge / session step | InAuthStep_new_password | Scoped to session AuthChallenge + request.user |
| api/v1/auth/password-reset-requests | POST | Public auth/health endpoint | Public (AllowAny) | No tenant user data returned; login/CSRF/health/reset-request |
| api/v1/auth/reauthenticate | POST | Other | IsFullyAuthenticated | Tenant-scoped |
| api/v1/auth/two-factor/confirm | POST | Auth challenge / session step | InAuthStep_two_factor_setup | Scoped to session AuthChallenge + request.user |
| api/v1/auth/two-factor/qr | GET | Auth challenge / session step | InAuthStep_two_factor_setup | Scoped to session AuthChallenge + request.user |
| api/v1/auth/two-factor/setup | GET | Auth challenge / session step | InAuthStep_two_factor_setup | Scoped to session AuthChallenge + request.user |
| api/v1/auth/verify | POST | Auth challenge / session step | InAuthStep_verify | Scoped to session AuthChallenge + request.user |
| api/v1/company/branding | GET | Company branding / logo | Authenticated (IsFullyAuthenticated) | Tenant-scoped (company_id) shared branding |
| api/v1/company/logo | GET | Company branding / logo | Authenticated (IsFullyAuthenticated) | Tenant-scoped (company_id) shared branding |
| api/v1/complaints | GET | Shared company complaints (sanitized) | Employee (IsEmployee) | Shared by design; hides author when hide_name=True and strips internal messages |
| api/v1/complaints/<str:complaint_id> | GET | Shared company complaints (sanitized) | Employee (IsEmployee) | Shared by design; hides author when hide_name=True and strips internal messages |
| api/v1/employees/<str:employee_id>/attendance | GET | Per-employee attendance/points/salary/payslip | Admin or own employee (IsFullyAuthenticated) | get_owned_or_404 / filter(user=request.user) for employee; 404 on other IDs |
| api/v1/employees/<str:employee_id>/points | GET | Per-employee attendance/points/salary/payslip | Admin or own employee (IsFullyAuthenticated) | get_owned_or_404 / filter(user=request.user) for employee; 404 on other IDs |
| api/v1/employees/<str:employee_id>/salary | GET | Per-employee attendance/points/salary/payslip | Admin or own employee (IsFullyAuthenticated) | get_owned_or_404 / filter(user=request.user) for employee; 404 on other IDs |
| api/v1/employees/<str:employee_id>/salary/payslip | GET | Per-employee attendance/points/salary/payslip | Admin or own employee (IsFullyAuthenticated) | get_owned_or_404 / filter(user=request.user) for employee; 404 on other IDs |
| api/v1/health | GET | Public auth/health endpoint | Public (AllowAny) | No tenant user data returned; login/CSRF/health/reset-request |
| api/v1/iris/task-drafts/<str:draft_batch_id> | GET | Iris task draft batch & confirm/discard | Owner only (IsFullyAuthenticated) | Filtered by user=request.user & company_id; employee confirm restricted to self |
| api/v1/iris/task-drafts/<str:draft_batch_id>/confirm | POST | Iris task draft batch & confirm/discard | Owner only (IsFullyAuthenticated) | Filtered by user=request.user & company_id; employee confirm restricted to self |
| api/v1/iris/task-drafts/<str:draft_batch_id>/discard | POST | Iris task draft batch & confirm/discard | Owner only (IsFullyAuthenticated) | Filtered by user=request.user & company_id; employee confirm restricted to self |
| api/v1/leaderboards/kpi | GET | Shared company leaderboard projections | Authenticated (IsFullyAuthenticated) | Shared by design; public rank/name/score only, no salary/contact |
| api/v1/admin/ai/health | GET | AI provider status (primary/fallback/active, no secrets) | Admin only (IsAdmin) | No tenant data; booleans only, never keys or URLs |
| api/v1/leaderboards/productivity | GET | Shared company leaderboard projections | Authenticated (IsFullyAuthenticated) | Shared by design; public rank/name/score only, no salary/contact |
| api/v1/me | GET | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/attendance | GET | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/attendance/corrections | GET,POST | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/breaks | GET | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/breaks/<str:break_id>/stop | POST | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/breaks/active | GET | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/breaks/start | POST | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/complaint-draft | GET,PUT | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/complaints | POST | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/kpi/candidates | GET | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/leave | GET,POST | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/meetings | GET,POST | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/meetings/<str:meeting_id> | PATCH | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/overtime | GET,POST | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/password | POST | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/points | GET | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/productivity | GET | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/reports | GET | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/reports/daily | PUT | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/reports/daily/<str:date>/draft | GET | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/reports/daily/<str:report_id>/submit | POST | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/reports/periods/<str:report_id> | PUT | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/reports/periods/<str:report_id>/submit | POST | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/reports/periods/generate | POST | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/salary | GET | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/salary/payslip | GET | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/salary-history | GET | Caller personal data/actions | Employee only (IsEmployee) | Filtered to the caller's own employee row; no admin names or edit flags |
| api/v1/me/security/authenticator/move | POST | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/security/backup-codes/regenerate | POST | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/tasks | GET,POST | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/tasks/<str:task_id> | PATCH,DELETE | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/tasks/<str:task_id>/date | PATCH | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/me/tasks/<str:task_id>/status | PATCH | Caller personal data/actions | Employee only (IsEmployee) | Filtered strictly by request.user / Employee(user=request.user) |
| api/v1/notifications | GET | Caller notification receipts | Authenticated (IsFullyAuthenticated) | Filtered by user=request.user & notification__audience=request.user.role |
| api/v1/notifications/<str:notice_id>/read | POST | Caller notification receipts | Authenticated (IsFullyAuthenticated) | Filtered by user=request.user & notification__audience=request.user.role |
| api/v1/notifications/read-all | POST | Caller notification receipts | Authenticated (IsFullyAuthenticated) | Filtered by user=request.user & notification__audience=request.user.role |
| api/v1/notifications/unread-count | GET | Caller notification receipts | Authenticated (IsFullyAuthenticated) | Filtered by user=request.user & notification__audience=request.user.role |
| api/v1/reports/<str:report_id> | GET | Daily/period report detail | Admin (submitted) or owner (IsFullyAuthenticated) | Employee filtered to employee__user=request.user; 404 on foreign IDs |
| api/v1/tasks/<str:task_id>/decline | POST | Task start / decline action | Assignee (or admin for decline) | Checks task.employee.user_id == request.user.id (403 otherwise) |
| api/v1/tasks/<str:task_id>/start | POST | Task start / decline action | Assignee (or admin for decline) | Checks task.employee.user_id == request.user.id (403 otherwise) |
