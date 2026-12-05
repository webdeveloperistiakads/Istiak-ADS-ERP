# Live API contract

Planned contract, 14 Nov 2026. Baseline: `feature/frontend-qa` at `0cf79dc`.
No server or live adapter is implemented by this document. Read with [the backend plan](backend-plan.md).
The owner decisions in this task and the finished frontend code supersede older backend proposals.

## Contents

- [Wire, access and errors](#wire-conventions)
- [Pagination and adapter composition](#pagination-and-adapter-composition)
- [Retry/concurrency](#retry-and-concurrency-contract)
- [Every frontend method](#method-to-endpoint-inventory)
- [Validation rules](#validation-by-group)
- [Supplemental live endpoints](#supplemental-live-endpoints-and-integration-gaps)
- [JSON examples](#dto-schemas-and-json-examples)
- [Complete DTO declarations](#normative-dto-declaration-snapshot)
- [Mock-to-live changes](#mock-behaviors-that-must-change-for-live)

## Wire conventions

- Prefix every application path below with `/api/v1`. CSRF bootstrap is `/api/v1/auth/csrf`.
- JSON uses the frontend's **camelCase** keys and string public IDs, not the Django models' snake_case fields or bigint IDs.
  Employee IDs retain the `IA-1024` form; other IDs are opaque strings. URL-encode IDs, including report IDs containing colons.
- Successful bodies are the listed DTO directly, without any framework/DRF wrapper or pagination envelope.
  `MyCommandResult.data` is a domain field, not a global envelope. Creates return 201, reads/updates/actions 200,
  and void methods 204. Sync has the explicit asynchronous transport described below.
- Omit absent optional fields; use `null` only where the TypeScript contract permits it. Monetary values and durations
  are JSON numbers, booleans stay booleans, arrays remain arrays. No localized money or numeric strings.
- Canonical instants are UTC ISO strings with milliseconds, e.g. `2026-11-10T05:30:00.000Z`.
  Business dates are real Gregorian `YYYY-MM-DD`, months `YYYY-MM`, office/input times `HH:mm` in Asia/Dhaka.
  Inclusive date ranges use Dhaka dates; interval arithmetic uses half-open UTC intervals. Weeks start Monday.
  Durations in `TimeTotals` are integer seconds. `overtimeMinutes` and schedule/grace fields are minutes/hours as typed.
- Legacy presentation fields are exceptions: `ComplaintMessage.time`, `PublicComplaintMessage.time`, `ShellStatus.lastSync`,
  `PointEntry.time` and device `lastPunch` are Dhaka display values; notification `when` is a display label.
  The stored source timestamp is always UTC. `MySecurity.lastLogin`, admin security `lastLogin` and complaint `raisedAt`
  are UTC on the wire: the live integration must replace the current `.slice()`/`.replace()` display code with the shared
  Dhaka formatter. Sending a UTC timestamp to the current profile slice would incorrectly display UTC as local time.
- `Accept: application/json`, `Content-Type: application/json`, cookie credentials and CSRF are required for mutations.
  Never send `company_id`, ownership, calculated totals, decision actor or server timestamps as writable fields.
  Unknown privileged fields are rejected with 422 `validation`; they are not mass-assigned.
- `auth.me`: a signed-out HTTP request returns 401 `unauthenticated`; the adapter maps that one response to `null`.
  Likewise, only `employees.get` and `salary.breakdown` map an authorized missing-resource 404 to their declared `null`.
  Every other rejected request becomes `new ApiError(message, status, code, details)`.

## Access and errors

Access labels: **A** = active admin with `authStep: "done"`; **E** = active employee with completed auth;
**S** = either completed role; **O** = the specified onboarding/login challenge only; **P** = public.
An admin has no implicit employee profile. A public complaint/mention/leaderboard projection is an explicit sharing
exception, not permission to read colleagues' private records.

Authenticate before validation or lookup. Signed out or incomplete auth on business methods gives 401;
wrong role gives 403 before lookup; unknown or foreign-company route IDs give 404. E callers using own-or-admin methods
with another employee ID receive the same 404 as a missing ID. Scope nested references too: missing/foreign owned
task/report IDs give 404. Invalid ordinary relation references in admin forms use the existing 422 validation rule
without disclosing another tenant's existence.
Auth-step endpoints permit only their exact challenge state; another step gives 401. Deactivated accounts/companies
cannot keep using old sessions. In-company `on_leave` employment status does not disable login.

```json
{
  "message": "This report has already been submitted.",
  "code": "conflict",
  "details": {},
  "errors": {},
  "requestId": "request-public-id"
}
```

`errors` maps camelCase field paths to arrays of messages; `details` contains only the supported optional
`attemptsLeft` and `lockedMinutes`. `X-Request-ID` repeats `requestId`. Messages are safe user-facing English.

| HTTP | Exact code | Meaning and compatibility |
| --- | --- | --- |
| 401 | `unauthenticated` | No usable session, wrong auth step or expired challenge. |
| 403 | `forbidden` | Wrong role, disabled account/company, or missing recent security reauthentication. |
| 404 | `not_found` | Resource missing, another owner's ID, foreign tenant, or admin requesting a report draft. |
| 409 | `conflict` | Conflicting decision, active break, locked daily report/meeting, finalized-month write, or idempotency key reused with a different request. |
| 409 | `validation` | **Existing period-store exception:** submitted period edit or stale-source submission. Preserve it in v1. |
| 422 | `validation` | Invalid shape/reference/range, unsupported command, empty report, incomplete review, open period, etc. |
| 422 | `invalid_credentials` | Wrong password/current password, generic account failure; login includes `attemptsLeft` before lock. |
| 422 | `invalid_code` | Wrong TOTP, or a wrong/expired/replaced backup code; login verification includes `attemptsLeft`. |
| 423 | `locked` | Fifth wrong attempt starts 15-minute lock; include integer ceiling `lockedMinutes` and `Retry-After`. Correct credentials do not bypass it. |
| 419 | `csrf_token_mismatch` | Live transport addition. Fetch a fresh CSRF cookie once; retry a mutation only with its original idempotency key. |
| 429 | `rate_limited` | Live request-rate limit, separate from account lock; preserve `Retry-After`. |
| 500 | `internal_error` | Live unexpected failure; log diagnostics privately, return a safe message/request ID. |
| 503 | `upstream_unavailable` | Live queued sync/provider outage or timeout, with no fabricated successful sync. |

The mock's 422 `storage` means browser storage failed; it is not a live database-error code. Raw Zod exceptions in
older mock commands must become normalized 422 `validation` responses. Do not copy the obsolete uppercase codes
from `backend.md`, or convert wrong credentials into a different code/status than the frontend expects.

## Pagination and adapter composition

Existing paged methods use `{ "items": [], "total": 0, "page": 1, "pageSize": 10 }`.
Reports use pageSize 50; complaints and calendar roster use 10. `page` is a positive integer, defaults to 1,
and clamps to the last existing page (at least 1). Invalid non-integers return 422. Stable ordering adds public ID
as a tie-breaker. Calendar is unusual: `items` contains **one** `AdminAttendanceMonth` with the selected roster slice,
while `total` counts employees, not month objects. Empty roster still returns one month object with empty arrays.
Reports filter by daily `date` or period `from`, not by overlapping period dates.

The current unpaged array and aggregate methods remain complete DTOs in v1: never silently return the first SQL page.
Use indexed/chunked queries internally; no arbitrary history truncation. Before a large-company rollout, add explicit
paged transport and have the adapter drain it or change consumers together under a new contract. Record aggregate
payload size/latency in contract tests. This compatibility cost is intentional for the initial internal deployment.

`admin.execute`, `work.execute` and `me.execute` are **adapter dispatchers**, not arbitrary HTTP command endpoints.
Their discriminant selects the REST action below; strip `kind` from the body. Mutations returning an aggregate
return that aggregate after their transaction. `me.execute(taskStatus)` calls the same status endpoint as
`tasks.setStatus`, then GET `/me` and returns `{ "data": MyData }`; it must not create a second status writer.

## Retry and concurrency contract

- Financial/manual adjustments require `Idempotency-Key` (1–100 trimmed characters), taken from
  `WorkCommand.idempotencyKey`. Store scope `(company, actor, route, key)`, canonical request hash and response.
  Equal retries return the original result; different content returns 409 `conflict`. Lock correction targets;
  opposite linked corrections cannot exceed the original magnitude in aggregate.
  For security requests containing credentials, use a domain-separated server-keyed HMAC-SHA-256 fingerprint,
  never an unkeyed fast hash that would become an offline password/code verifier. Do not retain request bodies.
- The live adapter also generates one stable key per create intent for tasks, leave, meetings, complaint send,
  increments, reset requests, 2FA resets, rule creation and sync requests. Preserve it across network/CSRF retries;
  regenerate only for an intentional new action. IDs and natural unique constraints provide additional protection.
- PUT drafts/settings and PATCH task date/status are replacement operations. Use a stable key on transport retries.
  `If-Match`/ETag may protect draft edits; a stale revision gives 409 `conflict`, not silent overwrite.
- Leave and KPI decisions lock the row. Exact status/reason retries return the saved decision; conflicting decisions
  return 409. KPI approval locks the payroll month and inserts one ledger entry under a unique candidate key.
- Stop/admin-end break returns its original saved end when already ended. Start is protected by one-active-per-employee;
  replay of a successful start key returns that start, a fresh competing start returns 409.
- Daily/period submit returns its immutable snapshot on repeat. Generate-period returns an existing submitted report,
  or the existing draft unless `regenerate: true`. Notifications/outbox deliveries have unique recipient/event keys.
- Finalization is naturally unique per company/month. Preserve the mock's 422 `validation` for an intentional second
  finalization; an exact retry carrying the original key replays success before checking that transition.
- Security operations cannot replay plaintext codes from durable idempotency response storage. Replayed successful
  verification never consumes another code. Lost one-time code displays require explicit reissue, invalidating the
  previous generation; do not silently generate on GET or retain raw codes to make GET replayable.

## Method-to-endpoint inventory

Each row names a current ApiClient call or command variant. Request JSON examples and complete response schemas
are defined below; `{}` means no action fields, and `none` means no body. Query example objects are URL query
parameters, not GET bodies. All protected rows share the access/error rules above; group validations follow the table.

| ApiClient method / variant | HTTP | Path | Access | Request JSON / query | Response JSON DTO | Rules |
| --- | --- | --- | --- | --- | --- | --- |
| `auth.me` | GET | `/auth/me` | P/O/S | `none` | [SessionUser](#json-sessionuser) | Auth; 401 -> null only here |
| `auth.login` | POST | `/auth/login` | P | [LoginInput](#json-logininput) | [SessionUser](#json-sessionuser) | Auth: password -> challenge, never done |
| `auth.logout` | POST | `/auth/logout` | O/S | `{}` | `void` | Auth: revoke session and challenge |
| `auth.changePassword` | POST | `/auth/password` | O:new_password | `{"newPassword":"Example@Pass8"}` | [SessionUser](#json-sessionuser) | Auth: -> two_factor_setup |
| `auth.twoFactorSetup` | GET | `/auth/two-factor/setup` | O:two_factor_setup | `none` | [TwoFactorSetup](#json-twofactorsetup) | Auth: private, no-store |
| `auth.confirmTwoFactor` | POST | `/auth/two-factor/confirm` | O:two_factor_setup | `{"code":"123456"}` | [SessionUser](#json-sessionuser) | Auth: TOTP only -> backup_codes |
| `auth.backupCodes` | GET | `/auth/backup-codes` | O:backup_codes | `none` | `string[]` | Auth: consume one-time display, not a reusable code archive |
| `auth.finishOnboarding` | POST | `/auth/onboarding/finish` | O:backup_codes | `{}` | [SessionUser](#json-sessionuser) | Auth: display acknowledged -> done |
| `auth.verifyCode` | POST | `/auth/verify` | O:verify | `{"code":"AB12-CD34","trustDevice":false}` | [SessionUser](#json-sessionuser) | Auth: TOTP or a current backup code -> done |
| `auth.requestPasswordReset` | POST | `/auth/password-reset-requests` | P | `{"username":"example.user"}` | `void` | Auth: generic response, notify admin privately |
| `settings.get` | GET | `/admin/settings/company` | A | `none` | [CompanySettings](#json-companysettings) | Settings safe subset |
| `shell.status` | GET | `/admin/shell/status` | A | `none` | [ShellStatus](#json-shellstatus) | Admin only, employee shell does not call |
| `shell.notifications` | GET | `/notifications` | S | `none` | [AppNotification[]](#json-appnotification) | Own recipient only |
| `shell.markNotificationsRead` | POST | `/notifications/read-all` | S | `{}` | [AppNotification[]](#json-appnotification) | Mark visible own IDs atomically; later arrivals stay unread |
| `departments.list` | GET | `/admin/departments` | A | `none` | [Department[]](#json-department) | People |
| `departments.save` | POST | `/admin/departments` | A | `{"name":"Studio"}` | [Department](#json-department) | People: create without id |
| `departments.save` | PATCH | `/admin/departments/{id}` | A | `{"name":"Studio"}` | [Department](#json-department) | People: existing id selects path |
| `roles.list` | GET | `/admin/roles` | A | `none` | [JobRole[]](#json-jobrole) | People: job titles, not authorization roles |
| `roles.save` | POST | `/admin/roles` | A | `{"name":"Designer","departmentId":"dept-1"}` | [JobRole](#json-jobrole) | People: create |
| `roles.save` | PATCH | `/admin/roles/{id}` | A | `{"name":"Designer","departmentId":"dept-1"}` | [JobRole](#json-jobrole) | People: edit |
| `dashboard.get` | GET | `/admin/dashboard` | A | `none` | [DashboardData](#json-dashboarddata) | Dashboard |
| `employees.list` | GET | `/admin/employees` | A | `none` | [Employee[]](#json-employee) | People: no credentials |
| `employees.get` | GET | `/admin/employees/{id}` | A | `none` | [Employee](#json-employee) | 404 -> null after authorization |
| `employees.save` | POST | `/admin/employees` | A | [EmployeeInput](#json-employeeinput) + optional `tempPassword` | [Employee](#json-employee) | People: provision profile + login; see credential handoff |
| `employees.save` | PATCH | `/admin/employees/{id}` | A | [EmployeeInput](#json-employeeinput) | [Employee](#json-employee) | People: editingId and body id must agree |
| `employees.usernameAvailable` | GET | `/admin/employees/username-available` | A | `{"username":"example.user","excludeId":"IA-1024"}` | `boolean` | People: validate excludeId within tenant |
| `points.listForEmployee` | GET | `/employees/{employeeId}/points` | A/own E | `{"month":"2026-11"}` | [PointEntry[]](#json-pointentry) | Applied ledger only; foreign own ID -> 404 |
| `attendance.listForEmployee` | GET | `/employees/{employeeId}/attendance` | A/own E | `{"month":"2026-11"}` | [AttendanceRecord[]](#json-attendancerecord) | Effective attendance, not calendar wrapper |
| `salary.breakdown` | GET | `/employees/{employeeId}/salary` | A/own E | `{"month":"2026-11"}` | [SalaryBreakdown](#json-salarybreakdown) | Payroll; 404 -> null |
| `admin.get` | GET | `/admin` | A | `none` | [AdminData](#json-admindata) | Aggregate, mask secrets, retain compatibility fields |
| `admin.execute:settings` | PUT | `/admin/settings` | A | [AdminSettings](#json-adminsettings) | [AdminData](#json-admindata) | Settings; masked stellarKey means keep existing secret |
| `admin.execute:increment` | POST | `/admin/employees/{employeeId}/increments` | A | `{"amount":1000,"effectiveDate":"2026-11-15","reason":"Annual review"}` | [AdminData](#json-admindata) | Payroll increment |
| `admin.execute:finalize` | POST | `/admin/payroll/{month}/finalize` | A | `{}` | [AdminData](#json-admindata) | Closed month only; snapshot once |
| `admin.execute:reply` | POST | `/admin/complaints/{id}/messages` | A | `{"body":"Investigating","internal":true}` | [AdminData](#json-admindata) | Complaints; internal notes never public |
| `admin.execute:reset2fa` | POST | `/admin/employees/{employeeId}/two-factor/reset` | A + recent reauth | `{"reason":"Phone replaced in person"}` | [AdminData](#json-admindata) | Auth: revoke all sessions, codes and TOTP |
| `work.get` | GET | `/admin/work` | A | `none` | [WorkData](#json-workdata) | Aggregate; approved ledger and canonical events |
| `work.execute:sync` | POST | `/admin/attendance/sync` | A | `{}` | [SyncReceipt](#json-syncreceipt) | Sync: 202 -> poll status -> GET /admin/work |
| `work.execute:overtime` | POST | `/admin/overtime/decision` | A | `{"ids":["ot-1"],"status":"approved"}` | [WorkData](#json-workdata) | Overtime; time approval never applies KPI directly |
| `work.execute:rule` | POST | `/admin/kpi/rules` | A | [KpiRule](#json-kpirule) | [WorkData](#json-workdata) | Rules: empty/new id creates |
| `work.execute:rule` | PUT | `/admin/kpi/rules/{id}` | A | [KpiRule](#json-kpirule) | [WorkData](#json-workdata) | Rules: existing id, new version |
| `work.execute:deleteRule` | DELETE | `/admin/kpi/rules/{id}` | A | `none` | [WorkData](#json-workdata) | Archive rule, retain versions/candidates/ledger |
| `work.execute:manual` | POST | `/admin/points/manual` | A | [ManualPointsInput](#json-manualpointsinput) | [WorkData](#json-workdata) | Required Idempotency-Key from command |
| `me.get` | GET | `/me` | E | `none` | [MyData](#json-mydata) | Own aggregate plus public projections only |
| `me.execute:taskStatus` | PATCH | `/me/tasks/{id}/status` | E | `{"status":"done"}` | [WorkTask](#json-worktask) | Alias: adapter GET /me then returns MyCommandResult |
| `me.execute:saveComplaintDraft` | PUT | `/me/complaint-draft` | E | [ComplaintInput](#json-complaintinput) | [MyCommandResult](#json-mycommandresult) | Complaint draft permits empty subject/body |
| `me.execute:sendComplaint` | POST | `/me/complaints` | E | [ComplaintInput](#json-complaintinput) | [MyCommandResult](#json-mycommandresult) | Complaints: commit complaint, clear draft, notify once |
| `me.execute:changePassword` | POST | `/me/password` | E | `{"current":"Old@Pass8","next":"New@Pass9"}` | [MyCommandResult](#json-mycommandresult) | Auth: real password hash, revoke other sessions |
| `me.execute:moveAuthenticator` | POST | `/me/security/authenticator/move` | A/E | `{"code":"ABCD-EFGH"}` (or `{}` with recent reauth) | [MyCommandResult](#json-mycommandresult) (admin: `{"data": AdminData}`) | Change authenticator: a current backup code, not consumed, no password; wrong/expired/replaced code 422 `invalid_code`, 10/min/IP and 5-failure lock like verify; audited. Session moves to `two_factor_setup` (setup/QR/confirm/backup-codes/finish); old authenticator works until the new TOTP is confirmed; confirm issues 8 new backup codes (old set invalid) and signs out other sessions |
| `me.execute:regenerateBackupCodes` | POST | `/me/security/backup-codes/regenerate` | E | `{}` | [MyCommandResult](#json-mycommandresult) | Recent reauth; backupCodes property returned exactly once |
| `tasks.mine` | GET | `/me/tasks` | E | `none` | [WorkTask[]](#json-worktask) | Tasks |
| `tasks.create` | POST | `/me/tasks` | E | [TaskInput](#json-taskinput) | [WorkTask](#json-worktask) | Tasks: owner derived |
| `tasks.reschedule` | PATCH | `/me/tasks/{id}/date` | E | `{"due":"2026-11-12"}` | [WorkTask](#json-worktask) | Tasks: open only, today/future |
| `tasks.setStatus` | PATCH | `/me/tasks/{id}/status` | E | `{"status":"done"}` | [WorkTask](#json-worktask) | Tasks: stable completion event |
| `kpi.candidates` | GET | `/admin/kpi/candidates` | A | [KpiQuery](#json-kpiquery) | [KpiCandidate[]](#json-kpicandidate) | KPI; filter status/employee/month |
| `kpi.mine` | GET | `/me/kpi/candidates` | E | `{"month":"2026-11"}` | [KpiCandidate[]](#json-kpicandidate) | Own candidates only |
| `kpi.decide` | POST | `/admin/kpi/candidates/{id}/decision` | A | [DecisionInput](#json-decisioninput) | [KpiCandidate](#json-kpicandidate) | KPI transaction; rejection reason required |
| `leave.mine` | GET | `/me/leave` | E | `none` | [LeaveRequest[]](#json-leaverequest) | Leave: newest requestedAt first |
| `leave.apply` | POST | `/me/leave` | E | [LeaveInput](#json-leaveinput) | [LeaveRequest](#json-leaverequest) | Leave: PL only, owner derived |
| `leave.list` | GET | `/admin/leave` | A | [LeaveQuery](#json-leavequery) | [LeaveRequest[]](#json-leaverequest) | Leave: month intersection filter |
| `leave.decide` | POST | `/admin/leave/{id}/decision` | A | [DecisionInput](#json-decisioninput) | [LeaveRequest](#json-leaverequest) | Leave: exact retry safe |
| `calendar.mine` | GET | `/me/attendance` | E | `{"month":"2026-11"}` | [AttendanceMonth](#json-attendancemonth) | Calendar |
| `calendar.list` | GET | `/admin/attendance` | A | [CalendarQuery](#json-calendarquery) | [Page&lt;AdminAttendanceMonth&gt;](#json-pageadminattendancemonth) | Calendar: month required; total counts roster |
| `meetings.mine` | GET | `/me/meetings` | E | [DateRange](#json-daterange) | [MeetingEntry[]](#json-meetingentry) | Meetings: earliest startAt first |
| `meetings.save` | POST | `/me/meetings` | E | [MeetingInput](#json-meetinginput) | [MeetingEntry](#json-meetingentry) | Meetings: create without id |
| `meetings.save` | PATCH | `/me/meetings/{id}` | E | [MeetingInput](#json-meetinginput) | [MeetingEntry](#json-meetingentry) | Meetings: old and new dates both unlocked |
| `meetings.list` | GET | `/admin/meetings` | A | `{"employeeId":"IA-1024","from":"2026-11-01","to":"2026-11-10"}` | [MeetingEntry[]](#json-meetingentry) | View only; unknown employee -> 404 |
| `breaks.mine` | GET | `/me/breaks` | E | [DateRange](#json-daterange) | [BreakEntry[]](#json-breakentry) | Breaks: filter by Dhaka start date |
| `breaks.active` | GET | `/me/breaks/active` | E | `none` | [BreakEntry/null](#json-breakentry) | Breaks: caller active only |
| `breaks.start` | POST | `/me/breaks/start` | E | `{}` | [BreakEntry](#json-breakentry) | Breaks: no client timestamp/duration |
| `breaks.stop` | POST | `/me/breaks/{id}/stop` | E | `{}` | [BreakEntry](#json-breakentry) | Breaks: repeat returns original end |
| `breaks.listActive` | GET | `/admin/breaks/active` | A | `none` | [BreakEntry[]](#json-breakentry) | All company active breaks, start order |
| `breaks.list` | GET | `/admin/breaks` | A | [DateRange](#json-daterange) | [BreakEntry[]](#json-breakentry) | Range, view only |
| `breaks.end` | POST | `/admin/breaks/{id}/end` | A | `{"reason":"Reviewed extended break"}` | [BreakEntry](#json-breakentry) | Trimmed reason 1-500, server end only |
| `complaints.listPublic` | GET | `/complaints` | E | [ComplaintQuery](#json-complaintquery) | [Page&lt;PublicComplaint&gt;](#json-publiccomplaint) | Every company complaint, sanitized first |
| `complaints.getPublic` | GET | `/complaints/{id}` | E | `none` | [PublicComplaint](#json-publiccomplaint) | Not restricted to author/tagged |
| `complaints.mentionAccounts` | GET | `/accounts/mentions` | S | `none` | [MentionAccount[]](#json-mentionaccount) | Minimal directory, no payroll/contact data |
| `complaints.setStatus` | PATCH | `/admin/complaints/{id}/status` | A | `{"resolution":"resolved","validity":"valid"}` | [Complaint](#json-complaint) | Independent dimensions; no-op no audit/notice |
| `reports.dailyDraft` | GET | `/me/reports/daily/{date}/draft` | E | `none` | [DailyReportV2](#json-dailyreportv2) | Reports: current source time; submitted returns frozen |
| `reports.saveDailyDraft` | PUT | `/me/reports/daily` | E | [DailyDraftInput](#json-dailydraftinput) | [DailyReportV2](#json-dailyreportv2) | Reports: date unique; no write to submitted |
| `reports.submitDaily` | POST | `/me/reports/daily/{id}/submit` | E | `{}` | [DailyReportV2](#json-dailyreportv2) | Reports: immutable snapshot and KPI proposal together |
| `reports.generatePeriod` | POST | `/me/reports/periods/generate` | E | `{"kind":"weekly","from":"2026-11-02","regenerate":false}` | [PeriodReport](#json-periodreport) | Period: closed only, on-demand plus scheduled |
| `reports.savePeriodDraft` | PUT | `/me/reports/periods/{id}` | E | [PeriodDraftInput](#json-perioddraftinput) | [PeriodReport](#json-periodreport) | Seven distinct sections; submitted -> 409 validation |
| `reports.submitPeriod` | POST | `/me/reports/periods/{id}/submit` | E | `{}` | [PeriodReport](#json-periodreport) | Reviewed, current sources, incomplete acknowledged |
| `reports.mine` | GET | `/me/reports` | E | [ReportQuery](#json-reportquery) | [Page&lt;EmployeeReport&gt;](#json-dailyreportv2) | Own drafts + submissions, ignore foreign owner filter |
| `reports.list` | GET | `/admin/reports` | A | [ReportQuery](#json-reportquery) | [Page&lt;EmployeeReport&gt;](#json-dailyreportv2) | Submitted only, no draft expansion |
| `reports.get` | GET | `/reports/{id}` | S | `none` | [EmployeeReport](#json-dailyreportv2) | Owner or admin of submitted report; else 404 |
| `productivity.mine` | GET | `/me/productivity` | E | `{"period":"weekly"}` | [ProductivityScore](#json-productivityscore) | v1 complete days through yesterday |
| `productivity.details` | GET | `/admin/employees/{employeeId}/productivity` | A | `{"period":"monthly"}` | [ProductivityScore](#json-productivityscore) | Private numerical inputs, admin only |
| `productivity.leaderboard` | GET | `/leaderboards/productivity` | S | `{"period":"all"}` | [ProductivityRank[]](#json-productivityrank) | Public identities/totals only; no source inputs |

Inventory: **71 current methods**, **89 dispatch/path mappings**, **88 distinct method/path endpoints**.

## Validation by group

**Auth.** Username trimmed/lowercase, password nonempty at login. New passwords follow
`lib/auth/password-rules.ts`: at least 8 characters, one uppercase ASCII letter, digit and non-alphanumeric/non-space
symbol; replacement must differ from the existing password. Confirm matching is a client form check; the API takes
one new password. First-login change requires the password-verified challenge, not a fully authenticated session.
TOTP is six digits, RFC 6238 SHA-1/30-second/6-digit Google Authenticator compatible, with a small clock-skew window
and a consumed time-step guard. Setup accepts TOTP only. Backup format is four uppercase alphanumerics, hyphen,
four alphanumerics; trim and uppercase, verify a hash and consume it atomically. Issue exactly eight unique random codes.
Five wrong password or verification attempts lock the account/challenge for 15 minutes, with durable per-identifier
counters and independent IP throttles; no global counter shared by all accounts. Challenge expires after 10 minutes.
**Backup-code lifetime.** A set of eight is valid until the same Dhaka date and time five calendar years after it
was issued (29 February → 28 February); at or after that instant every code is refused. A successful use neither
consumes a code nor moves the expiry, and is audited as `credentials.backup_code_used` with `context` and `setId`,
never the code. Issuing a new set (regenerate, reissue, authenticator setup/move) or an admin 2FA reset stops every
earlier code at once. Codes consumed by earlier one-use releases stay refused.

TOTP and backup-code failures use the same account verify counter across challenges/modes; setup/reauth also enforce
bounded failure handling (the mock's setup confirmation currently does not count failures).
`remember` and `trustDevice` are accepted booleans for compatibility but **do not bypass TOTP on any login**.
Keep the prior 120-minute inactivity timeout as the initial session policy; persistent session duration is an owner question.
Reset requests take a nonempty username, always return 204 with indistinguishable timing/content, and do not disclose
whether it exists. Step/state checks run before checking submitted codes.

**People.** `EmployeeInput` is exactly the schema in `lib/schemas/people.ts`: id `^IA-\d{4}$`, name 1–80,
username `^[a-z0-9.]+$`, existing department/role, real joining date, baseSalary 0–10,000,000, fingerprintId up to 50,
reportsTo empty or existing other employee, workingHours 1–24, valid office times with end after start and workingHours
not exceeding that span, integer graceMinutes 0–60, weeklyOff 1–6 weekday values, status `active`/`on_leave`.
Deduplicate weeklyOff. Username is globally unique for username-only login; employee code is unique within company.
Department and job-role names are trimmed, 1–80, case-insensitively unique within company; a job role carries its
departmentId. Match the current schema: it validates department and role existence independently, not that their
department IDs agree. Admin authorization role cannot be changed using a job title or employee payload.
Duplicates/reference errors stay 422 `validation`; a foreign route resource is 404. The database arbitrates races.

**Settings.** `settingsSchema` requires name 1–80, phone <=30, address <=250, timezone `Asia/Dhaka`, currency `BDT`,
valid start/end, grace 0–60, latesPerDeduction integer 1–31, salaryDayDivisor exactly 30, pointValue integer 1–10,000,
boolean lateKpiEnabled/notification toggles, syncInterval one of 1/5/10/15/30, nonempty stellarKey.
The defaults remain 3 lates and 100 BDT per point; the existing settings permit changes to the threshold and point value.
Live `stellarKey` is a masked keep-existing marker, never a secret echo; replacement uses the supplemental integration
endpoint. Updating late policy updates the linked late rule's version/threshold/enabled flag for future source events,
without replaying reviewed events or changing finalized payroll.

**Tasks.** `ownTaskSchema`: title trimmed 1–150, optional client <=80/note <=1,000, priority low/medium/high,
bucket today/upcoming. Today forces the server's business date; upcoming requires a strictly future date.
Reschedule requires today/future and a non-done owned task; completed reschedule is 409 `conflict`.
Status is pending/in_progress/done/blocked. Reopening is allowed, but the stable first-completion event is never recreated;
the original due date remains authoritative for automatic early/overdue proposals. No admin create/assign/status endpoint.

**Rules/KPI/overtime/manual points.** Mirror `lib/schemas/work.ts` and `lib/logic/kpi.ts`:
rule name 1–100, threshold 0–10,000, integer magnitude points 1–100, integer maxPerDay 1–100, existing department IDs,
and the typed event/condition pairing. A rule has one condition, not a compound condition list. Late/early threshold is
strict `>`; all other thresholds use `>=`. `maxPerDay` caps **absolute proposed points**, not event count, including rejected
candidates. Approved-hours/overdue units use floor(value); other matches use one unit. Persist the first evaluation of
each source event even when no rule matches, so later edits cannot re-evaluate old events.
KPI filter month is valid YYYY-MM; decision is approved/rejected, optional trimmed reason <=1,000, required on rejection.
Approving into a finalized event month gives 409 `conflict`; rejection remains allowed. Snapshot rule/version/value.
Manual magnitude 1–100 integer, direction reward/deduct, reason trimmed 1–200, notify boolean. Target employee exists;
linked original is the same employee, opposite sign, and total linked correction magnitudes never exceed its magnitude.
Use current server business date, not a supplied backdate. Overtime IDs are distinct existing company records and status
approved/rejected. A previously decided row stays unchanged as in the mock. Full hours accumulate per employee/day,
up to three proposed points; time approval is separate from KPI approval. Batch decisions commit all-or-nothing in live.

**Leave/calendar.** `leaveSchema`: real inclusive dates, to >= from, trimmed reason 1–1,000, PL only. Match
`leaveConflict`: fewer than 366 expanded dates (max 365 per request), at least one scheduled day, no overlapping pending
or approved range, no check-in on affected scheduled dates, no finalized affected month. This is a per-request bound,
not an annual allowance. Overlap/finalized gives 409 `conflict`; bad range/no-workdays/punch conflict gives 422 `validation`.
Rejected ranges can be reapplied. Rejection reason required, <=1,000. Calendar month must be real YYYY-MM;
admin query includes month plus departmentId/search/page. Pre-joining, Off, PL, then future/missing/actual record is the
display precedence. Missing historical records are not fabricated absences. At live decision time recheck punches and
finalization under locks; the mock lacks that race protection. No edit/withdraw/reverse API is planned here.

**Meetings/breaks.** Real range/date and HH:mm values; meeting title trimmed 1–200, note <=1,000, end > start,
same day, no future end/pre-joining, wholly inside attendance (today may end at server now). Edit on either an old or new
submitted daily-report date returns 409 `conflict`. Match the finished code: overlapping meetings/breaks warn in the UI;
save is allowed and time is unioned/clipped, not double-counted. Admin is view-only. Break start requires today's check-in,
no checkout/PL, and not currently in a recorded meeting. One active break, no client times. Admin end reason 1–500.
Range lists filter by the break's Dhaka **start date**, whereas report/time calculations fetch every overlapping interval,
including a break starting the previous day. One-hour reminder is once at >=3,600 seconds, without auto-stop.

**Complaints.** Categories exactly Tools & access / Facilities / Workplace / Salary / Other. Subject trimmed 1–120,
body 1–2,000, taggedIds array, hideName boolean. Draft permits empty subject/body with the same maximum lengths.
Clean tags to unique known company account IDs, omit self, notify active recipients only. Keep `taggedIds`, not the
spec's proposed `taggedAccountIds`. Employee IDs identify employee mentions; admin usernames identify admins.
Every E caller may read every company complaint. Sanitize before search/paging/counting/serialization: hidden author
identity is absent at all nesting levels; internal messages and their existence/count are absent. Associate message authors
by immutable user ID internally, not by the mock's display-name comparison. Admin reply body 1–2,000 and internal boolean.
Resolution review/resolved/unsolved and validity unassessed/valid/invalid are independent; all nine combinations work.
Status no-op creates no event/notification. Unresolved count is review + unsolved, regardless of validity.

**Daily/period reports.** `dailyDraftSchema`: valid date, at most 50 items in each list, item id <=120, text <=500,
optional valid dueDate, optional owned taskId, note trimmed <=1,000. Clean lists by trimming text/dropping blanks and
stabilizing duplicate IDs as `cleanItems` does. Date <= today and >= joining; entire empty report cannot submit unless
it has a note. One daily per owner/date. Draft times refresh; submission snapshots times, names/role/username, schedule
and deduplicated task counts exactly once. Any running break starting on/before the report date blocks submission.
Late is submitted on a later Dhaka date; missing is a derived history status, not a fourth stored report status.
Closed Mon–Sun week/month only; at least one submitted daily source. Monthly uses daily sources directly.
Seven unique sections: totals/done/upcoming/meetings/time/highlights/risks; heading trimmed 1–100; <=200 lines per
section, <=2,000 characters per line. Review required; acknowledge missing coverage; changed daily source set requires
regeneration, not merely checking the incomplete box. Frozen submissions return unchanged on retry; no extra KPI for
weekly/monthly. Employee mine overrides any employeeId query to the caller, matching the code; foreign task/report IDs
give 404. Admin sees submissions only. No PDF upload/download endpoint exists in the current contract.

**Payroll/productivity/dashboard.** Increment amount positive integer <=1,000,000, reason 1–200, effectiveDate not in
a closed month; no salary proration. Finalization only for a closed, not previously finalized month. Preview rows derive
from the applied ledger, attendance and increments; the immutable final snapshot wins thereafter. Productivity period
weekly/monthly/all only. No caller-supplied score or calculated input is accepted. See the exact formula and period
boundaries in [the plan](backend-plan.md#server-owned-rules). Dashboard uses canonical attendance and applied points,
30 chart dates, yesterday comparisons and rolling 7-day overtime; missing comparison history is null.

## Supplemental live endpoints and integration gaps

B7 implementation: supplemental `GET /api/v1/me/salary?month=YYYY-MM` is employee-only and
returns the same SalaryBreakdown as the own employee route; other owner filters cannot widen access.
Both salary reads default an omitted month to the current Dhaka month. Increment and finalization
mutations currently return only `{increments,finalized}`, the payroll slice of AdminData, until the
B11 aggregate exists. The compatibility inventory below remains the original ApiClient surface.

These are required backend/security/operations additions, **not claims that ApiClient already has these methods**.
They are counted separately from the 88 compatibility endpoints.

| HTTP | Path | Access | Request JSON | Response JSON | Purpose |
| --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/auth/csrf` | P | none | 200 `{csrfToken}`, cookies; `no-store` | CSRF bootstrap. The client sends the body token as `X-XSRF-TOKEN`, keeps it in memory and refreshes it after login. |
| POST | `/api/v1/admin/employees/{id}/temporary-password` | A + recent reauth | `{"temporaryPassword":"Example@Pass8","reason":"In-person handoff"}` | 204 | Set hash/force change, revoke old sessions/challenges/TOTP setup as appropriate; never echo password. |
| POST | `/api/v1/auth/reauthenticate` | S | `{"currentPassword":"Example@Pass8","code":"123456","purpose":"backup_codes"}` | 204 + short session grant | Verify password and TOTP/current backup code, grant purpose-bound step-up for 5 minutes. No bearer token. With `TWO_FACTOR_ENABLED=false`, `code` is omitted and the password alone grants the step-up. |
| GET | `/api/v1/auth/two-factor/qr` | O:two_factor_setup | none | private `image/svg+xml` | Real scannable QR generated locally from the setup URI; no third-party QR service. |
| POST | `/api/v1/auth/backup-codes/reissue` | O:backup_codes | `{"code":"123456"}` | 204 | Explicit confirmed replacement after lost one-time display; TOTP proof, invalidate all old codes. |
| PUT | `/api/v1/admin/integrations/stellar` | A + recent reauth | `{"account":"provider-account","credential":"write-only-secret"}` | `{"configured":true}` | Settings → Stellar API "Save credential" (after "Confirm it's you"). Fernet-encrypted, never read back; `sync_stellar` and queued syncs prefer the saved account/credential over `.env`. The RAMS client itself is still unimplemented (vendor API unconfirmed). |
| POST | `/api/v1/admin/settings/logo` | A | multipart `file` | `{"companyName":"Istiak Ads","logoVersion":"3f9c0e1a2b4d5c6e"}` | B17-2. PNG/JPEG/WEBP judged by file bytes (SVG refused), ≤ 1 MB, square, 256-4096 px; else 422 naming the rule. Company-scoped, audited `settings.logo_replaced`. |
| DELETE | `/api/v1/admin/settings/logo` | A | none | `{"companyName":"Istiak Ads","logoVersion":null}` | Back to the built-in logo; audited `settings.logo_removed`. |
| GET | `/api/v1/company/branding` | S | none | `{"companyName":"Istiak Ads","logoVersion":null}` | Sidebar/top bar/tab icon/PDF branding for any signed-in user. |
| GET | `/api/v1/company/logo?v={logoVersion}` | S | none | the image bytes | Own company only; `nosniff`, `default-src 'none'`, private 1-year cache (the version changes on every upload); 404 when none. |
| GET | `/api/v1/admin/attendance/sync-status` | A | `{"id":"sync-public-id"}` query | [SyncStatus](#json-syncstatus) | Poll queued sync without making GET trigger a sync. |
| GET | `/api/v1/health` | P, throttled | none | `{"status":"ok"}` | Liveness only; no database/server/version/tenant details. Readiness checks stay private. |

B14 also records the method/path combinations that are already built but were absent from the
original 96-row inventory. These are supplemental implementation facts, not new ApiClient methods:

| HTTP | Path | Access | Request JSON | Response JSON | Purpose |
| --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/me/salary` | E | `{"month":"2026-11"}` | [SalaryBreakdown](#json-salarybreakdown) | Own salary slice. |
| GET | `/api/v1/me/points` | E | `{"month":"2026-11"}` | [PointEntry[]](#json-pointentry) | Own applied ledger. |
| GET | `/api/v1/me/overtime` | E | none | [OvertimeEntry[]](#json-overtimeentry) | Own overtime rows. |
| POST | `/api/v1/me/overtime` | E | `{"date":"2026-11-10"}` | `OvertimeEntry[]` | Request overtime for a recorded day. |
| GET | `/api/v1/notifications/unread-count` | S | none | `{"unread":2}` | Shell badge count. |
| POST | `/api/v1/notifications/{id}/read` | S | `{}` | [AppNotification[]](#json-appnotification) | Mark one received notice read. |
| GET | `/api/v1/admin/complaints` | A | none | [AdminData](#json-admindata) | Admin complaints view. |
| GET | `/api/v1/admin/overtime` | A | `{"month":"2026-11"}` | [WorkData](#json-workdata) | Overtime approval list. |
| GET | `/api/v1/leaderboards/kpi` | S | none | `KpiLeaderboardEntry[]` | KPI leaderboard slice. |
| GET | `/api/v1/admin/tasks` | A | none | [WorkTask[]](#json-worktask) | Admin task list. |
| POST | `/api/v1/admin/tasks` | A | [TaskInput](#json-taskinput) | `WorkTask[]` | Create task. |
| PUT | `/api/v1/admin/tasks` | A | [TaskInput](#json-taskinput) | `WorkTask[]` | Replace task. |
| PATCH | `/api/v1/admin/tasks` | A | [TaskInput](#json-taskinput) | `WorkTask[]` | Edit task. |
| DELETE | `/api/v1/admin/tasks` | A | none | `WorkTask[]` | Delete task. |
| GET | `/api/v1/admin/tasks/{id}` | A | none | [WorkTask](#json-worktask) | Task detail. |
| POST | `/api/v1/admin/tasks/{id}` | A | [TaskInput](#json-taskinput) | `WorkTask[]` | Create/replace by id. |
| PUT | `/api/v1/admin/tasks/{id}` | A | [TaskInput](#json-taskinput) | `WorkTask[]` | Replace by id. |
| PATCH | `/api/v1/admin/tasks/{id}` | A | [TaskInput](#json-taskinput) | `WorkTask[]` | Edit by id. |
| DELETE | `/api/v1/admin/tasks/{id}` | A | none | `WorkTask[]` | Delete by id. |
| DELETE | `/api/v1/me/tasks/{id}` | E | none | [MyCommandResult](#json-mycommandresult) | Own task deletion. |
| POST | `/api/v1/admin/meetings` | A | `MeetingInput` | `WorkData` | Create meeting. |
| PUT | `/api/v1/admin/meetings` | A | `MeetingInput` | `WorkData` | Replace meeting. |
| PATCH | `/api/v1/admin/meetings` | A | `MeetingInput` | `WorkData` | Edit meeting. |
| DELETE | `/api/v1/admin/meetings` | A | none | `WorkData` | Delete meeting. |
| GET | `/api/v1/admin/kpi/rules` | A | none | [KpiRule[]](#json-kpirule) | Rule list. |
| GET | `/api/v1/admin/settings` | A | none | [AdminSettings](#json-adminsettings) | Safe settings for the admin page. |
| GET | `/api/v1/me/complaint-draft` | E | none | [MyCommandResult](#json-mycommandresult) | Reload the saved complaint draft. |
| POST | `/api/v1/assistant/chat` | A, E | `{"conversationId":"<uuid>","message":"text"}` | `text/event-stream` | Iris answer streamed word by word; both messages stored. |
| GET | `/api/v1/assistant/voice` | A, E | none | `{"enabled":bool,"model":string}` | Local voice capability for the UI. |
| POST | `/api/v1/assistant/transcribe` | A, E | multipart `audio` file, optional `language` (`en`, `bn`, `auto`) | `{"text":string}` | Local faster-whisper transcription; in-memory only. |
| GET | `/api/v1/assistant/conversations` | A, E | none | `IrisConversation[]` | Own chats only; pinned first (newest pin), then updatedAt descending (max 50). |
| GET | `/api/v1/assistant/conversations/{id}` | A, E | none | `IrisConversation` with `messages` | Own chat detail; 404 for anyone else's. |
| PATCH | `/api/v1/assistant/conversations/{id}` | A, E | `{"title"?:string,"pinned"?:bool}` | `IrisConversation` | Own chats only (others return 404); trimmed title 1-80 chars, invalid returns 422; normal write throttle. |
| DELETE | `/api/v1/assistant/conversations/{id}` | A, E | none | `void` (204) | Delete an own chat. |

Total planned HTTP surface: **96 distinct endpoints** (88 compatibility + 8 supplemental). B14
adds 27 already-built method/path combinations, so the tables above now document 125 combinations;
the 96-endpoint compatibility baseline is unchanged.

Credential handoff (B17-1, resolved): POST employees accepts an optional `tempPassword` beside
[EmployeeInput](#json-employeeinput) (create only; PATCH rejects it with 422). With it, user/profile/credential creation is
atomic, only the Argon2 hash is stored, and the first sign-in enters `new_password` then `two_factor_setup`; without it
the login stays credential-pending with an unusable hash. The Add Employee form sends the login-slip password. Admins
re-issue one through the supplemental `temporary-password` endpoint ("Reset password" on the employee edit screen).

Recent re-check (B17-1, resolved): the frontend's single "Confirm it's you" dialog posts `/auth/reauthenticate`
(password + TOTP or a current backup code) before every grant-gated action: `regenerateBackupCodes` (`backup_codes`),
admin `temporary-password` and admin `two-factor/reset` (`credential_admin`). Grants are one-use and last 5 minutes;
gated endpoints return 403 `forbidden` without one. Move-authenticator keeps the backup-code body in the UI (the `{}` +
`authenticator_move` grant form remains server-side only); it completes a new TOTP challenge before replacing the old
secret, and back out/expiry leaves the old authenticator intact. Admin reset revokes it immediately and requires
reprovisioning. `PUT /admin/integrations/stellar` also needs `credential_admin`; since B17-2 Settings → Stellar API
uses the same dialog.

Settings page (B17-2): each card saves only its own fields (PUT `/admin/settings` with the server's values for every
other field). `syncInterval` is still accepted and stored but nothing schedules syncs from it, so the page no longer
shows it. Notification toggles are enforced server-side: `points` gates the manual-points notification, `complaints`
gates complaint tags and status updates, `overtime` gates the new overtime-decision notification.

Sync transport: POST sync returns 202 `{"id":"sync-public-id","status":"queued"}` ([SyncReceipt](#json-syncreceipt));
a new run is queued, while a replayed `Idempotency-Key` or an already active run returns the existing receipt at its
current status. Poll the status endpoint returning
`{"id":"sync-public-id","status":"succeeded","lastSyncAt":"2026-11-10T05:30:00.000Z","inserted":12,"duplicates":2,"unmapped":0}`
([SyncStatus](#json-syncstatus); status queued/running/succeeded/failed, optional safe error). On success fetch
`/admin/work` to resolve `work.execute` as WorkData. Failed/expired requests reject with the normalized error; the UI
must say queued/pending, not the mock's immediate “sync completed”. Store last successful sync, not the time a button
was clicked.

### B14 request-rate limits

Authenticated business traffic is limited per user in four independent scopes: safe reads 120/minute, writes
30/minute, `POST /api/v1/admin/attendance/sync` 1/minute (plus one active queued/running sync per company), and
`POST /api/v1/assistant/chat` 20/minute.
The cache key includes company and user ID, so accounts do not share an allowance. The first excess request returns the
existing `429 rate_limited` envelope with an integer `Retry-After`. Auth, CSRF, health and public
`POST /api/v1/complaints` keep their own rules and are exempt from these business scopes; test settings raise the limits
so route sweeps stay deterministic.

### Iris assistant (B16)

Iris is a read-only assistant. Its prompt contains a short allow-listed context: for an employee, only their own
tasks, attendance, points, salary and reports from `MyData`; for an admin, aggregate `AdminData` / `WorkData` /
dashboard counts. Other people's private fields, complaint author names, credential material, secrets, recovery codes
and access keys are never included. Iris answers in the question's language (English or Bangla), says "I don't know"
when a fact is missing, and never claims to have changed data. Missing `conversationId` starts a new chat; message
bodies are capped at 2000 characters. AI failure streams the fixed sentence `Iris is offline right now` and stores it
as the assistant reply.

`POST /api/v1/assistant/chat` returns `Content-Type: text/event-stream` (`Cache-Control: no-cache`,
`X-Accel-Buffering: no`). Each SSE frame is one JSON object on a `data:` line:

```
data: {"status":"Thinking…"}

data: {"status":"Checking attendance for 2026-11-20…"}

data: {"delta":"Iris "}

data: {"delta":"helps "}

data: {"done":true,"conversationId":"<uuid>","messageId":42,"text":"Iris helps you."}
```

`status` frames are progress lines shown until the first `delta`; they are not part of the answer
and are not stored. Before answering, Iris may call read-only tools (at most 4 rounds; the last
round must answer): admins get `attendance_on_date`, `attendance_summary`, `leave_requests`,
`tasks`, `find_employee` and `payroll_overview`; employees get `my_attendance`, `my_tasks` and
`my_leave_requests`. Tools read through the tenant context only. Admin tools may return
employee names (owner decision, 21 Nov 2026) but never individual salaries or leave reasons;
department salary totals for fewer than 2 people are hidden. Ranges are capped at 62 days and
40 rows. The prompt includes a 14-day calendar so the model never computes weekdays.

`IrisConversation`: `{"id":"<uuid>","title":"New chat","createdAt":"...Z","updatedAt":"...Z",
"pinned":false,"pinnedAt":null,"preview":"short preview","messageCount":2,"lastMessage":"…"}`; detail adds `messages: [{id,role,content,createdAt}]` where `role` is
`user` or `assistant`. All chat routes are private to the signed-in user, regardless of role.

Voice uses local `faster-whisper` only: `WHISPER_ENABLED=false` (default) hides the mic and makes
`GET /api/v1/assistant/voice` report `enabled: false`; `WHISPER_ENABLED=true` loads `WHISPER_MODEL`
(latest verified: `small`) on CPU on the first request. `POST /api/v1/assistant/transcribe` accepts one
multipart `audio` file up to 10 MB and 60 seconds, keeps the bytes in memory, writes no audio to disk,
and returns `{"text":"..."}`. The optional multipart `language` field is `en`, `bn` or `auto`
(missing/empty/`auto` lets Whisper detect the language); any other value returns `422 validation`
with an `errors.language` entry. Decoding is bounded (no cross-window conditioning, one
temperature fallback, output capped by audio length) and output that is mostly neither Latin nor
Bangla script is treated as a hallucination and returned as `{"text":""}`. When `WHISPER_PRELOAD`
is true (default), `GET /api/v1/assistant/voice` also starts loading the model in the background.
Empty/missing/oversized/too-long audio returns `422 validation`;
disabled voice returns `503 voice_disabled` and model failures return `503 voice_unavailable` with a
generic message. Browser text-to-speech is local speech synthesis. The frontend speech-to-text
control may also show a live preview through the browser's Web Speech API (Chrome/Edge send that
audio to the browser vendor's speech service); the server never calls a cloud speech API, and the
final text comes from this endpoint whenever voice is enabled.

## DTO schemas and JSON examples

The following examples are synthetic. Reusable DTO names in the inventory refer to these exact field shapes and the
normative TypeScript declaration snapshot below. Optional fields may be omitted. Arrays may contain zero or more
instances of their element DTO; a paged example wraps the matching list. This avoids repeating an entire aggregate
for every action while specifying both its request JSON and response JSON.

### JSON LoginInput

```json
{
  "username": "example.user",
  "password": "Example@Pass8",
  "remember": false
}
```

### JSON EmployeeInput

```json
{
  "id": "IA-1024",
  "fullName": "Example Employee",
  "username": "example.user",
  "departmentId": "dept-1",
  "roleId": "role-1",
  "joiningDate": "2026-01-01",
  "baseSalary": 32000,
  "fingerprintId": "1024",
  "reportsTo": "",
  "workingHours": 8,
  "officeStart": "10:00",
  "officeEnd": "19:00",
  "graceMinutes": 10,
  "weeklyOff": [
    "fri"
  ],
  "status": "active"
}
```

### JSON Employee

```json
{
  "id": "IA-1024",
  "fullName": "Example Employee",
  "username": "example.user",
  "departmentId": "dept-1",
  "roleId": "role-1",
  "joiningDate": "2026-01-01",
  "baseSalary": 32000,
  "fingerprintId": "1024",
  "reportsTo": "",
  "workingHours": 8,
  "officeStart": "10:00",
  "officeEnd": "19:00",
  "graceMinutes": 10,
  "weeklyOff": [
    "fri"
  ],
  "status": "active",
  "twoFactor": "on",
  "todayStatus": "on_time",
  "avatarTone": "sky"
}
```

### JSON Department

```json
{
  "id": "dept-1",
  "name": "Studio"
}
```

### JSON JobRole

```json
{
  "id": "role-1",
  "name": "Designer",
  "departmentId": "dept-1"
}
```

### JSON SessionUser

```json
{
  "username": "example.user",
  "role": "employee",
  "fullName": "Example Employee",
  "subtitle": "Designer",
  "avatarTone": "sky",
  "employeeId": "IA-1024",
  "firstLogin": false,
  "authStep": "done"
}
```

### JSON TwoFactorSetup

```json
{
  "setupKey": "<grouped Base32 key, restricted setup only>",
  "otpauthUri": "otpauth://totp/IstiakAds:example.user?secret=REDACTED&issuer=IstiakAds"
}
```

### JSON CompanySettings

```json
{
  "name": "Istiak Ads Management",
  "timezone": "Asia/Dhaka",
  "currency": "BDT",
  "officeStart": "10:00",
  "officeEnd": "19:00",
  "pointValue": 100,
  "latesPerDeduction": 3,
  "salaryDayDivisor": 30,
  "graceMinutes": 10
}
```

### JSON AdminSettings

```json
{
  "name": "Istiak Ads Management",
  "timezone": "Asia/Dhaka",
  "currency": "BDT",
  "officeStart": "10:00",
  "officeEnd": "19:00",
  "pointValue": 100,
  "latesPerDeduction": 3,
  "salaryDayDivisor": 30,
  "graceMinutes": 10,
  "phone": "",
  "address": "",
  "lateKpiEnabled": true,
  "syncInterval": 5,
  "stellarKey": "configured",
  "notifications": {
    "points": true,
    "complaints": true,
    "overtime": true
  }
}
```

### JSON ShellStatus

```json
{
  "scannerOnline": true,
  "lastSync": "11:20",
  "openComplaints": 1
}
```

### JSON SyncReceipt

These two supplemental transport DTOs are backend-owned; they are not part of the copied frontend
declaration snapshot. `status` is `queued` for a fresh POST; an idempotent replay or an already active
run returns that run's current status.

```json
{
  "id": "sync-public-id",
  "status": "queued"
}
```

### JSON SyncStatus

```json
{
  "id": "sync-public-id",
  "status": "succeeded",
  "lastSyncAt": "2026-11-10T05:30:00.000Z",
  "inserted": 12,
  "duplicates": 2,
  "unmapped": 0
}
```

`status` is one of `queued`, `running`, `succeeded`, `failed`. `lastSyncAt` is the newest succeeded
sync in the caller's company (or `null` when none exists), not the polled run's timestamp; the legacy
`ShellStatus.lastSync` shows its Dhaka `HH:mm` form. Counts describe the polled run. `error` appears only
on a failed run and carries a safe code.

### JSON AppNotification

```json
{
  "id": "notice-1",
  "title": "Report submitted",
  "body": "A daily report is ready.",
  "when": "Today",
  "read": false
}
```

### JSON PointEntry

```json
{
  "id": "point-1",
  "employeeId": "IA-1024",
  "date": "2026-11-02",
  "points": 2,
  "reason": "Reviewed delivery",
  "source": {
    "kind": "manual",
    "by": "Example Admin"
  },
  "createdAt": "2026-11-02T05:30:00.000Z",
  "createdBy": "example.admin"
}
```

### JSON AttendanceRecord

```json
{
  "employeeId": "IA-1024",
  "date": "2026-11-02",
  "checkIn": "10:00",
  "checkOut": "18:00",
  "status": "on_time",
  "overtimeMinutes": 0
}
```

### JSON SalaryBreakdown

```json
{
  "base": 32000,
  "bonus": 1800,
  "pointDeductions": 500,
  "lateDeductionDays": 1,
  "lateDeductions": 1067,
  "dayRate": 1067,
  "net": 32233
}
```

### JSON PayrollRow

```json
{
  "base": 32000,
  "bonus": 1800,
  "pointDeductions": 500,
  "lateDeductionDays": 1,
  "lateDeductions": 1067,
  "dayRate": 1067,
  "net": 32233,
  "employeeId": "IA-1024",
  "lateDays": 3,
  "pointsEarned": 18,
  "pointsDeducted": 5,
  "paidLeaveDays": 0
}
```

### JSON SalaryIncrement

```json
{
  "id": "inc-1",
  "employeeId": "IA-1024",
  "effectiveDate": "2026-11-15",
  "amount": 1000,
  "reason": "Annual review"
}
```

### JSON TaskInput

```json
{
  "title": "Review campaign",
  "client": "",
  "note": "",
  "priority": "medium",
  "bucket": "upcoming",
  "due": "2026-11-12"
}
```

### JSON WorkTask

```json
{
  "id": "task-1",
  "employeeId": "IA-1024",
  "title": "Review campaign",
  "client": "",
  "priority": "medium",
  "status": "pending",
  "due": "2026-11-12",
  "originalDue": "2026-11-12",
  "createdBy": "IA-1024",
  "createdAt": "2026-11-10T05:30:00.000Z",
  "updatedAt": "2026-11-10T05:30:00.000Z"
}
```

### JSON KpiRule

```json
{
  "id": "rule-1",
  "version": 1,
  "name": "Early delivery",
  "event": "task_completed",
  "condition": "hours_early",
  "threshold": 2,
  "direction": "reward",
  "points": 2,
  "departmentIds": [],
  "maxPerDay": 3,
  "enabled": true
}
```

### JSON ManualPointsInput

```json
{
  "employeeId": "IA-1024",
  "direction": "reward",
  "points": 2,
  "reason": "Reviewed delivery",
  "notify": true
}
```

### JSON DecisionInput

```json
{
  "status": "approved",
  "reason": "Reviewed evidence"
}
```

### JSON KpiQuery

```json
{
  "status": "pending",
  "employeeId": "IA-1024",
  "month": "2026-11"
}
```

### JSON KpiCandidate

```json
{
  "id": "candidate-1",
  "employeeId": "IA-1024",
  "eventId": "event-1",
  "ruleId": "rule-1",
  "ruleVersion": "1",
  "ruleName": "Early delivery",
  "eventDate": "2026-11-02",
  "proposedPoints": 2,
  "reason": "Early delivery",
  "status": "pending",
  "createdAt": "2026-11-02T05:30:00.000Z"
}
```

### JSON OvertimeEntry

```json
{
  "id": "ot-1",
  "employeeId": "IA-1024",
  "date": "2026-11-02",
  "officeEnd": "19:00",
  "checkOut": "20:30",
  "reason": "Campaign delivery",
  "status": "approved",
  "awarded": 0,
  "proposedPoints": 1,
  "kpiStatus": "pending"
}
```

### JSON LeaveInput

```json
{
  "from": "2026-11-16",
  "to": "2026-11-17",
  "reason": "Family appointment"
}
```

### JSON LeaveRequest

```json
{
  "from": "2026-11-16",
  "to": "2026-11-17",
  "reason": "Family appointment",
  "id": "leave-1",
  "employeeId": "IA-1024",
  "type": "paid",
  "status": "pending",
  "requestedAt": "2026-11-10T05:30:00.000Z"
}
```

### JSON LeaveQuery

```json
{
  "month": "2026-11",
  "employeeId": "IA-1024",
  "status": "pending"
}
```

### JSON CalendarQuery

```json
{
  "month": "2026-11",
  "departmentId": "dept-1",
  "search": "Example",
  "page": 1
}
```

### JSON DateRange

```json
{
  "from": "2026-11-01",
  "to": "2026-11-10"
}
```

### JSON MeetingInput

```json
{
  "date": "2026-11-02",
  "title": "Campaign review",
  "startTime": "11:00",
  "endTime": "11:30",
  "note": ""
}
```

### JSON MeetingEntry

```json
{
  "id": "meeting-1",
  "employeeId": "IA-1024",
  "date": "2026-11-02",
  "title": "Campaign review",
  "startAt": "2026-11-02T05:00:00.000Z",
  "endAt": "2026-11-02T05:30:00.000Z",
  "createdAt": "2026-11-02T05:30:00.000Z",
  "updatedAt": "2026-11-02T05:30:00.000Z"
}
```

### JSON BreakEntry

```json
{
  "id": "break-1",
  "employeeId": "IA-1024",
  "startedAt": "2026-11-02T06:00:00.000Z",
  "endedAt": "2026-11-02T06:30:00.000Z",
  "version": 2
}
```

### JSON AttendanceMonth

```json
{
  "month": "2026-11",
  "records": [
    {
      "employeeId": "IA-1024",
      "date": "2026-11-02",
      "checkIn": "10:00",
      "checkOut": "18:00",
      "status": "on_time",
      "overtimeMinutes": 0
    }
  ],
  "leave": [],
  "availableFrom": "2026-01-01"
}
```

### JSON PublicEmployee

```json
{
  "id": "IA-1024",
  "fullName": "Example Employee",
  "departmentId": "dept-1",
  "avatarTone": "sky"
}
```

### JSON AdminAttendanceMonth

```json
{
  "month": "2026-11",
  "records": [
    {
      "employeeId": "IA-1024",
      "date": "2026-11-02",
      "checkIn": "10:00",
      "checkOut": "18:00",
      "status": "on_time",
      "overtimeMinutes": 0
    }
  ],
  "leave": [],
  "availableFrom": "2026-01-01",
  "employees": [
    {
      "id": "IA-1024",
      "fullName": "Example Employee",
      "departmentId": "dept-1",
      "avatarTone": "sky",
      "weeklyOff": [
        "fri"
      ],
      "joiningDate": "2026-01-01",
      "officeStart": "10:00"
    }
  ]
}
```

### JSON Page<AdminAttendanceMonth>

```json
{
  "items": [
    {
      "month": "2026-11",
      "records": [
        {
          "employeeId": "IA-1024",
          "date": "2026-11-02",
          "checkIn": "10:00",
          "checkOut": "18:00",
          "status": "on_time",
          "overtimeMinutes": 0
        }
      ],
      "leave": [],
      "availableFrom": "2026-01-01",
      "employees": [
        {
          "id": "IA-1024",
          "fullName": "Example Employee",
          "departmentId": "dept-1",
          "avatarTone": "sky",
          "weeklyOff": [
            "fri"
          ],
          "joiningDate": "2026-01-01",
          "officeStart": "10:00"
        }
      ]
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 10
}
```

### JSON ComplaintInput

```json
{
  "subject": "Office support",
  "category": "Facilities",
  "body": "Please review the office issue.",
  "taggedIds": [
    "example.admin"
  ],
  "hideName": true
}
```

### JSON ComplaintQuery

```json
{
  "filter": "all",
  "search": "office",
  "page": 1
}
```

### JSON MentionAccount

```json
{
  "id": "example.admin",
  "username": "example.admin",
  "displayName": "Example Admin",
  "role": "admin",
  "active": true
}
```

### JSON Complaint

```json
{
  "id": "complaint-1",
  "title": "Office support",
  "category": "Facilities",
  "employeeId": "IA-1024",
  "taggedIds": [
    "example.admin"
  ],
  "hideName": true,
  "raisedAt": "2026-11-10T05:30:00.000Z",
  "resolution": "review",
  "validity": "unassessed",
  "messages": [
    {
      "id": "message-1",
      "author": "Example Employee",
      "body": "Please review the office issue.",
      "time": "11:30",
      "internal": false
    }
  ],
  "events": []
}
```

### JSON PublicComplaint

```json
{
  "id": "complaint-1",
  "title": "Office support",
  "category": "Facilities",
  "body": "Please review the office issue.",
  "raisedAt": "2026-11-10T05:30:00.000Z",
  "resolution": "review",
  "validity": "unassessed",
  "mine": false,
  "authorLabel": "Anonymous",
  "tagged": [
    {
      "id": "example.admin",
      "username": "example.admin"
    }
  ],
  "messages": [
    {
      "id": "message-1",
      "authorLabel": "Anonymous",
      "body": "Please review the office issue.",
      "time": "11:30",
      "fromAuthor": true
    }
  ]
}
```

### JSON DailyDraftInput

```json
{
  "date": "2026-11-02",
  "done": [
    {
      "id": "item-1",
      "text": "Reviewed delivery"
    }
  ],
  "upcoming": [
    {
      "id": "item-2",
      "text": "Plan campaign"
    }
  ],
  "dayNote": ""
}
```

### JSON ReportTimeSnapshot

```json
{
  "grossSeconds": 28800,
  "breakSeconds": 1800,
  "workingSeconds": 27000,
  "meetingSeconds": 1800,
  "approvedOvertimeSeconds": 0,
  "meetings": [
    {
      "id": "meeting-1",
      "employeeId": "IA-1024",
      "date": "2026-11-02",
      "title": "Campaign review",
      "startAt": "2026-11-02T05:00:00.000Z",
      "endAt": "2026-11-02T05:30:00.000Z",
      "createdAt": "2026-11-02T05:30:00.000Z",
      "updatedAt": "2026-11-02T05:30:00.000Z"
    }
  ],
  "breaks": [
    {
      "id": "break-1",
      "employeeId": "IA-1024",
      "startedAt": "2026-11-02T06:00:00.000Z",
      "endedAt": "2026-11-02T06:30:00.000Z",
      "version": 2
    }
  ]
}
```

### JSON DailyReportV2

```json
{
  "date": "2026-11-02",
  "done": [
    {
      "id": "item-1",
      "text": "Reviewed delivery"
    }
  ],
  "upcoming": [
    {
      "id": "item-2",
      "text": "Plan campaign"
    }
  ],
  "dayNote": "",
  "id": "2026-11-02-IA-1024",
  "kind": "daily",
  "employeeId": "IA-1024",
  "nameSnapshot": "Example Employee",
  "usernameSnapshot": "example.user",
  "roleSnapshot": "Designer",
  "time": {
    "grossSeconds": 28800,
    "breakSeconds": 1800,
    "workingSeconds": 27000,
    "meetingSeconds": 1800,
    "approvedOvertimeSeconds": 0,
    "meetings": [
      {
        "id": "meeting-1",
        "employeeId": "IA-1024",
        "date": "2026-11-02",
        "title": "Campaign review",
        "startAt": "2026-11-02T05:00:00.000Z",
        "endAt": "2026-11-02T05:30:00.000Z",
        "createdAt": "2026-11-02T05:30:00.000Z",
        "updatedAt": "2026-11-02T05:30:00.000Z"
      }
    ],
    "breaks": [
      {
        "id": "break-1",
        "employeeId": "IA-1024",
        "startedAt": "2026-11-02T06:00:00.000Z",
        "endedAt": "2026-11-02T06:30:00.000Z",
        "version": 2
      }
    ]
  },
  "status": "submitted",
  "submittedAt": "2026-11-02T12:00:00.000Z",
  "sourceVersion": "revision-1",
  "productivitySnapshot": {
    "scheduledSeconds": 28800,
    "doneCount": 1,
    "upcomingCount": 1
  },
  "pdf": {
    "fileName": "IstiakAds_DailyReport_example.user_2026-11-02.pdf",
    "contentHash": "0123abcd",
    "generatorVersion": "jspdf-v1"
  }
}
```

### JSON PeriodDraftInput

```json
{
  "editedSummary": [
    {
      "id": "totals",
      "heading": "Totals",
      "lines": [
        "Reviewed summary"
      ]
    },
    {
      "id": "done",
      "heading": "Done",
      "lines": [
        "Reviewed summary"
      ]
    },
    {
      "id": "upcoming",
      "heading": "Upcoming",
      "lines": [
        "Reviewed summary"
      ]
    },
    {
      "id": "meetings",
      "heading": "Meetings",
      "lines": [
        "Reviewed summary"
      ]
    },
    {
      "id": "time",
      "heading": "Time",
      "lines": [
        "Reviewed summary"
      ]
    },
    {
      "id": "highlights",
      "heading": "Highlights",
      "lines": [
        "Reviewed summary"
      ]
    },
    {
      "id": "risks",
      "heading": "Risks",
      "lines": [
        "Reviewed summary"
      ]
    }
  ],
  "reviewed": true,
  "acknowledgedIncomplete": true
}
```

### JSON PeriodReport

```json
{
  "id": "weekly:2026-11-02:IA-1024",
  "employeeId": "IA-1024",
  "kind": "weekly",
  "from": "2026-11-02",
  "to": "2026-11-08",
  "nameSnapshot": "Example Employee",
  "usernameSnapshot": "example.user",
  "roleSnapshot": "Designer",
  "sourceReportIds": [
    "2026-11-02-IA-1024"
  ],
  "sourceVersion": "revision-set-1",
  "generatedSummary": [
    {
      "id": "totals",
      "heading": "Totals",
      "lines": [
        "Reviewed summary"
      ]
    },
    {
      "id": "done",
      "heading": "Done",
      "lines": [
        "Reviewed summary"
      ]
    },
    {
      "id": "upcoming",
      "heading": "Upcoming",
      "lines": [
        "Reviewed summary"
      ]
    },
    {
      "id": "meetings",
      "heading": "Meetings",
      "lines": [
        "Reviewed summary"
      ]
    },
    {
      "id": "time",
      "heading": "Time",
      "lines": [
        "Reviewed summary"
      ]
    },
    {
      "id": "highlights",
      "heading": "Highlights",
      "lines": [
        "Reviewed summary"
      ]
    },
    {
      "id": "risks",
      "heading": "Risks",
      "lines": [
        "Reviewed summary"
      ]
    }
  ],
  "editedSummary": [
    {
      "id": "totals",
      "heading": "Totals",
      "lines": [
        "Reviewed summary"
      ]
    },
    {
      "id": "done",
      "heading": "Done",
      "lines": [
        "Reviewed summary"
      ]
    },
    {
      "id": "upcoming",
      "heading": "Upcoming",
      "lines": [
        "Reviewed summary"
      ]
    },
    {
      "id": "meetings",
      "heading": "Meetings",
      "lines": [
        "Reviewed summary"
      ]
    },
    {
      "id": "time",
      "heading": "Time",
      "lines": [
        "Reviewed summary"
      ]
    },
    {
      "id": "highlights",
      "heading": "Highlights",
      "lines": [
        "Reviewed summary"
      ]
    },
    {
      "id": "risks",
      "heading": "Risks",
      "lines": [
        "Reviewed summary"
      ]
    }
  ],
  "coverage": {
    "submitted": 1,
    "expected": 6,
    "missingDates": [
      "2026-11-03",
      "2026-11-04",
      "2026-11-05",
      "2026-11-07",
      "2026-11-08"
    ]
  },
  "totals": {
    "grossSeconds": 28800,
    "breakSeconds": 1800,
    "workingSeconds": 27000,
    "meetingSeconds": 1800,
    "approvedOvertimeSeconds": 0,
    "meetings": [
      {
        "id": "meeting-1",
        "employeeId": "IA-1024",
        "date": "2026-11-02",
        "title": "Campaign review",
        "startAt": "2026-11-02T05:00:00.000Z",
        "endAt": "2026-11-02T05:30:00.000Z",
        "createdAt": "2026-11-02T05:30:00.000Z",
        "updatedAt": "2026-11-02T05:30:00.000Z"
      }
    ],
    "breaks": [
      {
        "id": "break-1",
        "employeeId": "IA-1024",
        "startedAt": "2026-11-02T06:00:00.000Z",
        "endedAt": "2026-11-02T06:30:00.000Z",
        "version": 2
      }
    ]
  },
  "reviewed": true,
  "acknowledgedIncomplete": true,
  "status": "draft"
}
```

### JSON ReportQuery

```json
{
  "kind": "daily",
  "from": "2026-11-01",
  "to": "2026-11-10",
  "page": 1
}
```

### JSON ProductivityInputs

```json
{
  "date": "2026-11-02",
  "scheduledSeconds": 28800,
  "workingSeconds": 27000,
  "breakSeconds": 1800,
  "meetingSeconds": 1800,
  "approvedOvertimeSeconds": 0,
  "doneCount": 5,
  "upcomingCount": 3,
  "reportSubmitted": true
}
```

### JSON ProductivityScore

```json
{
  "employeeId": "IA-1024",
  "from": "2026-11-02",
  "to": "2026-11-02",
  "score": 87,
  "coverage": 1,
  "eligibleDays": 1,
  "formulaVersion": "v1",
  "inputs": [
    {
      "date": "2026-11-02",
      "scheduledSeconds": 28800,
      "workingSeconds": 27000,
      "breakSeconds": 1800,
      "meetingSeconds": 1800,
      "approvedOvertimeSeconds": 0,
      "doneCount": 5,
      "upcomingCount": 3,
      "reportSubmitted": true
    }
  ],
  "components": {
    "reportQuality": 1,
    "workCoverage": 0.9375,
    "breakEfficiency": 0.9375,
    "overtimeContribution": 0,
    "meetingBalance": 1
  },
  "provisional": false
}
```

### JSON ProductivityRank

```json
{
  "employee": {
    "id": "IA-1024",
    "fullName": "Example Employee",
    "departmentId": "dept-1",
    "avatarTone": "sky"
  },
  "rank": 1,
  "score": 87,
  "coverage": 1
}
```

### JSON WorkData

```json
{
  "tasks": [],
  "attendance": [],
  "overtime": [],
  "rules": [],
  "events": [],
  "points": [],
  "productivity": [],
  "lastSync": "11:20",
  "kpiCandidates": []
}
```

### JSON AdminData

```json
{
  "settings": {
    "name": "Istiak Ads Management",
    "timezone": "Asia/Dhaka",
    "currency": "BDT",
    "officeStart": "10:00",
    "officeEnd": "19:00",
    "pointValue": 100,
    "latesPerDeduction": 3,
    "salaryDayDivisor": 30,
    "graceMinutes": 10,
    "phone": "",
    "address": "",
    "lateKpiEnabled": true,
    "syncInterval": 5,
    "stellarKey": "configured",
    "notifications": {
      "points": true,
      "complaints": true,
      "overtime": true
    }
  },
  "increments": [],
  "historicalPoints": [],
  "reports": [],
  "aiReports": [],
  "complaints": [],
  "resets": [],
  "security": [],
  "devices": [{"id":"GATE-1","punches":412,"lastPunch":"2026-11-10T11:18:00.000Z"}],
  "stellar": {"provider":"disabled","account":"","credentialSet":false,"baseUrl":"","lastSync":null},
  "finalized": []
}
```

### JSON MyData

```json
{
  "employee": {
    "id": "IA-1024",
    "fullName": "Example Employee",
    "username": "example.user",
    "departmentId": "dept-1",
    "roleId": "role-1",
    "joiningDate": "2026-01-01",
    "baseSalary": 32000,
    "fingerprintId": "1024",
    "reportsTo": "",
    "workingHours": 8,
    "officeStart": "10:00",
    "officeEnd": "19:00",
    "graceMinutes": 10,
    "weeklyOff": [
      "fri"
    ],
    "status": "active",
    "twoFactor": "on",
    "todayStatus": "on_time",
    "avatarTone": "sky"
  },
  "roleName": "Designer",
  "departments": [
    {
      "id": "dept-1",
      "name": "Studio"
    }
  ],
  "settings": {
    "name": "Istiak Ads Management",
    "timezone": "Asia/Dhaka",
    "currency": "BDT",
    "officeStart": "10:00",
    "officeEnd": "19:00",
    "pointValue": 100,
    "latesPerDeduction": 3,
    "salaryDayDivisor": 30,
    "graceMinutes": 10
  },
  "tasks": [],
  "attendance": [],
  "points": [],
  "payroll": [],
  "increments": [],
  "reports": [],
  "complaints": [],
  "complaintDraft": null,
  "colleagues": [],
  "leaderboard": {
    "kpi": {
      "weekly": [],
      "monthly": [],
      "all": []
    },
    "productivity": {
      "weekly": [],
      "monthly": [],
      "all": []
    }
  },
  "earlyTaskRule": null,
  "security": {
    "backupCodesLeft": 8,
    "lastLogin": "2026-11-10T05:30:00.000Z",
    "passwordChangedOn": "2026-11-10",
    "authenticatorDevice": "Authenticator app"
  }
}
```

### JSON MyCommandResult

```json
{
  "data": {
    "employee": {
      "id": "IA-1024",
      "fullName": "Example Employee",
      "username": "example.user",
      "departmentId": "dept-1",
      "roleId": "role-1",
      "joiningDate": "2026-01-01",
      "baseSalary": 32000,
      "fingerprintId": "1024",
      "reportsTo": "",
      "workingHours": 8,
      "officeStart": "10:00",
      "officeEnd": "19:00",
      "graceMinutes": 10,
      "weeklyOff": [
        "fri"
      ],
      "status": "active",
      "twoFactor": "on",
      "todayStatus": "on_time",
      "avatarTone": "sky"
    },
    "roleName": "Designer",
    "departments": [
      {
        "id": "dept-1",
        "name": "Studio"
      }
    ],
    "settings": {
      "name": "Istiak Ads Management",
      "timezone": "Asia/Dhaka",
      "currency": "BDT",
      "officeStart": "10:00",
      "officeEnd": "19:00",
      "pointValue": 100,
      "latesPerDeduction": 3,
      "salaryDayDivisor": 30,
      "graceMinutes": 10
    },
    "tasks": [],
    "attendance": [],
    "points": [],
    "payroll": [],
    "increments": [],
    "reports": [],
    "complaints": [],
    "complaintDraft": null,
    "colleagues": [],
    "leaderboard": {
      "kpi": {
        "weekly": [],
        "monthly": [],
        "all": []
      },
      "productivity": {
        "weekly": [],
        "monthly": [],
        "all": []
      }
    },
    "earlyTaskRule": null,
    "security": {
      "backupCodesLeft": 8,
      "lastLogin": "2026-11-10T05:30:00.000Z",
      "passwordChangedOn": "2026-11-10",
      "authenticatorDevice": "Authenticator app"
    }
  }
}
```

### JSON DashboardData

```json
{
  "trends": {
    "present": null,
    "late": null,
    "overtimeMinutes": null,
    "pending": null
  },
  "taskTotals": {
    "pending": 0,
    "overdue": 0,
    "dueWeek": 0
  },
  "attendance": [],
  "summaries": [],
  "overtime": [],
  "tasks": [],
  "activity": [],
  "complaints": []
}
```

Primitives: boolean is `true`/`false`; void is HTTP 204 without JSON; nullable responses use JSON `null`.
Array responses are arrays of the named object, e.g. `[PublicComplaint]` means an array of that JSON example, not a literal identifier.
`EmployeeReport` is the DailyReportV2 or PeriodReport object distinguished by kind.
`Page<EmployeeReport>` / `Page<PublicComplaint>` wrap those arrays with total/page/pageSize; never wrap Page again.
`MyCommandResult` optionally includes `backupCodes`, an array of exactly eight unique `AAAA-BBBB` codes only after regeneration.
The omitted optional fields and every nested legacy aggregate shape are specified in the declaration snapshot below.

## Normative DTO declaration snapshot

Copied from the baseline sources, excluding imports and ApiClient method interfaces. These declarations specify required/optional fields, discriminated unions and nested aggregate JSON. The endpoint inventory defines transport mapping; the reconciliation register records deliberate live hardening. Keep this snapshot and contract tests synchronized when a type changes.

`MessageKey` in DashboardData currently means a key in `messages/en.json`. Fixture text uses those keys; actual business
titles/reasons require the B18 content-field widening/text-rendering change documented in the plan. It is a TypeScript
content restriction, not permission to fabricate translations. Wire values remain JSON strings.

### frontend/src/types/index.ts

```typescript
export type UserRole = "admin" | "employee";

export type Weekday = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";

export type TaskStatus = "pending" | "in_progress" | "done" | "blocked";

export type ComplaintResolution = "review" | "resolved" | "unsolved";

export type ComplaintValidity = "unassessed" | "valid" | "invalid";

export type ComplaintStatus = ComplaintResolution;

export type AttendanceStatus = "on_time" | "late" | "absent" | "leave";

export type DayStatus = AttendanceStatus | "weekly_off";

export type AvatarTone = "sky" | "lavender" | "mint" | "peach" | "pink" | "slate" | "gold";

export type DateString = string;

export type TimeString = string;

export type MonthString = string;

export interface Department {
  id: string;
  name: string;
  /** Short name used where space is tight, e.g. "Digital Mktg". */
  shortName?: string;
  leadId?: string;
}

export interface JobRole {
  id: string;
  name: string;
  departmentId: string;
}

export interface Employee {
  /** Employee ID, e.g. "IA-1024". */
  id: string;
  fullName: string;
  username: string;
  departmentId: string;
  roleId: string;
  joiningDate?: DateString;
  baseSalary: number;
  officeStart: TimeString;
  officeEnd: TimeString;
  weeklyOff: Weekday[];
  fingerprintId?: string;
  status: "active" | "on_leave";
  twoFactor: "on" | "not_set";
  todayStatus: AttendanceStatus;
  avatarTone: AvatarTone;
  workingHours?: number;
  graceMinutes?: number;
  reportsTo?: string;
}

export interface SessionUser {
  username: string;
  role: UserRole;
  fullName: string;
  /** Line under the name in the user menu. */
  subtitle: string;
  avatarTone: AvatarTone;
  /** Set for employees; admins have no employee record. */
  employeeId?: string;
  /** True while the temporary password is still in use. */
  firstLogin: boolean;
  /** Sign-in step still to complete; "done" once fully signed in. */
  authStep: AuthStep;
  /** Server switch TWO_FACTOR_ENABLED. false: login/new-password go straight to "done", reauth is
   *  password-only, and authenticator move / backup-code regenerate return 409 conflict. */
  twoFactorEnabled: boolean;
  /** Admins only, signed in: when their current backup-code set stops working. */
  backupCodesExpireAt?: string;
  backupCodesExpired?: boolean;
}

export type AuthStep = "new_password" | "two_factor_setup" | "backup_codes" | "verify" | "done";

export interface TwoFactorSetup {
  /** Shown grouped in fours, e.g. "JBSW Y3DP EHPK 3PXP". */
  setupKey: string;
  /** otpauth:// URI the QR code encodes. */
  otpauthUri: string;
}

export type PointSource = { kind: "rule"; ruleName: string } | { kind: "manual"; by: string };

export interface PointEntry {
  id: string;
  employeeId: string;
  date: DateString;
  time?: TimeString;
  /** Positive = reward, negative = deduction. Never zero. */
  points: number;
  reason: string;
  source: PointSource;
  /** New entries are immutable and retain the responsible account. */
  createdAt?: string;
  createdBy?: string;
  adjustsEntryId?: string;
  candidateId?: string;
}

export interface AttendanceRecord {
  employeeId: string;
  date: DateString;
  checkIn?: TimeString;
  checkOut?: TimeString;
  status: DayStatus;
  overtimeMinutes?: number;
  /** Set when an approved Paid Leave request covers the day. */
  leaveRequestId?: string;
}

export interface MonthlySummary {
  employeeId: string;
  month: MonthString;
  pointsEarned: number;
  /** Stored as a positive count of deducted points. */
  pointsDeducted: number;
  lateDays: number;
}

export interface SalaryPolicy {
  /** BDT per point. */
  pointValue: number;
  /** Late days that cost one day's salary. */
  latesPerDeduction: number;
  /** One day's salary = base ÷ this. */
  salaryDayDivisor: number;
  /** Minutes after office start before a check-in counts as late. */
  graceMinutes: number;
}

export interface SalaryBreakdown {
  base: number;
  bonus: number;
  pointDeductions: number;
  lateDeductionDays: number;
  lateDeductions: number;
  dayRate: number;
  net: number;
}

export interface CompanySettings extends SalaryPolicy {
  name: string;
  timezone: string;
  currency: string;
  officeStart: TimeString;
  officeEnd: TimeString;
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  /** Short relative label, e.g. "35 min ago". */
  when: string;
  read: boolean;
}

export interface ShellStatus {
  scannerOnline: boolean;
  lastSync: TimeString;
  openComplaints: number;
}
```

### frontend/src/lib/api/admin-types.ts

```typescript
export interface AttendanceDay {
  date: string;
  weeklyOff: boolean;
  records: { employeeId: string; status: AttendanceStatus }[];
}

export interface DashboardData {
  trends?: {
    present: number | null;
    late: number | null;
    overtimeMinutes: number | null;
    pending: number | null;
  };
  taskTotals?: { pending: number; overdue: number; dueWeek: number };
  attendance: AttendanceDay[];
  summaries: MonthlySummary[];
  overtime: { employeeId: string; minutes: number; pending: boolean }[];
  tasks: {
    id: string;
    employeeId: string;
    title: MessageKey;
    when: MessageKey;
    due: string;
    status: TaskStatus;
  }[];
  activity: { employeeId: string; points: number; reason: MessageKey; when: string }[];
  complaints: { employeeId?: string; title: MessageKey; when: MessageKey; status: ComplaintStatus }[];
}
```

### frontend/src/lib/api/work-types.ts

```typescript
export interface WorkTask {
  id: string;
  title: string;
  client: string;
  employeeId: string;
  due: string;
  priority: "low" | "medium" | "high";
  status: TaskStatus;
  completed?: string;
  /** Full name of the person who assigned the task. */
  assignedBy?: string;
  /** Short progress note shown to the assignee. */
  note?: string;
  /** Deadline time on the due date (`HH:mm`); end of day when missing. */
  dueTime?: string;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
  originalDue?: string;
  legacyAssignedBy?: string;
}

export type PublicEmployee = Pick<Employee, "id" | "fullName" | "departmentId" | "avatarTone">;

export interface OvertimeEntry {
  proposedPoints?: number;
  kpiStatus?: "pending" | "approved" | "rejected";
  id: string;
  employeeId: string;
  date: string;
  officeEnd: string;
  checkOut: string;
  reason: string;
  status: "pending" | "approved" | "rejected";
  awarded: number;
}

export type RuleEvent =
  | "check_in"
  | "check_out"
  | "task_completed"
  | "task_overdue"
  | "report_submitted"
  | "report_missing"
  | "overtime_approved";

export type RuleCondition =
  | "late_minutes"
  | "early_minutes"
  | "on_time_days"
  | "hours_early"
  | "overdue_days"
  | "report_on_time"
  | "report_missing"
  | "approved_hours"
  | "first_review";

export interface KpiRule {
  version?: number;
  id: string;
  name: string;
  event: RuleEvent;
  condition: RuleCondition;
  threshold: number;
  direction: "reward" | "deduct";
  points: number;
  departmentIds: string[];
  maxPerDay: number;
  enabled: boolean;
}

export interface MockEvent {
  id: string;
  employeeId: string;
  date: string;
  event: RuleEvent;
  condition: RuleCondition;
  value: number;
}

export interface ProductivityRecord {
  employeeId: string;
  date: string;
  score: number;
  previousRank: number;
  insight: string;
}

export interface WorkPoint extends PointEntry {
  notify?: boolean;
  overtimeId?: string;
  idempotencyKey?: string;
  requestFingerprint?: string;
}

export interface WorkData {
  kpiCandidates?: KpiCandidate[];
  processedAutoEventIds?: string[];
  tasks: WorkTask[];
  attendance: AttendanceRecord[];
  overtime: OvertimeEntry[];
  rules: KpiRule[];
  events: MockEvent[];
  points: WorkPoint[];
  productivity: ProductivityRecord[];
  lastSync: string;
}

export type WorkCommand =
  | {
      kind: "sync";
    }
  | {
      kind: "overtime";
      ids: string[];
      status: "approved" | "rejected";
    }
  | {
      kind: "rule";
      value: KpiRule;
    }
  | {
      kind: "deleteRule";
      id: string;
    }
  | {
      kind: "manual";
      idempotencyKey: string;
      value: {
        employeeId: string;
        direction: "reward" | "deduct";
        points: number;
        reason: string;
        notify: boolean;
        adjustsEntryId?: string;
      };
    };

export interface RankedEmployee {
  employee: PublicEmployee;
  rank: number;
  value: number;
  previousRank?: number;
  insight?: string;
}
```

### frontend/src/lib/api/admin-c-types.ts

```typescript
export type LegacyComplaintStatus = "open" | "in_review" | "resolved";

export interface ComplaintStatusEvent {
  id: string;
  complaintId: string;
  by: string;
  /** UTC ISO instant. */
  at: string;
  fromResolution: ComplaintResolution;
  toResolution: ComplaintResolution;
  fromValidity: ComplaintValidity;
  toValidity: ComplaintValidity;
}

export interface AdminSettings extends CompanySettings {
  phone: string;
  address: string;
  lateKpiEnabled: boolean;
  syncInterval: number;
  stellarKey: string;
  notifications: {
    points: boolean;
    complaints: boolean;
    overtime: boolean;
  };
}

export interface SalaryIncrement {
  id: string;
  employeeId: string;
  effectiveDate: string;
  amount: number;
  reason: string;
}

export interface PayrollRow extends SalaryBreakdown {
  employeeId: string;
  lateDays: number;
  pointsEarned: number;
  pointsDeducted: number;
  /** Approved Paid Leave days in the month. Paid in full: never a deduction. */
  paidLeaveDays?: number;
}

export interface DailyReport {
  id: string;
  employeeId: string;
  date: string;
  submittedAt?: string;
  sizeMb: number;
  pages: string[][];
  summary: string;
}

export interface ComplaintMessage {
  id: string;
  author: string;
  body: string;
  time: string;
  internal: boolean;
}

export interface Complaint {
  id: string;
  title: string;
  category: string;
  employeeId?: string;
  /** Tagged account IDs: employee IDs, or an admin's username. */
  taggedIds: string[];
  /** Every other employee sees "Anonymous"; the admin still sees the name. */
  hideName?: boolean;
  raisedAt: string;
  resolution: ComplaintResolution;
  validity: ComplaintValidity;
  events?: ComplaintStatusEvent[];
  messages: ComplaintMessage[];
}

export interface AiReport {
  id: string;
  period: "weekly" | "monthly";
  label: string;
  from: string;
  to: string;
  summary: string;
  suggestions: string[];
  departments: {
    departmentId: string;
    score: number;
    previous: number;
  }[];
  trend: {
    label: string;
    score: number;
  }[];
  tasks: {
    id: string;
    onTime: boolean;
  }[];
  submittedReports: number;
  expectedReports: number;
  lateEvents: string[];
  highlights: {
    employeeId: string;
    title: string;
    body: string;
  }[];
  attention: {
    employeeId: string;
    title: string;
    body: string;
  }[];
}

export interface AdminData {
  settings: AdminSettings;
  increments: SalaryIncrement[];
  historicalPoints: PointEntry[];
  reports: DailyReport[];
  aiReports: AiReport[];
  complaints: Complaint[];
  resets: {
    employeeId: string;
    reason: string;
    by: string;
    pending: boolean;
  }[];
  security: {
    employeeId: string;
    backupCodesLeft: number;
    lastLogin?: string;
  }[];
  /** B17-2: scanner devices seen in imported punches (provider device ID, count, latest UTC). */
  devices: {
    id: string;
    punches: number;
    lastPunch: string;
  }[];
  /** B17-2: STELLAR_CLIENT disabled|fake|rams → disabled|test_data|rams; never a secret. */
  stellar: {
    provider: "disabled" | "test_data" | "rams";
    account: string;
    credentialSet: boolean;
    baseUrl: string;
    lastSync: { status: "queued" | "running" | "succeeded" | "failed"; at: string; inserted: number; error?: string } | null;
  };
  finalized: {
    month: string;
    rows: PayrollRow[];
    policy: SalaryPolicy;
    points: PointEntry[];
    attendance: AttendanceRecord[];
  }[];
}

export type AdminCommand =
  | {
      kind: "settings";
      value: AdminSettings;
    }
  | {
      kind: "increment";
      employeeId: string;
      amount: number;
      effectiveDate: string;
      reason: string;
    }
  | {
      kind: "finalize";
      month: string;
    }
  | {
      kind: "reply";
      id: string;
      body: string;
      internal: boolean;
    }
  | {
      kind: "reset2fa";
      employeeId: string;
      reason: string;
    };
```

### frontend/src/lib/api/me-types.ts

```typescript
export type LeaderboardPeriod = "weekly" | "monthly" | "all";

export type LeaderboardMetric = "kpi" | "productivity";

export interface MyPayrollMonth extends PayrollRow {
  month: MonthString;
}

export interface ComplaintInput {
  subject: string;
  category: string;
  body: string;
  /** Account IDs: employee IDs, or an admin's username. */
  taggedIds: string[];
  hideName: boolean;
}

export interface MySecurity {
  /** Codes that work now: 0 once the set has expired. */
  backupCodesLeft: number;
  /** When the current set stops working, `YYYY-MM-DDTHH:mm+06:00`. Missing: no current set. */
  backupCodesExpireAt?: string;
  backupCodesExpired?: boolean;
  /** `YYYY-MM-DDTHH:mm` of the last sign-in. */
  lastLogin?: string;
  passwordChangedOn: string;
  twoFactorSetOn?: string;
  authenticatorDevice: string;
}

export interface MyData {
  employee: Employee;
  roleName: string;
  departments: Department[];
  settings: CompanySettings;
  tasks: WorkTask[];
  attendance: AttendanceRecord[];
  points: PointEntry[];
  /** Oldest first; the last entry is the open month. */
  payroll: MyPayrollMonth[];
  increments: SalaryIncrement[];
  /** The employee's own structured daily reports, drafts included. */
  reports: DailyReportV2[];
  /** Every company complaint, sanitized for this employee. */
  complaints: PublicComplaint[];
  complaintDraft: ComplaintInput | null;
  colleagues: PublicEmployee[];
  leaderboard: Record<LeaderboardMetric, Record<LeaderboardPeriod, RankedEmployee[]>>;
  /** "Task done early" rule, when it is switched on. */
  earlyTaskRule: { hours: number; points: number } | null;
  security: MySecurity;
}

export type MyCommand =
  | { kind: "taskStatus"; id: string; status: TaskStatus }
  | { kind: "saveComplaintDraft"; value: ComplaintInput }
  | { kind: "sendComplaint"; value: ComplaintInput }
  | { kind: "changePassword"; current: string; next: string }
  | { kind: "moveAuthenticator" }
  | { kind: "regenerateBackupCodes" };

export interface MyCommandResult {
  data: MyData;
  /** Only after "regenerateBackupCodes": the new codes, shown once. */
  backupCodes?: string[];
}
```

### frontend/src/lib/api/phase8-types.ts

```typescript
export interface TaskInput {
  title: string;
  client?: string;
  note?: string;
  priority: "low" | "medium" | "high";
  bucket: "today" | "upcoming";
  due?: string;
}

export type Decision = "pending" | "approved" | "rejected";

export interface KpiCandidate {
  id: string;
  employeeId: string;
  eventId: string;
  ruleId: string;
  ruleVersion: string;
  ruleName: string;
  eventDate: string;
  proposedPoints: number;
  reason: string;
  status: Decision;
  createdAt: string;
  decidedBy?: string;
  decidedAt?: string;
  decisionReason?: string;
  appliedEntryId?: string;
}

export interface KpiQuery {
  status?: Decision;
  employeeId?: string;
  month?: string;
}

export type ISOInstant = string;

export interface DecisionAudit {
  decidedBy?: string;
  decidedAt?: ISOInstant;
  decisionReason?: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface LeaveRequest extends DecisionAudit {
  id: string;
  employeeId: string;
  /** Inclusive whole days, `YYYY-MM-DD`. */
  from: string;
  to: string;
  reason: string;
  type: "paid";
  status: Decision;
  requestedAt: ISOInstant;
}

export interface LeaveInput {
  from: string;
  to: string;
  reason: string;
}

export interface LeaveQuery {
  month?: string;
  employeeId?: string;
  status?: Decision;
}

export interface AttendanceMonth {
  month: string;
  records: AttendanceRecord[];
  /** Approved leave touching the month. Pending and rejected never appear. */
  leave: LeaveRequest[];
  /** The employee's joining date, when known. */
  availableFrom?: string;
}

export type CalendarEmployee = PublicEmployee & Pick<Employee, "weeklyOff" | "joiningDate" | "officeStart">;

export interface AdminAttendanceMonth extends AttendanceMonth {
  employees: CalendarEmployee[];
}

export interface CalendarQuery {
  departmentId?: string;
  search?: string;
  page?: number;
}

export interface DateRange {
  from: string;
  to: string;
}

export interface MeetingEntry {
  id: string;
  employeeId: string;
  /** Dhaka calendar date of the meeting. */
  date: string;
  title: string;
  startAt: ISOInstant;
  endAt: ISOInstant;
  note?: string;
  createdAt: ISOInstant;
  updatedAt: ISOInstant;
}

export interface MeetingInput {
  /** Set to edit one of the caller's own meetings. */
  id?: string;
  date: string;
  title: string;
  /** `HH:mm`, Asia/Dhaka. */
  startTime: string;
  endTime: string;
  note?: string;
}

export interface BreakEntry {
  id: string;
  employeeId: string;
  startedAt: ISOInstant;
  endedAt?: ISOInstant;
  /** Username of the admin who ended it; unset when the employee stopped it. */
  endedBy?: string;
  endReason?: string;
  /** When the one-hour reminder was sent. */
  remindedAt?: ISOInstant;
  version: number;
}

export interface TimeTotals {
  grossSeconds: number;
  breakSeconds: number;
  /** Gross time minus break time. Meetings are inside it, counted once. */
  workingSeconds: number;
  meetingSeconds: number;
  approvedOvertimeSeconds: number;
}

export interface ReportItem {
  id: string;
  text: string;
  taskId?: string;
  dueDate?: string;
}

export interface ReportTimeSnapshot extends TimeTotals {
  meetings: MeetingEntry[];
  breaks: BreakEntry[];
}

export interface PdfMetadata {
  fileName: string;
  contentHash: string;
  generatorVersion: string;
}

export interface DailyReportV2 {
  id: string;
  kind: "daily";
  employeeId: string;
  date: string;
  nameSnapshot: string;
  /** Used in the PDF file name. */
  usernameSnapshot: string;
  roleSnapshot: string;
  done: ReportItem[];
  upcoming: ReportItem[];
  dayNote: string;
  time: ReportTimeSnapshot;
  status: "draft" | "submitted";
  submittedAt?: ISOInstant;
  sourceVersion: string;
  productivitySnapshot?: { scheduledSeconds: number; doneCount: number; upcomingCount: number };
  pdf?: PdfMetadata;
}

export interface MentionAccount {
  /** Employee ID, or the username for an admin. */
  id: string;
  username: string;
  displayName: string;
  role: "admin" | "employee";
  active: boolean;
}

export interface PublicComplaintMessage {
  id: string;
  /** "Anonymous" (or "You (hidden)") when the complaint's author hid their name. */
  authorLabel: string;
  body: string;
  time: string;
  /** True when the complaint's author wrote it. */
  fromAuthor: boolean;
}

export interface PublicComplaint {
  id: string;
  title: string;
  category: string;
  body: string;
  raisedAt: string;
  resolution: ComplaintResolution;
  validity: ComplaintValidity;
  mine: boolean;
  authorLabel: string;
  tagged: { id: string; username: string }[];
  messages: PublicComplaintMessage[];
}

export interface ComplaintQuery {
  filter?: "all" | "mine" | "tagged";
  search?: string;
  page?: number;
}

export interface DailyDraftInput {
  date: string;
  done: ReportItem[];
  upcoming: ReportItem[];
  dayNote: string;
}

export interface PeriodSection {
  id: "totals" | "done" | "upcoming" | "meetings" | "time" | "highlights" | "risks";
  heading: string;
  lines: string[];
}

export interface PeriodReport {
  id: string;
  employeeId: string;
  kind: "weekly" | "monthly";
  /** First and last day of the closed week (Mon–Sun) or month. */
  from: string;
  to: string;
  nameSnapshot: string;
  usernameSnapshot: string;
  roleSnapshot: string;
  sourceReportIds: string[];
  /** Changes when the daily reports behind the summary change. */
  sourceVersion: string;
  /** The deterministic mock-AI summary, exactly as generated. */
  generatedSummary: PeriodSection[];
  /** What the employee reviewed and may have corrected. */
  editedSummary: PeriodSection[];
  coverage: { submitted: number; expected: number; missingDates: string[] };
  totals: ReportTimeSnapshot;
  reviewed: boolean;
  acknowledgedIncomplete: boolean;
  status: "draft" | "submitted";
  submittedAt?: ISOInstant;
  pdf?: PdfMetadata;
}

export type EmployeeReport = DailyReportV2 | PeriodReport;

export interface ReportQuery {
  kind?: "daily" | "weekly" | "monthly";
  from?: string;
  to?: string;
  /** Admin only. Employees always get their own reports. */
  employeeId?: string;
  departmentId?: string;
  page?: number;
}

export interface PeriodDraftInput {
  editedSummary: PeriodSection[];
  reviewed: boolean;
  acknowledgedIncomplete: boolean;
}

export interface Notice {
  id: string;
  /** An employee ID, or "admin" for every admin. */
  to: string;
  title: string;
  body: string;
  at: ISOInstant;
}

export interface ProductivityInputs {
  date: string;
  scheduledSeconds: number;
  workingSeconds: number;
  breakSeconds: number;
  meetingSeconds: number;
  approvedOvertimeSeconds: number;
  doneCount: number;
  upcomingCount: number;
  reportSubmitted: boolean;
}

export interface ProductivityScore {
  employeeId: string;
  from: string;
  to: string;
  score: number | null;
  coverage: number;
  eligibleDays: number;
  formulaVersion: "v1";
  inputs: ProductivityInputs[];
  components: Record<string, number>;
  provisional: boolean;
}

export interface ProductivityRank {
  employee: PublicEmployee;
  rank: number | null;
  previousRank?: number;
  score: number | null;
  coverage: number;
}

export type ProductivityPeriod = "weekly" | "monthly" | "all";
```

### frontend/src/lib/api/types.ts

```typescript
export interface ApiErrorDetails {
  /** Wrong attempts remaining before the account locks. */
  attemptsLeft?: number;
  /** Minutes until a locked account opens again. */
  lockedMinutes?: number;
}
```


## Mock behaviors that must change for live

See the full reconciliation register in [backend-plan.md](backend-plan.md#frontendspec-reconciliation-register).

- Fixed demo identities/passwords, fixed OTP and non-scannable QR become real credentials, TOTP and secure onboarding.
- The current password-change/reset/move-authenticator simulations become actual audited, revoked-session workflows; temporary credentials must reach the server.
- Reusable setup-code reads and bare regeneration become one-time display, hashed consumption and recent reauthentication.
- SessionStorage/seed-on-read/memory locks become company-scoped database state, real transactions and durable locks. Never import browser seed data into production.
- Frozen clocks/fixture totals/device-online labels and click-time sync become server time, canonical aggregates and successful queued RAMS ingestion.
- Read-triggered reminders/events and on-demand-only period generation gain scheduler/outbox delivery independent of an open browser.
- Public complaint projection remains sanitized; message authors use immutable user IDs and directory active flags become real account state.
- Mixed local timestamps, translation-key business content and mocked unsupported actions require the documented live-adapter/display integration changes.
- Synthetic on_time_days/first_review evidence must not become fabricated production awards; await verified source definitions.
- Browser PDF generation stays in the browser; server snapshots/authorization/integrity replace mock stores without creating an unrequested binary archive.

Iris history includes `id`, `title` (auto-generated from the first question, about 40 characters),
`pinned`, `pinnedAt`, `updatedAt`, and `preview` (up to 160 characters). `lastMessage` is kept
for compatibility. Every new message bumps `updatedAt`; renaming and pinning preserve it.
Unpinning clears `pinnedAt`. Raw HTML in Iris answers is never rendered.

The chat response includes `X-Conversation-ID` before the first word, allowing Stop to
retain a newly created conversation. Disconnecting closes the model stream and stores
any partial answer already delivered. SSE deltas preserve Markdown whitespace.


### Payslip PDF content (B17-4)

`GET /api/v1/employees/{employeeId}/salary/payslip?month=YYYY-MM`
`GET /api/v1/me/salary/payslip?month=YYYY-MM`

Fully authenticated users only. The employee route permits self or an admin in the
same company; another employee or company returns 404. `/me` requires an employee.
Month defaults to the current Dhaka month. Admin: the salary page's latest 12 months;
employee: its latest four months, excluding months before joining. Invalid or
unavailable months return 422; missing finalized roster entries return 404.

Returns private, no-store JSON `PdfContent`: `fileName`, `company`, `title`,
`meta` (label/value pairs), `sections` (heading, kind, lines, empty), `footer`.
Like report PDFs, the browser passes this authoritative content to the existing
jsPDF renderer and downloads `payslip-IA-1024-2026-11.pdf`. That renderer reads the
current company name and uploaded logo through the existing company branding routes.
The payload includes identity, month, finalized/provisional status, generated date,
base, each signed points addition/deduction and reason (including overtime rules
and manual entries), late deductions with dates/policy, and net pay in BDT.
Overtime is paid through awarded points, never added a second time. Finalized
amounts, point entries and policy use the immutable payroll snapshots.
