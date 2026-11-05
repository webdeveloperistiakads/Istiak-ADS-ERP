# Living developer documentation

This file records what Istiak Ads Management actually contains, how implemented features work, and what changed in each task. Update it at the end of **every task**, including documentation, maintenance, tests, and fixes: refresh the current state where necessary, update each affected feature subsection, and prepend a task-log entry. Architecture documents remain the design contracts; this file distinguishes implemented behavior from planned behavior.

Last updated: 2026-10-17

## Table of contents

- [How to use this file](#how-to-use-this-file)
- [Current state of the project](#current-state-of-the-project)
- [Setup & run](#setup--run)
- [Modules / features](#modules--features)
- [Task log](#task-log)

## How to use this file

Read [Agents](Agents.md), [rules](rules.md), and [Branching](Branching.md) before starting work. Use the inventory here to discover existing behavior, then follow links to the relevant design specification. Do not copy long API/schema specifications into this file; link the authoritative contract and describe implementation-specific behavior once it exists.

For each task, update the affected feature's purpose, behavior, key files, API endpoints, tables, permissions, verification, and limitations. Add a subsection when introducing a new module. Mark unimplemented plans explicitly. A task log entry alone is insufficient if a feature description or current-state statement becomes stale. Update [CHANGELOG.md](../CHANGELOG.md) in the same task; changelog entries summarize notable changes while the task log records delivery detail. For a verification-only task with no changed behavior, state that explicitly and record the validation result.

Task entries use the owner's `Asia/Dhaka` calendar date, newest first. Same-day entries put the latest task first. Report actual outcomes and blockers; never invent a PR, test result, deployment, or remote publication. Git refs and the final delivery report identify publication status; file existence does not prove a push or configured hosting rule.

## Current state of the project

- **Phase 0 — Documentation.** Product, frontend/backend architecture, design, schema, runtime, contributor, and agent specifications exist.
- Branching strategy, this living documentation system, root changelog, and GitHub PR/issue templates are authored. Repository entry points link these resources.
- The initial foundation commit is `fc13bbd` (`docs: add initial project documentation and agent rules`), preserved from `main`/`dev` history. The follow-up task is authored on `docs/branching-and-dev-docs` from `dev`.
- No Next.js, Laravel, Python service, Docker configuration, migrations, installed dependencies, application tests, CI workflow, or deployed application exists. GitHub protection instructions are guidance, not applied settings.
- The product roadmap was replaced on 2026-10-17: Phase 1 auth and accounts, Phase 2 fingerprint attendance, Phase 3 points and leaderboard, Phase 4 WhatsApp, Phase 5 desktop agent ([Project](Project.md#phase-roadmap)). The KPI performance review module is dropped and listed only as a possible future module.
- Production is planned for cPanel shared hosting (pending confirmation): Next.js static export, Laravel with database-backed queue and cron, no Docker or Redis in production. Docker remains for local development.
- All features below are **planned, not implemented**. Nine `Decision pending` callouts are open across Project, Database, and Server (owner answers of 2026-10-17 recorded); pending decisions #4 (palette) and #5 (typography) were resolved earlier by the brand design system.
- The checkout's configured `origin` is `https://github.com/webdeveloperistiakads/Istiak-Ads-Web-APP.git`; it has not been renamed by this task. Confirm actual remote refs when checking publication. Do not assume the differently named `istiak-ads-management` repository was created.

## Setup & run

**Placeholder until application code exists.** Clone the owner-confirmed repository and read the documentation; there are no package-install, migration, dev-server, or app-test commands to run yet. Do not infer setup commands from an absent package manifest.

When scaffolding is authorized, replace this section with tested prerequisites, environment-template locations, local Docker startup, initial admin setup, URLs, lint/test commands, and troubleshooting. The planned topology and example sequence are in [Server](Server.md#local-development); its future commands do not work yet.

Current documentation verification: inspect relative links and headings, check branch/merge rules across docs, check required task-log fields and template sections, and run `git diff --check` (plus `git diff --cached --check` before committing). No Markdown renderer or Mermaid renderer is installed; diagram rendering must be checked in a supporting viewer.

## Modules / features

### Attendance machines and connection testing — implemented (Phase 2 UI + mock)

| Field | Current description |
| --- | --- |
| Purpose | Connect organization's Stellar RAMS cloud attendance account, inspect automatically imported machines, and monitor real-time sync status |
| How it works | Split layout featuring a "Sync status" strip at the top (last/next sync times, punches today, unmatched punches, and 10-minute refresh note), a "Stellar account" card on the left, and imported machine cards on the right. Stellar account card displays read-only provider ("Stellar RAMS") and API endpoint (`https://rumytechnologies.com/rams/json_api`), username (`auth_user`), and password auth code with show/hide toggle and write-only masked display (`••••last4`). Machine cards render device name, device ID, editable location, relative last connected time, status LED (Online <15m, Offline older, Disabled), and a tactile ⋯ menu (Edit location, Disable/Enable with confirm). The "Test connection" dialog runs an animated 4-step check (1. Reach Stellar server, 2. Sign in, 3. Read machines count + names, 4. Check machine status with amber warning for >15m stale devices) protected by a 5-minute rate limit countdown guard. Mock adapter provides deterministic testing and seed data. |
| Key files | `frontend/src/app/(admin)/admin/attendance/machines/page.tsx`, `frontend/src/features/attendance-machines/stellar-account-card.tsx`, `frontend/src/features/attendance-machines/sync-status-strip.tsx`, `frontend/src/features/attendance-machines/machine-card.tsx`, `frontend/src/features/attendance-machines/machine-row-actions.tsx`, `frontend/src/features/attendance-machines/test-connection-dialog.tsx`, `frontend/src/features/attendance-machines/schema.ts`, `frontend/src/features/attendance-machines/hooks.ts`, `frontend/src/components/shell/sidebar.tsx`, `frontend/src/lib/api/types.ts`, `frontend/src/lib/api/mock/mock-adapter.ts`, `frontend/src/lib/api/live/live-adapter.ts`, `docs/integrations/stellar-rams.md` |
| API endpoints | `GET, PUT /attendance/provider`, `POST /attendance/provider/test`, `GET /attendance/devices`, `PATCH /attendance/devices/{id}`, `GET /attendance/sync-status` |
| Database tables | `attendance_devices`, `attendance_providers` (Phase 2) |
| Permissions | `attendance.manage` |
| How to test | `cd frontend; npm run typecheck; npm test; npx playwright test e2e/attendance-machines.spec.ts`. Verify auth code masking, blank-keeps-existing validation, online/offline calculation, countdown formatting, and complete e2e account save, test connection, and disable flow. |
| Known limitations | Frontend UI and mock adapter implementation with simulated latency; live backend endpoints documented in `docs/backend.md` and `docs/integrations/stellar-rams.md` pending server-side implementation. |

### Frontend navigation and loading states — implemented (Phase 1 frontend)

| Field | Current description |
| --- | --- |
| Purpose | Tactile navigation feedback and accessible placeholders while frontend queries initially load |
| How it works | Sidebar links use ink tokens independently of global links, pathname matching including nested routes, an active recessed well/LED, and one springy shared hover/focus blob. Touch uses press feedback; reduced motion uses an instant background. Shared query boundaries delay skeletons by 150ms and retain visible skeletons for at least 300ms, with error states taking priority. Only content loads during navigation; initial identity loading has a shell placeholder. |
| Key files | `frontend/src/components/shell/sidebar.tsx`, `route-guard.tsx`, `frontend/src/components/skeleton/`, `frontend/src/app/globals.css`, admin/employee/security-question pages, employee list and entity manager, `frontend/src/lib/api/mock/mock-adapter.ts`, `frontend/.env.local.example` |
| API endpoints | Existing auth, dashboard, employees, departments, designations, own employee and security-question queries; no contract changes |
| Database tables | None changed |
| Permissions | Existing route guards and API permissions; no authorization changes |
| How to test | `cd frontend`; run `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run build`, and `npm.cmd run test:e2e`. Set mock latency to `2000` to inspect loading states; unset it to preserve original delays. Verify keyboard, mobile drawer, both themes and reduced motion. |
| Known limitations | Frontend mock verification only; backend remains separate. Existing profile/schedule information shares a details card, which the skeleton preserves. Placeholders use the requested representative row counts; actual result counts can differ. |

### Employee row actions menu & confirmations — implemented (Phase 1 frontend)

| Field | Current description |
| --- | --- |
| Purpose | Compact, tactile row-level management actions (Edit, Deactivate/Activate, Issue temporary password, Delete) with confirmation modals on the Employees list |
| How it works | Replaces the table "Edit" link with a 36px round raised icon button (⋯ MoreHorizontal) with ARIA popup/expanded attributes. Clicking opens a 320px portalled menu panel aligned to the button's right edge (flips upward near screen bottom, auto-clamps to 100vw - 16px on mobile). Panel displays employee avatar, name, and code in header, followed by a 2×2 grid of tactile action cards: Edit (direct navigation), Deactivate/Activate (toggles depending on active state; activate executes immediately, deactivate prompts confirmation), Issue temporary password (prompts confirmation, shows single-use TemporaryPasswordCard with handoff notice on success), and Delete (destructive confirmation modal). Self-protection hides Deactivate and Delete for the signed-in user. Action mutations invalidate query caches for instant UI updates. WAI-ARIA menu/menuitem roles with 2D arrow key navigation, Escape to close and refocus trigger, and scroll/outside-click dismiss. |
| Key files | `frontend/src/features/employees/employee-row-actions.tsx`, `frontend/src/features/employees/confirm-dialog.tsx`, `frontend/src/features/employees/employees-list.tsx`, `frontend/src/features/employees/hooks.ts`, `frontend/src/lib/api/types.ts`, `frontend/src/lib/api/mock/mock-adapter.ts`, `frontend/src/lib/api/live/live-adapter.ts`, `frontend/src/app/globals.css`, `docs/backend.md` |
| API endpoints | `POST /api/v1/employees/{employee}/deactivate`, `POST /api/v1/employees/{employee}/activate`, `POST /api/v1/employees/{employee}/temporary-password`, `DELETE /api/v1/employees/{employee}` |
| Database tables | `employees`, `users` |
| Permissions | `employees.update`, `employees.deactivate`, `employees.issue-temporary-password`, `employees.delete` |
| How to test | `cd frontend; npm run lint; npm run typecheck; npm test; npx playwright test e2e/employee-row-actions.spec.ts`. Verify 4 unit tests in `employee-row-actions.test.tsx` and full e2e scenario in Chromium. Inspect screenshot `docs/screenshots/frontend-skeuomorphic/row-actions-dark.png`. |
| Known limitations | Frontend mock and live adapter implementation; backend Laravel endpoints documented in docs/backend.md pending server-side integration. |

### Roles / Posts naming and auto-growing textareas — implemented (Phase 1 frontend)

| Field | Current description |
| --- | --- |
| Purpose | Update job title terminology to "Roles / Posts" across all UI surfaces and provide auto-growing multiline inputs |
| How it works | Designation is shown in the UI as 'Role / Post' (job title), NOT a permission role. All internal symbols, schemas, database columns, and API routes retain their existing `designation` names. `RecessedTextarea` auto-grows (max 240px) and must be used for all multi-line text fields; smoothly resizes on content change, caps at 240px with vertical scroll, disables manual resize handle, supports ref forwarding for React Hook Form, and renders without initial layout jump. |
| Key files | `frontend/src/components/surface/inputs.tsx`, `frontend/src/app/globals.css`, `frontend/src/components/shell/sidebar.tsx`, `frontend/src/app/(admin)/admin/designations/page.tsx`, `frontend/src/features/master-data/entity-manager.tsx`, `frontend/src/features/employees/employees-list.tsx`, `frontend/src/features/employees/employee-form.tsx`, `frontend/src/features/employees/schema.ts`, `frontend/src/app/(admin)/admin/employees/view/page.tsx`, `frontend/src/app/(employee)/employee/page.tsx`, `frontend/src/app/(admin)/admin/page.tsx` |
| API endpoints | None changed |
| Database tables | None changed |
| Permissions | None changed |
| How to test | `cd frontend; npm run lint; npm run typecheck; npm test; npx playwright test`. Verify 3 unit tests in `inputs.test.tsx` and all E2E specs pass. |
| Known limitations | UI-only text change; backend API contracts remain `designations`. |

### Dropdown select component — implemented (Phase 1 frontend)

| Field | Current description |
| --- | --- |
| Purpose | One reusable dark skeuomorphic dropdown for every select-style choice; native `<select>` is banned |
| How it works | `<Select>` renders a recessed 44px trigger (same metrics as `RecessedInput`) and a panel portalled to `document.body`, positioned from the trigger rect with scroll/resize repositioning and upward flip. WAI-ARIA select-only combobox: trigger button with `aria-haspopup`/`aria-expanded`/`aria-controls`/`aria-activedescendant`, `role="listbox"` panel, `role="option"` rows with `aria-selected`, search box when there are more than six options (or `searchable` is set), letter type-ahead otherwise, arrow/Home/End navigation skipping disabled rows, Enter selects, Escape closes and refocuses, Tab and outside click close. Staggered 240ms open / 160ms close motion with `prefers-reduced-motion` fallback. Supports badges, `invalid` styling, optional plural `searchPlaceholder` prop, and a hidden `name` input; works with `useState` and React Hook Form `<Controller>`. Scoped light-theme selectors to `:root:not(.dark)` so the portalled panel receives proper dark styling (`rgba(12, 26, 48, 0.97)` + 16px blur) in dark mode, option contrast satisfies WCAG AA (>= 4.5:1), and horizontal overflow is eliminated with reserved padding. Consumers: employees list filters (department, designation), employee create/edit form (`department_id`, `designation_id`), security-questions page (three question fields with used options disabled). The former `RecessedSelect` was removed. ESLint `no-restricted-syntax` fails on any other `<select>`. |
| Key files | `frontend/src/components/surface/select.tsx`, `select.test.tsx`, `frontend/src/components/surface/inputs.tsx`, `frontend/src/app/globals.css`, `frontend/eslint.config.mjs`, `frontend/src/features/employees/employees-list.tsx`, `employee-form.tsx`, `frontend/src/app/(auth)/first-login/security-questions/page.tsx` |
| API endpoints | None; presentation only |
| Database tables | None changed |
| Permissions | None; existing forms and filters unchanged in behavior |
| How to test | `cd frontend`; run `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run build`, and `npx playwright test`. Visual regression suite in `frontend/e2e/select-theme.spec.ts` verifies both dark and light modes, option contrast >= 4.5:1, searchPlaceholder hints, zero horizontal scrollbar, employee search leading icon, and saves screenshots to `docs/screenshots/frontend-skeuomorphic/`. |
| Known limitations | Department/designation options carry no badges because the API types expose no related name; date/time inputs intentionally remain native and may show white pickers (out of scope). |

### Documentation and collaboration system — available

| Field | Current description |
| --- | --- |
| Purpose | Shared source of truth, delivery history, and consistent contributor onboarding |
| How it works | Root pointers lead to agent/rule docs; Branching defines Git flow; this file and the changelog are updated every task; GitHub templates structure PRs/issues |
| Key files | [README](../README.md), [AGENTS](../AGENTS.md), [CLAUDE](../CLAUDE.md), [Branching](Branching.md), [rules](rules.md), [Agents](Agents.md), this file, [CHANGELOG](../CHANGELOG.md), [PR template](../.github/pull_request_template.md), [feature template](../.github/ISSUE_TEMPLATE/feature_request.md), [bug template](../.github/ISSUE_TEMPLATE/bug_report.md) |
| API endpoints | None |
| Database tables | None; Database.md describes future schema only |
| Permissions | Repository access controls; no application permissions implemented |
| How to test | Follow entry-point links, inspect the templates, validate Markdown links/headings/fences and task fields, run Git whitespace checks, and review diagram in a Mermaid-capable viewer |
| Known limitations | Templates require publication to appear on GitHub; CI and protection are not configured; no runnable app or rendered-diagram verification yet |

### Brand design system — specified

| Field | Current description |
| --- | --- |
| Purpose | Make the web app match the Istiak Ads website (istiakads.com) while meeting WCAG 2.2 AA in a dense dashboard |
| How it works | Website brand colors kept exactly, plus dashboard shades (`brand-blue-strong`/hover/active), a neutral gray scale, and danger/warning/success-text functional colors; light and navy-based dark themes; Montserrat UI type with Hind Siliguri reserved for Bangla; 4px spacing grid, 4/8px/pill radii, soft card shadow, 0.15s/0.3s motion; mapped to Tailwind theme and shadcn/ui CSS variables; component state rules |
| Key files | [projectDesign](projectDesign.md); no CSS or Tailwind configuration exists yet |
| API endpoints | None |
| Database tables | None |
| Permissions | None |
| How to test | Later: render components in both themes, measure contrast with a checker, verify focus-visible rings, reduced motion, and self-hosted fonts. Now: recompute documented ratios from the WCAG luminance formula |
| Known limitations | Specification only; ratios calculated, not measured in rendered UI. Danger/warning roles for points and attendance apply only once those future modules are approved |

### Authentication, onboarding, and company isolation — planned (Phase 1)

| Field | Planned description |
| --- | --- |
| Purpose | Secure company-bound login, forced first-login onboarding, security-question password recovery, and cross-company denial from day one |
| How it works | Same-origin Sanctum session cookies; admin-issued temporary password with `must_change_password`; onboarding middleware blocks business endpoints until password change and three hashed security answers; three-step recovery with decoy questions, lockout, and single-use 15-minute tokens; team-aware Spatie permissions, policies, fail-closed scopes; see [backend](backend.md#authentication-and-permissions) |
| Key files | No implementation; contracts in [backend](backend.md#authentication-and-permissions), [frontend](frontend.md#authentication-and-authorization), [Database](Database.md#tenant-integrity), [Server](Server.md) |
| API endpoints | Planned `GET /sanctum/csrf-cookie`; `/api/v1/auth/login`, `/auth/logout`, `/auth/me`, `/auth/password`, `/security-questions`, `/me/security-answers`, `/auth/recovery/start`, `/auth/recovery/verify`, `/auth/recovery/reset` |
| Database tables | Planned `companies`, `users` (onboarding flags), `security_questions`, `user_security_answers`, `password_recovery_tokens`, Spatie role/permission tables, framework sessions/cache |
| Permissions | Company Admin / Employee role grants and policy checks; password and security answers are self-service; no Super Admin bypass |
| How to test | Later Pest/browser tests for login/CSRF, onboarding enforcement on every business endpoint, answer hashing/normalization, recovery decoys, lockout, token expiry/single use, session revocation, two-company isolation |
| Known limitations | Not implemented; employee fields, in-person temporary-password handoff, onboarding/recovery defaults, password policy, and 120-minute sessions are owner-approved; email identity awaits owner confirmation |

### Employee accounts and office schedules — planned (Phase 1)

| Field | Planned description |
| --- | --- |
| Purpose | Admin creates and maintains company employee accounts, profiles, and office schedules |
| How it works | Atomic user/profile/schedule/Employee-role creation with a temporary password shown once; temporary-password reissue; scoped lists and edits; deactivation retains history and revokes access |
| Key files | No implementation; [Project](Project.md#phase-1-scope), [backend](backend.md#endpoint-inventory), [Database](Database.md#employees), [frontend](frontend.md#routes-and-layouts) |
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
| Key files | No implementation; [backend](backend.md#endpoint-inventory), [Database](Database.md#departments), [designations schema](Database.md#designations) |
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
| Key files | No implementation; [scope](Project.md#phase-1-scope), [events/logging](backend.md#events-queues-and-logging), [audit schema](Database.md#activity_logs) |
| API endpoints | Planned `GET /api/v1/dashboard`; no public audit-browsing endpoint |
| Database tables | Planned aggregates over `users`, `employees`, `departments`; audit in `activity_logs` |
| Permissions | `dashboard.view` for Admin; audit writes restricted to application actions |
| How to test | Later same-company count accuracy, actor/subject isolation, audit rollback behavior, and redaction of passwords and answers |
| Known limitations | Not implemented; retention needs owner confirmation |

### Fingerprint attendance — planned (Phase 2)

| Field | Planned description |
| --- | --- |
| Purpose | Record office check-in/check-out from the Stellar fingerprint device |
| How it works | Office PC sync tool pushes punches with a device credential; Excel/CSV import fallback; device user IDs mapped to employees; daily records derived using office schedules; see [Project](Project.md#phase-2--fingerprint-attendance) |
| Key files | No implementation; outline tables in [Database](Database.md#later-phase-tables), planned endpoints in [backend](backend.md#endpoint-inventory) |
| API endpoints | Planned `/attendance/sync`, `/attendance/imports`, `/attendance`, `/attendance/devices`, `/employees/{employee}/device-ids`, `/attendance/unmapped`, `/me/attendance` |
| Database tables | Planned `attendance_devices`, `employee_device_ids`, `attendance_punches`, `attendance_imports`, `attendance_records` |
| Permissions | Planned `attendance.view`, `.import`, `.manage-devices`, `.view-own` |
| How to test | Later idempotent re-sync, unmapped punches, late/absent derivation, import validation, own-only employee access |
| Known limitations | Not authorized; device model, integration method, office PC OS, and late rules are pending |

### Points and leaderboard — planned (Phase 3)

| Field | Planned description |
| --- | --- |
| Purpose | Motivate productivity with positive/negative points (1 point = 100 BDT) and a leaderboard |
| How it works | Append-only point entries with reason, giver, timestamp, and BDT snapshot; reversing entries for corrections; audit log; server-computed leaderboard; see [Project](Project.md#phase-3--points-and-leaderboard) |
| Key files | No implementation; [Database](Database.md#later-phase-tables), [backend](backend.md#endpoint-inventory) |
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
| Key files | No implementation; [Database](Database.md#later-phase-tables), [Server](Server.md#future-integrations) |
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
| Key files | No implementation; planned `desktop-agent/` directory, [Database](Database.md#later-phase-tables) |
| API endpoints | Planned `/agent/register`, `/agent/activity`, `/agent/screenshots`, `/agent/reports`, `/me/agent/reports`, `/agent/settings` |
| Database tables | Planned `agent_devices`, `activity_samples`, `screenshots`, `agent_settings` |
| Permissions | Planned `agent.manage`, `agent.reports.view`, `agent.reports.view-own` |
| How to test | Later consent gating, tray visibility, no content capture, screenshot count limit, retention deletion, private storage access |
| Known limitations | Not authorized; screenshot retention, agent technology, OS support, and hosting storage are pending |

## Task log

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
