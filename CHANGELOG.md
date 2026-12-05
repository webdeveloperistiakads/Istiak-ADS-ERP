# Changelog

All notable changes to Istiak Ads Management are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

- Backup codes can now be reused for five years from the day their set is issued, instead of once. A new set stops every old code at once; failed or concurrent regeneration can no longer lose the old set without showing the new one or leave two sets active. Successful use is audited without the code. My profile and Settings > Two-factor show the expiry. Codes already used stay dead; unused ones keep working from their original issue date. No database migration; backend and frontend must both be updated (`docs/deploy/backup-codes-release.md`).
- Fix: opening a saved Iris chat no longer crashes the page (the API's numeric message ids are read as text). A chat that fails to load shows an error with Retry inside the chat pane, only the latest selection is shown, and Retry on an offline reply asks that chat's own question again.
- Iris attachments: when images are not available the attach button stays visible, disabled, with the reason; an image nobody could analyze is reported instead of guessed. AI failures are logged by type or HTTP status, requests send an application User-Agent, provider tool-call metadata is returned unchanged, and reasoning models get a larger token allowance. New cPanel check `cpanel_tools/iris_check.py`; handoff in `release/IRIS-DEPLOY.md`.
- Production deployment for the current host: Django pinned to 5.1.15 and DRF to 3.16.1 (PostgreSQL 13.23); the website on team.istiakads.com calls the API on team-api.istiakads.com with exact-origin credentialed CORS and a body-delivered CSRF token; cPanel rollout/rollback scripts and guide (`release/DEPLOY.md`).
- Fix: starting or declining a task no longer fails with a server error on PostgreSQL.
- Iris AI Task Creation (Text + Voice): Iris can now create tasks from natural language or voice prompts for employees (self-tasks) and admins (assign to any team member). Features smart wording improvements, estimated duration suggestion, interactive confirmation draft cards in chat, working-hours-only countdown timer starting on "Start Working", and face-to-face task decline flow with notifications and audit tracking.
- Google Authenticator can be switched off: `TWO_FACTOR_ENABLED=false` in `backend/.env` makes sign-in password-only (first login: temporary password → new password → dashboard), "Confirm it's you" asks for the password only, and the app hides the authenticator screens (profile 2-step card, Settings → Employee 2FA, 2FA columns). Saved authenticators and backup codes are kept, so setting it back to `true` restores them. Default stays `true`. `SessionUser` gains `twoFactorEnabled`.
- Iris can now look things up on its own: it decides which read-only data it needs (attendance on any date, attendance over a period, leave, tasks, employee lookup, salary totals; employees only their own), fetches it, then answers, showing progress such as "Checking attendance for 2026-11-20…". Admins see names but never individual salaries.
- Dev: test from other devices on the same network. `npm run dev:https` serves the frontend on https://<LAN IP>:3443 with a local dev certificate (microphone needs HTTPS), and dev settings trust the LAN origins for CSRF and Next dev assets.
- Faster voice typing: Whisper decoding is bounded (a looping 6 s clip went from 83 s to ~9 s), hallucinated output is dropped in favour of the live text, the model is preloaded when Iris opens (`WHISPER_PRELOAD`, default true) and the browser falls back to the live text after 25 s.
- Iris answers general questions (how-to, explanations, writing, maths, Bangla or English) from its own knowledge while keeping company data strictly to what it is given; it no longer reuses today's numbers for other dates, and it remembers the last 12 messages.
- Fix: no more hydration-mismatch console error when a browser extension (for example ColorZilla) adds attributes to `<body>`; only `<body>`'s own attributes are ignored.
- Speech to text: reusable voice-typing control (`frontend/src/features/speech-to-text`) in the Iris composer, with a live browser preview while speaking, local Whisper final text when the mic stops, an EN/বাং language toggle, Escape/Cancel and fallback to the preview if the server is off. `POST /api/v1/assistant/transcribe` accepts an optional `language` (`en`, `bn`, `auto`). Frontend 539 tests, tsc and ESLint passed; 12 backend voice tests and ruff passed.
- Docs reorganised into sub-folders (`process/`, `product/`, `design/`, `frontend/`, `backend/`, `qa/`, `archive/laravel/`) with a new `docs/README.md` index; every link and `docs/` path reference in docs, backend and frontend comments, verify scripts and `.gitignore` updated. Content unchanged.
- B16-4 (PR #43): Iris admin context now includes company headcount and totals (employees by department/status, today present/late/absent/on leave, open tasks, pending leave/overtime) with no names, codes or salaries; employee context unchanged; 52 affected backend tests passed, ruff clean.
- B17-3 (PR #42): use live-clock dates in HTTP/production (mock dates preserved in mock mode), gate/soften HTTP-facing mock/demo wording, exclude /dev/design-system from production builds, and add a reusable ConfirmDialog with ESLint no-alert (Iris excluded); 48 frontend test files/481 tests, tsc, ESLint and build passed.
- B16-5 (PR #41): redesigned Iris with searchable chat history, rename/pin/unpin/delete, a full-screen chat (phone drawer, Markdown, copy/read-aloud, stop, growing composer, timed voice) and shared floating window UI, plus owner-only PATCH /api/v1/assistant/conversations/{id}; 221 affected backend tests and 475 frontend tests with ruff/format/migration/tsc/ESLint checks passed. Run `python manage.py migrate` and `npm install` in frontend (new Iris UI deps).
- B17-2 (PR #40): production-ready admin Settings backed by the real API (company info/logo, late policy, Stellar integration, 2FA/password actions, office hours, points/salary, notifications enforced server-side), company logo upload/replace/remove with GET /api/v1/company/branding and GET /api/v1/company/logo, toast limits (max 3, dedupe, timed) and unsaved-change guards; 789 backend tests passed (8 skipped) and 479 frontend tests with ruff/format/migrations/tsc/ESLint/build clean. Run `python manage.py migrate` (company logo).
- B17-1 (PR #39): new employees can sign in with the admin-issued temporary password (sent on create only), admins can reset passwords with a one-time login slip, and grant-gated actions (regenerate backup codes, employee password reset, admin 2FA reset) now require a reusable `Confirm it's you` reauth dialog; 289 backend tests and 468 frontend tests (11 new) with ruff/tsc/ESLint clean.
- B16 fix: Iris chat no longer returns 500 for the browser's `Accept: text/event-stream` (DRF NotAcceptable); ChatView accepts event-stream, JSON and `*/*`, errors before the stream stay JSON 401/422/429, and an unsupported Accept is a clean 406 everywhere; live check through the 3002 proxy streamed both answers word by word.
- Final check: hide demo/mock execution in HTTP and production, fix logout races and live integration bugs; 117 desktop/phone checks, 446 frontend and 189 backend tests passed; isolated QA cleanup complete; real-database timestamp/hash verification failed (source unconfirmed).
- B16 Iris AI assistant: local-only chat through the reused `ai/client.py` (qwen2.5:7b) with word-by-word streaming, private per-user chats, allow-listed employee/admin context, 20 msg/min and 2000-char limits; floating "Ask Iris", sidebar links and full admin/employee chat pages with past chats, delete and New chat; local faster-whisper small CPU transcription (10 MB/60 s, in memory) with mic UI and browser TTS, hidden when WHISPER_ENABLED=false; 758 tests passed with 8 SQLite skips, ruff/format/migration and frontend 441 tests/typecheck/lint clean; live 8002/3002 check with test admin iris.check confirmed 2 streamed answers and a transcription.
- `manage.py create_admin --username <name>`: creates the "Istiak Ads" company (if missing) and one admin; password only from ADMIN_PASSWORD or a prompt, never printed; no forced password change and no authenticator, so first sign-in goes to authenticator setup.
- Change authenticator UI: "Change authenticator" button on the employee profile and admin Settings → Two-factor opens a modal (backup code → new QR/key → new phone code → 8 new backup codes with "I saved them" → toast), in HTTP and mock mode.
- Change authenticator with one backup code: admins and employees POST `{"code"}` to /me/security/authenticator/move (code consumed, rate-limited, audited); the old authenticator works until the new one is confirmed, then 8 new backup codes are issued and other sessions are signed out.
- B14 backend contract reconciliation: added the four missing supplemental routes with queued fake-client sync, documented 27 already-built method/path combinations, and added per-user read/write/sync throttles; 723 tests passed with 9 SQLite skips, ruff/format/migration checks clean.
- B10c: separate AI_TEAM_TIMEOUT=600 (daily AI_TIMEOUT remains 120), retry failed team reports on the next cron run, and use employee names in report prose while preserving structured IDs.

- B10b: cached weekly/monthly AI team reports, frontend-v1 deterministic productivity routes/aggregates, Monday/1st auto drafts, and a 120-second AI timeout; SQLite retained.

- B10a AI daily summaries: new `backend/ai/` app with a stdlib client for any OpenAI-compatible API (AI_BASE_URL/AI_MODEL/AI_API_KEY/AI_TIMEOUT, defaults to local Ollama qwen2.5:7b); submitted daily reports get a one-or-two-sentence summary after commit from the report text only (items + day note), stored by text hash and never re-requested; AI down/slow leaves the report saved and shows "summary not available"; AdminData.reports now lists submitted reports with that summary; `manage.py summarize_reports` backfills; 48 AI/aggregate/report tests passed on SQLite, ruff and migration checks clean; live seeded-report summary verified with qwen2.5:7b.
- B13 backend security/QA: capped 2FA verify/setup/reauth at 10 attempts/minute/IP; added a 93-pattern auth/role/tenant/404 URL sweep; create endpoints now return 201; added `manage.py backup_db` with 14-copy retention; 662 tests passed and 8 PostgreSQL races skipped on SQLite, ruff and migration drift clean.
- B12c connect work writes: HTTP adapter now runs every work.execute command (overtime decision, KPI rule create/replace/archive, manual points with the command's Idempotency-Key, queued sync -> poll sync-status -> GET /admin/work) and tasks, leave, KPI candidates/decisions, points and attendance per contract; creates send a fresh Idempotency-Key; 24 adapter tests, typecheck and lint clean.
- B12b connect main reads: HTTP adapter now calls the server for dashboard.get, admin.get, work.get, me.get and employees/departments/roles (list, get with 404 -> null, create, update, username-available); their execute/other methods still reject with "not connected yet"; fixed the Windows `.\.venv\Scripts\python` path in backend/README.md; 13 adapter tests, typecheck and lint clean.
- B12a frontend ↔ backend: `NEXT_PUBLIC_API_MODE=mock|http` (default mock); HTTP adapter with a shared fetch helper (cookies, CSRF bootstrap and one 419 retry, contract errors as the existing ApiError) wires login, 2FA verify/setup with the server QR, backup codes, first-login password, logout and session; every other method rejects with "not connected yet"; `next dev` proxies `/api` to Django; 9 adapter tests, typecheck and lint clean.

- B11d: aggregate write responses per the contract: settings, increment, finalize, complaint reply and 2FA reset return AdminData; KPI rule create/edit/archive, manual points and overtime decision return WorkData; complaint draft/send, password change and backup-code regeneration return MyCommandResult (`{data: MyData}`, plus `backupCodes` once); write logic unchanged; complaint status (Complaint) and KPI decision (KpiCandidate) keep their contract responses; 256 tests in the affected files passed, ruff clean.

- B11c read models: `GET /admin` returns AdminData (masked settings, increments, pre-month points, admin complaints, 2FA resets, per-employee security, finalized payroll) and `GET /admin/work` returns WorkData (tasks, attendance, KPI work slice, last sync), both assembled from existing DTOs; legacy reports, AI reports, devices and productivity are empty until they have a backend source; write endpoints unchanged; 7 tests passed, ruff clean.

- B11b settings: admin-only CompanySettings/AdminSettings read and validated replacement update (company name, office hours, grace, lates per deduction, point value, sync interval, notification toggles), old-to-new audit of every real change, linked late KPI rule follows grace/enabled; write-only Stellar credential (recent reauth, Fernet-encrypted, only `configured`/`not_set` returned, never logged); late-policy changes reach open months only, finalized payroll stays frozen; 22 tests passed, ruff clean.

- B11a dashboards: `GET /admin/dashboard` returns contract DashboardData (30 chart dates, yesterday present/late trends, rolling 7-day overtime, open-task totals, month summaries, recent tasks/points/complaints) and `GET /me` returns the full MyData aggregate, both built from existing attendance, payroll, KPI, task, report and complaint services; productivity leaderboards stay empty until scoring exists; complaint mentions are now company-scoped for admins; 24 tests passed, ruff clean.

- B9b notifications + leftovers: own notifications newest first (role-matched audience, `?page=` in 50s), unread count, mark one/read-all (later arrivals stay unread); complaint draft PUT/GET (empty fields allowed, cleared on send); break start replays the same break for a repeated `Idempotency-Key`; cron-ready `remind_breaks` sends one "Still on break" notice per break after an hour, no auto-stop; 13 tests passed, ruff clean.

- B9a complaints: employees send complaints with cleaned @tags (employee IDs/admin usernames) and optional hidden name; every employee reads every complaint sanitized (hidden author and admin-only internal notes absent, search/filter on public fields only); admins read the inbox, reply or add internal notes, and set independent resolution/validity with status events; tagged users and each status change get notification records; mock inbox seeded for dev; 19 tests passed, ruff clean.

- B8b-2 Lunch Zone breaks: server-timed start/stop on `break_entries` (one active per employee, open check-in required, repeat stop returns the original end with `durationSeconds`), admin active/range lists and reasoned end; one shared `IsEmployee` gate returns 409 `conflict` for every other employee write while a break runs; break time flows into report `time.breakSeconds`; 48 tests passed, ruff clean.

- B8b-1 weekly + monthly reports: closed-period drafts built from submitted daily reports and their meetings, employee edit/review then submit once (stale sources 409, missing days acknowledged), own-only for employees and submitted-only for admins in `/me/reports`, `/admin/reports`, `/reports/{id}`; PDF stays in the browser; three Rahim period reports seeded for dev; 43 report tests passed, ruff clean.

- B8a daily reports + Meeting Zone: employee-owned drafts/submissions/history, admin submitted-report reads, immutable identity/time/PDF metadata snapshots, attendance-bounded meetings, finalized-month and submitted-date locks, report source-correction flags, candidate-only R6/R7 hooks, and frontend-matching dev fixtures; PDF binaries stay in the browser; 400 tests passed on SQLite, eight PostgreSQL races skipped, ruff clean.

- B7 salary: Decimal payroll and increments, own/admin breakdowns, immutable monthly finalization with leave/KPI/points write guards and provider correction flags, late/overdue KPI candidates, and frontend-matching demo salary history; payroll response slice and `/me/salary` extension documented; 346 tests passed on SQLite, six PostgreSQL race tests skipped, ruff clean.

- B6 KPI & points: rule builder (create/edit = new version/archive), KPI approve list where every automatic +/- (approved overtime, first task completion) waits as a candidate and approve/reject (reason required) inserts at most one ledger entry, idempotent manual points with bounded linked corrections, audit on every action, KPI leaderboards (weekly/monthly/all) and `/me/points`; mock rules/ledger/pending candidates seeded; 312 tests on SQLite.

- B5 tasks: employee-owned Today/Upcoming tasks (create, edit, reschedule keeping the original due date, status with one stable first-completion event, soft delete); admins get a filtered read-only list and every admin write is 403; mock task board seeded; 267 tests on SQLite.

- B4b leave + Stellar sync: paid leave apply (overlap 409, punched day 422) and admin approve/reject with notification records; approved PL shows on both calendars and never counts as late, rejected never shows; `manage.py sync_stellar` imports punches through a provider interface (fake client now, real RAMS client is a TODO) without duplicates; mock leave seeded; 225 tests on SQLite.

- B4a attendance: own/admin month calendars and per-employee records (Dhaka times, no fabricated absences), real Employee.todayStatus, late rule (strictly after start + company grace; floor(lates / setting) day cut, remainder resets monthly), overtime request + all-or-nothing admin approve/reject that only proposes points for KPI review; mock attendance/overtime seed; 197 tests on SQLite.

- B3 people: admin departments/roles/employees API (list, detail, create with temporary password, edit, username availability) with contract JSON and IA-1024 IDs, schedule history and audit; admin 2FA reset/temporary password now take the employee ID; SessionUser gains employeeId and job subtitle; `POST /me/password`; seed_demo loads the mock roster; 155 tests on SQLite.

- B2b auth: Google Authenticator setup/QR/confirm/verify (encrypted secret, replay guard), eight hashed one-use backup codes (shown once, reissue, regenerate with reauth), `POST /auth/reauthenticate` 5-minute grant, forgot-password requests, admin temporary password and 2FA reset with audit; seed_demo prints Sadia/Rahim authenticator keys; 94 tests on SQLite.

- B2a auth: `POST /api/v1/auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/password` (session + CSRF, identical wrong/unknown errors, 5-failure 15-min lock, 10/min IP limit, temporary password forces new_password), tenant middleware and 401/403/404 access rules; 73 tests on SQLite. 2FA/backup codes/reset follow in B2b.

- B1 remaining tables: `company_settings` (plan defaults and CHECKs), append-only `audit_events`, `outbox_events` (unique key per company/type) and `jobs` queue, with migration and 16 tests (37 total, SQLite locally).

- B1 backend foundation: Django 6.1 + DRF project in `backend/` (split settings, `.env`, pinned requirements), tenant-scoped base models, custom User with argon2, `GET /api/v1/health` and `GET /api/v1/auth/csrf` with the contract error format, `seed_demo` demo logins, 21 pytest tests and ruff. Local dev/tests currently run on SQLite until the PostgreSQL role exists (see `backend/README.md`).

- B0 follow-up (docs only): CSRF bootstrap renamed to `/api/v1/auth/csrf`; owner-approved libraries and Django system-table exception recorded; Agents.md moved to the Django stack; backend.md/Database.md/Server.md marked superseded.

- B0 backend re-plan (docs only): `docs/backend-plan.md` now targets Python 3.12+/Django 6.1 + DRF in `backend/`, PostgreSQL (MySQL 8 fallback), session+CSRF login with pyotp TOTP and eight hashed backup codes, cron + management commands (no Celery), pytest + ruff and `.env` settings. Same 67 tables, access rules and business rules; phases are now B1-B13 and deployment is deferred. API contract wording made framework-neutral (endpoints/JSON unchanged); backend branch rules added to `docs/rules.md`.

- Final acceptance on 16 Nov 2026: Sadia, Rahim and Ayesha workflows pass at 1440px/390px with real demo login, PDFs, guards and zero user-workflow console errors; 319 tests pass. Custom 404 artifact verified, Apache error-document mapping remains a host check. Optional sidebar evaluated locally and excluded (formatting fails); see `docs/qa-checklist.md`.

- Final acceptance fixes: add build-time RSC filename aliases for Windows static exports to prevent prefetch console 404s (three regression tests), and use visible shared checkboxes for weekly/monthly review acknowledgements.

- Final acceptance preparation: confirmed unique task-log/changelog entries, complete phase ancestry and synchronized dev/main; production build, typecheck, lint, 316 tests and formatting passed.

- Document the Laravel/Sanctum/PostgreSQL backend plan and live API contract: 71 frontend methods, 96 planned endpoints, 67 tables, B1-B19 delivery phases and cPanel/RAMS integration; supersede conflicting legacy backend guidance.

- Phase 7B browser QA: route metadata, clock-derived admin greeting, truthful mock/reset/preview feedback and dialog focus restoration. Added the route-by-user QA checklist; preserved all Phase 8 workflows.

- Phase 7B QA completion: `--color-muted` raised to `#BECBDE`, neutral badge text set to white, danger badges switched to navy text, reduced motion now disables animation and transition outright instead of running near-zero-duration tricks, and the `/dev/design-system/` overflow at 390px fixed. A 320-check four-width sweep (1440/1024/768/390) found no page-level overflow; keyboard, focus-return, contrast, reduced-motion and loader click-block results are recorded in `docs/qa-checklist.md`. Phase 8 behaviour is unchanged.

### Added

- Phase 7B Attendance/Overtime: inclusive Custom ranges with validation and real CSV exports of filtered rows, including names and PL. Shared quoting neutralizes spreadsheet formulas, including whitespace-prefixed formulas.

- Phase 7B employee editor: Create / Edit existing control with a searchable employee picker, reusing the existing form, validation and access rules.

- Phase 7B dashboard polish: recorded-data stat comparisons, canonical task/overtime totals and a 7/30-day attendance toggle. Missing history remains visibly unavailable; Phase 8 paid leave and KPI approvals are preserved.

- Phase 7B formatting setup: exact Prettier 3.10.1 dev dependency, double quotes, semicolons, two-space indentation and 110-character print width. `format` and `format:check` operate only on `frontend/src`; generated output, dependencies, lock files and PDFs are ignored.

- Phase 8 completion: all owner workflows C-1 through C-14, final 306-test suite and browser acceptance for Rahim/Sadia/Ayesha at 1440px and 390px. See `docs/phase-8-verification.md` for handoff inventory, real PDF evidence and specification reconciliation.

- C-14 deterministic productivity v1: transparent 0-100 daily/period scores, missing-evidence denominator, PL/Off exclusions, task/text deduplication, approved net overtime caps, shared competition ranks and coverage. Employee/admin Productivity tabs, own/admin detailed inputs, dashboard scores and company AI analytics now derive from daily snapshots and activity. KPI points never affect this score.

- C-4 weekly/monthly report drafts aggregate submitted daily sources with coverage, time totals, highlights and risks. Employees edit all sections, acknowledge gaps and review before locking submission. New sources require regeneration; admins see submitted summaries only. Both use the branded on-demand jsPDF download.

- C-3 structured daily report (replaces the PDF upload): name and role filled in, a date picker, Done and Upcoming numbered lists auto-filled from the employee's tasks and fully editable (add, remove), meetings and break/working time added automatically, and an optional note. Submit locks a snapshot, keeps the KPI proposal, notifies the admin and downloads a real PDF made with jsPDF 4.2.1 (`IstiakAds_DailyReport_<username>_<YYYY-MM-DD>.pdf`, logo at the top, footer with the generated time and page numbers). jsPDF is loaded with a dynamic `import()` only when a download is clicked. Past reports list Submitted / Late / Missing with View and Download PDF; admin Daily reports shows everyone's structured reports with the same actions. The upload command and file validators are removed.

- C-6/C-7 complaints: every employee now sees all company complaints on `/me/complaints/` (New complaint button on the left, everyone's complaints with status badges on the right, All / Mine / Tagged me, search and a detail view). New complaint opens a centred modal that fades and scales in and out (reduced motion respected); typing `@` lists every account's username, including the admin, and tagged people are notified once. "Hide my name" shows Anonymous to everyone except the admin, also in messages and notifications. Statuses are two dimensions set only by the admin: progress (Review, Resolved, Unsolved) and validity (Not assessed, Valid, Invalid). Internal notes never leave the admin view. The sidebar badge counts Review + Unsolved.

- C-9 first login and backup codes: the order is temporary password → new password → Google Authenticator → 8 backup codes → dashboard, and each step is refused until the one before it is done. Every account has 8 one-use codes kept only as digests; only the authenticator code confirms a new setup. "Regenerate codes" in My profile gives 8 new random codes, shown once, and every old code stops working. An admin 2FA reset clears the codes and sends the employee through setup again. Profile and the admin 2FA table show "N of 8 left".

- C-13 Lunch Zone on `/me/lunch/`: Start break opens a centred timer that locks the rest of the employee app (no Escape, no outside click; only Stop break or Log out). Stopping saves first, then a confirmation shows the time taken. The running break is stored, so it survives a refresh, and the timer is measured from timestamps. After 1 hour the employee and the admin each get one reminder; the admin dashboard lists everyone on a break, flags breaks over 1 hour and can end one with a required reason, which unlocks the employee within 15 seconds. Break time shows on both dashboards and is subtracted from working time (shared helper in `lib/logic/time.ts`).

- C-12 Meeting Zone on `/me/meetings/`: employees log meetings (title, date, start, end, optional note) and edit them. The end must be after the start, a meeting must sit inside that day's check-in and check-out and cannot end in the future, and overlapping meetings show a warning and are counted once. Meetings are part of working time, never added to it, and are stored ready for the daily reports; the admin can read them through a view-only API.

- C-1/C-2 Paid Leave and calendars: employees apply for PL on `/me/leave/` (date range and reason, no yearly limit); the admin approves or rejects on `/admin/leave/`, and rejecting needs a reason. Approved leave shows as PL on the employee calendar and on the new admin attendance calendar (every employee by name, month browsing, department and name filters, a named day list). Pending and rejected requests never reach a calendar. PL is paid in full and counts as neither absent nor late; both decisions notify the employee. Weekly off days inside a range stay Off, and ranges with punches, overlaps or finalized payroll are refused.

- C-11 KPI Approve list on admin Points, with pending/approved/rejected history, required rejection reason, immutable rule snapshots and exactly-once approved ledger entries. Employees see their own proposals separately from applied totals. Task/report/overtime/scanner events queue proposals; manual adjustments remain immediate, reasoned admin actions. Historical paid points retain approved migration audits.

- C-5 employee-owned tasks: Today/Upcoming creation, required upcoming date, own status/date changes and completed history. Admin task Kanban/Table is read-only, including removal of API writes. Legacy ownership metadata migrates without replacing task data; stable completion events await the C-11 approval implementation.

- Frontend Phase 8A checkpoints: imported the specification and implemented C-5 tasks, C-8 late policy, C-10 manual adjustments and C-11 KPI approvals. There are 47 additional logic/access tests (195 total). At that checkpoint C-1/C-2, C-12 and C-13 were pending; they are now implemented as described above.
- Manual KPI adjustments record session admin/date, require a written reason, deduplicate retried requests and support linked opposite corrections. Admin Points exposes “Correct entry”; employee history shows correction references. Existing entries cannot be edited or deleted.

- Frontend Phase 7A (Review fixes & architectural hardening):
  - Access checks: strict 401 unauthenticated and 403 forbidden enforcement for all company-wide, per-person, and employee-specific mock methods; added `access.test.ts` (12 unit tests); disabled `useShellStatus` for employee panel to prevent 403 errors.
  - Import direction: architectural refactor ensuring `lib/**` never imports from `features/**`. Created `lib/schemas/`, `lib/logic/`, `lib/hooks/`, and extracted shared UI components (`Person`, `CheckField`, `QueryState`, `Stepper`, `WorkBoundary`, `ManualPointsForm`) to eliminate cross-feature dependencies.
  - Text extraction: moved notification titles/bodies, point alert formatting, and API error strings to `messages/en.json`.
  - Identity hardening: replaced hardcoded "Sadia Karim" in `admin-c-store.ts` with current admin's full name, and replaced hardcoded "Pixel 7" in `me-store.ts` with a per-employee fixture device map.
  - Dead code cleanup: removed unused keys from `en.json` (`placeholder.*`, `employeeForm.previewJob`, `adminC.incrementSaved`, `adminC.incrementDateError`, `adminC.fixedMonthly`), removed dead `openComplaints` from `data/shell.ts`, un-exported/removed internal helpers `Pagination`, `toCsv`, `isMockMode`, `MAX_ATTEMPTS`, `OTP_LENGTH`.
  - Readability: formatted `employee-form.tsx`, `employees-screen.tsx`, `catalog-screen.tsx`, `dashboard-screen.tsx`, `attendance-chart.tsx`, `login-slip.tsx`, and split multi-statement lines in `mock-adapter.ts` with zero lines > 160 characters.
  - Fixture constants: unified `MOCK_MONTH`, `MOCK_SYNC_TIME`, and `MOCK_PASSWORD_CHANGED_FALLBACK` in `lib/clock.ts`.
  - Static host: added `public/.htaccess` with clean URLs, trailing slash handling, and `ErrorDocument 404 /404.html`.
  - Security notes: documented that the route guard is client-side only (navigation convenience) with real security residing on the backend, and noted that `NEXT_PUBLIC_SHOW_DEMO_LOGINS=false` hides the card while fake demo credentials remain in the bundle until the mock is removed.

- Frontend Phase 6 (Employee panel): `/me/dashboard` (with the mobile layout from the design), tasks with list and Kanban views, attendance calendar and records, points with a four-month chart, itemised salary, daily report upload, complaint zone with tagging and drafts, profile with password change and 2FA mocks, and leaderboards with a "Your position" card.
- Notifications dropdown in both panels now shows the unread count and "Mark all read".
- Employee-scoped mock API (`me`): each screen receives only the signed-in employee's own data; company-wide mock endpoints are refused to employee sessions. Unit tests cover data filtering, the next-late warning, points totals and chart data, report file validation, complaint tagging and hidden names, and notification read state.

- Document-load Edge Sweep overlay on every route: a stationary logo with traced outline glints, load/minimum-time gating, React-managed fade, reduced-motion support and an eight-second safety timeout. Includes an optimized 640×640 transparent derivative; original logo files remain unchanged.

- Frontend Phase 5 (Admin C): calculated salary totals, employee increment history and four-month pay charts, query-parameter salary breakdowns with grouped late deductions, daily report previews, mock AI reports, complaint threads and all settings sections.
- Session-wide late policy and point-value settings, closed-month payroll snapshots, reasoned employee 2FA resets with setup at next login, and logic tests covering payroll, policy propagation, report counts and admin-only notes. Downloads, scanner connection checks, logo replacement and login-slip resend remain mock actions.

- Fixed demo logins for development (mock only): `sadia.karim` / `Glass@Sky7` (admin), `rahim.uddin` / `Ember@Field9` (employee) and `ayesha.siddika` / `Willow@Tide3` (first login), all with 2FA code `739184`. `/login` shows a demo card that fills the form; `NEXT_PUBLIC_SHOW_DEMO_LOGINS=false` hides it.
- Frontend Phase 4 (Admin B): task Kanban/table with create modal, filters and status changes; attendance ranges, scanner flags and mock sync; overtime selection, approval/rejection and capped point awards; KPI rule builder and last-week preview; manual point changes with salary effect; shared podium/ranked table and admin KPI/productivity leaderboards.
- Session-backed work fixtures and logic coverage for flags, overtime caps/idempotence, KPI matching/previews, task filters and manual points. Plain-static-host checks confirmed that missing RSC prefetch segment files recover without document reloads or JavaScript errors; no routing workaround was applied.

- Frontend Phase 3 (Admin A): dashboard with calculated stats, attendance chart, KPI podium, deadlines, point activity and complaints; employee filters, sorting, pagination and mock CSV export; create/edit forms with validation, preview and login slip; department and role add/edit modals.
- Completed the mock roster with 16 fictional Bangladeshi employees (27 total, 25 active and 2 on leave). People edits persist in tab session storage; temporary passwords are never stored. Added logic tests and a shared time picker using existing primitives.

- Frontend Phase 1 (Foundation): Next.js static-export app in `frontend/` with the dark glass design tokens from the design PDF, shared UI components, admin and employee app shells, mobile bottom navigation, a typed mock data layer and the `/dev/design-system` page.
- Frontend Phase 2 (Auth flow): `/login`, first-login notice, new password, 2FA setup, backup codes, 2FA code entry and forgot password, with the mobile layouts from the design. Forms use React Hook Form + Zod.
- Route guard for the auth pages and both panels (signed out → `/login`, open sign-in step → that step, each role → its own panel), and `/` now redirects instead of showing links.
- `logo-256.png` and `logo-512.png`, resized copies of the logo used by the UI (`frontend/scripts/resize-logo.mjs`); `logo.png` stays the original.
- Salary, points and late-rule helpers (`frontend/src/lib/payroll.ts`) with Vitest unit tests.
- `docs/frontend-build-plan.md` as the source of truth for the frontend (tokens, components, routes, phases, rules).
- Root `.gitignore` (Node/Next defaults; the 25 MB design PDF stays local) and this changelog.

### Fixed

- Phase 7B clock consistency: initial sync is 11:20 AM before the mock 11:30 AM now; Sync now uses the shared clock. Old future sync labels are corrected without altering domain records or the persisted break clock.

- Final Phase 8 QA: authorized report-ID dialogs, Unicode PDF text shaping through canvas, submitted-day meeting controls, and the submission callback race that previously skipped automatic downloads.

- Phase 8A review fixes: a shared clock (`nowInstant()`, `todayDate()` in `lib/clock.ts`) replaces hard-coded dates on the admin Tasks and Attendance screens. An employee asking for another employee's points, attendance or salary now gets 404 not_found, the same as a missing ID. Manual point entries are stamped with a UTC ISO instant, and the corrections to one entry can never exceed its original amount (422). The hidden day-divisor field is gone from the Settings form, with two unused messages.

### Changed

- Phase 7B leaderboards: gold/silver/bronze podium accents, relative points bars and Show all. KPI rank changes now compare applied-ledger totals for matching periods, with stable competition ties; no seeded rank changes or all-time comparison arrows.

- Phase 7B date labels: one shared Dhaka formatter produces `2 Nov`, `Mon 9 Nov` and `9 Nov · 10:12 AM`. Task, attendance, overtime, point, KPI, report-period and productivity rows use readable labels; stored dates, filenames and CSV data remain machine-readable.

- Phase 7B KPI builder: conditions are keyboard-operable selectable chips in a recessed panel. Existing event/condition compatibility, numeric thresholds and approval behavior are unchanged.

- Audited Phase 8 files and UI messages as UTF-8 without BOM; restored the salary policy's division glyph. Existing middle dots, arrows, dashes and apostrophes are correctly encoded; Windows readers must explicitly select UTF-8.

- Late salary policy now defaults to three late dates per cut, with a fixed base/30 day rate and a monthly remainder reset. Settings permits thresholds 1–31. Duplicate late punches count once per date; admin attendance uses each displayed record's month. Existing default policy migrates once while customized thresholds and finalized payroll snapshots are retained. Updated payroll expectations, warning copy and Settings query invalidation.

- Late-policy v2 migration tradeoff: the one-time mock migration cannot tell an old default of two lates from a threshold an admin deliberately set to two before the migration ran, so both become three once. A threshold of two saved afterwards is kept, and finalized payroll snapshots are never rewritten.

- Reformatted the Phase 4 files in a separate formatting-only commit, with unchanged compiled behavior and all 93 baseline tests passing.
- Attendance flags, employee “today” states, dashboard attendance and salary calculations now share the session late policy. The existing manual points modal is reused for salary adjustments.

- Mock sign-in now rejects unknown usernames and wrong passwords with "Incorrect username or password. N attempts left."; 2FA accepts only the demo OTP or a valid backup code, and the "anything else → Rahim" fallback is removed.
- Opening a panel no longer signs in a mock user automatically; the route guard sends signed-out visitors to `/login`.
- Pages restored by the browser's Back/Forward cache re-check the session, so Back after logout cannot show a signed-in page.
- Frontend direction: the dark glass design, Google Authenticator 2FA flow, `/login/*`, `/admin/*` and `/me/*` routes and the wider module scope replace the skeuomorphic design, security-question flow and earlier routes. Older docs carry a "superseded" note and corrected lines.
- `docs/project-documentation.md` now describes only what exists in the repository.

- 2026-11-17 B12d+e: connected all 35 remaining HTTP methods and supplemental temporary-password issuance; 103 HTTP tests pass; live checks pass except break start/stop blocked by missing current-day seeded check-in.

- 2026-11-17: Dev-only seed_demo now opens today's attendance for active employees in Asia/Dhaka, enabling demo breaks and current-day screens on SQLite.
