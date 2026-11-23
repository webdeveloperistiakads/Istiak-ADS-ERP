# B14 API contract vs code check

Checked 18 Nov 2026 against `origin/dev` (`901f4e2`). Sources:

- `docs/backend/api-contract.md` — 88 compatibility method/path rows plus 8 supplemental rows.
- `backend/config/urls.py` — every `urlpatterns` entry; methods were read from the view classes
  actually defined (not Django's permissive default `http_method_names`).
- `frontend/src/lib/api/http/*.ts` (read only) — every `http.*` / `request(...)` call and the
  implicit `GET /auth/csrf` bootstrap plus the QR `<img>` GET outside that folder.

Normalisation: path parameters are compared as placeholders (`{id}` vs `<str:public_id>`);
`X-Request-ID`, query strings and body shapes are out of scope for this route inventory.

## (a) In the contract or called by the frontend but NOT built

| HTTP | Path | Source | Notes |
| --- | --- | --- | --- |
| POST | `/api/v1/admin/attendance/sync` | contract `work.execute:sync`; frontend `work-adapter.ts` | 202 `SyncReceipt`, then poll status; must use the fake client only. |
| GET | `/api/v1/admin/attendance/sync-status` | contract supplemental table; frontend `work-adapter.ts` | `?id=<sync-public-id>` returns `SyncStatus`; GET never triggers sync. |
| GET | `/api/v1/admin/shell/status` | contract `shell.status`; frontend `me-adapter.ts` | `ShellStatus` for the admin shell. |
| POST | `/api/v1/me/security/authenticator/move` | contract `me.execute:moveAuthenticator`; frontend `me-adapter.ts` | Employee, recent `authenticator_move` reauth, controlled re-provisioning. |

No other contract or frontend method/path is absent. In particular the 88 compatibility routes
and the other 7 supplemental routes are all built.

## (b) Built but not in the contract

These are real method/path combinations in `backend/config/urls.py` with no row in
`docs/backend/api-contract.md`. Step 4 adds them to the contract as **supplemental** rows.

| HTTP | Path | View |
| --- | --- | --- |
| GET | `/api/v1/me/salary` | `payroll.views.MySalaryView` |
| GET | `/api/v1/me/points` | `kpi.views.MyPointsView` |
| GET | `/api/v1/me/overtime` | `attendance.views.MyOvertimeView` |
| POST | `/api/v1/me/overtime` | `attendance.views.MyOvertimeView` |
| GET | `/api/v1/notifications/unread-count` | `notifications.views.UnreadCountView` |
| POST | `/api/v1/notifications/{id}/read` | `notifications.views.ReadOneView` |
| GET | `/api/v1/admin/complaints` | `complaints.views.AdminComplaintsView` |
| GET | `/api/v1/admin/overtime` | `attendance.views.AdminOvertimeListView` |
| GET | `/api/v1/leaderboards/kpi` | `kpi.views.KpiLeaderboardView` |
| GET | `/api/v1/admin/tasks` | `tasks.views.AdminTasksView` |
| POST | `/api/v1/admin/tasks` | `tasks.views.AdminTasksView` |
| PUT | `/api/v1/admin/tasks` | `tasks.views.AdminTasksView` |
| PATCH | `/api/v1/admin/tasks` | `tasks.views.AdminTasksView` |
| DELETE | `/api/v1/admin/tasks` | `tasks.views.AdminTasksView` |
| GET | `/api/v1/admin/tasks/{id}` | `tasks.views.AdminTaskView` |
| POST | `/api/v1/admin/tasks/{id}` | `tasks.views.AdminTaskView` |
| PUT | `/api/v1/admin/tasks/{id}` | `tasks.views.AdminTaskView` |
| PATCH | `/api/v1/admin/tasks/{id}` | `tasks.views.AdminTaskView` |
| DELETE | `/api/v1/admin/tasks/{id}` | `tasks.views.AdminTaskView` |
| DELETE | `/api/v1/me/tasks/{id}` | `tasks.views.MyTaskView` |
| POST | `/api/v1/admin/meetings` | `attendance.meeting_views.AdminMeetingsView` |
| PUT | `/api/v1/admin/meetings` | `attendance.meeting_views.AdminMeetingsView` |
| PATCH | `/api/v1/admin/meetings` | `attendance.meeting_views.AdminMeetingsView` |
| DELETE | `/api/v1/admin/meetings` | `attendance.meeting_views.AdminMeetingsView` |
| GET | `/api/v1/admin/kpi/rules` | `kpi.views.AdminRulesView` |
| GET | `/api/v1/admin/settings` | `core.settings_api.AdminSettingsView` |
| GET | `/api/v1/me/complaint-draft` | `complaints.views.ComplaintDraftView` |

The last seven rows are extra HTTP methods on paths that the contract already lists with a
different method (meetings/rules/settings/complaint-draft); the first twenty are entirely new
method/path combinations. Note that the meeting/task admin catch-all views deliberately define
all five methods and reject unsupported ones with a normalized 404/405: the inventory records
what is routable, not a promise of new business behaviour.

The contract also lists four paths that the frontend does not call directly; they are built and
keep their place in the contract: `GET /api/v1/health`, `POST /api/v1/auth/reauthenticate`,
`POST /api/v1/auth/backup-codes/reissue`, `PUT /api/v1/admin/integrations/stellar`.
