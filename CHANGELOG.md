# Changelog

All notable changes to Istiak Ads Management are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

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
- Mock sign-in checks: any six digits pass except `000000`; five wrong attempts lock for 15 minutes. Password rules, OTP check, lock counter and guard redirects have unit tests.
- `logo-256.png` and `logo-512.png`, resized copies of the logo used by the UI (`frontend/scripts/resize-logo.mjs`); `logo.png` stays the original.
- Salary, points and late-rule helpers (`frontend/src/lib/payroll.ts`) with Vitest unit tests.
- `docs/frontend-build-plan.md` as the source of truth for the frontend (tokens, components, routes, phases, rules).
- Root `.gitignore` (Node/Next defaults; the 25 MB design PDF stays local) and this changelog.

### Changed

- Reformatted the Phase 4 files in a separate formatting-only commit, with unchanged compiled behavior and all 93 baseline tests passing.
- Attendance flags, employee “today” states, dashboard attendance and salary calculations now share the session late policy. The existing manual points modal is reused for salary adjustments.

- Mock sign-in now rejects unknown usernames and wrong passwords with "Incorrect username or password. N attempts left."; 2FA accepts only the demo OTP or a valid backup code, and the "anything else → Rahim" fallback is removed.
- Opening a panel no longer signs in a mock user automatically; the route guard sends signed-out visitors to `/login`.
- Pages restored by the browser's Back/Forward cache re-check the session, so Back after logout cannot show a signed-in page.
- Frontend direction: the dark glass design, Google Authenticator 2FA flow, `/login/*`, `/admin/*` and `/me/*` routes and the wider module scope replace the skeuomorphic design, security-question flow and earlier routes. Older docs carry a "superseded" note and corrected lines.
- `docs/project-documentation.md` now describes only what exists in the repository.
