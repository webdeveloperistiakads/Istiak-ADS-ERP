# Frontend QA checklist

## Final acceptance — 16 Nov 2026

Verified the production static export in system Microsoft Edge through `playwright-core`, installed only in `%TEMP%/istiak-final`. Served with Python on `127.0.0.1:4339`; isolated fresh browser contexts used 1440×1000 and 390×1000 viewports. Each document load waited for the page-loader overlay to detach before interaction. All data and credentials are mock/demo only.

| User / check | 1440px | 390px | Verified behavior |
| --- | --- | --- | --- |
| Sadia | Pass | Pass | Real login/2FA; salary link to breakdown `?id=IA-1024`; daily report PDF; AI reports; complaint status saved through refresh; late policy save through refresh and reset to defaults; KPI approve and reject with written reason; leave approval; logout. |
| Rahim | Pass | Pass | Real login/2FA/dashboard; Today and Upcoming tasks; October attendance calendar; points and salary; meeting saved; daily submit/PDF and locked state after refresh; weekly draft edited, reviewed, incomplete coverage acknowledged and submitted/PDF; complaint with @sadia.karim and Hide my name; break started, refreshed and stopped; profile, leaderboards, notifications; logout. |
| Ayesha | Pass | Pass | Temporary login → welcome → new password → authenticator code → exactly eight backup codes → saved confirmation → dashboard. |
| Role and signed-out guards | Pass | Pass | Rahim opening `/admin/dashboard/` returns to `/me/dashboard/`; signed-out `/me/dashboard/` returns to `/login/`. |
| Demo login panel / wrong password | Pass | Pass | “Demo logins · under development” appears on `/login/`; incorrect password remains on login with a field error. |
| Missing URL / 404 artifact | Host limit | Host limit | Unknown URL returns HTTP 404; `/404.html` displays “Page not found” and “Back to start”. Python does not apply the supplied Apache `ErrorDocument 404 /404.html`, so custom-page mapping for an arbitrary URL requires target-host verification. No Apache deployment was performed. |

- Completed user workflows have **zero runtime exceptions and zero console errors** at both widths. The deliberate nonexistent-URL requests each produce the expected browser resource-404 console entry; no other console errors occurred in the final guard runs. Visited full-page routes had no document-level horizontal overflow.
- Downloaded actual files were checked for a `%PDF-` signature: admin daily 269,460 bytes at each width; employee daily 270,818 / 270,815 bytes; weekly 273,192 bytes at each width. Files, browser scripts, result JSON and sidebar screenshots remain in system temp, outside Git.
- Two small bugs fixed: Windows export nested RSC payloads now receive additive dotted aliases during postbuild (40 aliases, no dependency); weekly/monthly review acknowledgements now use visible shared checkboxes instead of collapsed text-input wrappers. Three filesystem regression tests cover RSC alias content, preservation and repeat runs; existing report logic tests remain green.
- Final application validation: `npm.cmd run build` (42 pages plus aliases), `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd test` (**319 tests, 27 files**) and `npm.cmd run format:check` passed. No backend, live AI, real TOTP provisioning or deployment is claimed.

Sidebar evaluation only: `origin/feature/sidebar-motion` was merged locally with the final frontend in a disposable worktree. Initial merge conflicted only in CHANGELOG.md; both entries were preserved. Build, typecheck, lint and **325 tests in 28 files** passed. `format:check` failed in 279 checked-out files (Windows CRLF contributes); an additional check ignoring line-ending differences still failed in `liquid-sidebar-indicator.tsx` and `sidebar-motion.ts`. At 1440px, normal motion animates and settles; reduced motion snaps with `data-moving=false` and no glow filter. Screenshots: `%TEMP%/istiak-final/sidebar-no-preference.png` and `sidebar-reduce.png`. Recommendation: **drop from this PR**, keeping optional animation parked for separate cleanup/review. No sidebar changes were pushed or integrated into the final branch.

Branch: `feature/frontend-qa`. Tested against the production static export in local headless Chromium on 2026-11-14 (Asia/Dhaka). All data is synthetic demo data.

## Scope and method

- 41 route cases per user, including the intentional missing-page URL: 123 route/user cases. Each case used a full document load and refresh. Ayesha completed onboarding before the authenticated route sweep.
- Each case checked title/description, favicon, theme colour, viewport, destination/role guard and document overflow at 1440, 1024, 768 and 390px. A guarded case checks the destination screen, rather than rendering a forbidden panel.
- The control sweep opened and dismissed 61 menus/selects/tabs; separate workflow passes submitted forms and checked downloaded files. A route pass alone does not claim every possible data combination or external integration was tested.
- All exported route destinations and visible internal hrefs were checked. Settings/skip links use real anchors; sidebar active states matched the route, including nested employee/salary pages.

## Route ? user results

