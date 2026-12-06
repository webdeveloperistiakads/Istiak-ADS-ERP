# Living developer documentation

This file records what Istiak Ads Management actually contains, how implemented features work, and what changed in each task. Update it at the end of **every task**, including documentation, maintenance, tests, and fixes: refresh the current state where necessary, update each affected feature subsection, and prepend a task-log entry. Architecture documents remain the design contracts; this file distinguishes implemented behavior from planned behavior.

Last updated: 2026-11-23

## Table of contents

- [How to use this file](#how-to-use-this-file)
- [Current state of the project](#current-state-of-the-project)
- [Setup & run](#setup--run)
- [Modules / features](#modules--features)
- [Task log](#task-log)

## How to use this file

Read [Agents](../process/Agents.md), [rules](../process/rules.md), and [Branching](../process/Branching.md) before starting work. Use the inventory here to discover existing behavior, then follow links to the relevant design specification. Do not copy long API/schema specifications into this file; link the authoritative contract and describe implementation-specific behavior once it exists.

For each task, update the affected feature's purpose, behavior, key files, API endpoints, tables, permissions, verification, and limitations. Add a subsection when introducing a new module. Mark unimplemented plans explicitly. A task log entry alone is insufficient if a feature description or current-state statement becomes stale. Update [CHANGELOG.md](../../CHANGELOG.md) in the same task; changelog entries summarize notable changes while the task log records delivery detail. For a verification-only task with no changed behavior, state that explicitly and record the validation result.

Task entries use the owner's `Asia/Dhaka` calendar date, newest first. Same-day entries put the latest task first. Report actual outcomes and blockers; never invent a PR, test result, deployment, or remote publication. Git refs and the final delivery report identify publication status; file existence does not prove a push or configured hosting rule.

## Current state of the project

- **Django backend B1–B8a is implemented:** [backend-plan.md](../backend/backend-plan.md) and [api-contract.md](../backend/api-contract.md) define the current Django/DRF build. Salary, daily reports and Meeting Zone are implemented; period reports, productivity, remaining modules and the live adapter are future work. Local verification uses SQLite per `backend/README.md`; PostgreSQL remains the target, with row-lock race verification pending there. Older Laravel planning sections below are historical.


- **Phase 8 is implemented:** all C-1 through C-14 mock frontend workflows are on `feature/frontend-phase-8`. See the feature sections below and [Phase 8 spec](../frontend/phase-8-spec.md). Backend, real AI, TOTP provisioning and deployment remain separate work.

Checked against the repository on 2026-11-14.

- **Frontend Phase 1 (Foundation) is built** in `frontend/`: design tokens, UI components, admin and employee app shells, mobile navigation, a typed mock data layer and the `/dev/design-system` page. See [Frontend foundation](#frontend-foundation--implemented-frontend-phase-1).
- **Frontend Phase 2 (Auth flow) is built:** the seven `/login/*` screens and the route guard. See [Sign-in flow and route guard](#sign-in-flow-and-route-guard--implemented-frontend-phase-2). Note that the route guard is client-side only (navigation convenience); true security is enforced at the backend/API layer.
- **Frontend Phase 3 (Admin A) is built:** dashboard, employees, create/edit employee, departments and Roles / Post.
- **Frontend Phase 4 (Admin B) is built:** tasks, attendance, overtime, KPI rules, points and admin leaderboards.
- **Frontend Phase 5 (Admin C) is built:** salary and breakdown, daily/AI reports, complaints and settings.
- **Frontend Phase 6 (Employee panel) is built:** all nine `/me/*` routes and the notifications dropdown. See [Employee panel](#employee-panel--implemented-frontend-phase-6).
- **Frontend Phase 7A (Review fixes & architectural hardening) is built:** enforced strict admin/employee access checks (401 unauthenticated / 403 forbidden), inverted dependency direction (`lib/**` never imports from `features/**`, removed cross-feature imports), unified fixture constants (`MOCK_MONTH`, `MOCK_SYNC_TIME`, `MOCK_PASSWORD_CHANGED_FALLBACK`), extracted text into `messages/en.json`, removed dead code and unused exports, formatted files to <= 160 chars, added `.htaccess` for Apache/cPanel with `404.html` fallback, and aligned documentation. Phase 7B completed the final QA verification.
- **Frontend Phase 7B (QA pass) is complete:** every product route was checked at 1440/1024/768/390 with no page-level horizontal overflow, text meets 4.5:1 on glass (muted token raised to `#BECBDE`), Escape closes dialogs, menus and pickers while focus returns to the opener, reduced motion removes animation entirely, and the loader click-block time was measured without changing its configuration. Evidence is in [the QA checklist](../qa/qa-checklist.md).
- **Document-load Edge Sweep is built:** the root layout initially paints the stationary logo overlay on all routes, including sign-in. Client navigation does not restart it.
- The frontend runs on mock data only. Sign-in is a mock: there is no real authentication and no network calls. Note that `NEXT_PUBLIC_SHOW_DEMO_LOGINS=false` hides the card, but the fake demo credentials stay in the mock bundle until the mock is removed.
- **Backend code is in `backend/`:** Django models, migrations, services and API tests cover authentication, people, attendance/leave/sync, tasks, KPI/points and salary. See [backend/README.md](../../backend/README.md) for commands and verification limits.
- Root files present: `.gitignore`, `CHANGELOG.md`. The repository has no `README.md`, `CLAUDE.md` or `.github/` templates, although older docs link to them.
- Branches: `main`, `dev`, the phase branches through `feature/frontend-phase-6`, and `feature/frontend-phase-7`.
- The design PDF is kept locally at `docs/design/reference/Istiak Ads Management.pdf` and is ignored by Git (25 MB).
- Earlier versions of this file described a skeuomorphic frontend, an attendance-machines screen and a Laravel scaffold as implemented. None of that code is in this repository, so those sections were removed.
- Production is planned for cPanel shared hosting: Next.js static export served as files via `.htaccess` with clean URLs and `404.html` error document.

## Setup & run

Frontend (Node.js 20.19+ and npm):

```bash
cd frontend
npm install
npm run dev        # http://localhost:3000
```

| Command | Purpose |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Static export into `frontend/out/` |
| `npm run lint` | ESLint (also bans native `<select>` and native date/time inputs) |
| `npm run typecheck` | TypeScript |
| `npm test` | Vitest unit tests (salary, points, late rules, mock data consistency, password rules, OTP check, lock counter, route guard, demo logins) |
| `node scripts/resize-logo.mjs` | Regenerates `public/logo-256.png` and `logo-512.png` from `logo.png` |

Start at `/login/`. Demo logins (mock only): `sadia.karim` / `Glass@Sky7` opens the admin panel, `rahim.uddin` / `Ember@Field9` the employee panel, and `ayesha.siddika` / `Willow@Tide3` the first-login flow. Every 2FA step uses the fixed code `739184`; eight unique one-use backup codes are issued. Unknown usernames and wrong passwords are rejected, and five wrong attempts lock for 15 minutes. `/dev/design-system/` needs no sign-in. `NEXT_PUBLIC_API_MODE` defaults to `mock`, the only adapter that exists; `NEXT_PUBLIC_SHOW_DEMO_LOGINS=false` hides the demo card on `/login`; see `frontend/.env.example`. Note that the route guard is client-side only (for navigation convenience); real security comes from the backend. Note that setting `NEXT_PUBLIC_SHOW_DEMO_LOGINS=false` hides the login card, but the fake demo credentials stay in the mock client bundle until the mock is removed.

There is nothing to set up for the backend yet.

### Static host deployment (cPanel / Apache)

Final acceptance on 16 Nov adds `frontend/scripts/export-rsc.mjs` as the build's postbuild step. It preserves generated files and adds dotted aliases for nested `__next.*` segment payloads emitted on Windows. This resolves the previously recorded RSC prefetch 404s on a plain static host; three filesystem regression tests cover payload contents, flat exports and repeat runs. Run `npm.cmd run build` to generate the complete deployable output. Python's server does not apply Apache's `ErrorDocument`; custom missing-URL rendering still needs the supplied `.htaccess` on the target host.

Next.js static export generates static files in `frontend/out/` (with `trailingSlash: true`). For Apache/cPanel deployment:
- `frontend/public/.htaccess` is copied to `frontend/out/.htaccess` during the build.
- It configures `Options -Indexes`, `DirectoryIndex index.html`, clean URLs (redirecting non-trailing-slash directories to trailing slash and serving `index.html`), and `ErrorDocument 404 /404.html`.
- `404.html` is automatically emitted by Next.js static export from `src/app/not-found.tsx`.
- Simply upload the contents of `frontend/out/` (including `.htaccess`) to your cPanel `public_html/` or document root.

## Modules / features

### Real backend plan and API contract - planned

The new [backend plan](../backend/backend-plan.md) specifies architecture, tenant constraints/history, server-owned payroll/KPI/report/time/productivity rules, a provider-neutral Stellar RAMS sync design, bounded cPanel jobs, deployment/backup/security and B1-B19 done criteria. The [API contract](../backend/api-contract.md) maps all 71 current ApiClient methods and all command variants to 88 distinct compatibility endpoints, plus eight explicit live security/operations endpoints. It includes request/response JSON, copied DTO schemas, exact lowercase error codes, access, pagination and retry behavior. There are 67 planned tables, including audit and framework infrastructure.

No API, migration, live adapter, dependency or frontend behavior was added in this documentation task. Report content/snapshots and metadata will be stored server-side; PDF bytes remain generated by browser jsPDF. Real TOTP/eight hashed one-use codes, secure temporary credentials and reauthentication replace the documented mock limitations at live cutover. Older security-question, office-PC sync and speculative integration claims are superseded; unknown RAMS details still require vendor confirmation. Source/spec disagreements and actual owner questions are listed explicitly in the plan.


### Browser QA - Phase 7B

Final acceptance on 16 Nov 2026 repeats the requested Sadia, Rahim and Ayesha workflows at 1440px and 390px against the production export. All user workflows and guards passed; daily/weekly PDFs were downloaded and validated. Completed workflows have no runtime or console errors after the RSC filename correction. The custom 404 artifact is verified, while arbitrary-URL mapping remains an Apache host check because Python ignores `.htaccess`. See [Final acceptance](../qa/qa-checklist.md#final-acceptance--16-nov-2026) for exact coverage and the isolated sidebar evaluation. The final branch has 319 passing tests; the optional sidebar stays excluded.

The production export was checked in local Chromium for 123 route/user cases, refreshes, metadata, guards, internal destinations and four widths. Detailed evidence and remaining follow-up are in [the QA checklist](../qa/qa-checklist.md). Individual pages now declare titles and descriptions. Both dashboards derive their greeting from the shared Dhaka clock; the admin subtitle uses its date. Shared dialogs restore focus after close, including autofocus forms. Password resets, roster login slips and preview-only controls clearly state their mock limitations; authentication behavior is unchanged.

Stage 4 closed the remaining accessibility and responsive gaps: `--color-muted` is `#BECBDE`, neutral badges use white text and danger badges navy, the 390px design-system overflow is fixed, and reduced motion disables animation and transition instead of using near-zero durations. Stage 5 recorded loader timing without changing it (`minimumTime` 1200ms, 600ms fade): after `load` the overlay blocks clicks for 1,091ms on `/admin/dashboard/` and 1,136ms on `/login/`, then is removed 1,812–1,818ms after navigation start. A 320-check four-width sweep and a 6,879-node rendered-pixel contrast sweep found no failures.


### Clock consistency - Phase 7B

The mock remains anchored to 10 Nov 2026 at 11:30 AM. Initial Last sync is 11:20 AM; explicit Sync now records the same shared `nowTime()` rather than the real computer clock. Old future/invalid same-day sync labels are normalized on read while valid earlier values remain. The elapsed clock and anchor used by Phase 8 breaks remain unchanged. All clock constants and display normalization live in `lib/clock.ts`.

### Leaderboard QA polish - Phase 7B

KPI ranks and previous matching-period ranks derive from applied point entries, using calendar months and Monday-Sunday weeks. Ties use competition ranks and name/ID ordering; absent history and All-time have no invented arrow. Productivity keeps the Phase 8 scorer and source-derived previous ranks. Shared podiums use gold/silver/bronze accents; KPI tables add a relative points-bar column and Show all/Show less. Ledger writes, pending candidates, salary and productivity calculations are unchanged.

### Compact date labels - Phase 7B

`lib/format.ts` centralizes compact day, weekday and timestamp labels in Asia/Dhaka; existing short-date helpers delegate to it. Visible task/work/point/KPI/period/productivity dates use those helpers. Full date-picker and branded PDF metadata retain their unambiguous full-date form; storage, query parameters, IDs, filenames and CSV dates retain ISO values. Tests cover month/year rollover, leap day, invalid values and timezone conversion.

### KPI condition chips - Phase 7B

The rule builder presents compatible conditions as selectable chips with pressed state, keyboard focus and wrapped labels. The existing numeric threshold, schema, preview evaluator and pending-approval semantics remain unchanged. The PDF's extra Add condition action is omitted because the approved rule contract has one condition per rule; this task does not introduce compound rules.

### Attendance and overtime exports - Phase 7B

Both admin work screens offer Custom From/To DatePickers and reject reversed ranges with an inline explanation and empty results. Export downloads the exact filtered table rows across pagination, with names, statuses and actual applied overtime points; pending proposals remain separate. CSV cells quote delimiters/newlines and neutralize formula prefixes even after whitespace. `lib/logic/csv.ts`, `lib/export.ts` and the shared DateRange component contain reusable behavior. No permission or KPI transition changed.

### Employee editor modes - Phase 7B

Create and Edit existing share the existing employee form. The mode control and searchable employee picker load one selected employee with a fresh form key; Create restores a blank new account. Existing direct edit URLs and missing-record handling remain available. No credential, onboarding, validation or API behavior was changed.

### Dashboard QA polish - Phase 7B

The admin dashboard now compares recorded present/late counts with yesterday, rolling seven-day overtime with the preceding seven days, and pending tasks using creation/completion audit dates. Missing comparison evidence displays a neutral message. Task/overtime totals use canonical work records. The 7/30-day attendance chart derives actual dates and preserves gaps rather than fabricating attendance. Phase 8 effective PL and approved-only KPI projections remain unchanged. `lib/logic/dashboard.ts` contains the tested selectors.

### Frontend formatting - Phase 7B

Prettier 3.10.1 (MIT, development only) provides one reproducible formatter for the existing TypeScript/React/CSS/JSON source. It is the sole dependency authorized for Phase 7B; the existing linter does not format source. `frontend/.prettierrc` uses double quotes, semicolons, two spaces and print width 110. `npm.cmd run format` writes only `src`; `npm.cmd run format:check` verifies it. Generated output, dependencies, lock files and PDF assets are ignored. The setup and source-formatting changes are committed separately.

### Phase 8 operational and security workflows - implemented

- Paid Leave: `/me/leave/` and `/admin/leave/` share inclusive, reasoned requests and atomic decisions. Approved scheduled dates appear as PL on both calendars, remain paid and are excluded from missing-report/productivity denominators. Off days retain precedence; overlapping requests, punches and finalized payroll conflict. Rejections require a reason; both decisions notify the employee.
- Attendance: `/admin/attendance/` includes a named roster calendar and selected-day list, filters and pagination. `/me/attendance/` browses past months with selected-month summaries, PL and empty-history states.
- Meeting Zone: `/me/meetings/` records titled meetings inside attendance and current-time bounds, warns on overlap and counts union time once. Submitted daily dates are locked in both UI and API. Admin reads are view-only.
- Lunch Zone: `/me/lunch/` persists one active timestamp-based break. A shell dialog locks navigation across refresh until Stop or Log out. One-hour reminders deduplicate; admins can end a flagged break with a reason. Shared selectors subtract overlapping break intervals once, preserve overnight sources and exclude breaks from approved overtime.
- Complaints: `/me/complaints/` exposes all company complaints through sanitized projections, All/Mine/Tagged search and a centered compose modal. Username mentions include admins; anonymous identity and private notes remain protected. Admin sets independent Review/Resolved/Unsolved and Not assessed/Valid/Invalid dimensions on `/admin/complaints/`.
- Security: first login follows temporary password, new password, authenticator confirmation, eight backup codes and dashboard. Codes are unique, reusable for five years from issue and stored only as digests. Regeneration invalidates the old generation; admin reset clears setup. Temporary passwords actually authenticate; completed onboarding persists in the tab session. The fixed OTP and non-scannable QR remain explicit mocks.
- Contracts/logic/hooks/stores follow `lib/api/phase8-types.ts`, `lib/logic/`, `lib/hooks/` and `lib/api/mock/`; details and verification are in each item's task entry and tests. No backend or additional dependency beyond jsPDF.


### Derived productivity — implemented (Phase 8 C-14)

The pure v1 scorer in `lib/logic/productivity.ts` implements the documented 40/30/15/10/5 weights, example87, bounded components and zero for absent evidence. Periods average every eligible completed scheduled day, exclude PL/Off/pre-joining and today, and show coverage. Public rankings contain identity/rank/score/coverage only; owner mine and admin details expose numerical inputs. Ties use competition ranks and stable name/ID order. Daily submission captures task counts and schedule as well as time. Net overtime subtracts overlapping breaks; overnight break sources are retained. Dashboard cards, Productivity tabs and admin AI analytics derive from these sources. Edited period summaries and KPI points have no score effect. All-time shows the available history range in details. No external AI or backend.

### Reviewed period reports — implemented (Phase 8 C-4)

The review and incomplete-coverage acknowledgements use the shared visible Checkbox component. Final acceptance found that the text-input wrapper collapsed the native checkbox controls; the labels worked but their checked state was invisible. Submission rules are unchanged.

Weekly (Monday-Sunday) and calendar-month tabs on employee/admin report routes summarize submitted daily reports directly. Closed periods require sources; coverage includes every scheduled day except PL/Off/pre-joining. All seven sections are editable, review and incomplete coverage gates protect submission, regeneration replaces edits only after confirmation, and stale drafts cannot submit. Submission is immutable/retry-safe and does not award additional KPI points. Ready/submitted notifications and branded PDFs reuse report infrastructure. Admins cannot read drafts or edit reports; employees receive only their own. Pure logic, store and access tests cover these contracts.

### Structured daily reports — implemented (Phase 8 C-3)

Employees edit auto-filled Done/Upcoming lists and an optional note on `/me/daily-report/`; meetings, breaks, work and approved overtime use shared source selectors. Submission locks the snapshot and queues eligible KPI approval atomically. History shows Submitted/Late/Missing; admins read submitted reports on `/admin/daily-reports/`. Preview and download use branded paginated PDFs with the company logo, generation timestamp and username/date filename. jsPDF 4.2.1 is dynamically loaded on interaction. Owner-scoped methods deny foreign IDs; admin lists exclude drafts. No backend changes. Unicode lines use browser font shaping and are embedded as images; Latin text stays selectable. The unchanged logo is embedded at the top.


### KPI approval queue — implemented (Phase 8A, C-11)

- `/admin/points/` switches between Applied points and KPI Approve list; a desktop table and mobile cards show employee, date, rule snapshot, signed points, BDT impact and Approve/Reject confirmation. Rejection requires a written reason. `/me/points/` shows only the employee's proposals, including pending and decided history; pending/rejected values never feed totals, salary or rankings.
- `ApiClient.kpi.candidates/decide` require admin (401 signed out, 403 employee). `mine` requires employee and derives ownership. Decision audit and an approved ledger entry share one work-store write; identical retries apply once, conflicting decisions return 409. Finalized payroll blocks approval but permits rejection/current-month manual correction. Notifications are generated once per decision for the affected employee only.
- New event evaluation snapshots rules/versions and caps proposals per day. Rejected/processed events are never recreated on rule edits, refresh or task toggles. Task completion, overtime time approval and structured daily submission queue proposals. Scanner Sync evaluates new attendance/checkout/overdue/missing-report sources; legacy source IDs are consumed during migration to avoid duplicating past awards. Off/PL days are excluded from attendance/report-missing events. Rule previews remain read-only.
- Existing automatic work/historical points remain applied with deterministic approved audit records. Positive/negative pending demos support review. Overtime tracks proposed and actually applied points separately; approval of time alone awards no KPI. C-3 replaces upload submission with structured snapshots using the same rollback-capable report/KPI transaction.
- Key files: `lib/api/phase8-types.ts`, `lib/logic/kpi.ts`, `lib/hooks/use-kpi.ts`, mock kpi/work/me/adapter stores, `components/surface/kpi-review.tsx`, Points/Overtime screens and messages. No backend/table/dependency change; future Laravel contracts remain in the spec.
- Build, typecheck, lint and 195 tests pass (14 new KPI tests). Tests cover every new method's access, own-data projection, +/- exclusion, salary/rank changes, concurrent/repeated decisions, rejection, snapshots/caps, overtime stages, historical migration, finalized payroll, notifications and report rollback. Browser verification is recorded in this item's task log.

### Employee-owned tasks — implemented (Phase 8A, C-5)

- `/me/tasks/` has Today's Task and Upcoming Task cards, employee-only creation with optional client/note, upcoming-date validation, Change date and own status controls. Overdue open tasks remain in Today; completed history remains available. Existing admin Kanban/Table/filter views remain on `/admin/tasks/` with no creation/status/assignment controls.
- `ApiClient.tasks.mine/create/reschedule/setStatus` require a completed employee session and derive ownership. Foreign/missing IDs return 404. Removed admin commands are rejected even via direct calls. Legacy `me.execute(taskStatus)` delegates to the owner-checked service. Admin reads the shared canonical store.
- `lib/schemas/tasks.ts`, `lib/logic/tasks.ts`, `lib/hooks/use-tasks.ts`, `lib/api/phase8-types.ts` and `mock/task-store.ts` follow Phase 7A import direction. New task audit fields are optional on legacy-compatible WorkTask; read migration fills them deterministically. Existing assignment information is retained as legacyAssignedBy. No dependency/backend/database changes.
- Completion writes one event per task, retaining original due date through reschedules/toggles. It does not apply points; C-11 connects events to pending approval candidates. Ten tests add method access, validation, ownership, rollover and deduplication coverage (181 total).

### Immutable manual KPI adjustments — implemented (Phase 8A, C-10)

- Admin Points and salary-breakdown reuse the reasoned manual adjustment modal; existing entries/totals have no edit/delete endpoint. Each new signed entry stores the actual session admin and timestamp. “Correct entry” creates a linked opposite adjustment with a fresh written reason and locked employee selection; employee history displays the correction reference.
- `work.execute(manual)` now requires a request idempotency key. Identical retries return the prior ledger; conflicting key reuse returns 409, invalid reasons/magnitudes return 422. Signed-out sessions receive 401 and employees 403 before input processing. Manual points apply immediately as explicit admin decisions; automatic KPI proposals require C-11 review.
- The active date is derived, never writable; finalized-current-month writes are denied. No new backend/table/dependency. Key files: shared manual-points modal, work store/types/schema/adapter, PointEntry audit fields, shared work query hook and admin/employee Points screens. Legacy records retain their existing optional audit fields.
- Logic/access coverage adds 11 tests (171 total). Browser checks at 1440/390 verify empty reason rejection, successful addition, opposite linked correction, actual admin audit and employee reason visibility; no JavaScript page exceptions or page-width overflow. Screenshots remain in system temp. Required build/typecheck/lint/tests pass.

### Monthly late salary policy — implemented (Phase 8A, C-8)

- Default: three distinct late dates per salary-day cut; floor division calculates cuts, monthly modulo calculates the remainder, and base/30 is rounded only after multiplying by cuts. The threshold remains configurable from 1–31. Strict office-start-plus-grace classification is unchanged.
- Settings cannot edit the divisor. A one-time mock migration upgrades the old default two to three and normalizes the active divisor to 30; other custom thresholds and finalized snapshots remain intact. A subsequently saved threshold of two stays two. Admin attendance counts each row's month, and duplicate punches do not multiply lates.
- Key files: `lib/payroll.ts`, `lib/logic/admin-c.ts`, `lib/schemas/admin-c.ts`, `lib/api/mock/admin-c-store.ts`, Settings/attendance screens and existing query hooks. Existing admin Settings API and access checks are reused; no new endpoint, table or dependency.
- Verification: build, typecheck, lint and all 160 tests pass (baseline 148). Browser checks on the static export passed for five admin and three employee views at both 1440px and 390px, including real demo login/OTP and saving a custom threshold through refresh. Screenshots are in system temp only.
- Remaining Phase 8A contracts are not implemented by this checkpoint. Generic payroll helpers still accept saved historical divisors so finalized legacy snapshots can retain their policy; active Settings only accepts 30.

### Frontend foundation — implemented (frontend Phase 1)

| Field | Current description |
| --- | --- |
| Purpose | Shared base for every later screen: the dark glass design system from the PDF, the app shells and the mock data layer |
| How it works | Tokens and surface utilities (`glass`, `glass-strong`, `glass-tint`, `well`, `gloss`, `type-*`) are defined once in `globals.css`. Restyled shadcn/Radix primitives sit in `components/ui`, app-level components in `components/surface`, shells in `components/shell`. `AppShell` renders the sidebar from 1024px up and the bottom navigation below it, the topbar (search focused by `/`, date, notifications popover, user menu) and the content area. Data flows through `ApiClient` (`lib/api/types.ts`) into TanStack Query hooks; only the mock adapter exists. Salary, points and late rules are pure functions in `lib/payroll.ts`. In mock mode "today" is fixed to Tue 10 Nov 2026 (`lib/clock.ts`). UI strings come from `messages/en.json` through `t()`. |
| Key files | `frontend/src/app/globals.css`, `layout.tsx`, `providers.tsx`, `app/dev/design-system/page.tsx`, `app/(admin)/layout.tsx`, `app/(employee)/layout.tsx`, `components/ui/*`, `components/surface/*`, `components/shell/*`, `components/shell/app-shell.tsx`, `lib/payroll.ts`, `lib/format.ts`, `lib/clock.ts`, `lib/i18n.ts`, `lib/api/*`, `messages/en.json`, `types/index.ts`, `next.config.ts`, `eslint.config.mjs` |
| API endpoints | None. Mock adapter methods: `auth.me/login/logout`, `settings.get`, `shell.status/notifications`, `departments.list`, `roles.list`, `employees.list/get`, `points.listForEmployee`, `attendance.listForEmployee`, `salary.breakdown` |
| Database tables | None |
| Permissions | Strict client mock checks: company-wide methods require an authenticated admin session (401 unauthenticated / 403 forbidden), employee panel methods require an employee session, and per-person methods restrict employees to their own data. Note that client-side route guards are for navigation convenience only; true security is enforced by the backend API. |
| How to test | `cd frontend; npm run lint; npm run typecheck; npm test; npm run build`, then open the pages listed under Setup & run and compare with the PDF |
| Known limitations | Frontend mock only; no live backend API connected yet. Real credentials, RBAC enforcement, and database will arrive with the backend. |

### Employee panel — implemented (frontend Phase 6)

Phase 8 sections above supersede the original upload, task ownership, complaint status and productivity behavior described in this baseline.

| Field | Current description |
| --- | --- |
| Purpose | The signed-in employee's own dashboard, tasks, attendance, points, salary, daily report, complaints, profile and leaderboards, plus the notifications dropdown in both panels |
| How it works | Every `/me/*` screen reads one query, `api.me.get()`, which returns `MyData`: one person's records built from the same mock stores the admin screens use (people, work, admin). Salary rows come from `payrollRows`, late days from `lateRecords` and ranks from `rankEmployees`, so the numbers equal the admin's for that person. Actions go through `api.me.execute()`: task status (own tasks only, written to the shared work store), report submit (written to the admin's report list), complaint draft/send (sent complaints go to the admin inbox as Open), password change and the two 2FA mocks. |
| Screens | **Dashboard:** today card, salary preview, five stat cards (the late card warns when one more late costs a day), my tasks, recent points; the layout below 1024px follows the PDF's mobile page. **Tasks:** Open / Done this month / All tabs, list with a status select per task, Kanban toggle in the admin Kanban look. **Attendance:** month stepper, late banner, five stats, month calendar with legend, daily records with CSV export. **Points:** four stats, earned-vs-deducted SVG bar chart for four months, tip line, history with All / Earned / Deducted. **Salary:** itemised bonus, point deductions and late deduction, "You'll receive", This month, salary and increment history; Payslip PDF is available only after the month is final (a mock download in mock mode; not connected yet in HTTP mode). **Daily report:** drag-drop or browse (PDF only, up to 10 MB, fake progress), optional note, past reports with status and a preview. **Complaints:** form with @-search tagging and "Hide my name from tagged people", save draft, send, list with status tabs. **Profile:** read-only job details, change password with the auth-flow rules, 2FA card with confirm dialogs. **Leaderboards:** the Phase 4 podium and ranked table, KPI / Productivity, Weekly / Monthly / All-time, "Your position" card and highlighted own row. |
| Key files | `frontend/src/features/me/*` (`logic.ts` holds every calculation), `features/shell/logic.ts`, `lib/api/me-types.ts`, `lib/api/mock/me-store.ts`, `lib/api/mock/phase6.test.ts`, nine routes under `app/(employee)/me/` |
| API endpoints | None. Mock-only `me.get/execute` and `shell.markNotificationsRead`. |
| Database tables | None. Complaint drafts, the password-changed date and read notification IDs are kept in tab sessionStorage under `ia.mock.me.v1`. No password is stored. |
| Privacy | `MyData` holds one person's tasks, attendance, points, salary, reports and complaints. Colleagues and leaderboard rows carry only ID, name, department and avatar tone plus the ranking total; no salary, username or schedule. Under the Phase 7A access check enforcement, signed-out callers to company-wide or per-person methods are rejected with 401 unauthenticated. Signed-in employees are forbidden (403) from calling company-wide methods (`work`, `dashboard`, `employees`, `admin`, `settings`, `shell.status`). Reading another person's salary/points/attendance returns 404 not_found, exactly like an ID that does not exist, so employee IDs cannot be probed. Signed-in admins are forbidden (403) from accessing employee-only `me` endpoints. Internal complaint notes are removed; a hidden author shows as "Anonymous" to tagged people. The route guard keeps employees out of `/admin/*` on the client. Note that client route guards are navigation conveniences only; real security comes from the backend API. |
| Mock clock | Employee screens use 11:30 AM on Tue 10 Nov 2026 (`MOCK_NOW_TIME` in `lib/clock.ts`), the time the PDF's employee pages were drawn at ("Worked so far 1h 38m", "6h 30m left"). |
| Seed changes | So both panels agree: Rahim's seven open tasks from the PDF were added (board totals stay 14 / 11 / 9 / 4 with 4 overdue); his November report history was added and today's report starts unsubmitted; his in-review and two resolved complaints use the PDF's titles (inbox totals stay 4 / 3 / 18); his Aug–Oct point history is split into earned and deducted entries with the same monthly net. |
| How to test | `cd frontend; npm.cmd run build; npm.cmd run typecheck; npm.cmd run lint; npm.cmd test`. Sign in as `rahim.uddin` / `Ember@Field9` with `739184` and open each `/me/*` route. Change a task status, submit a PDF, send a complaint, then sign in as `sadia.karim` and check Tasks, Daily reports (10 Nov) and the complaint inbox. |
| PDF differences | Listed in the Phase 6 task log entry below. |

### Document-load Edge Sweep — implemented

- `components/shell/page-loader.tsx` is rendered once by the root layout, before the providers. Its initial React markup is included in exported HTML; React state handles fading and unmounting without scripted DOM removal. A top-of-file config controls background, glint/glow colours, loop duration, minimum time and the optional wordmark (off).
- The overlay waits for document load and 1.2 seconds from navigation start, fades for 0.6 seconds, and stops intercepting pointers during the fade. An eight-second safety timer starts dismissal if load stalls. Reduced motion hides the glints and dismisses almost immediately after load. The root layout persists across client navigation, keeping the dismissed state.
- `page-loader.css` scopes all selectors and keyframes with `page-loader-`. Only outline dash offsets animate (2.16 seconds, linear, infinite); the image remains still. Scoped CSS is used because the existing Tailwind Turbopack rule did not export CSS-module class names correctly; build configuration is unchanged.
- `public/logo-loader.png` is a 640×640, 59,195-byte transparent derivative of `logo.png`, which already had transparency. The derivative uses a square crop with a small even margin, mild colour-noise smoothing and alpha quantization for compression. Original assets are unchanged. OpenCV alpha > 0.5 contours, simplified at 1.5px, supply one closed body path and one dot path. Maximum contour deviation is under 1.5px at source scale. Image-processing tools, outline overlays and browser captures remain in system temp; no npm dependency was added.
- Browser verification on the plain static export covers `/login/` and `/admin/dashboard/` at 390px and 1440px, normal/reduced motion, sampled loop frames, stationary image bounds and identical 0%/100% pixels. Delayed-load gating, click-through fading, safety dismissal and client navigation are also checked. Login → 2FA → dashboard, refresh, Employees navigation and logout pass without JavaScript errors. All 110 existing tests, lint, typecheck and the 30-route static build pass.

### Admin C — implemented (frontend Phase 5)

| Field | Current description |
| --- | --- |
| Purpose | Payroll previews, report review, complaint handling and company settings |
| How it works | Salary shows all 27 employee rows calculated with the existing payroll helpers, month/department/search filters, five totals, keyboard-accessible row selection, increments and a calculated four-month chart. Closed months can be finalized into a tab-session snapshot of rows, policy and source records. Breakdown uses `?id=` and optional `&month=`, explains the full equation, lists positive/negative points and groups lates by the configured cut threshold. Group rounding sums exactly to the payroll helper's deduction total. Incomplete groups and the one-late-away warning are calculated. Manual adjustment reuses Phase 4's manual-points modal. Reports have date/department filters, Submitted/Late/Missing counts, load-more and a three-page mock PDF view with AI summary. Late is a subset of Submitted. AI reports use distinct weekly/monthly mock snapshots, an eight-week SVG chart, department bars, suggestions and attention/highlight cards; no AI API is called. Complaint tabs/search, anonymous authors, tagged people, replies, admin-only notes and status changes use the session store. The sidebar badge counts Open complaints. Admin Settings now load/save via the real backend in HTTP mode (company info and logo, late policy, Stellar integration, 2FA/password actions, office hours, points/salary and notification toggles enforced server-side), with per-card save, toast limits and unsaved-change guards; the mock adapter still provides session-only settings in mock mode. |
| Key files | `frontend/src/features/admin-c/*`, `features/settings/hooks.ts`, `lib/api/admin-c-types.ts`, `lib/api/mock/admin-c-store.ts`, `lib/api/mock/data/admin-c.ts`, `lib/api/mock/phase5.test.ts`, six new admin routes including `salary/breakdown/page.tsx` |
| API endpoints | In mock mode: admin-only mock `admin.get/execute`; settings/work/employee/salary/shell adapters share policy, historical point records and complaint state. In HTTP mode, Settings uses the real backend: `GET /api/v1/admin/settings/company`, `GET`/`PUT /api/v1/admin/settings`, `PUT /api/v1/admin/integrations/stellar`, `POST`/`DELETE /api/v1/admin/settings/logo`, and branding reads `GET /api/v1/company/branding`, `GET /api/v1/company/logo` (signed-in, company-scoped). |
| Database tables | Mock mode persists admin data in tab sessionStorage under `ia.mock.admin-c.v1`. HTTP mode persists company settings, the encrypted Stellar credential and the company logo in `company_settings` (migration `core.0004_company_logo`); credential material is never returned, and logos are company-scoped. |
| Permissions | Existing guard and demo accounts remain. A reason is required for 2FA reset; the mock logs the admin and reason, clears backup-code metadata and routes the employee to authenticator setup at next login. A helper filters internal messages for employee-facing consumers; current employee sessions cannot read the admin payload. This remains a frontend mock, not real security. |
| Session policy | Saving grace or late days per cut immediately affects attendance, salary and dashboard/employee attendance states for this session, overriding individual grace values for these calculations. The day rate is fixed at base ÷ 30 and is not part of the Settings form (Phase 8A). Point value changes affect monetary previews. The KPI checkbox updates the Late check-in rule's enabled state and threshold; already-awarded point history is retained. Finalized payroll uses its saved policy and source records. Office-hour defaults populate new employee forms while existing individual schedules stay separate. |
| How to test | `cd frontend; npm.cmd run lint; npm.cmd run typecheck; npm.cmd test; npm.cmd run build`. Use the demo credentials above and `739184`. Check all six Phase 5 routes; select salary rows, add an increment, adjust points, finalize October, page/filter reports, select AI periods, reply/change complaint status, save policy and reset an employee's 2FA. Reload to check session persistence. |
| PDF differences | The original employee fixtures and Phase 4 point ledger are preserved, so initial company base is 8,59,000 BDT, bonus +14,400, point deductions −1,900 and net 8,66,366 rather than the PDF's conflicting aggregate values. Late deductions do match −5,134 (five salary days across four people), and Rahim's net remains 32,233. Reports show the PDF's 22 submitted / 3 late / 5 missing; AI weekly stats match 78, 41 tasks, 142/156 and 13 late check-ins, with calculated on-time tasks at 85% rather than 86%. Dates mostly use ISO labels, charts and controls reuse existing primitives, and the complaint median-reply statistic is omitted because the fixture does not supply enough reply history. Settings apply immediately for the session rather than “next payroll month,” as the owner requested. Company time zone/currency remain fixed to the app's Dhaka/BDT contract. Notification settings persist; no external notification service exists. |
| Mock actions / limits | In mock mode, payslip/report PDF and ZIP downloads and some previews remain mock-only (the PDF preview is HTML content with page controls, not a real uploaded PDF). Mock AI snapshots do not regenerate when operational records change and never award points. Salary months use the mock roster and supplied historical point records; no proration, employment-history reconstruction or backend payroll processing was added. Static export remains compatible with the previously documented nonfatal RSC prefetch fallback. |

### Admin B — implemented (frontend Phase 4)

| Field | Current description |
| --- | --- |
| Purpose | Admin task, scanner attendance, overtime, KPI rule and points management, with company-wide leaderboards |
| How it works | Six new routes use existing glass tokens, controls and the mock API through TanStack Query. Tasks have four Kanban columns, a sortable/paginated table and combined filters; since Phase 8A (C-5) the admin view is read-only and employees create and update their own tasks. Attendance ranges and flags derive from per-person punches and schedules; monthly late counts use existing payroll helpers (strictly after start + grace, three lates per salary day by default (Phase 8A)). Mock sync updates the shell's last-sync time. Overtime decisions and bulk approvals persist and propose full hours up to three points per employee/day; since Phase 8A (C-11) the proposal waits in the KPI Approve list and is never applied twice. Partial entries share the daily cap. Nine editable/toggleable KPI rules match typed mock events; last-week previews deduplicate events and enforce scope, thresholds and daily limits without writing awards. Manual points require a trimmed reason of at most 200 characters, show salary effect through pointsToBdt, and retain notification intent; the corrections linked to one entry can never add up to more than that entry. Notification requests appear through the existing mock notification adapter. KPI and productivity rankings include all employees, with period filters and no admin “You” highlight. |
| Key files | `frontend/src/features/work/*`, `src/components/surface/leaderboards.tsx`, `src/lib/api/work-types.ts`, `src/lib/api/mock/data/work.ts`, `work-store.ts`, `phase4.test.ts`; six new admin route pages |
| API endpoints | None. Added `ApiClient.work.get/execute`. Existing mock shell, points, salary preview and dashboard summaries share the updated ledger/sync state. No backend or real network API. |
| Database tables | None. Work state uses tab sessionStorage key `ia.mock.work.v1`; people state remains separate. |
| Permissions | Existing Phase 2 admin route guard, unchanged; frontend navigation convenience only. |
| How to test | `cd frontend`, then `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run build`. Serve `out` with a plain static server, sign in as sadia.karim and open tasks, attendance, overtime, kpi-rules, points and leaderboards. Exercise create/status, flags/sync, bulk/row decisions, rule preview/edit/delete and manual points, then reload. |
| Static-host findings | Reproduced the flattened RSC request `/admin/roles/__next.!KGFkbWluKQ.admin.roles.__PAGE__.txt` returning 404; the export emits a nested `__next.!KGFkbWluKQ/admin/roles/__PAGE__.txt`. Browser checks retained a window marker across client navigations with no document request and no page errors. Next.js recovered via its fallback. Nonfatal failed-resource requests remain visible, as do prefetch 404s for future-phase pages. Routing/configuration was left unchanged because navigation works. Apache/cPanel itself was not available; validation used Python's plain static HTTP server. |
| PDF differences / limitations | The PDF calls 38 tasks “open” while its columns include nine done; the screen correctly shows 29 open, with column totals 14/11/9/4. All cards render with scrolling within columns, rather than only the PDF's sample cards. Attendance uses the original 27-person roster (two on leave), preserves Rahim's historical records, and shows even small overtime amounts, so contradictory PDF attendance totals/flags differ. Overtime matches 46h 30m, 11 people, four pending and 18 already-awarded points. Point history preserves Phase 1–3 employee totals, named examples and Rahim's history rather than inventing the PDF's incompatible 255 rows/+214/−43/12 manual totals. Productivity is dated mock score data, not an AI service. Rule conditions use existing selects and a numeric threshold instead of the PDF's inline sentence controls; the preview uses typed aggregate mock events. Relative date labels, exact spacing and secondary exports/Custom range are omitted where not requested. Admin ranking omits the employee-only personal-position panel and uses pagination to show everyone. No Phase 3 gaps or Phase 5 screens were added. |

### Admin A — implemented (frontend Phase 3)

| Field | Current description |
| --- | --- |
| Purpose | Admin overview and employee, department and job-title management |
| How it works | The roster contains 27 employees: Digital Marketing 7, Graphic Design 5, Video Editing 5, Web Development 4, Sales & Content 6; 25 active and 2 on leave. Original 11 records are unchanged. Dashboard totals, stacked SVG attendance, podium and employee counts derive from records. The employee table combines search, department, role and status filters with sorting, pagination and CSV export. Create/edit use RHF + Zod, account/job/schedule sections, live preview, generated temporary credentials, username availability and weekly-off controls. Catalogs use shared list and modal patterns. All reads/mutations pass through the mock API and TanStack Query. |
| Key files | `frontend/src/features/dashboard/*`, `features/employees/*`, `lib/employees.ts`, `lib/api/admin-types.ts`, `lib/api/mock/store.ts`, `lib/api/mock/data/dashboard.ts`, `lib/api/mock/phase3.test.ts`, `components/surface/time-picker.tsx`, six admin route pages |
| API endpoints | None. Added mock `dashboard.get`, `employees.save/usernameAvailable`, `departments.save`, `roles.save`. |
| Database tables | None. People records persist in sessionStorage under `ia.mock.people`; closing the tab ends the session. No password is persisted. |
| Permissions | Existing admin route guard; mock navigation convenience only. |
| How to test | Run lint, typecheck, Vitest and static build. Sign in as `sadia.karim` with the fixed demo password `Glass@Sky7` and code `739184`. Open dashboard, employees, new/edit employee, departments and roles. Save and reload to verify session edits. |
| Known limitations | Frontend mock only. New employee credentials do not extend Phase 2 sign-in behavior. Slip expiry text is from the PDF and is explicitly labeled unenforced mock behavior. Create starts blank at IA-1029 since Ayesha already exists. Active filters exclude leave records despite the PDF's inconsistent sample. Attendance totals follow the records and differ from contradictory PDF totals; leave is shown separately. Seven-day chart only; 30-day mode and comparison trends are omitted. Time picker uses shared popover/select controls. All admin sidebar routes now resolve; employee routes from Phase 6 remain unimplemented. |

### Sign-in flow and route guard — implemented (frontend Phase 2)

| Field | Current description |
| --- | --- |
| Purpose | One login for admins and employees, the first-login steps (new password, Google Authenticator 2FA, backup codes), the 2FA code on every later login, forgot password, and keeping each visitor on the pages they may see |
| How it works | `SessionUser.authStep` says which sign-in step is still open (`new_password` → `two_factor_setup` → `backup_codes` → `done`, or `verify` → `done`). Each screen calls one `ApiClient.auth` method through a TanStack Query mutation; on success the session query is updated and the browser moves to `destinationFor(user)`. `RouteGuard` wraps the `(auth)`, `(admin)` and `(employee)` layouts and `/`, and redirects with `resolveRedirect(user, pathname)`. Forms use React Hook Form + Zod. Password rules: 8+ characters, 1 uppercase, 1 number, 1 symbol, with a four-bar strength meter. The OTP field has six boxes with auto-advance, backspace and paste. Wrong codes count down "N attempts left"; the fifth locks the form for 15 minutes. Logout clears the query cache; pages restored from the browser's Back/Forward cache reset their data so the guard decides again. On mobile the header sits on the page, the form has its own card and the footer is at the bottom of the screen. |
| Key files | `frontend/src/lib/auth/` (`password-rules.ts`, `otp.ts`, `lockout.ts`, `guard.ts`, `auth.test.ts`), `features/auth/` (`hooks.ts`, `schemas.ts`, `route-guard.tsx`, `auth-screen.tsx`, `login-form.tsx`, `demo-logins.tsx`, `welcome-notice.tsx`, `new-password-form.tsx`, `two-factor-setup.tsx`, `mock-qr.tsx`, `backup-codes.tsx`, `verify-code-form.tsx`, `forgot-password-form.tsx`), `app/(auth)/layout.tsx`, `app/(auth)/login/**/page.tsx`, `app/page.tsx`, `app/providers.tsx`, `lib/api/mock/mock-adapter.ts`, `lib/api/mock/data/auth.ts`, `lib/api/mock/data/demo-accounts.ts`, `components/shell/brand-logo.tsx`, `scripts/resize-logo.mjs` |
| API endpoints | None. Mock adapter methods added: `auth.changePassword`, `twoFactorSetup`, `confirmTwoFactor`, `backupCodes`, `finishOnboarding`, `verifyCode`, `requestPasswordReset`; `ApiError` gained `details` (`attemptsLeft`, `lockedMinutes`) |
| Database tables | None |
| Permissions | None. The guard is client-side navigation convenience, not a security boundary. |
| How to test | `cd frontend; npm run lint; npm run typecheck; npm test; npm run build`. By hand from `/login/`: use the demo card's **Use** buttons (or type a demo account) and sign in with `sadia.karim` / `Glass@Sky7` (admin), `rahim.uddin` / `Ember@Field9` (employee) or `ayesha.siddika` / `Willow@Tide3` (first login). Enter `739184` at every 2FA step; a backup code also works. An unknown username or a wrong password shows the attempts-left error, and five wrong attempts lock the form. Code `000000` shows the error state. Check Back and Log out at each stage. |
| Known limitations | Mock only: the demo passwords and OTP are fixed values in the source, not real authentication or TOTP. The QR code is a placeholder that cannot be scanned. "Keep me signed in" and "Trust this device" are shown but have no effect. The lock is kept per browser tab session. Onboarding completion and credential digests persist for the tab session; first login follows password, authenticator, eight codes, dashboard. Forgot password has no design and only shows a confirmation. |

### Demo logins — mock only

The mock adapter accepts only these accounts; each has one fixed password. They are fake development credentials in `frontend/src/lib/api/mock/data/demo-accounts.ts` and must be deleted, along with the `/login` demo card, when the real backend is connected.

| Role | Username | Password |
| --- | --- | --- |
| Admin | `sadia.karim` | `Glass@Sky7` |
| Employee | `rahim.uddin` | `Ember@Field9` |
| First login | `ayesha.siddika` | `Willow@Tide3` |

The fixed 2FA code for every account is `739184`; eight backup codes are generated and shown once. Unknown usernames and wrong passwords return "Incorrect username or password. N attempts left." and the existing five-attempt / 15-minute lock applies. `/login` shows a glass-tint demo card (role, username, password, OTP) with a **Use** button per account that fills the form without signing in. It appears only in mock mode and is hidden when `NEXT_PUBLIC_SHOW_DEMO_LOGINS=false`.

### Django salary — implemented (B7)

Salary uses Decimal, the configured point value (100 BDT by default), base / 30 and one day cut
per three lates by default, rounding only the final late cut. Increments apply without proration;
employee salary reads project increments effective today from the stored baseline. Key files:
`backend/payroll/{models,services,views,dto,demo}.py`, `attendance/leave.py`, `attendance/sync.py`,
and `kpi/services.py`. Tables: `salary_increments`, `payroll_months`,
`payroll_employee_snapshots`, plus `source_correction_flags` for late provider evidence.
Routes: own/admin `GET /employees/{employeeId}/salary`, employee-only `GET /me/salary`,
admin `POST /admin/employees/{employeeId}/increments` and `POST /admin/payroll/{month}/finalize`.
All paths use `/api/v1`, company isolation and completed authentication. Mutations return the
payroll slice of AdminData until B11. Finalized snapshots include policy, applied points and
attendance; leave/KPI approval/manual points serialize with finalization, with KPI rejection
still permitted by contract. Daily `manage.py queue_kpi` and Stellar sync produce pending
late/overdue candidates only. `seed_demo` resets the demo payroll and reproduces the frontend
increments and salary history. Run `python -m pytest` and ruff from `backend/` using its venv;
six PostgreSQL-only writer race tests skip on the configured SQLite database. See
[backend run instructions](../../backend/README.md#salary-and-kpi-follow-ups-b7) for payloads and limits.

### Django daily reports and Meeting Zone — implemented (B8a)

`backend/reports/{models,services,views,dto,demo,time}.py` and
`backend/attendance/{meetings,meeting_views,dto}.py` implement daily draft replacement,
date-unique immutable submissions, history and Meeting Zone. Tables: `daily_reports`,
`report_items`, `report_time_snapshots`, `meetings`, and `break_entries` as report time sources;
`source_correction_flags.report_id` links late provider evidence to frozen daily reports.
Employee routes: `GET /me/reports/daily/{date}/draft`, `PUT /me/reports/daily`,
`POST /me/reports/daily/{id}/submit`, `GET /me/reports`, `GET/POST /me/meetings`,
`PATCH /me/meetings/{id}`. Admin reads: `GET /admin/reports`, `GET /admin/meetings`.
`GET /reports/{id}` permits the owner or an admin viewing a submitted report. All paths use
`/api/v1`; business queries are company-scoped. Reports freeze identity/role, meeting/break/time,
schedule and deduplicated task counts; PDF files stay in the browser. Submitted old/new dates
and finalized months block meeting/report writes; exact submission retries return the snapshot.
Daily cron queues R7 missing-report candidates from eligible past attendance, and on-time
submission queues R6 in the same transaction; neither applies points. `seed_demo` loads the
frontend's 93 reports, 11 meetings and break time sources, including embedded October history.
Access, tenant isolation, date uniqueness, time unions, snapshot locks and KPI rollback are tested;
PostgreSQL-only submission/edit races skip on local SQLite. Period reports, productivity and
break action APIs remain outside B8a. See [run instructions](../../backend/README.md#daily-reports-and-meeting-zone-b8a).

### Documentation and collaboration system — available

| Field | Current description |
| --- | --- |
| Purpose | Shared source of truth, delivery history, and consistent contributor onboarding |
| How it works | Root pointers lead to agent/rule docs; Branching defines Git flow; this file and the changelog are updated every task; GitHub templates structure PRs/issues |
| Key files | [README](../../README.md), [AGENTS](../../AGENTS.md), [CLAUDE](../../CLAUDE.md), [Branching](../process/Branching.md), [rules](../process/rules.md), [Agents](../process/Agents.md), this file, [CHANGELOG](../../CHANGELOG.md), [PR template](../../.github/pull_request_template.md), [feature template](../../.github/ISSUE_TEMPLATE/feature_request.md), [bug template](../../.github/ISSUE_TEMPLATE/bug_report.md) |
| API endpoints | None |
| Database tables | None; Database.md describes future schema only |
| Permissions | Repository access controls; no application permissions implemented |
| How to test | Follow entry-point links, inspect the templates, validate Markdown links/headings/fences and task fields, run Git whitespace checks, and review diagram in a Mermaid-capable viewer |
| Known limitations | Templates require publication to appear on GitHub; CI and protection are not configured; no runnable app or rendered-diagram verification yet |

### Authentication, onboarding, and company isolation — planned (Phase 1)

| Field | Planned description |
| --- | --- |
| Purpose | Secure company-bound login, forced first-login onboarding, security-question password recovery, and cross-company denial from day one |
| How it works | Same-origin Sanctum session cookies; admin-issued temporary password with `must_change_password`; onboarding middleware blocks business endpoints until password change and three hashed security answers; three-step recovery with decoy questions, lockout, and single-use 15-minute tokens; team-aware Spatie permissions, policies, fail-closed scopes; see [backend](../archive/laravel/backend.md#authentication-and-permissions) |
| Key files | No implementation; contracts in [backend](../archive/laravel/backend.md#authentication-and-permissions), [frontend](../frontend/frontend.md#authentication-and-authorization), [Database](../archive/laravel/Database.md#tenant-integrity), [Server](../archive/laravel/Server.md) |
| API endpoints | Planned `GET /api/v1/auth/csrf`; `/api/v1/auth/login`, `/auth/logout`, `/auth/me`, `/auth/password`, `/security-questions`, `/me/security-answers`, `/auth/recovery/start`, `/auth/recovery/verify`, `/auth/recovery/reset` |
| Database tables | Planned `companies`, `users` (onboarding flags), `security_questions`, `user_security_answers`, `password_recovery_tokens`, Spatie role/permission tables, framework sessions/cache |
| Permissions | Company Admin / Employee role grants and policy checks; password and security answers are self-service; no Super Admin bypass |
| How to test | Later Pest/browser tests for login/CSRF, onboarding enforcement on every business endpoint, answer hashing/normalization, recovery decoys, lockout, token expiry/single use, session revocation, two-company isolation |
| Known limitations | Not implemented; employee fields, in-person temporary-password handoff, onboarding/recovery defaults, password policy, and 120-minute sessions are owner-approved; email identity awaits owner confirmation |

### Employee accounts and office schedules — planned (Phase 1)

| Field | Planned description |
| --- | --- |
| Purpose | Admin creates and maintains company employee accounts, profiles, and office schedules |
| How it works | Atomic user/profile/schedule/Employee-role creation with a temporary password shown once; temporary-password reissue; scoped lists and edits; deactivation retains history and revokes access |
| Key files | No implementation; [Project](Project.md#phase-1-scope), [backend](../archive/laravel/backend.md#endpoint-inventory), [Database](../archive/laravel/Database.md#employees), [frontend](../frontend/frontend.md#routes-and-layouts) |
| API endpoints | Planned `/api/v1/employees`, `/employees/{employee}`, `/employees/{employee}/temporary-password`, `/employees/{employee}/deactivate`, `/me/employee` |
| Database tables | Planned `users`, `employees` (with `office_start_time`, `office_end_time`, `working_hours`), organization references, role pivots, `activity_logs` |
| Permissions | `employees.view`, `.create`, `.update`, `.deactivate`, `.issue-temporary-password`; own profile via `profile.view-own` plus ownership |
| How to test | Later create/edit/deactivate flows, schedule validation, temporary password never persisted or re-shown, transaction rollback, nested foreign-company IDs, inaccessible inactive sessions |
| Known limitations | Not implemented; no hard deletion, role escalation, overnight shifts, or reactivation workflow |

### Departments and designations — planned (Phase 1)

| Field | Planned description |
| --- | --- |
| Purpose | Organize employees by company department and independent job designation (owner confirmed for Phase 1) |
| How it works | Scoped create/list/edit, archive or safe unreferenced soft deletion, same-company assignments |
| Key files | No implementation; [backend](../archive/laravel/backend.md#endpoint-inventory), [Database](../archive/laravel/Database.md#departments), [designations schema](../archive/laravel/Database.md#designations) |
| API endpoints | Planned `/api/v1/departments`, `/departments/{department}`, `/designations`, `/designations/{designation}` |
| Database tables | Planned `departments`, `designations`, referencing `employees` |
| Permissions | `departments.manage`, `designations.manage` |
| How to test | Later tenant uniqueness, cross-company assignment denial, archived assignment denial, and deletion blocked for referenced records |
| Known limitations | Not implemented; no reporting hierarchy, manager workflow, or HR module |

### Admin dashboard and audit — planned (Phase 1)

| Field | Planned description |
| --- | --- |
| Purpose | Show basic company counts and retain accountable security and business-change records |
| How it works | Authorized company aggregates (active employees, departments, onboarding pending) and transaction-bound append-only audit events; safe request-ID logging |
| Key files | No implementation; [scope](Project.md#phase-1-scope), [events/logging](../archive/laravel/backend.md#events-queues-and-logging), [audit schema](../archive/laravel/Database.md#activity_logs) |
| API endpoints | Planned `GET /api/v1/dashboard`; no public audit-browsing endpoint |
| Database tables | Planned aggregates over `users`, `employees`, `departments`; audit in `activity_logs` |
| Permissions | `dashboard.view` for Admin; audit writes restricted to application actions |
| How to test | Later same-company count accuracy, actor/subject isolation, audit rollback behavior, and redaction of passwords and answers |
| Known limitations | Not implemented; retention needs owner confirmation |

### Stellar Fingerprint Integration (Phase 2)

| Field | Description |
| --- | --- |
| Purpose | Record office check-in/check-out from Stellar RAMS biometric fingerprint devices with automated shift derivation, late/overtime calculation, and admin management. |
| How it works | **Sync Engine (`attendance/stellar.py`, `attendance/sync.py`)**: Runs via management command `python manage.py sync_stellar` (scheduled or manual trigger). Connects to Stellar RAMS JSON API (`https://rumytechnologies.com/rams/json_api`).<br>• **Cutoff Rule**: Punches occurring before 04:00 AM local time (`Asia/Dhaka`) count toward the previous calendar day's shift.<br>• **Deduplication**: Rapid consecutive punches within 120 seconds are discarded.<br>• **Derivation**: Earliest punch of the shift = Check-in (Login); latest punch = Check-out (Logout).<br>• **Late & Overtime**: Reuses company policy grace period (`is_late`) and office end times (`overtime_minutes`) to set status and generate pending `OvertimeEntry`.<br>• **Admin Protection**: Records modified by an admin (`source='admin_edit'`) are never overwritten by automated syncs.<br>• **Unmapped Holding**: Punches from unknown device usernames are stored in `attendance_punches` with `matched=False`. Linking an employee immediately re-evaluates holding punches retroactively. |
| Key files | `backend/attendance/stellar.py`, `backend/attendance/sync.py`, `backend/attendance/views.py`, `backend/attendance/management/commands/sync_stellar.py`, `frontend/src/app/(admin)/admin/fingerprint/page.tsx`, `frontend/src/features/me/attendance-screen.tsx`, `frontend/src/features/work/attendance-screen.tsx` |
| API endpoints | **Admin**: `GET /api/v1/admin/fingerprint/status`, `GET /api/v1/admin/fingerprint/employees`, `POST /api/v1/admin/fingerprint/link`, `POST /api/v1/admin/fingerprint/devices/add`, `POST /api/v1/admin/fingerprint/devices/remove`, `GET /api/v1/admin/fingerprint/unmatched`, `POST /api/v1/admin/fingerprint/sync`, `GET /api/v1/admin/attendance/corrections`, `POST /api/v1/admin/attendance/corrections/<id>/approve`, `POST /api/v1/admin/attendance/corrections/<id>/reject`, `POST /api/v1/admin/attendance/edit`.<br>**Employee**: `GET /api/v1/me/attendance/corrections`, `POST /api/v1/me/attendance/corrections`. |
| Database tables | `attendance_punches`, `attendance_sync_states`, `attendance_corrections`, `attendance_records`, `overtime_entries`, `people_employees` (columns: `rams_username`, `fingerprint_status`, `fingerprint_enrolled_at`). |
| Permissions | Admin endpoints restricted to admin roles with multi-tenant company isolation; employee endpoints restricted to own data with 404 on other employees. |
| Environment Variables | `STELLAR_AUTH_USER`: RAMS organization username.<br>`STELLAR_AUTH_CODE`: RAMS secret auth code (must NEVER be committed or logged).<br>`STELLAR_DEVICE_IDS`: Comma-separated list of terminal device IDs.<br>• *Fallback behavior*: If any variable is missing or equals `'REPLACE_ME'`, the sync engine logs a warning and exits code 0 without crashing. The admin status card displays unconfigured warning with disabled sync button. |
| Correction Flow | 1. Employee identifies a missing or incorrect punch on `/me/attendance` and submits a correction request (`work_date`, `field` = `login` or `logout`, `new_time`, `reason`).<br>2. An in-app notification is sent to the admin team.<br>3. Admin reviews pending requests on `/admin/fingerprint` or `/admin/attendance/corrections` and approves or rejects with a reason.<br>4. On approval, `AttendanceRecord` is created/updated with `source='admin_edit'`, recalculating late status and overtime if eligible, and a confirmation notification is delivered to the employee. |

### Points and leaderboard — planned (Phase 3)

| Field | Planned description |
| --- | --- |
| Purpose | Motivate productivity with positive/negative points (1 point = 100 BDT) and a leaderboard |
| How it works | Append-only point entries with reason, giver, timestamp, and BDT snapshot; reversing entries for corrections; audit log; server-computed leaderboard; see [Project](Project.md#phase-3--points-and-leaderboard) |
| Key files | No implementation; [Database](../archive/laravel/Database.md#later-phase-tables), [backend](../archive/laravel/backend.md#endpoint-inventory) |
| API endpoints | Planned `/points`, `/points/{entry}/reverse`, `/leaderboard`, `/me/points` |
| Database tables | Planned `point_entries`, `activity_logs` |
| Permissions | Planned `points.view`, `.give`, `.view-own`, `leaderboard.view` |
| How to test | Later append-only enforcement, BDT snapshot, reversal, leaderboard ranking and visibility, cross-company denial |
| Known limitations | Not authorized; manual vs automatic rules, salary link, and leaderboard basis/visibility are pending |

### WhatsApp messaging — planned (Phase 4)

| Field | Planned description |
| --- | --- |
| Purpose | Welcome message on login and an admin-editable daily 12:00 PM message |
| How it works | WhatsApp Business Cloud API calls from queued jobs drained by cron; delivery status webhook; see [Project](Project.md#phase-4--whatsapp-messaging) |
| Key files | No implementation; [Database](../archive/laravel/Database.md#later-phase-tables), [Server](../archive/laravel/Server.md#future-integrations) |
| API endpoints | Planned `/whatsapp/settings`, `/whatsapp/messages`, `/webhooks/whatsapp` |
| Database tables | Planned `whatsapp_settings`, `whatsapp_messages` |
| Permissions | Planned `whatsapp.manage` |
| How to test | Later one welcome per employee, daily schedule in company timezone, template rendering, failed-send retries, webhook signature checks, no real sends from staging |
| Known limitations | Not authorized; login trigger, group sending and limits, Meta verification and template approval are pending |

### Desktop activity agent — planned (Phase 5)

| Field | Planned description |
| --- | --- |
| Purpose | Measure active time (never keystroke content) and take an admin-set number of daily screenshots, with reports |
| How it works | Separate desktop application with employee consent and a visible tray icon, uploading active-time samples and screenshots with a device credential; see [Project](Project.md#phase-5--desktop-activity-agent) |
| Key files | No implementation; planned `desktop-agent/` directory, [Database](../archive/laravel/Database.md#later-phase-tables) |
| API endpoints | Planned `/agent/register`, `/agent/activity`, `/agent/screenshots`, `/agent/reports`, `/me/agent/reports`, `/agent/settings` |
| Database tables | Planned `agent_devices`, `activity_samples`, `screenshots`, `agent_settings` |
| Permissions | Planned `agent.manage`, `agent.reports.view`, `agent.reports.view-own` |
| How to test | Later consent gating, tray visibility, no content capture, screenshot count limit, retention deletion, private storage access |
| Known limitations | Not authorized; screenshot retention, agent technology, OS support, and hosting storage are pending |

### Django AI daily summaries - implemented (B10a)

B10b adds persisted team reports in AdminData.aiReports. Run `ai_team_reports --period weekly` or `--period monthly` daily from cron; the default is the last closed period, with optional company/date overrides. Successful same-source periods are cached; unavailable attempts retry on the next run, and changed evidence refreshes the existing row. Team reports use AI_TEAM_TIMEOUT=600 and employee names in prose; daily summaries retain AI_TIMEOUT=120. JSON-mode generation is bounded, and repeated evidence is compacted before sending to local Ollama. Missing model highlights are supplemented with recorded report counts and numerical productivity, without another AI request. Productivity uses frontend v1 and frozen submitted snapshots; complete scheduled days through yesterday include missing evidence as zero, exclude leave/off days, and never use a model. Routes: GET `/me/productivity`, `/admin/employees/{employeeId}/productivity`, `/leaderboards/productivity`, all accepting weekly/monthly/all. Public ranks contain identities/totals only; admin details and own details contain numeric inputs. WorkData.productivity exposes daily scores; MyData exposes public productivity leaderboards. Run `auto_report_drafts` daily in Asia/Dhaka: it creates previous-week drafts on Mondays and previous-month drafts on the 1st, including incomplete periods, and never overwrites existing drafts/submissions. Local SQLite retained.

Submitted daily reports generate a stored, hash-cached summary after commit. Only done items, upcoming items and the day note go to the OpenAI-compatible client; the local default is Ollama with `qwen2.5:7b`. Drafts are excluded. Slow or unavailable AI leaves the report saved and displays "summary not available"; `manage.py summarize_reports --report <id>` retries later.

Key files: `backend/ai/` (client, services, ReportSummary model, backfill command and `0001_initial` migration), `backend/reports/services.py`, `backend/dashboards/services.py`. Table: `ai_report_summaries`. AdminData.reports lists tenant-scoped submitted reports and reads stored summaries without calling AI; PDFs stay in the browser. Tests use a fake client with live AI disabled. Local SQLite is retained per owner instruction.

Verification: 48 tests passed across test_ai, test_aggregates and test_reports; Ruff check and format check passed; no migration drift.

### Iris voice through Gemini - implemented (5 Dec)

Default `IRIS_VOICE_PROVIDER=gemini`; this replaces the browser-speech and Whisper flow described in the next section. The mic records with no time limit, and on Stop the recording itself is posted as multipart `audio` to `POST /api/v1/assistant/chat`. `backend/assistant/gemini_voice.py` sends it to Gemini (`GEMINI_AUDIO_MODEL`, default `gemini-3.8-flash`) with the normal Iris system prompt; there is no transcription step, language button or browser speech recognition. Gemini detects Bangla, English or mixed speech and replies in that language, can use the read-only Iris tools, and calls `create_task_drafts` for spoken task requests (same confirm cards as typed ones). Up to 12 MB goes inline; larger recordings use Gemini's Files API and the uploaded copy is deleted afterwards. Django's temp file is closed (deleted) after processing; no audio is stored. Upload ceiling 200 MB (technical bound; Gemini's own limit is 9.5 hours per request). Needs `GEMINI_API_KEY` in `.env` (never committed); a missing key returns a clear 503, a failed call shows the reason in the chat. REST over the standard library, so `requirements.txt` is unchanged.

Limits: the chat history stores "🎤 Voice note" and Iris's reply, not the spoken words, so a later message only sees the reply, and Retry works only until the chat is left. Recordings go to Google (use a paid-tier key: free-tier data may be used by Google). On cPanel, long recordings may need a higher `LimitRequestBody` and request timeout. Typed chat still uses `IRIS_LLM_*`. `IRIS_VOICE_PROVIDER=whisper` restores the local Whisper path (`WHISPER_ENABLED=true`, `requirements-voice.txt`), which inserts text into the composer.

Not yet tested with a real key or real speech; tests use a fake Gemini API (`backend/tests/test_iris_gemini_voice.py`).

### Speech to text - earlier Whisper design (now only behind `IRIS_VOICE_PROVIDER=whisper`; the browser preview is removed)

A reusable voice-typing control in `frontend/src/features/speech-to-text/` (public entry `index.ts`: `SpeechToText`, `useSpeechToText`). Hybrid flow: when the mic is on, the browser's Web Speech API streams a live preview (Chrome/Edge/Safari; Chrome and Edge send that audio to the browser vendor). When the user stops the mic (there is no time limit; the bubble shows elapsed time) the recording goes to `POST /api/v1/assistant/transcribe`, Whisper detects the language, and the local faster-whisper text replaces the preview. If the server is off or fails, the live preview becomes the final text; with neither, a clear error shows. The text is inserted into the field and never auto-sent. There is no language button. The browser's live preview cannot detect a language, so it follows the browser's own language setting; where Whisper is off, that preview is the final text. Cancel or Escape discards the recording. The control hides itself when neither engine is available (mock mode without browser recognition, or `WHISPER_ENABLED=false` in a browser without Web Speech).

Files: `speech-to-text.tsx` (UI), `use-speech-to-text.ts` (orchestration), `use-speech-recorder.ts` (MediaRecorder, elapsed time), `live-recognition.ts` (Web Speech wrapper with restart after pauses), `transcriber.ts` (server availability and upload, independent of the Iris client). Iris `ChatBody` shows the live text inside the composer (read-only while recording) and blocks Send until the final text arrives; the floating Ask Iris window and full Iris pages share it. Backend: `assistant/voice.normalize_language` and the optional `language` field on TranscribeView. Text keys: `speechToText.*` in `messages/en.json`.

Speed (21 Nov): measured on the Ryzen 7 5700G CPU, a 6 s clip took 2.2 s normally but 83 s when Whisper fell into a repetition loop (forced Bangla on unclear audio). `assistant/voice.decode_options` now disables cross-window conditioning, allows one temperature fallback and caps output at 40 + 25 tokens per second (max 440), which cut that worst case to ~9 s; `clean_transcript` returns "" for symbol-soup output so the browser's live text is used instead. The model loads from the local cache without a Hugging Face check and is warmed in the background when an Iris page opens (`WHISPER_PRELOAD`). The browser gives up on the server after 25 s plus the recording's length and uses the live text (or shows "took too long").

Long recordings (5 Dec): the server accepts up to 64 MB or 60 minutes (safety bounds, `assistant/voice.py`) and measures length from the decoded samples, because browser WebM has no duration header and was rejected before. Clips over 30 s are decoded with timestamps on; without them whole sentences were dropped. Large uploads are spooled to a Django temp file that is deleted when the request ends. On a server running Whisper, raise to at least 64 MB: Apache `LimitRequestBody` (and ModSecurity `SecRequestBodyLimit`, if set), plus the request timeout (Apache `Timeout`, Passenger `PassengerMaxRequestQueueTime` and any proxy timeout) to several minutes. The composer's 2000-character message limit is unchanged, so very long dictation must be sent in parts.

Verification: 14 frontend tests for the control plus the full frontend suite, tsc and ESLint; backend voice tests (bounded decoding, hallucination filter, warm-up) with ruff. Not verified in a real browser with a microphone; real Bangla speech was not benchmarked (no Bangla test voice on this machine).

### Google Authenticator switch - implemented

`TWO_FACTOR_ENABLED` (backend `.env`, default `true`) turns 2-step sign-in on or off for the whole install. Off: `accounts/twofactor.step_after_password` returns `done` after the password (or after the first-login new password, which also stamps `onboarding_completed_at`); `/auth/reauthenticate` needs only the password; `/me/security/authenticator/move` and `/me/security/backup-codes/regenerate` return 409. `SessionUser.twoFactorEnabled` tells the frontend (`useTwoFactorEnabled` in `lib/auth/session.ts`), which hides the code field in the reauth dialog, the first-login 2FA steps, the profile 2-step card, the Settings "Employee 2FA" page and the 2FA columns. No data is deleted: turning it back on asks people with a saved authenticator for their code again, and others set one up at next sign-in. Mock mode is unchanged (always on). The login footer now reads "Secure sign-in for your team" in both states. Tests: `backend/tests/test_two_factor_switch.py` (8), reauth-flow and settings-menu frontend tests.

### Iris answers - broader knowledge

The Iris system prompt (`backend/assistant/services.py`) now answers two kinds of questions: company ERP questions strictly from CONTEXT (never estimating or reusing numbers for another date, person or period), and any other question from the model's own knowledge, with a note when it may be out of date. It reasons step by step, shows key steps for calculations, sizes the answer to the question with Markdown, and uses the last 12 messages (was 8). Live check with local `qwen2.5:7b`: general Excel and Bangla questions answered; "absent last Friday" now says the data is missing instead of inventing 3; "present today" answered from CONTEXT. Speed is limited by CPU-only inference: ~25 s first token after a cold load, then roughly 10 characters per second in English and slower in Bangla.

### Iris Task Creation — implemented

Allows employees and administrators to create tasks seamlessly via text or voice commands in Iris chat (`/me/iris` and `/admin/iris`).

#### Architecture & Rules
- **Intent Detection & Task Extraction:**
  - Hybrid classification in `backend/assistant/intent.py`: Fast regex checks handle common English and Bangla phrasing, with an LLM fallback for ambiguous conversational inputs. Existing summary and lookup queries continue unaffected.
  - LLM extraction in `backend/assistant/extraction.py`: Formulates clean, professional titles and descriptions while preserving technical specifics and clients. Automatically estimates task duration in minutes with reasoning. Assignees are validated against active company employees (with disambiguation candidates for ambiguous mentions). Extraction includes JSON validation and automatic retry with feedback on malformed outputs.
- **Draft Cards & Interactive Confirmation:**
  - Chat SSE stream sends `task_drafts` payloads rendered by `frontend/src/components/iris/draft-cards.tsx`.
  - Supports toggling between Improved and Original wording, inline editing of title, description, priority, duration (hours & minutes), assignee chips, and single or "Confirm all" actions.
  - Confirmation (`POST /api/v1/iris/task-drafts/<id>/confirm` and `/api/iris/...` alias) transactionally creates tasks with status `pending_activation` (for assigned tasks) or `not_started` (for self-created tasks). Discarding (`POST /api/v1/iris/task-drafts/<id>/discard`) marks drafts discarded. Confirmed and discarded cards collapse to compact success badges with links to task lists.
- **Timer Start & Working-Time Calculation (D1, D2, D3):**
  - Unstarted tasks show only estimated duration (e.g. "Estimated: 4h") with no premature due date or countdown.
  - Clicking "Start Working" (`POST /api/v1/tasks/<id>/start`) sets `started_at` to current time, advances status to `in_progress`, and computes `due_at` via `backend/tasks/due.py`.
  - Duration is added strictly through the assignee's office working hours (`office_start` to `office_end`), skipping non-working off-hours, weekly off days, and approved leave days (`LeaveRequest`).
  - Active in-progress tasks display a live countdown to `due_at`. Overdue status triggers only when now > due_at while the task is incomplete; unstarted tasks are never overdue.
- **Face-to-Face Task Decline (D5):**
  - Only assigned tasks (created by another user) can be declined while in `pending_activation` or `in_progress` status. Self-created tasks cannot be declined.
  - Declining (`POST /api/v1/tasks/<id>/decline`) requires a detailed reason (minimum 10 characters) and mandatory confirmation checkbox: "I have discussed this face-to-face with {assigner/employee name}" (`face_to_face_confirmed = true`).
  - Both employee panel (`/me/tasks`) and admin task list (`/admin/tasks`) provide a Decline dialog with validation.
  - Records `declined_at`, `declined_by`, `decline_reason`, `face_to_face_confirmed`, dispatches reciprocal in-app notifications, and moves the task to the "Declined" section without penalizing overdue or KPI counts.
- **Notifications & Direct Navigation:**
  - Dispatches targeted notifications for task assignment, activation/start, and decline, enriched with `relatedType: "task"` and `relatedId: task.public_id`.
  - Topbar notifications dropdown links task notices directly to `/me/tasks` (for employees) or `/admin/tasks` (for admins).

## Task log

- 2026-12-05 - Iris voice via Gemini with direct audio, browser speech removed (`feature/iris-voice-and-disable-2fa`, Claude Code): see "Iris voice through Gemini". Not tested against the live API (the owner adds the key); not deployed.
- 2026-12-05 - Voice without a time limit, no language button, 2FA off by flag (`feature/iris-voice-and-disable-2fa`, Claude Code): see "Speech to text" and "Google Authenticator switch". 2FA needed no app code; `.env.example` now shows `false` (code default stays `true` when the line is missing; the cPanel settings check in `scripts/cpanel/common.py` still requires `true`). Direct audio input to Iris was **not** built: the configured model (`qwen2.5:7b` on Ollama) accepts text only, so voice still goes through Whisper or the browser engine.
- 2026-12-03 - Reusable 5-year backup codes (`release/cpanel-final` working tree, uncommitted, Claude Code): codes are reusable until five calendar years after their set was issued; a new set revokes the old one atomically (user-row lock); successful use is audited without the code; My profile and Settings > Two-factor show the expiry. No migration. Handoff: [backup-codes-release.md](../deploy/backup-codes-release.md). Not deployed.
- 2026-11-29 - cPanel release (`release/cpanel-final`, Claude Code): `python scripts/build_release.py` builds `release/frontend.zip` and `release/backend.zip` from the current commit (guide: `release/DEPLOY.md`). Fixed: `/api` sub-path mounting on Passenger; the queued test-data sync is refused outside `STELLAR_CLIENT=fake`; scanner status and last sync follow the real fingerprint sync; mock data and the design preview are no longer in production builds; employee sidebar no longer shows a made-up sync time; native date/time inputs replaced. Voice packages moved to `backend/requirements-voice.txt`.
- 2026-11-29 - Section loading scenes (`feature/user-manual`, Claude Code): opening another sidebar section shows a short themed animation over the content (one drawing per section in `components/shell/section-scenes.tsx`, 1.3 s, CSS/SVG only, never blocks clicks, off for reduced motion). The Edge Sweep first-load loader is unchanged. The manual front page also has shining section headings and dividers.
- 2026-11-29 - User Manual topic pages (`feature/user-manual`, Claude Code): the manual front page is now a searchable card list and every topic opens on its own page (`…/manual/topic/?id=`) with a dissolve animation on open and close (CSS only, off for reduced motion).
- 2026-11-29 - In-app User Manual (`feature/user-manual`, Claude Code): new "User Manual" item under Support in both sidebars (`/admin/manual/`, `/me/manual/`) with search and highlighting, role-filtered topics, deep links (`#attendance`), an "On this page" list and Back to top. Static content from the executive feature guide in `frontend/src/content/manual/manual.json`; no backend or dependency changes. Updating: [user-manual.md](user-manual.md).
- 2026-11-29 - Stellar fingerprint cleanup (`fix/stellar-mapping-readonly-sync`, Claude Code): Add to Machine now makes one RAMS call (`add_user`), checking the user list stored by the latest sync and refusing when it is missing, empty or older than 70 minutes (see [Stellar RAMS](../backend/integrations/stellar-rams.md)); new one-off `python manage.py remove_demo_data` (dry run unless `--apply`) removes the "Istiak Ads (Demo)" company and demo employee IA-9901 and was applied to the local database after a backup, along with removing IA-9901's 1034 mapping.
- 2026-11-23 - Iris AI Task Creation (Text + Voice) (`feature/iris-task-creation`, Antigravity): implemented full end-to-end task creation via text and voice in Iris assistant for employees and administrators. Added `IrisTaskDraft` model, task table extensions (estimated duration, started_at, due_at, estimate_reason, source, original_text, decline audit fields), `0002_iris_task_creation` migration, working-time math (`tasks/due.py`), hybrid intent classifier (`assistant/intent.py`), LLM task extractor with retry (`assistant/extraction.py`), draft management endpoints (`/api/iris/task-drafts/...`), start timer (`/api/tasks/{id}/start`), and face-to-face decline (`/api/tasks/{id}/decline`). Frontend includes interactive `DraftCards` in chat, live countdown timers, "Waiting for activation", "Not started", and "Declined" sections on `/me/tasks` and `/admin/tasks`, reusable `DeclineDialog`, and deep links in the notification dropdown. All 55 frontend test files (545 tests) pass, typecheck/lint clean; 9/9 Iris backend tests, 42 tasks tests, 207 access sweep tests, and 13 notifications tests pass, ruff clean.

- 2026-11-22 - Google Authenticator on/off switch (`feature/speech-to-text` working tree, uncommitted, Claude Code): owner asked to disable Google Authenticator for now and be able to turn it back on for a client later. Added `TWO_FACTOR_ENABLED` (default true; local `.env` set to false), password-only login/reauth when off, 409 for authenticator move/backup regenerate, `SessionUser.twoFactorEnabled`, and UI hiding of every 2FA surface; stored TOTP/backup codes untouched. Backend full suite 850 passed/8 skipped (8 new switch tests), ruff clean; frontend 545 tests, tsc, ESLint and Prettier (changed files) clean. Not checked in a browser yet.
- 2026-11-21 - Iris thinks and looks data up (`feature/speech-to-text`, Claude Code): Iris now runs a think-act-answer loop with read-only, role-scoped tools (`backend/assistant/tools.py`; admin: attendance on a date, attendance summary, leave, tasks, employee lookup, payroll totals; employee: own attendance, tasks, leave). `ai/client.ChatClient.stream_chat` streams OpenAI-compatible tool calls; `assistant/services.answer_events` runs up to 4 tool rounds (last must answer), holds early plan text until 200 characters, and streams `status` SSE frames that the chat bubble shows instead of "Thinking". The prompt adds a 14-day calendar (the model miscounted "last Friday" without it). Owner decision: admin tools may show names, never individual salaries; one-person department totals are hidden. Fixed the flaky `test_message_bumps_date_and_auto_title_is_clean` (Windows clock ticks). Tests: 72 Iris backend tests (15 new) and frontend Iris tests, ruff/tsc/ESLint clean. Live with local `qwen2.5:7b`: "who was absent or late yesterday" called attendance for 2026-11-20 (61 s), overdue tasks called the task tool (22 s), a general question used no tool (first words 21 s).
- 2026-11-21 - Cloudflare quick tunnel for remote testing (Claude Code): owner approved; official signed `cloudflared` 2026.11.1 exe in `C:\Users\User\tools\cloudflared` (not installed system-wide). The tunnel points at a separate `next dev` on port 3080 (`.next-https` build folder, `DEV_ALLOWED_HOSTS` = tunnel host) that proxies `/api` to a separate Django on 127.0.0.1:8010 with `DJANGO_DEBUG=false` and the tunnel origin in `CSRF_TRUSTED_ORIGINS`; the owner's 3000/8000 servers are untouched. `next.config.ts` reads `DEV_ALLOWED_HOSTS` (comma separated). Verified through the tunnel: /login/ and /admin/iris/ 200, CSRF 204, wrong-password login reaches the credential check (422), unknown API path returns the JSON 404 (no debug page). Quick-tunnel URLs change on every start; the earlier 3443 HTTPS LAN server was stopped.
- 2026-11-21 - LAN and HTTPS dev access (`feature/speech-to-text`, Claude Code): other devices on the network could not reach `next dev` (Windows Firewall, Public profile) and, once reachable, blocked the microphone because `http://<LAN IP>` is not a secure context. Dev-only fixes: `next.config.ts` adds the PC's LAN IPs to `allowedDevOrigins`; `config/settings/dev.py` trusts `http://<LAN IP>:3000` and `https://<LAN IP>:3443` for CSRF (`DEV_TRUST_LAN_ORIGINS`); new `npm run dev:https` (`frontend/scripts/dev-https.mjs`) creates a local dev CA and a certificate for localhost and the LAN IPs in git-ignored `frontend/certificates/`, then serves the app on https port 3443 with its own `.next-https` folder. Verified with the dev CA: /login/, /admin/iris/ 200 and the /api proxy 204 over https://192.168.68.112:3443. The firewall rule for ports 3000/3443 is added by the owner (admin PowerShell).
- 2026-11-21 - Speech speed and broader Iris answers (`feature/speech-to-text`, Claude Code): measured the slow "Turning speech into text" step (Whisper repetition loops: 83 s for a 6 s clip) and bounded decoding, filtered hallucinated scripts, skipped the Hugging Face check, warmed the model when Iris opens and added a 25 s browser timeout with live-text fallback; widened the Iris prompt to general knowledge with stricter ERP-data rules and 12-message history; rewrapped four docstrings that the docs reorg pushed past ruff's 100-character limit; frontend suite, tsc and ESLint clean; backend ruff clean and full suite run with a private --basetemp (the shared pytest temp dir is access-denied on this machine).
- 2026-11-21 - Body hydration warning fix (`feature/speech-to-text`, Claude Code): a browser extension (ColorZilla) adds `cz-shortcut-listen` to `<body>` before React hydrates, which logged a hydration mismatch on every page; `app/layout.tsx` now sets `suppressHydrationWarning` on `<body>` only (children are still checked); tsc and ESLint clean.
- 2026-11-21 - Speech to text feature (`feature/speech-to-text`, based on `docs/organize-docs-folder`, Claude Code): extracted Iris voice input into the reusable `features/speech-to-text` control with hybrid live browser preview plus local Whisper final text, EN/বাং language toggle, Escape/Cancel, fallback to the preview when the server is off or fails, and the live text shown in the Iris composer; removed `voiceEnabled`/`transcribe` from the Iris client; backend `transcribe` accepts optional `language` (`en`/`bn`/`auto`); frontend 539 tests, tsc and ESLint clean; backend 12 voice tests and ruff clean; dev page compiles (HTTP 200); not checked with a real microphone because the browser extension was not connected.
- 2026-11-21 - Docs folder reorganisation (`docs/organize-docs-folder`, Claude Code): moved all docs into purpose-based sub-folders (process, product, design, frontend, backend, qa, archive/laravel; screenshots under qa/, design-reference renamed design/reference/), added the docs/README.md index, rewrote relative links and `docs/` path mentions in docs, code comments, verify-*.mjs output paths and .gitignore; earlier task-log and CHANGELOG entries keep their original paths as history; link check found no new broken links (root README/AGENTS/CLAUDE and .github links were already missing); committed and pushed on `docs/organize-docs-folder`.
- 2026-11-19 - B16-4 Iris admin headcount (feature/iris-headcount, PR #43, Claude Code): added companyCounts (totals only: employees by department/status, today present/late/absent/on leave, open tasks, pending leave/overtime) to admin Iris context and renamed open task samples to openTaskSamples; employee context unchanged; 52 affected backend tests passed, ruff clean.
- 2026-11-19 - B17-3 live dates, mock gating, ConfirmDialog (fix/b17-dates-wording, PR #42, Claude Code): live-clock dates in HTTP/production with mock dates preserved in mock mode, HTTP-facing mock/demo wording gated/softened, /dev/design-system excluded from production builds, reusable ConfirmDialog and ESLint no-alert (Iris excluded); 48 frontend test files/481 tests, tsc, ESLint and build passed.
- 2026-11-19 - B16-5 Iris UI and chat history (feature/iris-ui-v2, PR #41): redesigned Iris with searchable history, rename/pin/unpin/delete, full-screen chat (phone drawer, Markdown, copy/read-aloud, stop, growing composer, timed voice) and shared floating UI; added owner-only PATCH /api/v1/assistant/conversations/{id} with migration and API contract updates; 221 affected backend tests and 475 frontend tests with ruff/format/migration/tsc/ESLint checks passed.
- 2026-11-19 - B17-2 production-ready Settings, company logo, toast limits (fix/settings-production, PR #40, Claude Code): admin Settings now load/save via the real backend (company info/logo, late policy, Stellar integration, 2FA/password actions, office hours, points/salary, notification toggles enforced server-side), company logo upload/replace/remove (POST/DELETE /api/v1/admin/settings/logo, GET /api/v1/company/branding, GET /api/v1/company/logo), toast limits, unsaved-change guards and truthful Stellar state; core 0004_company_logo migration; 789 backend tests (8 skipped) and 479 frontend tests with lint/format/build checks passed.
- 2026-11-19 - B17-1 sign-in and reauth (fix/b17-accounts, PR #39, Claude Code): new employees sign in with the admin-issued temporary password (create only) and can be reset with a one-time login slip (POST /admin/employees/{id}/temporary-password); grant-gated actions (regenerate backup codes, employee password reset, admin 2FA reset) require a reusable `Confirm it's you` reauth dialog; 289 backend tests and 468 frontend tests (11 new) with ruff/tsc/ESLint clean.
- 2026-11-18 - B16 fix Iris SSE Accept (`fix/iris-sse-accept`, Claude Code): root cause DRF content negotiation raised NotAcceptable for `Accept: text/event-stream` before auth and the error handler turned it into 500; added `assistant/renderers.EventStreamRenderer` to ChatView with JSON-only error rendering, and a 406 `not_acceptable` mapping in `core/errors`; other Iris routes already send JSON or `*/*`; 223 affected tests passed, ruff/format clean; live 8002/3002 proxy check (test admin iris.sse.check in worktree DB) streamed "Hello" and "How many tasks do I have?" word by word; PR into dev, never merged.
- 2026-11-18: Final check completed on isolated SQLite: 117 desktop/phone checks, 446 frontend and 189 backend tests passed; demo/logout/integration fixes committed; temporary servers/data removed; original database size matched but timestamp/hash changed (source unconfirmed); see docs/final-check.md.
- 2026-11-18 - B16 Iris (`feature/iris-assistant`, OpenCode): new `assistant` app (private conversations/messages, SSE chat, 20/min throttle, allow-listed MyData/aggregate context, fake-AI tests, 125-route sweep inventory, API contract); floating Ask Iris plus admin and employee sidebar links and full chat pages with streaming, thinking state, history, delete and New chat (11 frontend Iris tests); local faster-whisper small CPU voice with 10 MB/60 s in-memory limits, mic UI and browser TTS gated by WHISPER_ENABLED, decoded locally for current PyAV; full backend suite 758 passed/8 SQLite skips (4 backup tests needed a private pytest basetemp because the shared temp dir was access-denied), ruff/format/migration and frontend 441 tests/typecheck/lint clean; live 8002/3002 check as iris.check streamed 2 answers and transcribed "Hello, this is a local voice test for Iris."; PR into dev, never merged.
- 2026-11-18 - Clean start + real admin (`feature/create-admin`, Claude Code): added `create_admin` (password from ADMIN_PASSWORD/prompt only) with 4 tests, ruff clean; local SQLite backed up to `backend/backups/before-clean-2026-11-18.sqlite3`, all seed_demo data flushed, admin `istiakads_admin` created (username rule is lowercase-only, owner approved the lowercase name); sign-in reaches authenticator setup; PR into dev, never merged.
- 2026-11-18 - Change authenticator UI (`feature/change-authenticator-ui`, Claude Code): button on employee My profile and admin Settings > Two-factor; modal reuses the setup and backup-code panels; new `auth.startAuthenticatorChange` in HTTP and mock adapters; 109 targeted tests, typecheck and lint clean; not browser-verified; PR into dev, never merged.
- 2026-11-18 - Change authenticator with a backup code (`feature/change-authenticator`, Claude Code): move route accepts one unused backup code for admins and employees; confirm signs out other sessions and reissues 8 codes; affected tests (access sweep, b14, twofactor, new change-authenticator) and ruff clean; SQLite retained; PR into dev, never merged.
- 2026-11-18 - B14 backend contract reconciliation (`feature/backend-b14`, OpenCode): added the four missing routes (queued attendance sync + status, admin shell status, guarded authenticator move), documented 27 already-built method/path combinations and per-user throttles, and extended the 401/403/404/tenant sweep; full suite 723 passed/9 SQLite skips, ruff/format and migration checks clean; frontend untouched and SQLite retained.
- 2026-11-18 - B10c (`fix/ai-team-reports`, Codex): AI_TEAM_TIMEOUT=600 separate from daily AI_TIMEOUT=120, failed/legacy unavailable results retry without source changes, named team-report prose with contract IDs retained; 28 fake-client tests passed, ruff/format and migration checks clean; live qwen2.5:7b weekly report for Nov 9-15 passed with the default 600-second team timeout and named prose; SQLite retained; PR into dev, never merged.

- 2026-11-18 - B10b (`feature/backend-b10b`, Codex): added `ai_team_reports --period weekly|monthly [--company slug] [--date YYYY-MM-DD]`, `auto_report_drafts [--company slug] [--date YYYY-MM-DD]`, stored `ai_team_reports` migration, frontend-v1 productivity routes and aggregates, and AI_TIMEOUT=120; frontend formula parity verified on seed_demo; full suite 696 passed/8 SQLite skips with 2 failures corrected, then 225 access/people tests and 12 team tests passed; ruff and migration checks clean; live qwen2.5:7b weekly report Nov 2-8 passed using process-only 360s timeout after 120s attempts timed out, with one AI highlight plus one numerical highlight; Rahim monthly score 38/100 for Nov 1-17; SQLite retained; PR into dev, never merged.

### 2026-11-18 - Finish B10a with installed qwen2.5:7b

- Branch / PR: `feature/backend-b10`, targeting `dev`; left unmerged. Agent: Codex.
- Summary: Verified the existing B10a implementation and installed Ollama model; selected `qwen2.5:7b` in the ignored local environment file.
- Files: `backend/ai/` including migration, AI settings/example, report submission hook, admin reports aggregate, AI/aggregate tests, changelog and this feature reference/task log.
- Database / API: New `ai_report_summaries` table; AdminData.reports exposes stored daily summaries. Local database remains SQLite.
- Validation: 48 requested tests passed; Ruff check and format check passed (184 files); migration drift check passed. Pytest reported a sandbox cache-write warning.
- Live check: Generated and stored a summary for seeded report `2026-11-09-IA-1024` using local `qwen2.5:7b`; first attempt timed out during loading, retry passed with a process-only 180-second timeout. No server was started.
- Follow-ups: Review PR; no merge or deployment. No new dependencies.


- 2026-11-17 - B10a Ollama + AI client + daily report summary (`feature/backend-b10`, Claude Code): `ai` app (client, ReportSummary table, services, summarize_reports command, migration ai 0001), on_commit hook in reports submit, AdminData.reports filled per contract `DailyReport` (sizeMb 0, pages [] since PDFs stay in the browser), test settings force AI off; tests/test_ai.py + updated test_aggregates (19 passed), ruff clean; Ollama 0.40.16 already installed, pulled qwen2.5:7b; no merge.
- 2026-11-17 - B13 backend security/QA (`feature/backend-b13`, Claude Code): no High findings; per-IP 10/min cap on 2FA verify/setup/reauth; exhaustive 93-route auth/403/foreign-404 sweep (`tests/test_access_sweep.py`); six create POSTs return 201 without JSON changes; `manage.py backup_db` writes dated SQLite/PostgreSQL dumps to `backups/` and keeps 14; full suite 662 passed/8 skipped on SQLite, ruff and migration drift clean; HSTS off, global throttles and admin-reset step-up remain Low; no merge.
- 2026-11-17 - B12c connect work writes (`feature/backend-b12c`, Claude Code): new `frontend/src/lib/api/http/work-adapter.ts` (work.execute for all 5 commands, tasks/leave/kpi/points/attendance) wired into `http-adapter.ts`; rule saves PUT when the rule has id + version, else POST; no backend or UI changes; vitest 24 passed, typecheck/lint clean; API check as Sadia: rule PUT 200 (version 1->2), manual point 200, overtime decision 200 (approved), leave decision 200 (approved); still not connected: admin.execute, me.execute, calendar, meetings, breaks, complaints, reports, productivity, settings, shell, salary; no merge.
- 2026-11-17 - B12b connect main data reads (`feature/backend-b12b`, Claude Code): `http-adapter.ts` wires the dashboard/admin/work/me aggregate reads and employees, departments, roles; `pending()` now falls back per method so `admin/work/me.execute` stay not-connected; README run path fixed; no backend or UI changes; vitest 13 passed, typecheck/lint clean; API check as Sadia (login + TOTP) returned 200 for all connected admin reads and 404 for a missing employee (browser not checked, extension offline; `/me` is employee-only, not exercised); no merge.
- 2026-11-17 - B12a frontend HTTP adapter + login (`feature/backend-b12`, Claude Code): `frontend/src/lib/api/http/` (fetcher + auth-only adapter), mode switch in `client.ts`, dev-only `/api` rewrite in `next.config.ts` (static export unchanged), HTTP-mode QR from `/auth/two-factor/qr`; no backend code changed; vitest 9 passed, typecheck/lint clean; manual check through the dev proxy: Sadia login + TOTP reached `authStep: done` and `/admin/dashboard/` served 200 (browser render not checked); no merge.

- 2026-11-17 - B11d writes return aggregates (`feature/backend-b11d`, Claude Code): response-only switch to `admin_data()`/`work_data()`/`my_data()` for 14 writes; tests updated for the new shapes; complaint status and KPI decision left as contract Complaint/KpiCandidate; affected test files 256 passed on SQLite, ruff clean; no merge.

- 2026-11-17 - B11c AdminData + WorkData (`feature/backend-b11c`, Claude Code): `dashboards.services.admin_data`/`work_data` reuse settings, payroll `admin_slice`, complaint, KPI `work_slice`, task and attendance DTOs; no new tables or business rules; writes still return slices (listed in PR #20); tests/test_aggregates.py 7 passed on SQLite, ruff and migration drift clean; no merge.

- 2026-11-17 - B11b settings (`feature/backend-b11b`, Claude Code): `core/settings_api.py` with `GET /admin/settings/company`, `GET`/`PUT /admin/settings` (PUT returns the AdminData settings slice until full AdminData), `PUT /admin/integrations/stellar` (credential_admin reauth); `company_settings` gains `stellar_account` and encrypted credential; tests/test_settings.py 22 passed on SQLite, ruff and migration drift clean; no merge.

- 2026-11-17 - B11a dashboards (`feature/backend-b11`, Claude Code): new read-only `dashboards` module with `/admin/dashboard` (DashboardData) and `/me` (MyData, owner chose the full aggregate); no new tables; headcount/on-leave/break time are not DashboardData fields (derivable from `attendance` records), 7/30-day toggle slices the 30 contract dates client-side; fixed unscoped admin lookup in the complaint mention directory; tests/test_dashboards.py + test_complaints.py 24 passed on SQLite, ruff and migration drift clean; no merge.

- 2026-11-17 - B9b notifications + leftovers (`feature/backend-b9b`, Claude Code): `/notifications` list/unread-count/read-one/read-all, `complaint_drafts` table with `/me/complaint-draft`, `break_entries.idempotency_key` start replay, `manage.py remind_breaks`; GET `/notifications` stays a contract array (no Page wrapper); unread-count and read-one are additions; tests/test_notifications.py 13 passed on SQLite, ruff and migration drift clean; no merge.

- 2026-11-17 - B9a complaints (`feature/backend-b9`, Claude Code): new `complaints` app (complaints, messages, status events), public/admin/mention endpoints, notify on tags and status changes, 25 mock complaints in seed_demo; `/me/complaints` returns `{}` and admin reply returns the admin Complaint until MyData/AdminData land in B11; draft endpoint not built; tests/test_complaints.py 19 passed on SQLite, ruff and migration drift clean; no merge.

- 2026-11-17 - B8b-2 Lunch Zone break timer (`feature/backend-b8c`, Claude Code): seven break endpoints on the existing BreakEntry table, shared active-break write lock in `core.access.IsEmployee`, `durationSeconds` on break responses; tests/test_breaks.py + test_reports.py 48 passed on SQLite, ruff and migration drift clean; no merge.

- 2026-11-17 - B8b-1 weekly/monthly reports (`feature/backend-b8b`, Claude Code): `period_reports` table, generate/save/submit endpoints, period rows in report lists and `/reports/{id}`, dev seed; tests/test_period_reports.py + test_reports.py + test_report_demo.py 43 passed on SQLite, ruff and migration drift clean; no merge.

- 2026-11-17 - B8a daily reports + Meeting Zone (`feature/backend-b8`, Codex): own/admin report reads, date-unique immutable submission snapshots, attendance-bounded meeting logs, finalized/report locks and correction flags, R6/R7 candidate-only hooks and matching dev fixtures; contract DTOs preserved, PDF browser-only; 400 pytest tests passed on SQLite, eight PostgreSQL races skipped, ruff/Django/migration-drift checks clean; no deployment or merge.

- 2026-11-17 - B7 salary (`feature/backend-b7`, Codex): Decimal payroll, increments, frozen month snapshots and leave/KPI/point guards, correction flags, candidate-only late/overdue cron and dev salary fixtures; four routes with 401/403/404 and tenant tests; payroll AdminData slice and supplemental `/me/salary` documented; 346 pytest tests passed on SQLite, six PostgreSQL race tests skipped, ruff/check/migration drift clean; no deployment or merge.

- 2026-11-16 - B6 KPI & points (`feature/backend-b6` from dev, Claude Code): kpi_rules, kpi_rule_versions, kpi_rule_departments, automatic_events, kpi_candidates, kpi_decisions, point_entries; 7 contract endpoints plus supplemental GET /admin/kpi/rules, GET /me/points, GET /leaderboards/kpi; writes return the KPI slice of WorkData until B11; 312 pytest tests, ruff clean, SQLite.
- 2026-11-16 - B5 tasks (`feature/backend-b5` from dev after PRs #8/#9, Claude Code): tasks + task_events, 4 contract endpoints plus supplemental PATCH/DELETE /me/tasks/{id} and GET /admin/tasks[/{id}] (until WorkData in B11); 267 pytest tests, ruff clean, SQLite.

- 2026-11-16 - B4b leave + Stellar sync (`feature/backend-b4b`, stacked on PR #8, Claude Code): leave_requests/leave_decisions, notifications/notification_receipts, attendance_sync_runs/attendance_punches; 4 leave endpoints; `sync_stellar` with fake client, STELLAR_* settings and documented TODO for the real client; 225 pytest tests, ruff clean, SQLite.

- 2026-11-16 - B4a attendance/late/overtime (`feature/backend-b4` on top of local B3, Claude Code): attendance_records + overtime_entries, 3 contract endpoints + decision, supplemental POST/GET /me/overtime and GET /admin/overtime; decision returns OvertimeEntry[] until WorkData (B11), calendar leave[] empty until B4b; 197 pytest tests, ruff clean, SQLite.

- 2026-11-16 - B3 people (`feature/backend-b3` on top of local B2, Claude Code): 9 people endpoints + /me/password, departments/job_roles/employees/employee_schedule_versions; tempPassword accepted on create (contract extension), todayStatus is a placeholder until B4, /me/password returns {} until MyData (B11); 155 pytest tests, ruff clean, SQLite.

- 2026-11-16 - B2b 2FA/backup codes/recovery (`feature/backend-b2`, Claude Code): 12 endpoints, totp_credentials/backup_code_generations/backup_codes/two_factor_resets/password_reset_requests; admin targets use username until B3, regenerate/reset2fa return MyData/AdminData from B11; 94 pytest tests, ruff clean, SQLite.

- 2026-11-16 - B2a login + access rules (`feature/backend-b2`, Claude Code; based on dev + origin/main because B1 PR #7 went to main): 4 auth endpoints, auth_challenges/login_attempts/auth_lockouts, tenant middleware, access permissions; 73 pytest tests, ruff clean, SQLite.

- 2026-11-16 - B1 finish (`feature/backend-b1`, Claude Code): merged local Django plan docs (origin/dev lacked them), added company_settings/audit_events/outbox_events/jobs + migration; 37 pytest tests and ruff pass on SQLite (PostgreSQL istiak login still fails).

- 2026-11-16 - B1 Django foundation (`feature/backend-b1`, Claude Code): project/settings/requirements, core + accounts apps, health/CSRF endpoints, contract errors, seed_demo, 21 pytest tests and ruff clean. **Local DB is SQLite for now** (PostgreSQL 16 is installed but the istiak role could not be created without the postgres password/admin rights); switch steps in `backend/README.md`.

- 2026-11-16 - B0 follow-up (`docs/backend-python-plan`, Claude Code, docs only): CSRF path `/api/v1/auth/csrf`, approved libraries/system-table exception, Agents.md Django stack, superseded notes on backend/Database/Server.md.

### 2026-11-16 - B0: backend plan for Python/Django (docs only)

- Branch / PR: `docs/backend-python-plan` from updated `dev`; commit only, no push/merge/PR.
- Agent: Claude Code. Rewrote `docs/backend-plan.md` from Laravel to Python 3.12+/Django 6.1 + DRF (session+CSRF, pyotp, cron + management commands, pytest + ruff, `.env`), keeping the 67 tables, access rules and business rules; phases B1-B13; deployment deferred.
- Files changed: `docs/backend-plan.md`, `docs/api-contract.md` (framework wording only), `docs/rules.md` (Backend section), this log, CHANGELOG.md.
- Validation: docs-only diff, internal anchors and phase table count (67) checked; no application code or tests run.
- Follow-ups: `/sanctum/csrf-cookie` path name, dependency approval, host DB choice; AGENTS.md/backend.md/Database.md/Server.md still name Laravel and need an owner-approved update.

### 2026-11-16 - Final acceptance and sidebar evaluation

- Branch / PR: `docs/backend-plan`; owner requested publication and a PR into `dev`, never merge. `main` untouched; origin/dev already equals origin/main.
- Agent: Codex. Finished actual Edge workflow passes for Sadia, Rahim and Ayesha at 1440px and 390px; verified guards, demo panel, invalid credentials and real PDFs. All user workflows have zero console errors. Deliberate missing URLs yield expected resource 404s; Python cannot verify Apache's custom error-document mapping.
- Files changed: `docs/qa-checklist.md`, this reference/task log and CHANGELOG.md. Previous fix commit `1dd43c9` contains the two small acceptance corrections.
- Validation: build (42 pages/40 aliases), typecheck, lint, 319 tests in 27 files and formatting passed. Acceptance results, tooling, PDF sizes and host limitation are recorded in the checklist; artifacts remain in system temp.
- Sidebar: local disposable merge needed an obvious changelog resolution; build/typecheck/lint and 325 tests passed, formatting failed (279 files, including CRLF effects; two animation files still fail with line endings ignored). Normal/reduced-motion screenshots and settled-state checks captured. Recommend drop from this PR; no sidebar push or integration.
- Database / API / dependencies: no contract or database changes; no repository dependencies added. Mock API only; backend planned in `docs/backend-plan.md`.
- Follow-ups: owner review of the unmerged PR and target-host custom 404 mapping. No deployment performed.

### 2026-11-16 - Final acceptance fixes: static payloads and period review

- Branch / PR: `docs/backend-plan`, owner-authorized final acceptance; PR targets `dev`, no merge or deployment.
- Agent: Codex. Fixed console 404s caused by nested Windows RSC segment output with an additive postbuild alias step. Replaced collapsed native period-review inputs with the existing Checkbox component; review and incomplete-coverage rules remain unchanged.
- Files changed: `frontend/scripts/export-rsc.mjs`, its tests, package build scripts, Vitest discovery, `components/surface/period-reports.tsx`, this feature reference and CHANGELOG.md.
- Validation: build (42 pages plus 40 RSC aliases), typecheck, lint, 319 tests in 27 files and formatting passed. Three new filesystem tests cover payload preservation, existing flat exports and repeated runs. Edge verified Sadia's full desktop workflow and Rahim's full desktop workflow, including edited weekly submission, with zero console errors; mobile/onboarding evidence follows in the final acceptance entry.
- Database / API / dependencies: none; browser tooling is installed only in system temp.
- Follow-ups: finish both-width acceptance, sidebar evaluation and the unmerged PR. Python does not interpret Apache ErrorDocument; target-host 404 mapping remains a hosting verification limitation.

### 2026-11-16 - Final acceptance preparation and duplicate-log audit

- Branch / PR: docs/backend-plan; owner-authorized audit, commit and push, PR into dev left for review.
- Agent: Codex. Working tree clean at 5d66e63; no extra worktrees, stashes, unpublished commits or Python static servers. All Phase 2-8/QA branches and 153ee3b are ancestors; no main-only commits; origin/dev equals origin/main.
- Summary: Audited task-log headings and changelog bullets; the current branch already contains one copy of each, including Phase 7B Stage 3. No valid history removed.
- Files changed: this reference and CHANGELOG.md; application behavior unchanged.
- Validation: production build (42 pages), typecheck, lint, 316 tests in 26 files and format:check passed. The build needed network access for Google Fonts. Browser acceptance follows separately in qa-checklist.md.
- Database / API / dependencies: none.
- Follow-ups: final browser acceptance, isolated sidebar evaluation and PR.

### 2026-11-14 - Backend plan and API contract (docs only)

- Branch: `docs/backend-plan` from clean `feature/frontend-qa` at `0cf79dc`, confirmed equal to origin after fetch. Owner explicitly requested this base, commit and branch push; no merge or PR.
- Agent: Codex. Added `docs/api-contract.md` and `docs/backend-plan.md`; added supersession notices and targeted contradictory-line corrections to backend.md, Database.md and Server.md. Updated this feature/current-state reference and CHANGELOG.md.
- Scope: all 71 ApiClient methods and three command unions; 88 compatibility plus eight supplemental endpoints (96 total), 67 tables, B1-B19 phases, Sanctum/TOTP/eight-code auth, tenant isolation, payroll/KPI/report/time/productivity parity, RAMS adapter questions, cPanel operations/deployment, deterministic AI fallback and live cutover gaps.
- Validation: TypeScript AST method/command inventory has no omissions; 51 typed JSON examples pass a no-emit in-memory compiler check. Documentation-only checks cover JSON fences, source/schema inventories, links/anchors, counts, UTF-8 without BOM, whitespace and a docs-only diff. Application tests/build are not rerun because no application code changed; latest frontend QA baseline remains 316 tests.
- API/database/dependency changes: design only; nothing installed, scaffolded, migrated or deployed. Official Laravel documentation was checked for the current Laravel 13/PHP/Sanctum/cron deployment assumptions. No external Stellar API or AI service was called.
- Follow-ups: actual host/domain and Stellar capabilities; session persistence/recovery handoff; backup/privacy retention; external AI approval; real source definitions for two fixture-only KPI conditions. These do not authorize implementation or production deployment.


### 2026-11-14 - Phase 7B Stage 4-5: accessibility, responsive QA and phase completion

- Branch: `feature/frontend-qa`; no PR or merge, as requested. Stage 4 commit `fix(a11y): contrast, reduced motion and responsive fixes`.
- Stage 4: raised `--color-muted` to `#BECBDE`, made neutral badge text white and danger badges navy, replaced near-zero-duration motion tricks with explicit `prefers-reduced-motion` rules (`animation`/`transition: none`), and fixed `/dev/design-system/` overflow at 390px with `min-w-0` glass cards.
- Browser verification in headless Microsoft Edge against the production export: 320 four-width checks (40 routes × 1440/1024/768/390 × admin/employee) with zero page-level overflow; 6,879 rendered text nodes swept for contrast with zero results below 4.5:1; login tab order, visible focus rings, Enter submission, Esc close and focus return confirmed for dialogs, menus, pickers and the mobile More sheet.
- Reduced motion: computed `animation` is `none` and `transition` is `0s`; the loader glint is hidden and content parity holds (4,947 characters, 88 buttons in both modes). Phase 8 break lock still ignores Escape by design.
- Loader timing was measured without changing it (`minimumTime` 1200ms, 600ms fade, 8s safety): after `load` the overlay blocks clicks for 1,091ms on `/admin/dashboard/` and 1,136ms on `/login/`; it starts fading at 1,212–1,219ms and is removed at 1,812–1,818ms after navigation start.
- Verification: build (42 pages), typecheck, lint, 316 tests in 26 files and Prettier check all pass. No API, dependency or database change; Phase 8 approvals, ownership and access rules are preserved.

### 2026-11-14 - Phase 7B Stage 3: browser QA

- Branch: `feature/frontend-qa`; no PR or merge, as requested.
- Added route metadata, clock-based greeting/date, explicit mock feedback and shared dialog focus restoration. Added `docs/qa-checklist.md` with 123 route/user rows and actual workflow evidence.
- Verification: production export, typecheck, lint, 316 tests and formatting; browser workflow passes for all three users at 1440/390px, actual PDF files and zero runtime/console errors. Four-width sweep found only a design-preview overflow; Stage 4 handles it.
- API/data changes: none. Phase 8 ownership, approvals, report snapshots and access rules are preserved.


### 2026-11-14 - Phase 7B Stage 2: clock consistency

- Branch: `feature/frontend-qa`; Agent: Codex. Corrected future initial sync and removed the scanner's independent real-time clock. Two logic tests verify ordering and legacy label normalization.
- Required checks run before commit. No API/dependency/database change; breaks, reports, onboarding and KPI policy retain Phase 8 behavior. This completes all seven Stage 2 groups.

### 2026-11-14 - Phase 7B Stage 2: leaderboards

- Branch: `feature/frontend-qa`; Agent: Codex. Added medal treatment, points bars, Show all and ledger-derived KPI rank changes. Three logic tests cover previous periods, Monday-week boundaries, ties and absent comparison data.
- Required checks run before commit. No new dependency, API method or database change. The old PDF productivity scores/insights are intentionally not restored because Phase 8 requires derived scores and private inputs.

### 2026-11-14 - Phase 7B Stage 2: date labels

- Branch: `feature/frontend-qa`; Agent: Codex. Added the shared compact date formatter and replaced visible ISO labels across work and report surfaces without modifying stored Phase 8 snapshots.
- Three formatter tests added; all required checks run before commit. No dependency, API or database change. Export/storage ISO values remain intentional.

### 2026-11-14 - Phase 7B Stage 2: KPI condition chips

- Branch: `feature/frontend-qa`; Agent: Codex. Replaced the condition dropdown with shared Button chips; no rule evaluation, API, dependency or database change.
- Required checks run before commit. Existing rule logic tests retain coverage; keyboard and chip interaction are checked in browser QA. Compound conditions are outside the approved Phase 8 contract.

### 2026-11-14 - Phase 7B Stage 2: ranges and exports

- Branch: `feature/frontend-qa`; Agent: Codex. Added Custom ranges and filtered Attendance/Overtime CSV downloads. Existing calendar/table switch, PL and two-stage overtime/KPI decisions are retained.
- Three logic tests cover CSV escaping/formula injection and inclusive/reversed/empty ranges. No new dependency, API method or database change. Required build, typecheck, lint, tests and format check run before commit; real downloads are included in browser QA.

### 2026-11-14 - Phase 7B Stage 2: employee editor modes

- Branch: `feature/frontend-qa`; Agent: Codex. Added the PDF's Create / Edit existing control and employee picker using shared components. No new logic helper, API, dependency or database change; UI validation is covered in the full browser pass.
- Validation: build, typecheck, lint, the existing logic/access suite and format check run before this group's commit. No UI-only unit tests added.

### 2026-11-14 - Phase 7B Stage 2: dashboard

- Branch: `feature/frontend-qa`; Agent: Codex. Stage 1 setup `9cf9b8d` and source-only formatting `887bd50` are pushed; formatting retained all 300 baseline tests.
- Added data-derived comparisons and 7/30-day chart controls; no new API method, dependency or database change. Four logic tests cover date windows, policy classification, missing history and task audits.
- Validation: build, typecheck, lint, test and format check run before this group's commit. PDF totals are not forced where canonical records disagree; owner decisions remain authoritative.

### 2026-11-14 - Phase 7B Stage 1: formatter setup

- Branch: `feature/frontend-qa` from verified `66f9549`; Agent: Codex. Sidebar work is parked unchanged at `31d6144` on `feature/sidebar-motion`, pushed once. The Phase 8 tree was clean before creating QA. No merge or PR.
- Baseline: build, typecheck, lint and 300 tests (21 files) pass. Added exact Prettier 3.10.1, source-only format/check scripts, config/ignore and the named formatting check in contributor rules. No application logic, API or database changes.
- Validation: required checks run before the setup commit; formatting enforcement follows the separate source-only formatting commit. Dependency purpose/license are recorded in the feature section above.

### 2026-11-14 - Phase 8 C-15: completion and acceptance

- Branch: `feature/frontend-phase-8`; Agent: Codex. C-3 `e4c43d0`, C-4 `ed58d3e`, C-14 `d5798ac` pushed individually. No PR/merge/deployment.
- Final changes: authorized report-ID dialogs; Unicode PDF line shaping; submitted-date meeting controls; deduplicated Upcoming text; immutable schedule/count regression coverage; reused productivity source snapshots to remove repeated reads. Preserved every unrelated sidebar file and its documentation hunks uncommitted.
- Feature sections/current state, changelog and build-plan Phase 8 status now reflect all C-1 through C-14. Full handoff file inventory, commits, browser matrix, bundle sizes and spec differences are in [Phase 8 verification](../qa/phase-8-verification.md).
- Validation: build (42 static pages), typecheck, lint and 306 tests pass in the required order, up from 289 at handoff. UTF-8/BOM, changed TypeScript line-length and whitespace audits pass. No timeout increase; the one concurrent timeout was resolved by source reuse.
- Browser: Rahim, Sadia and Ayesha complete the requested flows at 1440/390 with no runtime/console errors. Actual downloaded PDFs exist, are non-empty and have PDF headers; Unicode daily 357,237 bytes, weekly 273,197 bytes. Additional monthly draft/PDF and admin analytics checks pass. Artifacts remain in system temp; only our isolated browser/server processes are stopped.
- API/database/dependencies: no backend/database changes; jsPDF 4.2.1 is the sole direct addition, interaction-loaded (main chunk about 409 KiB raw / 130 KiB gzip). Owner's submit-then-download sequence and filename override the original PDF proposal; Unicode lines are rasterized. Mock generation remains on demand; real QR/TOTP, scheduler and AI stay outside this phase.


### 2026-11-14 — Phase 8 C-14: derived productivity

- Branch: `feature/frontend-phase-8`; Agent: Codex. No PR/merge.
- Built formula v1, private input APIs/public ranking, coverage/ties/periods, calculation panel, dashboard cards and company analytics; retained approved-only KPI calculations. Routes: both leaderboards/dashboards and `/admin/ai-reports/`.
- Files: productivity logic/store/tests/shared UI; API, report snapshots, shared time selectors and leaderboard/dashboard/AI screens. No backend/database/new dependency.
- Validation: build, typecheck, lint and 305 tests pass. Ten new tests cover example87, clamping/overtime/meetings, missing/no-eligible denominator, item deduplication, ties, API access, public projections, PL/Off/pre-joining, KPI independence and overnight/net-time sources. Final browser evidence follows in C-15.
- Limitations: today is excluded until complete; mock analytics update while the app is open. Historical seed reports without count snapshots use their recorded lists and existing task records.

### 2026-11-14 — Phase 8 C-4: weekly/monthly reports

- Branch: `feature/frontend-phase-8`; Agent: Codex. No merge/PR.
- Added deterministic summaries, editable/reviewed draft flow, closed-period/source/coverage/staleness guards, notifications, immutable submissions and PDF downloads. Routes: `/me/daily-report/`, `/admin/daily-reports/`.
- Files: period report logic/store/tests, shared period editor/report view/PDF content, report hooks/API/store and messages. No backend/database/dependency changes.
- Validation: build, typecheck, lint and 295 tests pass (289 starting). Six new tests cover period boundaries, access on each method, coverage/review/edit/lock, source deduplication, stale regeneration and private drafts. Browser results are recorded with final Phase 8 verification.
- Limitations: mock summaries run on demand while the app is open; no server scheduler or external AI. Unicode lines use the shared canvas fallback in jsPDF.

### 2026-11-14 — Phase 8 C-3: structured daily reports

- Branch: `feature/frontend-phase-8`; continued the existing uncommitted implementation. No merge or PR.
- Agent: Codex. Replaced uploads with editable task lists, automatic meeting/net-time snapshots, immutable submission and approved-only KPI proposals; employee history and admin structured views share the branded jsPDF builder.
- Key files: report logic/schema/store/hooks, employee/admin report screens, shared report view, PDF content/renderer, messages and report tests. API: owner draft/save/submit/list and shared authorized get; admin submitted-only list. No backend/database change. Dependency: exact jsPDF 4.2.1, MIT, for real client-side PDFs and pagination; existing UI tools cannot emit PDF bytes.
- Validation: build, typecheck, lint and 289 tests pass. Chromium/CDP verifies real Rahim login, submission, automatic download (270,103 bytes, %PDF- header), locked view at 1440/390 with no runtime/console errors. Fixed an unmount race that skipped mutation observer callbacks; download now awaits the mutation promise. Artifacts remain in system temp.
- Routes: `/me/daily-report/`, `/admin/daily-reports/`. jsPDF loads only on a preview/download/submit click. Final QA adds Unicode canvas rendering while Latin text stays selectable; full font embedding remains a backend option. PDF generation follows the owner's submit-then-download sequence; a failed download can be retried on the locked report.


### 2026-11-12 — Phase 8A C-11: KPI approval queue

- Branch: `feature/frontend-phase-8`, after C-5 `59477d6`; no PR/merge. Agent: Codex.
- Implemented admin approval/decision history, employee own pending/decided view, applied-only ledger/salary/rank, event deduplication/rule snapshots, legacy audit migration, two-stage overtime and decision notifications. Report upload UI remains for 8B; its KPI side effect now queues atomically with the report record. No backend/database/new dependency.
- Validation: build → typecheck → lint → 195 tests pass (181 after C-5). Fourteen KPI tests include new-method access and real salary/ranking effects, finalized snapshots, report rollback and concurrent approval. Browser: real Sadia/Rahim login/OTP with installed Chromium/CDP at 1440/390; approve adds one entry, reject requires reason and adds none, employee All decisions shows the result. Desktop table/mobile cards and salary detail screenshots remain in system temp; no page exceptions or overflow. UTF-8/BOM/mojibake audit passes across 49 Phase 8 files. Required docs updated.
- Routes: `/admin/points/`, `/me/points/`, `/admin/overtime/`; salary, dashboards and KPI leaderboards read applied entries. C-1/C-2/C-12/C-13 remain pending; 8B untouched.

### 2026-11-12 — Phase 8A C-5: employee-owned tasks

- Branch: `feature/frontend-phase-8`; no PR/merge. Agent: Codex.
- Built employee Today/Upcoming creation, rescheduling/status and completed history; admin read-only Kanban/Table, shared ownership migration and stable completion events. Updated required docs and current progress. No backend, database or dependencies.
- Validation: build first, typecheck, lint and 181 tests pass (171 baseline). All four new methods have signed-out/onboarding/admin denial tests, with own-data and foreign-ID tests. Installed Chromium/CDP on the static export verified Rahim creating Today/Upcoming tasks, missing-date validation, changing date and refresh persistence, plus Sadia read-only Kanban/Table at 1440/390. No page exceptions or overflow; screenshots remain in system temp.
- Routes: `/me/tasks/`, `/admin/tasks/`; dashboards consume the same tasks. The previous employee list/Kanban presentation is replaced by the owner-requested two-section layout; admin retains both views. C-11 pending candidates follow in the next item.

### 2026-11-12 — Phase 8 encoding audit

- Branch: `feature/frontend-phase-8`, verified clean at `74d9ba3` matching origin. No PR or merge.
- Agent: Codex. Scanned `en.json` and every file changed since Phase 7 for UTF-8 decoding, BOMs and common mojibake/replacement characters. No persisted mojibake/BOM was found; earlier Windows terminal rendering used the wrong decoding. Restored the salary policy division glyph from `/` to `÷`.
- Files: `frontend/src/messages/en.json`, changelog and this log. No API/database/dependency changes.
- Validation: build, typecheck, lint and 171 tests passed before work; same checks required before this commit. Read text explicitly as UTF-8 and write UTF-8 without BOM. Phase 8A remaining items unchanged by this audit.

### 2026-11-12 — Phase 8A checkpoint: C-10 immutable manual points

- Branch / PR: `feature/frontend-phase-8`; no PR/merge. Previous C-8 checkpoint `ea15d34` and spec import `240f1aa` already pushed.
- Agent: Codex.
- Summary: explicit signed manual adjustments only, required reasons, real admin audit, retry protection, linked opposite corrections and cross-screen query invalidation. C-1/C-2/C-5/C-11/C-12/C-13 remain pending; 8B untouched.
- Files changed: manual-points modal, admin/employee Points, work store/types/schema/adapter/query hook, PointEntry type, messages, phase4 compatibility test and new manual-points tests; three required docs.
- API/database: extended existing admin work.execute manual command with idempotencyKey and optional correction reference; no backend/migrations/dependencies.
- Validation: build first, typecheck, lint, 171 Vitest tests (baseline 148); 11 new tests exercise access, invalid input, audit, idempotency/conflicts, immutable correction, spoofed backdating, notification preference and finalized-month denial. Earlier lint detected a ref used through handleSubmit; replaced with a stable state request key and reran checks.
- Browser: static export, installed Chromium/CDP, Sadia and Rahim real demo login/OTP at 1440/390. Empty reason refused, add/correct succeeds, employee sees reason, zero page exceptions. Screenshots in system temp, no generated browser artifacts in repo.
- Docs updated: current state/feature/task log here, Phase 8 table, changelog. Later work must still replace automatic award paths under C-11.

### 2026-11-12 — Phase 8A checkpoint: C-8 monthly late policy

- Branch / PR: `feature/frontend-phase-8` from clean Phase 7 (`176f285`), per owner instruction; no PR or merge. Imported spec separately as `240f1aa`.
- Agent: Codex.
- Summary: implemented the configurable three-late default, fixed active divisor, monthly reset/deduplication, persisted-policy migration, revised previews/tests and documentation. C-1/C-2/C-5/C-10/C-11/C-12/C-13 remain pending; no 8B implementation.
- Files changed: payroll, admin/employee logic, mock policy/store and tests, Settings/attendance/dev examples, messages, admin query invalidation, this file, build plan and changelog.
- API/database: existing mock methods only; no backend/schema changes or dependencies.
- Validation: baseline build → typecheck → lint → 148 tests passed; checkpoint build → typecheck → lint → 160 tests passed. Added 12 tests for 0/1/2/3/5/6 lates, month/year reset, duplicate dates, Off/leave/grace boundaries, rounding, validation and migration/finalized preservation. Existing access suite passes.
- Browser: installed Chromium via CDP, static host on localhost, real Sadia/Rahim credentials and OTP. At 1440/390 checked admin Settings/salary/breakdown/attendance/dashboard and employee attendance/salary/dashboard; 16 views without page overflow. Save threshold five, refresh retains five, restore three. Screenshots in system temp. Initial browser number-input automation appended text; corrected keyboard events and full pass succeeded.
- Design limitation: PDF exists in main checkout but Python PDF renderer is unavailable; no new dependency installed and no rendered PDF comparison claimed. Changes reuse existing design and affect policy controls/copy.
- Docs updated: this feature reference/task log/current state, `frontend-build-plan.md` Phase 8 entry/policy, and `CHANGELOG.md`.

> Note (2026-11-11): the short notes and the entries dated 2026-10-18 to 2026-10-21 below describe work (skeuomorphic frontend, attendance machines, Laravel scaffold) whose code is not in this repository. They are kept as history only.

### 2026-11-12 — Frontend Phase 7A: Review fixes & architectural hardening

- Branch / PR: `feature/frontend-phase-7`, from `feature/frontend-phase-6` at `ad3a717`. Small structured commits, pushed to origin. No merge or PR.
- Agent: Antigravity.
- Summary: Completed all 9 code-review fix areas with strictly zero new features or visual changes:
  1. Access checks: enforced 401 unauthenticated for signed-out callers across all company-wide and per-person methods; enforced 403 forbidden for employee callers calling company-wide methods or accessing other employees' data; enforced 403 forbidden for admin callers accessing `me.*` methods; added 12 comprehensive unit tests in `access.test.ts`. Disabled `useShellStatus` for employee panel to prevent 403 forbidden requests.
  2. Import direction: ensured `lib/**` never imports from `features/**` by moving shared schemas into `lib/schemas/`, business logic into `lib/logic/`, shared query hooks into `lib/hooks/`, and shared surface components (`Person`, `CheckField`, `QueryState`, `Stepper`, `WorkBoundary`, `ManualPointsForm`) into `components/surface/`. Completely eliminated cross-feature imports.
  3. Text extraction: moved shell notification titles/bodies, point alert format string, and adapter error messages into `messages/en.json`.
  4. Hard-coded identities: changed hardcoded "Sadia Karim" in `admin-c-store.ts` to the signed-in admin's name with fallback; replaced hardcoded "Pixel 7" in `me-store.ts` with a per-employee fixture device map.
  5. Dead code removal: removed static `openComplaints` from `data/shell.ts`; removed unused keys (`placeholder.*`, `employeeForm.previewJob`, `adminC.incrementSaved`, `adminC.incrementDateError`, `adminC.fixedMonthly`) from `en.json`; un-exported/removed unused exports `Pagination`, `toCsv`, `isMockMode`, `MAX_ATTEMPTS`, `OTP_LENGTH`.
  6. Readability & line length: reformatted `employee-form.tsx`, `employees-screen.tsx`, `catalog-screen.tsx`, `dashboard-screen.tsx`, `attendance-chart.tsx`, `login-slip.tsx`, and split multi-statement lines in `mock-adapter.ts`. Verified every line across all 7 files is <= 160 characters.
  7. Fixture constants: centralized `MOCK_MONTH` ("2026-11"), `MOCK_SYNC_TIME` ("17:20"), and `MOCK_PASSWORD_CHANGED_FALLBACK` ("2026-08-10") in `lib/clock.ts` and used across features and mock stores.
  8. Static host (cPanel/Apache): added `frontend/public/.htaccess` with `Options -Indexes`, clean URLs, `index.html` rewrites, and `ErrorDocument 404 /404.html`. Confirmed `next build` emits `frontend/out/404.html` and `frontend/out/.htaccess`. Documented deployment in docs.
  9. Honest documentation: aligned `project-documentation.md`, `CHANGELOG.md`, and `frontend-build-plan.md` to current truth; explicitly noted that route guards are client-side only and fake demo credentials remain in bundle when `NEXT_PUBLIC_SHOW_DEMO_LOGINS=false`.
- Database changes (migrations): None.
- API changes: None; mock adapter access checks and string extractions only.
- How to test: `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd test` (148 tests passing, +12 new access tests), and `npm.cmd run build` (38 static export routes).
- Follow-ups / open questions: Phase 7B (browser QA pass and responsive audits) comes next.

### 2026-11-11 — Frontend Phase 6: Employee panel

- Branch / PR: `feature/frontend-phase-6`, from `feature/frontend-phase-5` at `0202d64`. One commit, pushed on the owner's instruction. No merge or PR.
- Agent: Claude Code.
- Summary: Built the nine employee routes, the notifications dropdown ("Mark all read", unread count) for both panels and an employee-scoped mock API. No Phase 7 work.
- Files added/changed: `features/me/*`, `features/shell/logic.ts`, `lib/api/me-types.ts`, `lib/api/mock/me-store.ts`, `lib/api/mock/phase6.test.ts`, nine `/me/*` pages and the `me` messages. Earlier files touched: `lib/api/types.ts` and `mock-adapter.ts` (new methods, employee access checks), `admin-c-store.ts` (`writeAdmin` exported), `work-types.ts` (optional task fields, `PublicEmployee`), `admin-c-types.ts` (`hideName`), mock seeds `data/work.ts` and `data/admin-c.ts`, `lib/clock.ts` and `lib/format.ts` (additive helpers), `components/surface/leaderboards.tsx` (optional `highlightId`), `components/shell/topbar.tsx` and `app-shell.tsx` (Mark all read), `features/shell/hooks.ts`.
- Database changes (migrations): None.
- API changes: Mock-only `me.get/execute` and `shell.markNotificationsRead`. No network API, no new dependency.
- How to test: Build, typecheck, lint and all 136 tests pass (26 new: employee-only data, the next-late warning, points totals and chart data, report file validation, complaint tagging and hidden names, notification read state). A scripted run in headless Microsoft Edge against the static export passed 22 checks with no console errors: Rahim login → 2FA → dashboard → logout, every new page at 1440px and 390px without horizontal overflow, `/admin/*` refused, task status change and Kanban, notifications, report upload, complaint draft/tag/send, password change, 2FA mocks, leaderboard tabs, payslip state, and the admin seeing the task, report and complaint. Scripts, PDF PNGs and screenshots are in the system temp folder only.
- Docs updated: `CHANGELOG.md`, this file and `docs/frontend-build-plan.md`.
- PDF differences: "Done this month" shows 1, not 9, because the admin board's Done column holds 9 for the whole company. The "Second monitor" open complaint is not seeded, because the admin inbox would show 5 open instead of the PDF's 4. Rank movement shows ▲ 7 (the Phase 4 seed has one previous-rank value) where the PDF shows ▲ 2. The chart shows +14/−2, +11/−4, +24/−3 for Aug–Oct (PDF: +16/−2, +14/−4, +20/−3) so the paid salaries stay 33,200 / 32,700 / 34,100. The tip line omits "rank #3" because +16 is still rank #4. Past reports read "6 of 7 submitted" (PDF: 7 of 8). Recent point activity follows the points page order. The leaderboard podium and table are the Phase 4 components, so medal colours, the points bar column and "Show all" differ; "Your position" also shows on the Productivity tab.
- Follow-ups / open questions: Phase 7 (QA pass) is not started. The page loader blocks clicks for about a second after a hard navigation (Phase 5 behaviour, unchanged).

### 2026-11-11 — Document-load Edge Sweep

- Branch / PR: `feature/frontend-phase-5`, initially clean; the owner explicitly requested this branch, one commit and a push. No merge requested.
- Agent: Codex.
- Summary: Added the requested full-screen, stationary-logo loader for hard document loads, with moving outline glints, accessible status, reduced motion, load/minimum-time gating and a safety timeout. No later-phase work.
- Files added/changed: loader component and scoped CSS, optimized logo derivative, root layout integration and translated loader labels; changelog and this reference.
- Database changes (migrations): None.
- API changes: None; no dependency or network API added.
- How to test: `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd test` (110 passing) and `npm.cmd run build` (30 routes). Chromium checks on the plain static export capture 0/25/50/75/99% frames at 390/1440px on login/dashboard, compare the loop seam, verify reduced motion, delayed load, pointer-free fade and safety timeout. Open or refresh either route to see the overlay; navigate with app links to confirm it stays dismissed.
- Docs updated: `CHANGELOG.md` and this file, including current state and the feature reference.
- Follow-ups / open questions: None for this task. Original logo files are unchanged; temporary scripts/captures are not committed. Publication is reported with the commit hash in the delivery.

### 2026-11-11 — Frontend Phase 5 and Phase 4 formatting

- Branch / PR: `feature/frontend-phase-5`, from the current `feature/frontend-phase-4` including demo-login commits. The owner subsequently authorized pushing this branch to GitHub after completion. No merge or PR requested; actual publication is reported in the delivery.
- Agent: Codex.
- Summary: Completed the requested formatting-only step first, then implemented Admin C: salary, breakdown, daily/AI reports, complaints and settings. No Phase 6 work.
- Commits: `3568947 style(frontend): format phase 4 files` is the separate first commit. The feature commit follows after validation.
- Files added/changed: Admin C feature components, settings query hook, six routes, typed contracts, mock state/fixtures/tests and messages. Earlier shared DataTable gained optional row selection. The employee form reads office defaults; Phase 4 attendance/work boundary/points/rule previews consume shared settings and expose the existing manual modal. The mock adapter integrates policy, payroll, complaints and reset flow while retaining fixed demo passwords/OTP.
- Database changes (migrations): None.
- API changes: Mock-only `admin.get/execute` and additive session integration; no network API or new dependency.
- How to test: Formatting kept all 93 baseline tests passing, plus lint/typecheck and compiled-syntax comparisons. Final lint/typecheck, all 110 tests and the 30-route static export passed. Headless Chromium on a plain static server: all six new routes at 1440/390 px without horizontal page overflow or JavaScript errors; salary row/increment, existing manual adjustment modal, closed-month finalization, report tabs/load/page controls, AI week/month controls, complaint internal reply/status counts, policy propagation, settings save/reset/key/mock actions, required reset reason, employee setup/backup-code flow after reset, admin-route denial and logout. Browser scripts and all PDF PNGs/screenshots are in system temp only.
- Docs updated: `CHANGELOG.md`, this file and `docs/frontend-build-plan.md`.
- Follow-ups / open questions: Phase 6 and Phase 7 remain unstarted. The owner's test list ended at “lates”; coverage also includes the logic needed for the listed screens. Differences and mock limitations are recorded in the Admin C section.

### 2026-11-11 — Fixed demo logins for development

- Branch / PR: `feature/frontend-phase-4`. Local only; no push, merge or PR.
- Agent: OpenCode (Big Pickle).
- Summary: Replaced the permissive mock sign-in with three fixed demo accounts and one demo OTP. Unknown usernames and wrong passwords are now rejected with the attempts-left error and the existing five-attempt / 15-minute lock. 2FA setup and every-login verify accept only the demo OTP or a valid backup code. Added a mock-only demo card under the login form whose **Use** buttons fill the form without signing in.
- Files added/changed: Added `lib/api/mock/data/demo-accounts.ts`, `features/auth/demo-logins.tsx` and `lib/api/mock/auth.test.ts`; changed `lib/auth/otp.ts`, `lib/api/mock/mock-adapter.ts`, `features/auth/login-form.tsx`, `lib/auth/auth.test.ts`, `messages/en.json`, `.env.example`, `CHANGELOG.md`, this file and `docs/frontend-build-plan.md`.
- Database changes (migrations): None.
- API changes: None; mock-only auth behavior.
- How to test: `cd frontend; npm run lint; npm run typecheck; npm test; npm run build`. By hand on `/login/`: use each demo account, `739184` for every 2FA step, a backup code, an unknown username, a wrong password and five wrong attempts for the lock; set `NEXT_PUBLIC_SHOW_DEMO_LOGINS=false` to hide the demo card.
- Docs updated: `CHANGELOG.md`, this file and `docs/frontend-build-plan.md`.
- Follow-ups / open questions: Delete `demo-accounts.ts` and the demo card when the real backend is connected. Phase 5 remains unstarted.

### 2026-11-11 — Frontend Phase 4: Admin B

- Branch / PR: `feature/frontend-phase-4`, created from `feature/frontend-phase-3` as requested. Local only; no push, merge or PR.
- Agent: Codex.
- Summary: Implemented tasks, attendance, overtime, KPI rules, points/manual modal and admin leaderboards; shared leaderboard components are ready for Phase 6. Added session-backed work fixtures and meaningful logic tests.
- Files added/changed: Six route pages; `features/work/*`; shared leaderboard components; work contracts, store, fixtures and tests. Earlier-phase `lib/api/types.ts`, `mock-adapter.ts` and `messages/en.json` changed for additive mock contracts, shared point/sync state and UI copy. Existing auth/guard/shell/people screen components and the original employee fixtures were untouched. Documentation and phase status updated.
- Database changes (migrations): None.
- API changes: Mock-only `work.get/execute`; no network endpoints.
- How to test: lint, typecheck, all 80 unit tests and static build (24 routes). Headless Chromium on a plain Python static server exercised all six pages, task create/search/table/status, attendance ranges/flags/department/sync, overtime bulk/row approvals and rejection (+4 points), KPI preview/toggle/create/edit/confirmed delete, manual give/deduct reason validation/history, ranking metrics/periods, login/dashboard/logout and guarded access. All six pages checked at 1440 and 390 px with no horizontal page overflow; screenshots inspected. No JavaScript page errors. RSC prefetch 404s were reproduced and found nonfatal without reloads.
- Docs updated: `CHANGELOG.md`, this file and `docs/frontend-build-plan.md`.
- Follow-ups / open questions: Phase 5 remains unstarted. PDF differences and static-host limits are described above. PDF PNGs and browser scripts/screenshots live in system temp, outside the repository. No app dependencies added.

### 2026-11-11 — Frontend Phase 3: Admin A

- Branch / PR: `feature/frontend-phase-3`, from `feature/frontend-phase-2` as explicitly requested. Local only; no push, merge or PR.
- Agent: Codex.
- Summary: Completed 27-person mock roster, dashboard, employee list/create/edit, department and role lists with add/edit modals. Totals derive from records; edits persist for the tab session without storing passwords.
- Files added/changed: Six admin routes; `features/dashboard/*`, `features/employees/*`; shared `surface/time-picker.tsx`; employee logic, API contracts, mock fixtures/store/adapter, messages, employee type fields and logic tests; build-plan phase status and living docs/changelog.
- Database changes (migrations): None.
- API changes: Mock-only dashboard, employee-save/availability and catalog-save methods. No network endpoints.
- How to test: `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd test` (59 tests), `npm.cmd run build` (18 static routes). Headless Chromium against the static export: login/verification/dashboard/logout; employee status/search filters, edit/save, create/save/reload; department and role add/edit; 390px create-page overflow check. Passed with no page errors. Screenshots inspected at 1440px and 390px. No UI/E2E tests added to the repository.
- Docs updated: `CHANGELOG.md`, this file and `docs/frontend-build-plan.md`.
- Follow-ups / open questions: None blocking Phase 3. PDF differences and mock limitations are recorded in the Admin A feature section. No extra features or Phase 4 implementation. Temporary PDF tooling and screenshots are untracked/ignored. Dependencies were already installed; no npm install or app dependency change.

### 2026-11-11 — Frontend Phase 2: auth flow and route guard

- Branch / PR: `feature/frontend-phase-2`, created from `feature/frontend-phase-1` (Phase 1 is not merged into `dev` yet). Not pushed; no PR.
- Agent: Claude Code.
- Summary: Built the seven auth screens from the design (desktop and mobile), the mock sign-in steps, and the route guard that replaces the Phase 1 automatic sign-in. `/` now redirects. Added resized logo copies and switched the UI to them. Fixed a sidebar layout shift while the scanner status loads.
- Files added/changed: `frontend/src/lib/auth/*`, `frontend/src/features/auth/*`, `frontend/src/app/(auth)/**`, `frontend/src/app/page.tsx`, `providers.tsx`, `globals.css` (hide Edge's password reveal button), `(admin)/layout.tsx`, `(employee)/layout.tsx`, `components/shell/app-shell.tsx`, `brand-logo.tsx`, `nav.ts`, `sidebar.tsx`, `components/surface/otp-input.tsx` (optional `size` and `describedBy`), `features/shell/hooks.ts`, `lib/api/types.ts`, `lib/api/mock/*`, `messages/en.json`, `types/index.ts`, `app/dev/design-system/page.tsx` (one field on the sample user), `frontend/scripts/resize-logo.mjs`, `frontend/public/logo-256.png`, `logo-512.png`, `frontend/package.json`, docs and changelog.
- Database changes (migrations): None.
- API changes: None (mock adapter only).
- How to test: `npm run lint` (passed), `npm run typecheck` (passed), `npm test` (34 passed), `npm run build` (passed, 12 static routes). Browser: 44 scripted checks in Microsoft Edge (driven over the DevTools protocol against the static export) covering every step, validation, the `000000` error, the 15-minute lock, paste and auto-advance, backup-code sign-in, Back at each stage, both logout paths, mobile Back and bottom-nav logout: all passed, no console errors.
- Docs updated: `docs/frontend-build-plan.md`, `docs/project-documentation.md`, `CHANGELOG.md`.
- Follow-ups / open questions: see [frontend-build-plan](../frontend/frontend-build-plan.md#i-open-questions) (QR placeholder, "keep me signed in" / "trust this device", forgot-password contract).

### 2026-11-11 — Frontend Phase 1: foundation (design tokens, UI kit, app shells)

- Branch / PR: `feature/frontend-phase-1`, created from a new local `dev` (from `main`). Not pushed; no PR.
- Agent: Claude Code.
- Summary: Scaffolded the Next.js static-export app in `frontend/` and built the foundation from the design PDF: tokens and global styles, all shared components, admin and employee shells with mobile bottom navigation, the typed mock data layer behind `ApiClient`, salary/points/late helpers, and `/dev/design-system`. Wrote [frontend-build-plan](../frontend/frontend-build-plan.md) as the frontend source of truth and marked the superseded parts of older docs.
- Files added/changed: `frontend/` (app, components, features, lib, messages, types, config), `docs/frontend-build-plan.md`, `docs/project-documentation.md`, `docs/projectDesign.md`, `docs/frontend.md`, `docs/Project.md`, `docs/Structure.md`, `docs/Agents.md`, `CHANGELOG.md`, `.gitignore`.
- Database changes (migrations): None.
- API changes: None (mock adapter only).
- How to test: `cd frontend; npm run lint` (passed), `npm run typecheck` (passed), `npm test` (15 passed), `npm run build` (static export, passed). Pages checked in headless Edge at 1440, 768 and 390 px.
- Docs updated: listed above.
- Follow-ups / open questions: see [frontend-build-plan](../frontend/frontend-build-plan.md#i-open-questions) (unnamed employees, logo file size, backend docs still describing security questions).

- 2026-10-21: Fixed the flaky onboarding security-questions e2e failure — a closing `<Select>` panel stayed exposed in the accessibility tree for its 160 ms close animation, so its options collided with the next open listbox; the collapsing panel is now hidden from assistive technology immediately and the e2e option locators are scoped to the field's own listbox.

- 2026-10-21: Scaffolded the Laravel 12 API in `backend/` (Sanctum, `/api/v1` routes, UTC storage, database queue/cache/session, credentialed CORS, public `GET /api/v1/health`), added a root `docker-compose.yml` PostgreSQL 16 service and the `backend-ci` workflow, and documented local setup.

- 2026-10-20: Fixed picker popover grids, cell sizing and theme styling; added a 42-cell/computed-grid e2e check and refreshed visually reviewed screenshots.

- 2026-10-20: Added themed date/time pickers for employee joining date and office hours, preserving stored formats/calculation; added UI rule, timezone/keyboard tests, e2e interactions and visual coverage.

- 2026-10-20: Added the mock-only under-development demo admin login card (autofill/copy); live-mode guard and login coverage included.

Use this field set for every new entry; prepend entries rather than replacing history. Add actual PR links and validation outcomes when available. Source-controlled entries describe authored changes; the final task report and Git refs distinguish commit, push, merge, and deployment states.

### 2026-10-21 — Laravel API scaffold, local database, and health check

- Branch / PR: `feature/backend-scaffold`, created from updated `dev`; PR opened into `dev` with `gh`.
- Agent: OpenCode.
- Summary: Created the Laravel 12 application in `backend/` and installed the API scaffolding. `php artisan install:api` added Sanctum and `routes/api.php`; the API group is mounted under `/api/v1` and Sanctum's CSRF cookie route stays at `/sanctum/csrf-cookie` outside the prefix, as the response contract requires. Configuration: `APP_NAME="Istiak Ads Management"`, `APP_TIMEZONE=UTC` (everything stored and computed in UTC), `APP_LOCALE=en`, and `business_timezone` (`Asia/Dhaka`) added to `config/app.php` for later office-time presentation. Session, cache, and queue drivers are `database` (cPanel-friendly, no Redis) and their tables come from Laravel's default migrations. CORS allows only `FRONTEND_URL` (default `http://localhost:3000`) with credentials, never a wildcard. Added the public health endpoint `GET /api/v1/health` returning `{"status":"ok","app":"istiak-ads","db":"ok"|"error","time":"<ISO-8601 UTC>"}`; the database probe is a driver-agnostic `select 1` and error details are never returned. Added a root `docker-compose.yml` with a PostgreSQL 16 `db` service (named volume, credentials from environment placeholders) and the `backend-ci` GitHub Actions workflow (PHP 8.3, Composer cache, Pint, `php artisan test`). No business tables, authentication, employee, or attendance code was added.
- Files added/changed: `backend/` (full Laravel 12 application), `backend/.env.example`, `backend/config/cors.php`, `backend/config/app.php`, `backend/bootstrap/app.php`, `backend/routes/api.php`, `backend/app/Http/Controllers/Api/V1/HealthController.php`, `backend/tests/Pest.php`, `backend/tests/Feature/Api/V1/HealthTest.php`, `backend/phpunit.xml`, `docker-compose.yml`, `.github/workflows/backend-ci.yml`, `docs/backend.md`, `CHANGELOG.md`, `docs/project-documentation.md`.
- Database changes (migrations): No business tables. Only Laravel's default framework migrations (`users`, `password_reset_tokens`, `sessions`, `cache`, `cache_locks`, `jobs`, `job_batches`, `failed_jobs`) and Sanctum's `personal_access_tokens`.
- API changes: Added `GET /api/v1/health` (public, `200`). No other endpoints exist yet.
- How to test:
  - Formatting: `cd backend; vendor/bin/pint --test` (passed)
  - Tests: `cd backend; php artisan test` (Pest, 4 passed / 15 assertions; SQLite in-memory)
  - Migrations: `cd backend; php artisan migrate` (applied, nothing pending)
  - Live check: `cd backend; php artisan serve --host=127.0.0.1 --port=8000`, then `GET http://127.0.0.1:8000/api/v1/health` → `200 {"status":"ok","app":"istiak-ads","db":"ok","time":"2026-10-21T09:25:17+00:00"}`; server stopped afterwards.
  - Not run (environment limits): Docker is not installed on this machine, so the Compose `db` service was not started and PostgreSQL was not exercised. Local run and tests used SQLite. Docker Desktop is required before the PostgreSQL path can be verified.
- Docs updated: `docs/backend.md` (new "Local setup" section), `CHANGELOG.md`, `docs/project-documentation.md`.
- Follow-ups / open questions: `docs/project-documentation.md` "Current state of the project" and "Setup & run" still describe the repository as having no application code; they need a refresh in a follow-up (left untouched here to keep this change to appended notes only). Backend steps 2+ (business schema, Sanctum login and onboarding, employees, attendance) remain unstarted. PostgreSQL-backed integration tests are still pending per `docs/backend.md` "Testing and standards". The local PHP 8.3 install had to enable the `zip`, `pgsql`, and `pdo_pgsql` extensions (already shipped with that PHP build) to run Composer and to target PostgreSQL.

### 2026-10-21 — Switch attendance machines to Stellar RAMS account model (PR #19)

- Branch / PR: `feature/attendance-machines` (PR #19), updated on `feature/attendance-machines`.
- Agent: Antigravity.
- Summary: Addressed PR #19 review feedback. Proved that `login.spec.ts` failure was pre-existing on `origin/dev` (strict mode violation on repeated question option) and `create-employee.spec.ts` passes. Switched the attendance machines model from manual device creation (IP/port/comm-key/URL) to the Stellar RAMS cloud account model where one organization account (`auth_user` + `auth_code`) imports all registered devices and punch logs. Replaced manual device CRUD with `StellarAccountCard` (read-only provider & endpoint, username, password auth code with show/hide and masked `••••last4`), `SyncStatusStrip` (sync metrics, refresh interval), and imported device cards list with editable locations and Disable/Enable toggle. Added `TestConnectionDialog` with animated 4-step sequence (reach, auth, read machines, machine status with amber warning for >15m stale devices) and a 5-minute cooldown rate-limit guard. Created `docs/integrations/stellar-rams.md` detailing the upstream API, rate limit, serialized queue, response quirks, and Dhaka timezone rules.
- Files added/changed: `frontend/src/lib/api/types.ts`, `frontend/src/lib/api/live/live-adapter.ts`, `frontend/src/lib/api/mock/mock-adapter.ts`, `frontend/src/lib/api/mock/data.ts`, `frontend/src/features/attendance-machines/*`, `frontend/src/app/(admin)/admin/attendance/machines/page.tsx`, `frontend/e2e/attendance-machines.spec.ts`, `docs/integrations/stellar-rams.md`, `docs/backend.md`, `docs/frontend.md`, `CHANGELOG.md`, `docs/project-documentation.md`.
- Database changes (migrations): None; frontend UI and mock implementation.
- API changes: Replaced device CRUD with `getAttendanceProvider`, `saveAttendanceProvider`, `testAttendanceProvider`, `listAttendanceDevices`, `updateAttendanceDevice`, `getAttendanceSyncStatus`.
- How to test:
  - Lint & typecheck: `cd frontend; npm run lint; npm run typecheck` (0 errors)
  - Unit tests: `npm test` (all 12 suites pass, 8 new Stellar RAMS tests pass)
  - Production build: `npm run build` (Static export successful, 17/17 routes prerendered)
  - E2E tests: `npx playwright test e2e/attendance-machines.spec.ts` (all assertions pass)
  - Visual: dark mode screenshot verified at `docs/screenshots/frontend-skeuomorphic/attendance-machines-dark.png`.
- Docs updated: `docs/integrations/stellar-rams.md`, `docs/backend.md`, `docs/frontend.md`, `CHANGELOG.md`, `docs/project-documentation.md`.
- Follow-ups / open questions: Ready for owner review on PR #19.

### 2026-10-21 — Attendance machines page and connection test (Phase 2 UI + mock)

- Branch / PR: `feature/attendance-machines`, created from `dev`; PR opened into `dev` with `gh`.
- Agent: Antigravity.
- Summary: Implemented the "Employee Attendance → Attendance machines" UI at `/admin/attendance/machines` with static export compatibility. Added the "EMPLOYEE ATTENDANCE" sidebar navigation group with Fingerprint icon. Built the split connect/edit form (React Hook Form + Zod), machine cards with status LEDs, masked secrets, and relative timestamps, row-actions menu (Edit, Disable/Enable, Delete with ConfirmDialog), and tactile test machine modal running a 4-step animated diagnostic sequence. Extended API types, live adapter, and deterministic mock adapter. Authored unit tests and an end-to-end spec.
- Files added/changed: `frontend/src/components/shell/sidebar.tsx`, `frontend/src/components/shell/sidebar.test.tsx`, `frontend/src/lib/api/types.ts`, `frontend/src/lib/api/live/live-adapter.ts`, `frontend/src/lib/api/mock/mock-adapter.ts`, `frontend/src/lib/api/mock/data.ts`, `frontend/src/features/attendance-machines/*`, `frontend/src/app/(admin)/admin/attendance/machines/page.tsx`, `frontend/e2e/attendance-machines.spec.ts`, `docs/frontend.md`, `docs/backend.md`, `CHANGELOG.md`, `docs/project-documentation.md`.
- Database changes (migrations): None; frontend UI and mock implementation.
- API changes: Added `listAttendanceDevices`, `createAttendanceDevice`, `updateAttendanceDevice`, `setAttendanceDeviceEnabled`, `deleteAttendanceDevice`, `testAttendanceDevice` to API client and adapters.
- How to test:
  - Lint & typecheck: `cd frontend; npm run lint; npm run typecheck` (0 errors)
  - Unit tests: `npm test` (all suites passed)
  - Production build: `npm run build` (Static export successful, 17/17 routes prerendered)
  - E2E tests: `npx playwright test e2e/attendance-machines.spec.ts` (passed)
  - Visual: dark mode screenshot verified at `docs/screenshots/frontend-skeuomorphic/attendance-machines-dark.png`.
- Docs updated: `docs/frontend.md`, `docs/backend.md`, `CHANGELOG.md`, `docs/project-documentation.md`.
- Follow-ups / open questions: Open PR into `dev` with gh CLI and leave unmerged for owner review.

### 2026-10-21 — Show designations as Roles / Posts and auto-grow textareas (Phase 1 frontend)

- Branch / PR: `feature/role-post-and-textarea`, targeting `dev`.
- Agent: Antigravity.
- Summary: Updated user-visible text for designations to "Roles / Posts" across all frontend views (sidebar navigation, page header, create/edit cards, table headers, employee form labels/options, dashboard stat card, and employee detail views), leaving all internal API and data keys intact. Designation is shown in the UI as 'Role / Post' (job title), NOT a permission role. Updated `RecessedTextarea` to auto-grow with input content up to 240px with vertical scroll (`resize: none`, smooth 120ms height transition with `prefers-reduced-motion` override, ref forwarding for React Hook Form, and seamless SSR/initial render). RecessedTextarea auto-grows (max 240px) and must be used for all multi-line text fields.
- Files added/changed: `frontend/src/components/surface/inputs.tsx`, `frontend/src/components/surface/inputs.test.tsx`, `frontend/src/app/globals.css`, `frontend/src/components/shell/sidebar.tsx`, `frontend/src/app/(admin)/admin/designations/page.tsx`, `frontend/src/features/master-data/entity-manager.tsx`, `frontend/src/features/employees/employees-list.tsx`, `frontend/src/features/employees/employee-form.tsx`, `frontend/src/features/employees/schema.ts`, `frontend/src/app/(admin)/admin/employees/view/page.tsx`, `frontend/src/app/(employee)/employee/page.tsx`, `frontend/src/app/(admin)/admin/page.tsx`, `frontend/src/app/(admin)/admin/employees/new/page.tsx`, `frontend/src/app/(admin)/admin/employees/edit/page.tsx`, `frontend/src/lib/api/mock/mock-adapter.ts`, `frontend/e2e/select-theme.spec.ts`, `frontend/e2e/dashboard.spec.ts`, `docs/frontend.md`, `docs/project-documentation.md`, `CHANGELOG.md`.
- Database changes: None.
- API changes: None.
- How to test:
  - Lint & typecheck: `cd frontend; npm run lint; npm run typecheck` (0 errors)
  - Unit tests: `npm test` (67/67 passed across 11 test suites)
  - Production build: `npm run build` (Static export successful, 16/16 routes prerendered)
  - E2E tests: `npx playwright test` (13/13 passed)
- Docs updated: `docs/frontend.md`, `docs/project-documentation.md`, `CHANGELOG.md`.
- Follow-ups / open questions: Open PR into `dev` with gh CLI.

### 2026-10-21 — Employee row actions menu & confirmations (Phase 1 frontend)

- Branch / PR: `feature/employee-row-actions`, targeting `dev`.
- Agent: Antigravity.
- Summary: Implemented the row actions menu (`⋯`) on the Employees table with minimal code. Replaced the "Edit" link cell with a 36px round tactile raised button (`aria-haspopup="menu"`, `aria-expanded`). Clicking opens a 320px portalled tactile menu panel with avatar header and a 2×2 grid of tactile option cards (Edit, Deactivate/Activate, Issue temporary password, Delete). Keyboard navigation supports 2D arrow keys, Enter/Space activation, and Escape dismiss with button refocus. Confirmations are handled via an accessible centered modal dialog with focus trap. Deactivating/deleting the currently authenticated user is prevented by hiding those actions. Added missing `activateEmployee` and `deleteEmployee` methods to API types, live adapter, mock adapter, and documented in `docs/backend.md`. Query invalidation updates employee list badges, statistics, and sidebar count immediately.
- Files added/changed: `frontend/src/features/employees/employee-row-actions.tsx`, `frontend/src/features/employees/confirm-dialog.tsx`, `frontend/src/features/employees/employee-row-actions.test.tsx`, `frontend/e2e/employee-row-actions.spec.ts`, `docs/screenshots/frontend-skeuomorphic/row-actions-dark.png`, `frontend/src/features/employees/employees-list.tsx`, `frontend/src/features/employees/hooks.ts`, `frontend/src/lib/api/types.ts`, `frontend/src/lib/api/live/live-adapter.ts`, `frontend/src/lib/api/mock/mock-adapter.ts`, `frontend/src/app/globals.css`, `docs/backend.md`, `docs/project-documentation.md`, `CHANGELOG.md`.
- Database changes: None (frontend & adapter contracts).
- API changes: Added `POST /api/v1/employees/{employee}/activate` and `DELETE /api/v1/employees/{employee}` to Phase 1 backend contracts and client adapters.
- How to test:
  - Lint & typecheck: `cd frontend; npm run lint; npm run typecheck` (0 errors)
  - Unit tests: `npm test` (4 unit tests in `employee-row-actions.test.tsx`, 52/52 total passed across suite)
  - Production build: `npm run build` (Static export successful, 16 routes prerendered)
  - E2E tests: `npx playwright test e2e/employee-row-actions.spec.ts` (passed)
  - Visual check: dark theme screenshot verified in `docs/screenshots/frontend-skeuomorphic/row-actions-dark.png`.
- Docs updated: `docs/backend.md`, `docs/project-documentation.md`, `CHANGELOG.md`.
- Follow-ups / open questions: Open PR into `dev` with PR template and leave unmerged for owner review.

### 2026-10-20 — Vercel preview deployment guide and build guard verification

- Branch / PR: `feature/frontend-skeuomorphic`, PR [#10](https://github.com/webdeveloperistiakads/Istiak-Ads-Web-APP/pull/10), targeting `dev`; commit and push authorized, no merge.
- Agent or developer: Antigravity.
- Summary: Verified static export preview build configuration and guards for Vercel deployment without requiring backend deployment. Validated that `NEXT_PUBLIC_API_MODE=mock` and `NEXT_PUBLIC_DEV_AUTH_BYPASS=admin` generates a clean static export in `frontend/out`, serving all routes (`/admin`, `/admin/employees`, etc.) and deep links without requiring login. Verified that `NEXT_PUBLIC_API_MODE=live` with `NEXT_PUBLIC_DEV_AUTH_BYPASS=admin` fails compile-time build immediately with a fatal error (`NEXT_PUBLIC_DEV_AUTH_BYPASS must be 'off' when NEXT_PUBLIC_API_MODE=live`). Confirmed no `vercel.json` rewrite file is needed because Next.js `output: 'export'` with `trailingSlash: true` outputs clean directory indexes (`out/<path>/index.html`) which Vercel handles natively. Documented the Vercel preview deployment workflow in `docs/Server.md` under `Deployment and CI plan`.
- Files added/changed: `docs/Server.md`, `docs/project-documentation.md`, `CHANGELOG.md`.
- Database changes (migrations): None.
- API changes: None.
- How to test: Validated `npm run build` in mock mode with admin bypass (export succeeds); validated live mode with admin bypass (build fails hard with guard error); served `out/` locally and verified headless browser deep-link navigation to `/admin` and `/admin/employees`.
- Docs updated: `docs/Server.md` (Table of Contents + Preview deployment section), `docs/project-documentation.md` (task log), `CHANGELOG.md`.
- Follow-ups / open questions: PR #10 ready for review on branch `feature/frontend-skeuomorphic`.

### 2026-10-20 — Role-aware redirect after security questions & onboarding E2E test

- Branch / PR: `feature/frontend-skeuomorphic`, PR [#10](https://github.com/webdeveloperistiakads/Istiak-Ads-Web-APP/pull/10), targeting `dev`; commit and push authorized, no merge.
- Agent or developer: Antigravity.
- Summary: Updated `frontend/src/app/(auth)/first-login/security-questions/page.tsx` to redirect the user to their respective role home (`admin` -> `/admin`, `employee` -> `/employee`) via `useMe()` data instead of hardcoding `/admin`. Enhanced `useSaveSecurityAnswers` and `useChangePassword` in `frontend/src/features/auth/hooks.ts` to immediately update `queryClient` cache for `["auth", "me"]` so subsequent client navigation and `RouteGuard` recognize completed onboarding without race conditions. Extended `frontend/e2e/login.spec.ts` with a full end-to-end onboarding test: mock employee (`sadia@istiakads.com`) logs in, sets a new password on `/first-login/password`, selects 3 security questions with answers on `/first-login/security-questions`, and successfully lands on `/employee` (My profile).
- Files added/changed: `frontend/src/app/(auth)/first-login/security-questions/page.tsx`, `frontend/src/features/auth/hooks.ts`, `frontend/e2e/login.spec.ts`, `docs/project-documentation.md`, `CHANGELOG.md`.
- Database changes (migrations): None.
- API changes: None.
- How to test: `npx playwright test e2e/login.spec.ts` passed (4 tests, including the extended onboarding employee journey).
- Docs updated: `docs/project-documentation.md` (task log), `CHANGELOG.md`.
- Follow-ups / open questions: PR #10 remains unmerged. Proceed to Job 3 (Vercel preview build verification and docs/Server.md).

### 2026-10-20 — Select dropdown theming and visual verification

- Branch / PR: `feature/frontend-skeuomorphic`, PR [#10](https://github.com/webdeveloperistiakads/Istiak-Ads-Web-APP/pull/10), targeting `dev`; commit and push authorized, no merge.
- Agent or developer: Antigravity.
- Summary: Scoped all light-theme Select CSS selectors in `frontend/src/app/globals.css` to `:root:not(.dark)` so portalled panels to `document.body` properly apply dark mode styles (`rgba(12, 26, 48, 0.97)` background with 16px blur). Aligned option text color to `--ink-2`, active hover row to `rgba(0, 123, 255, 0.18)` + `#FFF`, and selected row to `--primary` gradient + `#FFF` + check icon (WCAG AA contrast >= 4.5:1 verified across all states). Eliminated horizontal overflow with reserved right padding and hidden horizontal scroll. Added `searchPlaceholder` prop for plural search hints ("Search designations…", "Search departments…", "Search questions…"). Fixed employees search input icon overlap with `.has-leading-icon` clearance. Added comprehensive E2E visual and contrast test suite (`frontend/e2e/select-theme.spec.ts`) and verified dark/light screenshots across dashboard, employees list, employee form, security questions, and auth pages.
- Files added/changed: `frontend/src/app/globals.css`, `frontend/src/components/surface/select.tsx`, `frontend/src/components/surface/select.test.tsx`, `frontend/src/features/employees/employee-form.tsx`, `frontend/src/features/employees/employees-list.tsx`, `frontend/src/app/(auth)/first-login/security-questions/page.tsx`, `frontend/e2e/select-theme.spec.ts`, `docs/screenshots/frontend-skeuomorphic/*`, `docs/project-documentation.md`, `CHANGELOG.md`.
- Database changes (migrations): None.
- API changes: None.
- How to test: `npm test` passed (6 files, 50 tests, including new searchPlaceholder unit tests); `npm run lint` passed (0 errors); `npx tsc --noEmit` passed (0 errors); `npx playwright test e2e/select-theme.spec.ts` passed (3 tests, dark/light visual contrast checks and screenshot captures).
- Docs updated: `docs/project-documentation.md` (dropdown select section + task log), `CHANGELOG.md`.
- Follow-ups / open questions: PR #10 remains unmerged. Proceed to Job 2 (role-aware redirect after security questions) and Job 3 (Vercel preview build verification and docs).

### 2026-10-18 — Select radius, native date/time theming, and mock onboarding flow

- Branch / PR: `feature/frontend-skeuomorphic`, PR [#10](https://github.com/webdeveloperistiakads/Istiak-Ads-Web-APP/pull/10), targeting `dev`; commit and push authorized, no merge.
- Agent or developer: OpenCode (Big Pickle).
- Summary: Four follow-up fixes on the shared `<Select>`. (1) The `Select` trigger radius is now 10px so it lines up with `RecessedInput` in a row. (2) Added `color-scheme: light` on `:root` and `color-scheme: dark` on `.dark` so the browser draws native date/time popups for the active theme, and added a `::-webkit-calendar-picker-indicator` rule that keeps the calendar/clock glyph legible on the recessed dark well (tinted toward `--ink-3`). (3) The mock adapter `login` now returns each mock user's own `must_change_password`/`security_questions_set` flags, and `changePassword`/`saveSecurityAnswers` update that mock user's record, so the mock first-login flow (password, then security questions, then the role home through the route guard) matches the real API contract. (4) Cleaned up the previous task-log entry and added an e2e test for the onboarding redirect.
- Files added/changed: `frontend/src/app/globals.css`, `frontend/src/lib/api/mock/mock-adapter.ts`, `frontend/e2e/login.spec.ts`, `docs/projectDesign.md`, `docs/project-documentation.md`, `CHANGELOG.md`.
- Database changes (migrations): None.
- API changes: None; the API contract, live adapter, and dev bypass are unchanged. Only mock adapter data behavior changes.
- How to test: From `frontend/` run `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run build`, and `npm.cmd run test:e2e`. In mock mode sign in as `sadia@istiakads.com` and confirm the redirect to `/first-login/password`; open the create-employee form in dark mode and confirm the date/time popups and their icons follow the dark theme.
- Docs updated: `docs/projectDesign.md` (Dropdown trigger radius now matches `RecessedInput`), this task log, `CHANGELOG.md`.
- Follow-ups / open questions: PR #10 remains unmerged. The first-login security-questions page still pushes to `/admin` after saving; the admin route guard then redirects an employee to `/employee`, so the onboarding flow lands on the correct home through the guard rather than through a role-aware redirect in the page. No dependencies added or upgraded.

### 2026-10-18 — Custom Select dropdown replacing every native select

- Branch / PR: `feature/frontend-skeuomorphic`, PR [#10](https://github.com/webdeveloperistiakads/Istiak-Ads-Web-APP/pull/10), targeting `dev`; commit and push authorized, no merge.
- Agent or developer: OpenCode (Big Pickle).
- Summary: Added one reusable `<Select>` component (`frontend/src/components/surface/select.tsx`) as the only dropdown: a 44px recessed trigger matching `RecessedInput`, a panel portalled to `document.body` and anchored to the trigger rect (scroll/resize repositioning, upward flip, `z-index: 60` above top bar and drawer), WAI-ARIA select-only combobox keyboard support (Enter/Space/arrows open, arrows/Home/End navigate skipping disabled rows, Enter selects, Escape closes and refocuses, Tab and outside click close, letter type-ahead, search box focused on open and enabled above six options), 240ms open / 160ms close motion with chevron rotation and an 8-row stagger that collapses under `prefers-reduced-motion`, plus badges, `invalid` styling, and a hidden `name` input; usable with `useState` and RHF `<Controller>`. Replaced all native selects: employees list department/designation filters, employee create/edit `department_id`/`designation_id` (switched from `register` to `Controller`), and the three first-login security-question fields (options chosen elsewhere are disabled with the "(already chosen)" suffix). Removed `RecessedSelect` from `inputs.tsx`. Enforced the rule with ESLint `no-restricted-syntax` (message pointing at `docs/rules.md`, `select.tsx` exempt) and documented it in `docs/rules.md`, `docs/projectDesign.md` (new Dropdown spec), `docs/frontend.md` (component list + usage examples), and one line in root `AGENTS.md`.
- Files added/changed: `frontend/src/components/surface/select.tsx`, `frontend/src/components/surface/select.test.tsx` (new), `frontend/src/components/surface/inputs.tsx`, `frontend/src/features/employees/employees-list.tsx`, `frontend/src/features/employees/employee-form.tsx`, `frontend/src/app/(auth)/first-login/security-questions/page.tsx`, `frontend/src/app/globals.css`, `frontend/eslint.config.mjs`, `docs/rules.md`, `docs/projectDesign.md`, `docs/frontend.md`, `AGENTS.md`, `docs/project-documentation.md`, `CHANGELOG.md`.
- Database changes (migrations): None.
- API changes: None; no adapter, route, or layout changes.
- How to test: Lint passed (0 errors; the same 7 pre-existing warnings) with the `<select>` ban verified against a probe file; typecheck passed; Vitest passed (6 files, 48 tests, including 12 new Select tests covering open on click/ArrowDown, arrow/Home/End navigation skipping disabled options, Enter selection, Escape refocus, outside click, search filtering and empty state, `aria-selected`, type-ahead, and upward flip); static export build passed (16 routes) and Playwright e2e passed (8 tests); a temporary browser spec confirmed dark/light themes, 360px width, upward flip, the create-employee form, and the security-questions disabled options (6/6) and was then removed.
- Docs updated: `docs/rules.md` (UI rule: dropdowns), `docs/projectDesign.md` (Dropdown spec), `docs/frontend.md` (`Select` component + usage examples), root `AGENTS.md` (one line), this feature section/task log, `CHANGELOG.md`.
- Follow-ups / open questions: PR #10 remains unmerged. Focus border/ring values are tuned for AA contrast in both themes (light `#007BFF`, dark `#4A9FD9`) and the placeholder uses `--ink-2` in light mode. No designation badges (API exposes no department link). The trigger-radius alignment, native date/time theming, and mock onboarding flow are recorded in the 2026-10-18 follow-up entry above. No dependencies added or upgraded.

### 2026-10-18 — Sidebar navigation polish and query skeletons

- Branch / PR: `feature/frontend-skeuomorphic`, PR [#10](https://github.com/webdeveloperistiakads/Istiak-Ads-Web-APP/pull/10), targeting `dev`; commit and push authorized, no merge.
- Agent or developer: Codex.
- Summary: Fixed sidebar link color precedence and nested-route activation, added a single jelly hover/focus highlight with press/icon feedback and reduced-motion/mobile behavior. Added reusable recessed glass skeletons for dashboard, employee list/details/forms, master-data lists, employee profile/schedule, security-question catalog and initial identity loading. Kept the real shell during navigation and replaced the sidebar count fallback with a loading pill. Shared boundaries enforce the 150ms delay and 300ms minimum display; errors take priority and cached/background queries keep real content. Added the mock-only latency review override while preserving original defaults.
- Files added/changed: `frontend/src/components/skeleton/{skeleton.tsx,page-skeletons.tsx,skeleton.test.tsx}`, `frontend/src/components/shell/{sidebar.tsx,sidebar.test.tsx,route-guard.tsx}`, `frontend/src/app/globals.css`, root redirect and affected admin/employee/security-question pages, `frontend/src/features/employees/employees-list.tsx`, `frontend/src/features/master-data/entity-manager.tsx`, `frontend/src/lib/api/mock/mock-adapter.ts`, `frontend/.env.local.example`, `frontend/e2e/nav-and-skeletons.spec.ts`, and the three docs below.
- Database changes (migrations): None.
- API changes: None; no adapter contract or live request changes.
- How to test: Lint passed with seven existing warnings; typecheck passed; Vitest passed (5 files, 36 tests); static export passed (16 generated pages); Playwright passed (8 tests, including persistent shell, nested active links, reduced motion and mobile navigation) against mock mode with auth bypass off and latency `2000`. Unit checks cover hidden blocks, fast-query suppression, minimum display duration, immediate error states, and a real profile query transitioning to content.
- Docs updated: `docs/frontend.md` (Loading states), this feature section/task log, `CHANGELOG.md`.
- Follow-ups / open questions: PR #10 remains unmerged. Existing unused-import/React Hook Form lint warnings and older documentation's stale Phase 0 inventory remain outside this task. The profile/schedule currently shares one card, so placeholders follow that real layout. No dependencies added or upgraded.

### 2026-10-18 — Premium skeuomorphic design implementation & refinement

- Branch / PR: `feature/frontend-skeuomorphic`, targeting `dev` via PR [#10](https://github.com/webdeveloperistiakads/Istiak-Ads-Web-APP/pull/10).
- Agent: Antigravity.
- Summary: Restyled and aligned frontend architecture to match the owner-approved premium skeuomorphic prototypes (`docs/design-reference/design-dashboard.html` and `design-components.html`). Implemented tactile CSS tokens and utility system in `frontend/src/app/globals.css` (dark default, light secondary, `--raised`, `--well`, `--primary`, `--ink`, `--ink-2`, `--ink-3`). Restyled app shell (tactile fixed sidebar with real 40px logo in raised well, active item recessed well with glowing sky LED dot, employee count pill; frosted glass topbar with recessed search, dev-mode segmented role switcher in mock mode, and profile pill opening account menu dropdown with sliding springy theme switch). Built complete dynamic admin dashboard with 4 raised stat cards with progress meters, recently added table in recessed well, onboarding progress gauge, team capacity meters, and schedule cards. Restyled employee management, master-data manager, and auth flows. Resolved browser extension hydration mismatch on `<body>`, added `frontend/.env.local.example`, cleanly rebuilt `CHANGELOG.md`, and reported 7 transitive npm vulnerabilities with safe upgrade recommendations. Applied owner follow-ups: removed the sidebar "Company time" card and clock logic, replaced default Next.js favicon with owner's favicon (`frontend/public/favicon.ico`) declared in root layout metadata, and hid the Next.js dev indicator circle via `devIndicators: false` in `next.config.ts`.
- Files added/changed: `docs/design-reference/design-dashboard.html`, `docs/design-reference/design-components.html`, `frontend/.env.local.example`, `frontend/next.config.ts`, `frontend/src/app/globals.css`, `frontend/src/app/layout.tsx`, `frontend/src/app/(admin)/admin/page.tsx`, `frontend/src/app/(admin)/admin/employees/page.tsx`, `frontend/src/app/(admin)/admin/employees/view/page.tsx`, `frontend/src/components/surface/*`, `frontend/src/components/shell/*`, `frontend/src/features/*`, `frontend/scripts/capture.mjs`, `frontend/e2e/dashboard.spec.ts`, `docs/screenshots/frontend-skeuomorphic/*`, `docs/projectDesign.md`, `docs/frontend.md`, `docs/project-documentation.md`, `CHANGELOG.md`. Deleted `frontend/src/app/favicon.ico`.
- Database changes: None (frontend only).
- API changes: None (mock mode verified; live adapter untouched).
- How to test:
  - Lint & typecheck: `cd frontend; npm run lint; npm run typecheck` (0 errors)
  - Unit tests: `npm test -- --run` (3 files, 25 tests passed)
  - Production build: `npm run build` (Static export successful, 16 routes prerendered)
  - E2E tests: `npx playwright test` (7 passed)
  - Visual & contrast: `node scripts/capture.mjs http://localhost:4322` (9 screenshots captured, 100% WCAG AA compliant with all pairs >= 4.5:1)
- Docs updated: `docs/projectDesign.md`, `docs/frontend.md`, `docs/project-documentation.md`, `CHANGELOG.md`.
- Follow-ups / open questions: PR #10 opened into `dev` and left unmerged for owner review; 7 transitive npm audit vulnerabilities to be addressed via upstream dependency updates in future task.

### 2026-10-17 — Recover resolved authentication decisions for dev

- Branch / PR: `docs/resolve-auth-decisions`, created from updated `dev`; PR targets `dev` and is left unmerged for owner review. Linked issue: [#4](https://github.com/webdeveloperistiakads/Istiak-Ads-Web-APP/issues/4).
- Agent or developer: Codex.
- Summary: Cherry-picked `aa75bec` as `b0070f6` without conflicts after PR #1 merged without that later commit. Restored the approved default employee fields, in-person temporary-password handoff, and 120-minute inactivity sessions with no remember-me option. The authentication feature reference above records these approvals; all features remain planned.
- Files added/changed: `docs/Project.md`, `docs/Server.md`, `docs/frontend.md`, this file, `CHANGELOG.md`.
- Database changes (migrations): None; documentation only.
- API changes: None; documentation only.
- How to test: `git diff origin/dev --check` passed; Python standard-library check of local links, anchors, and balanced code fences passed across 18 Markdown files with zero problems. Verified the three resolved decisions against the feature reference and counted nine remaining pending callouts. No application tests exist.
- Docs updated: Product scope, session policy, frontend password handoff, current-state decision count, authentication feature reference, task log, and changelog.
- Follow-ups / open questions: Owner review and merge into `dev`; remaining product decisions stay pending. No application implementation or deployment.

### 2026-10-17 — Update product scope with new feature roadmap

- Branch / PR: `docs/update-product-scope`, created from `dev` (including the owner's `logo and favicon` commit). Branch pushed; PR into `dev` opened with `gh` at the owner's request and left unmerged for owner review. No linked issue.
- Agent or developer: Claude Code.
- Summary: Replaced the KPI performance review Phase 1 with the owner's five-phase roadmap (auth and accounts, fingerprint attendance, points and leaderboard, WhatsApp, desktop agent). Specified Phase 1 temporary passwords, forced first-login password change, hashed security questions, three-step recovery, and office schedules; outlined Phases 2–5. Dropped KPI reviews to a possible future module. Removed the rule against public leaderboards while keeping that status colors describe state. Re-planned hosting for cPanel shared hosting: Next.js static export, database queue and cron, no production Docker or Redis.
- Files added/changed: Updated `docs/Project.md`, `docs/Database.md`, `docs/backend.md`, `docs/frontend.md`, `docs/projectDesign.md`, `docs/Structure.md`, `docs/Server.md`, `docs/rules.md`, `docs/Agents.md`, `README.md`, this file, `CHANGELOG.md`.
- Database changes (migrations): None; documentation only. Planned schema adds `users` onboarding columns, `security_questions`, `user_security_answers`, `password_recovery_tokens`, and employee schedule columns; removes the KPI/review tables; outlines Phase 2–5 tables.
- API changes: No implementation. Planned contract adds password change, security answers, recovery, and temporary-password endpoints plus `ONBOARDING_REQUIRED`; removes KPI/review endpoints; lists planned Phase 2–5 endpoint groups.
- How to test: Python standard-library check of local links and anchors, balanced code fences, and remaining KPI/Redis/VPS references across all Markdown files; `git diff --check`. Mermaid not rendered. No application tests exist.
- Docs updated: All files listed above; current state, feature sections for all five phases, and this task log.
- Follow-ups / open questions: Owner answers (2026-10-17) recorded on the same branch: PostgreSQL availability stays pending while the owner confirms with GotMyHost; departments, designations, and the basic dashboard stay in Phase 1; the agent's defaults are accepted (security-question catalog, 30-minute lockout after 5 failures, decoy recovery questions, password policy, no overnight shifts, manual SFTP/SSH deployment). Later the same day the owner also accepted the default employee field list, in-person temporary-password handoff by the admin, and the 120-minute session length. Still pending: hosting plan and PostgreSQL, same-origin domain, email identity, backups, retention, fingerprint model and office PC OS, point rules and salary link, leaderboard basis and visibility, WhatsApp login trigger and group method, screenshot retention.

### 2026-10-17 — Apply Istiak Ads brand design system

- Branch / PR: `docs/brand-design-system`, created from `dev`; owner instructed a branch push and local `--no-ff` merge into `dev` with a `dev` push for this task, no PR, and no merge into `main`.
- Agent or developer: Claude Code.
- Summary: Replaced the temporary indigo/slate palette and Inter typography with the Istiak Ads website brand adapted for the dashboard: exact brand colors, AA-safe blue shades, gray scale, functional status colors with contrast results, navy-based dark mode, Montserrat/Hind Siliguri typography and size scale, spacing/radius/shadow/motion rules, Tailwind and shadcn/ui variable mapping, and component state rules. Resolved pending decisions #4 (palette) and #5 (typography).
- Files added/changed: Updated `docs/projectDesign.md`, `docs/project-documentation.md`, `CHANGELOG.md`.
- Database changes (migrations): None; documentation only.
- API changes: None.
- How to test: Recompute documented contrast ratios with the WCAG 2.2 relative-luminance formula (a Python standard-library script was used); check `projectDesign.md` table of contents anchors and links; run `git diff --check`. No application tests exist.
- Docs updated: Design system, this file (current state, new brand design system feature section, task log), changelog.
- Follow-ups / open questions: `brand-blue` (`#007BFF`) is 3.98:1 on white, so link text uses `brand-blue-strong` instead and `brand-blue` is limited to focus rings, icons, and large text. Light-mode charts using sky/cyan/light need labels and outlines because they fall below 3:1. Danger/warning roles for negative points, absence, and late arrival await the future points/attendance module specifications. Contrast must be re-measured in rendered components.

### 2026-10-17 — Add branching strategy and developer documentation system

- Branch / PR: `docs/branching-and-dev-docs`, created from `dev`; no PR/issue, explicitly waived by the owner for this setup task. Owner authorizes local `--no-ff` integration if `gh` is unavailable and initial promotion to `main`; stop publication on any failed push.
- Agent or developer: Codex.
- Summary: Added branch/PR/release policy, a living feature reference and task history, changelog, and collaboration templates; aligned contributor rules and entry points.
- Files added/changed: Added `docs/Branching.md`, `docs/project-documentation.md`, `CHANGELOG.md`, `.github/pull_request_template.md`, `.github/ISSUE_TEMPLATE/feature_request.md`, `.github/ISSUE_TEMPLATE/bug_report.md`; updated `docs/rules.md`, `docs/Agents.md`, `docs/Structure.md`, `README.md`, `AGENTS.md`, `CLAUDE.md`.
- Database changes (migrations): None; documentation only.
- API changes: None; existing planned contracts are unchanged.
- How to test: Completed a Python standard-library check across all 18 Markdown files: local links/anchors, required document sections, balanced fences, UTF-8 text, whitespace, both task entries' fields, issue-template front matter, unchanged count of ten original pending decisions, and absence of application directories all passed. `git diff --check` passed. Repeat these checks and inspect the staged diff before committing. Mermaid was not rendered; review it in GitHub or another supporting viewer. No application tests exist.
- Docs updated: Branching workflow, this file (current state, feature reference, task log), changelog, rules, agent guide, structure, README, and both root agent pointers.
- Follow-ups / open questions: Apply GitHub protections manually, add real CI checks only when implemented, confirm original pending product decisions, and verify publication against actual remote refs. No new pending decisions introduced.

### 2026-10-17 — Initial documentation foundation

- Branch / PR: Initial owner-authorized bootstrap on `main`; local `dev` created from the same commit. Commit `fc13bbd` — `docs: add initial project documentation and agent rules`; no PR. Previous delivery reported GitHub CLI missing and publication blocked; do not infer remote publication from local branches.
- Agent or developer: Codex.
- Summary: Documented product scope, fixed stack, tenant-ready architecture, schema, design, operations, contributor rules, and AI agent instructions without application code.
- Files added/changed: Added `README.md`, `AGENTS.md`, `CLAUDE.md`, `.gitignore`, `docs/Project.md`, `docs/frontend.md`, `docs/backend.md`, `docs/projectDesign.md`, `docs/rules.md`, `docs/Structure.md`, `docs/Agents.md`, `docs/Database.md`, `docs/Server.md`.
- Database changes (migrations): None; schema proposal only.
- API changes: No implementation; documented planned `/api/v1` contracts and Sanctum CSRF endpoint.
- How to test: Original delivery verified required document sections, relative links/anchors, balanced fences, UTF-8 text, whitespace, and `.gitignore` behavior; no application tests were available.
- Docs updated: All nine original architecture/product/contribution docs and three root Markdown entry points.
- Follow-ups / open questions: Ten original pending decisions cover employee/onboarding fields, scoring model, review lifecycle, brand palette, typography, email identity, backups/recovery, retention/privacy, hosting/auth topology, and sessions/password policy. GitHub publishing was blocked in the original delivery.

- 2026-11-17 � B12d+e: added admin/me HTTP adapters, exhaustive method connection guard and 103 passing HTTP tests; live settings/increment/reply/salary/report/meeting/complaint/notification checks pass; break start/stop blocked by seed_demo attendance ending Nov 10; backend/UI/DTOs unchanged.

- 2026-11-17: chore/seed-today adds idempotent current-day check-ins after historical seeding; verifies tenant/status filtering, Dhaka date boundaries and seeded break start/stop; SQLite retained for local development.

## Deployment & Operations: Biometric Sync Scheduling

### Recurring Stellar RAMS Pull Sync
The management command `python manage.py sync_stellar` imports punches from the Stellar RAMS biometric terminal and updates attendance records.

#### Concurrency Lock
`sync_stellar` enforces a cross-platform non-blocking file lock using `filelock`. If an earlier sync run is still executing, any overlapping invocation exits gracefully with code 0 and logs:
`Stellar sync is already running; skipping.`

#### Scheduling Configuration
- **Linux / cPanel cron** (runs every 5 minutes):
  ```bash
  */5 * * * * cd /path/to/backend && /path/to/venv/bin/python manage.py sync_stellar >> /var/log/stellar_sync.log 2>&1
  ```
- **Windows Local Dev / Task Scheduler**:
  - Program/action: `python.exe` (or full path to `backend/.venv/Scripts/python.exe`)
  - Arguments: `manage.py sync_stellar`
  - Start in: full path to `backend/` folder
  - Trigger: Repeat every 5 minutes indefinitely.

## Iris System Prompt

- Prompt file: `backend/assistant/prompts/iris_system.md` (loaded once at module import by `backend/assistant/services.py`).
- Runtime placeholders filled per message: `{user_name}`, `{role}`, `{department}`, `{channel}`, `{now}`, `{office_start}`, `{office_end}`, and `{context_data}` (missing values default to empty string).
- Channel enforcement: `ChatView` (`POST /api/v1/assistant/chat`) always sets `channel="app"` and ignores any client-supplied `channel`. `answer_events()` and `system_prompt()` retain the `channel` parameter for future server-side WhatsApp webhook integration, validating against `{"app", "whatsapp"}` and falling back to `"app"`.

## Production Release v1 (cPanel Packaging & Hardening)

## Istiak AI polish (rename, brand font, thinking state, Bangla)

- **Name:** the assistant is now called **Istiak AI** everywhere users read text (sidebar, header, empty state, placeholders, manual, prompts). Internal names are unchanged: `/admin/iris`, `/me/iris`, `components/iris`, `backend/assistant`, API routes `/api/v1/assistant/*`, DB tables and the `IRIS_*` env vars.
- **Brand font:** `components/iris/brand-name.tsx` (`BrandName`, `withBrand`) draws "Istiak AI" in Dancing Script 700 (`--font-brand`, `.brand-name` in `globals.css`). Only the name uses it.
- **Bangla rendering:** Noto Sans Bengali is loaded as `--font-bangla` and sits behind Inter in `--font-sans`, so Bengali letters and conjuncts render correctly. Bangla chat text and the input get `lang="bn"`.
- **Thinking state:** `ThinkingIndicator` in `chat-body.tsx` shows a glass bubble with a shimmering, rotating status line (English or Bangla, from the user's last message), a spinning gradient ring on the avatar (`IrisAvatar thinking`), and "Almost there…" after 20 s. A real server step such as "Checking attendance…" replaces the rotation. The answer fades in. `prefers-reduced-motion` turns the animation off.
- **Bangla bug, root cause:** the raw model output equals what the UI receives (checked with `WordSplitter`, 4 of 4 prompts), so streaming and decoding were not at fault. The local `qwen2.5:7b` model wrote the wrong words, the wrong tone and sometimes the wrong language.
- **Chat provider:** `IRIS_CHAT_PROVIDER=gemini|ollama` (empty = gemini when `GEMINI_API_KEY` is set, otherwise ollama) and `GEMINI_CHAT_MODEL` (defaults to `GEMINI_AUDIO_MODEL`). Gemini is reached through its OpenAI-compatible endpoint in `ai/client.py: get_gemini_chat_client()`; if it cannot be reached before it answers, `assistant/services.py` falls back to the own model. Task creation and the tools still use `get_client()` and are unchanged. With `DJANGO_DEBUG=true` the raw model reply is logged at DEBUG level.
- **Prompt:** `iris_system.md` now requires Bengali-script replies to Banglish, standard Bangla with "আপনি", short natural wording, and English replies to English.

## Istiak AI chat redesign

Branch `feature/istiak-ai-chat-redesign` (from `feature/istiak-ai-polish`). Frontend only; no backend change.

- The chat history panel (296px glass, New chat, search, Pinned / Today / Yesterday / Previous 7 days / Older, topic icons, hover Rename / Pin / Delete) and the main chat panel follow `docs/design/istiak-ai-chat-design-reference.html`.
- All design CSS lives in `frontend/src/components/iris/istiak-chat.css`, scoped under `.ic` with an `ic-` prefix, so nothing leaks into the rest of the app. The design's colours are scoped there; the app's own theme tokens are unchanged.
- Answers: day separators, user bubble with time, orb avatar, Markdown with the `.ic-tbl` table style and status pills (English and Bangla), action row (Copy, Read aloud, Regenerate, thumbs). Thumbs are kept on screen only; there is no feedback storage.
- A created task shows the "Task created" card from the saved draft. The empty state shows today's numbers for admins only, from the dashboard endpoint, and hides anything it cannot fill.
- Pin already existed (`pinned` on the conversation). Export saves the chat as a `.md` file in the browser.
- Below 1280px the history panel is a drawer.

## Production Release v1 (cPanel Packaging & Hardening)

- **Demo UI removed:** `frontend/src/features/auth/demo-logins.tsx` deleted and removed from `login-form.tsx`; production builds force `NEXT_PUBLIC_API_MODE=http`.
- **Production settings (`backend/config/settings/prod.py`):** enforces `validate_prod_settings()` (non-empty `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`, `DATABASE_URL`, `FIELD_ENCRYPTION_KEYS`, `IDENTIFIER_HMAC_KEY`), `STATIC_ROOT`/`MEDIA_ROOT`, `RotatingFileHandler` logs, and `SECURE_HSTS_SECONDS=0` by default (`INCLUDE_SUBDOMAINS=False`, `PRELOAD=False`; owner enables `31536000` after HTTPS works for 1–2 days).
- **Health check (`/api/v1/health`):** verifies DB connectivity via `connection.ensure_connection()` (`200` with `{"status": "ok", "database": "ok"}`, or `503` if DB is unavailable).
- **Configurable Iris AI (`backend/ai/client.py`):** supports `IRIS_ENABLED`, `IRIS_LLM_PROVIDER` (`ollama` | `openai_compatible`), `IRIS_LLM_BASE_URL`, `IRIS_LLM_API_KEY`, `IRIS_TEXT_MODEL`, and `IRIS_TIMEOUT`, with graceful offline fallback (never 500). See `docs/deploy/iris-ai-hosting.md`.
- **cPanel deployment & backups:** `backend/passenger_wsgi.py`, `backend/.env.production.example`, `frontend/public/.htaccess`, `scripts/generate_secrets.py`, `scripts/backup_db.sh`, `scripts/build_release.ps1` (`release/frontend.zip` + `release/backend.zip`), and step-by-step runbook in `docs/deploy/DEPLOY.md`.


## Salary: set-first flow and editable history (feature/salary-and-ai-online, part A)

- **Model.** `payroll.SalaryChange` (table `salary_changes`) is one ordered history per employee. Types: `initial` (the starting salary, exactly one, always first), `increment` / `decrement` (an amount added or taken off) and `correction` (the salary is set to an amount from a month). Each row also keeps the cached old/new result, the effective month, a reason, who created it and, when edited, who and when (`updated_by`, `edited_at`). Logic lives in `payroll/salary_history.py`; `employees.base_salary` and `salary_increments` stay as the legacy baseline.
- **Which salary a month uses.** The running result of every entry effective on or before that month (0 before the starting salary). Editing or deleting an entry therefore only moves months from its effective month on; earlier months never change. Finalized months are frozen snapshots, and any add/edit/delete that touches a finalized month is refused (409).
- **Legacy data.** An employee who still has only the old base + increments is converted on their first salary write (`employees.salary_migrated` is then set and the old rows are ignored and hidden). With a positive base: `initial` = base at the joining month, each increment becomes an `increment`. With base 0 the **first increment becomes the `initial` entry** (same amount, same month): this is how the 80,000 typed as an increment for a new hire turns into the starting salary.
- **One-time data fix.** Migration `payroll.0004_fix_initial_salaries` (also `python manage.py fix_initial_salaries [--dry-run]`) converts every employee with base 0, increments and no history. It is idempotent: employees that already have a history are skipped. Nothing else is changed.
- **Rules (server and mock).** Set the starting salary first; one `initial` only; amounts are whole BDT above 0 (a correction may be 0); the salary never goes below 0; a reason is required except for `initial`; the month can't be before joining. The `initial` entry can only be deleted when no later entry exists.
- **API (admin only; employees get 403).** `GET/POST /api/v1/admin/employees/<id>/salary-changes`, `PUT/DELETE /api/v1/admin/salary-changes/<id>`, `POST /api/v1/admin/salary-changes/bulk` (starting salaries for many employees in one transaction). Employees read their own history at `GET /api/v1/me/salary-history` (no admin names, no edit info).
- **Salary page.** Employees without a salary show a sky "Set salary" pill and "—" for Net payable (tooltip "Salary not set"); a banner at the top ("N employees have no salary set · Set now") opens the bulk list. The side panel shows a "Salary not set yet" callout and disables Add increment until the starting salary exists. The Base pencil opens "Edit salary": correct the current salary (fixes the latest entry) or change it from a month. The Salary history timeline shows type badges, old → new, difference, month, reason, who/when, an "edited" tag, and edit/delete on every entry. Everything updates without a reload.
- **Employee form.** The optional Base salary creates the `initial` entry (or a `correction` when a salary already exists).

## Istiak AI: 24/7 provider fallback and honest status (feature/salary-and-ai-online, part B)

- **Root cause of the false "offline".** A long message with about 10 tasks goes to task extraction, which waited for one complete answer from the local qwen2.5:7b (CPU only) with a 120 s timeout. A 10-task extraction takes about 160 s there, so the call timed out and every failure was shown as "Istiak AI is offline right now". Ollama's OpenAI endpoint also ignores `num_ctx`, so prompts were silently cut at 4096 tokens.
- **Fix.** Answers are read as a stream (the timeout is only the wait for the next chunk), Ollama is called through its native chat API with `num_ctx` 8192 and `keep_alive` -1, the primary provider gets one retry and then the fallback answers, and the log says which provider answered. Chat history is trimmed oldest-first to the context window (the system prompt and the latest message are always kept).
- **Messages.** "Offline" only when nothing was reachable; timeout, rate limit and a generic outage each have their own sentence, in Bangla when the user wrote Bangla. Retry resends the same message.
- **Status dot.** `capabilities.aiStatus` (green, amber, red) feeds the header orb; admins can read `GET /api/v1/admin/ai/health`.
- **Settings.** `IRIS_CHAT_PROVIDER`, `IRIS_FALLBACK_PROVIDER`, `IRIS_REQUEST_TIMEOUT`, `OLLAMA_NUM_CTX`.