| Route | User | Load / refresh / guard / metadata | Responsive | Notes |
| --- | --- | --- | --- | --- |
| `/admin/ai-reports/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/admin/attendance/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/admin/complaints/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/admin/daily-reports/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/admin/dashboard/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/admin/departments/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/admin/employees/edit/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. Valid Rahim ID used; missing employee ID tested separately. |
| `/admin/employees/new/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/admin/employees/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/admin/kpi-rules/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/admin/leaderboards/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/admin/leave/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/admin/overtime/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/admin/points/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/admin/roles/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/admin/salary/breakdown/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. Valid Rahim ID used; missing employee ID tested separately. |
| `/admin/salary/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/admin/settings/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/admin/tasks/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/login/2fa-setup/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/login/backup-codes/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/login/forgot/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/login/new-password/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/login/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/login/verify/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/login/welcome/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/me/attendance/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. |
| `/me/complaints/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. |
| `/me/daily-report/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. |
| `/me/dashboard/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. |
| `/me/leaderboards/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. |
| `/me/leave/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. |
| `/me/lunch/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. |
| `/me/meetings/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. |
| `/me/points/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. |
| `/me/profile/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. |
| `/me/salary/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. |
| `/me/tasks/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. |
| `/dev/design-system/` | Sadia | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/` | Sadia | Pass | Pass: all 4 widths | Redirects to `/admin/dashboard/` as expected. |
| `/qa-missing/` | Sadia | Pass | Pass: all 4 widths | Intentional 404 rendered; Back to start recovery tested. |
| `/admin/ai-reports/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/attendance/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/complaints/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/daily-reports/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/dashboard/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/departments/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/employees/edit/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/employees/new/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/employees/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/kpi-rules/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/leaderboards/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/leave/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/overtime/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/points/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/roles/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/salary/breakdown/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/salary/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/settings/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/tasks/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/login/2fa-setup/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/login/backup-codes/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/login/forgot/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/login/new-password/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/login/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/login/verify/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/login/welcome/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/me/attendance/` | Rahim | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/complaints/` | Rahim | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/daily-report/` | Rahim | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/dashboard/` | Rahim | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/leaderboards/` | Rahim | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/leave/` | Rahim | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/lunch/` | Rahim | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/meetings/` | Rahim | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/points/` | Rahim | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/profile/` | Rahim | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/salary/` | Rahim | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/tasks/` | Rahim | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/dev/design-system/` | Rahim | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/` | Rahim | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/qa-missing/` | Rahim | Pass | Pass: all 4 widths | Intentional 404 rendered; Back to start recovery tested. |
| `/admin/ai-reports/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/attendance/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/complaints/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/daily-reports/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/dashboard/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/departments/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/employees/edit/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/employees/new/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/employees/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/kpi-rules/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/leaderboards/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/leave/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/overtime/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/points/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/roles/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/salary/breakdown/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/salary/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/settings/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/admin/tasks/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/login/2fa-setup/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/login/backup-codes/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/login/forgot/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/login/new-password/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/login/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/login/verify/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/login/welcome/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. Authenticated-user guard; sign-in/onboarding states tested separately. |
| `/me/attendance/` | Ayesha | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/complaints/` | Ayesha | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/daily-report/` | Ayesha | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/dashboard/` | Ayesha | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/leaderboards/` | Ayesha | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/leave/` | Ayesha | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/lunch/` | Ayesha | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/meetings/` | Ayesha | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/points/` | Ayesha | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/profile/` | Ayesha | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/salary/` | Ayesha | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/me/tasks/` | Ayesha | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/dev/design-system/` | Ayesha | Pass | Pass: all 4 widths | Screen rendered; refresh preserved destination. |
| `/` | Ayesha | Pass | Pass: all 4 widths | Redirects to `/me/dashboard/` as expected. |
| `/qa-missing/` | Ayesha | Pass | Pass: all 4 widths | Intentional 404 rendered; Back to start recovery tested. |

## Workflow evidence

| Flow | Result | Evidence |
| --- | --- | --- |
| Rahim at 1440 and 390px | Pass | Leave applications; meeting; break start/refresh/stop; own tasks/status/date; structured daily submit; edited weekly draft/submit; anonymous @-tagged complaint; notification read action; productivity formula details. |
| PDF files | Pass | Daily files 357,237 bytes and weekly files 273,197 bytes; real downloaded files started with `%PDF-`. Admin opened Rahim?s daily/weekly reports and downloaded them. |
| Sadia at 1440 and 390px | Pass | Leave approve/reject with reason; PL on admin and employee calendars; flagged break ended; KPI approve/reject; complaint resolution/validity; reports; productivity. |
| Ayesha at 1440 and 390px | Pass | Welcome ? new password ? 2FA ? exactly 8 backup codes ? dashboard ? logout. Setup screens also refreshed and checked at all four widths; invalid password/unchecked backup confirmation validated. |
| Full load and break lock | Pass | Loader displayed only on a new document. Break lock survived refresh, ignored Escape and trapped eight successive Tab presses inside the modal. |
| Runtime console | Pass | No application runtime exceptions or console errors in the route sweep or both full workflow passes. |

## Targeted forms and controls

Validated signed-out guards, invalid login, password visibility, invalid/valid mock reset and Enter submission; department/role create and edit; employee create/edit modes, search empty state and CSV; attendance/overtime custom ranges and actual filtered CSV downloads; reversed-range errors; clock-consistent scanner sync; 7/30-day dashboard; KPI chips, validation, rule save/test/delete; manual KPI validation/save; leaderboard periods/bars/Show all; settings anchors/validation/save; Back/Forward; leave/meeting/task validation; break-lock focus; 404 recovery and missing-ID empty state. Save toasts were dismissed before testing controls beneath them.

## Stage 3 corrections and mock limits

- Added individual route metadata where missing, root description/viewport and design-preview metadata.
- Corrected the admin greeting/date to use the shared clock. No loader timing or behavior changed.
- Reset requests now explicitly say they are mock requests and do not notify an admin. New roster entries/temporary passwords cannot authenticate; the login slip says so. Password setup/profile changes remain simulated, and original demo credentials continue to work.
- Preview actions now give explicit sample-only feedback. The design reference page retains its inline reference sample copy; new product/QA copy uses `messages/en.json`.
- Shared dialogs restore focus to their opening control, including autofocus forms. Targeted keyboard rechecks confirmed focus return for task, department and role dialogs.

## Stage 4: responsive, keyboard, contrast and reduced motion

Verified against the rebuilt production static export in headless Microsoft Edge on 2026-11-14. Browser tooling ran outside the repository. axe-core cannot resolve translucent gradients, so contrast was measured from rendered pixels: each borderline element was scrolled into view and re-checked from a true viewport screenshot. Disabled, `sr-only`, `aria-hidden`, SVG and image content were excluded. Elements inside closed responsive duplicates were excluded with `checkVisibility()`.

### Width pass (1440 / 1024 / 768 / 390)

- 40 route cases at four widths with admin and employee sessions: 320 checks, no page-level horizontal overflow on any route.
- `/dev/design-system/` at 390px now keeps document `scrollWidth` at 390. The 760px button grid scrolls inside its card, and the modal stays inside the 390px viewport.
- `/admin/complaints/`, `/admin/tasks/`, attendance and salary tables scroll inside their cards; filters, badges, card headers and kanban columns wrap or scroll without widening the document. No overlapping or cut-off text was found at the tested widths.

### Keyboard pass

- Login: ten focusable controls in DOM order, no positive `tabindex`; Enter submits the form and reaches `/login/verify/`; the checkbox, password reveal, forgot link and demo buttons are all reachable in order.
- Focus is visible on every sampled control (pixel diff of the focus ring): username, password, submit, checkbox, segmented view control, filter select, sidebar link and topbar search.
- Dialogs: the design-preview modal and the "Add department" dialog autofocus inside; 8/8 Tab presses stay inside; Esc closes; focus returns to the opener.
- Menus and pickers: the topbar account menu, a select listbox and the date picker all close on Esc and return focus to their trigger.
- Mobile "More" sheet at 390px: 10/10 Tab presses stay inside, Esc closes it and focus returns to "More".
- The Phase 8 break lock still ignores Escape by design; that behaviour was not changed.

### Contrast pass

- 4,832 admin text nodes, 1,983 employee nodes and 64 signed-out nodes measured at 1440 and 390: 0 failures below 4.5:1.
- Fixed in this stage: `--color-muted` is now `#BECBDE` (4.65:1 on the lightest login glass); neutral badge text is white (client chips on `/admin/tasks/` were 4.17–4.47:1); notification and design-preview badges use navy on danger (4.58:1) instead of white (3.76:1). "Tagged" on `/admin/complaints/` and other `type-label` text pass on glass.
- Two results remain just above the line: the danger status badge at 4.53:1 and the notification badge at 4.58:1. Translucent-gradient sampling moves these by a few hundredths.

### Reduced motion

- With `prefers-reduced-motion: reduce`, computed `animation` is `none` and every `transition` is `0s`; the loader glint is hidden; the modal appears at opacity 1 with no transform; content matches normal motion (4,947 characters and 88 visible buttons in both runs).
- `page-loader.css` now uses `transition: none` instead of a near-zero duration, so no motion trick runs in reduced mode.

### Loader click-block

- Loader timing was not changed (`minimumTime` 1200ms, 600ms fade, 8s safety timeout).
- After the `load` event the overlay blocks clicks for 1,091ms on `/admin/dashboard/` and 1,136ms on `/login/`. It starts fading (and sets `pointer-events: none`) 1,212–1,219ms after navigation start and is removed 1,812–1,818ms after navigation start.
- Under reduced motion the block drops to 76ms after load and the overlay is removed 89ms after load.

