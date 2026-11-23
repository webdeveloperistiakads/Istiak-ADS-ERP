# Frontend build plan

This is the source of truth for the Istiak Ads Management frontend. Where it disagrees with an older document in `/docs` on visual design, auth flow, routes or frontend scope, this file wins (owner decision, 11 Nov 2026). Branching, commit, security and contribution rules in [rules](../process/rules.md), [Agents](../process/Agents.md) and [Branching](../process/Branching.md) still apply.

Last updated: 2026-11-11

- **Design source:** `docs/design/reference/Istiak Ads Management.pdf` (33 pages, kept locally, not committed). Read every page before building a screen.
- **Scope:** frontend only. No backend, no database, no real auth, no network calls. All data comes from typed mock data behind an API interface so the Laravel API can replace it later.
- **Location:** the Next.js app lives in `frontend/`.

## Table of contents

- [Stack](#stack)
- [A. Design tokens](#a-design-tokens)
- [B. Component list](#b-component-list)
- [C. Route map](#c-route-map)
- [D. Screens without a design](#d-screens-without-a-design)
- [E. Phases](#e-phases)
- [F. Rules for every phase](#f-rules-for-every-phase)
- [G. Folder structure](#g-folder-structure)
- [H. Mock data and API layer](#h-mock-data-and-api-layer)
- [I. Open questions](#i-open-questions)

## Stack

Do not add anything else without asking the owner.

| Area | Choice |
| --- | --- |
| Framework | Next.js (App Router) + TypeScript, static export (`output: 'export'`, `trailingSlash: true`) for cPanel hosting |
| Styling | Tailwind CSS v4; tokens in `src/app/globals.css` |
| Font | Inter through `next/font` (the only font) |
| Icons | `lucide-react` |
| Accessible primitives | shadcn/ui pattern on Radix (`radix-ui`), `class-variance-authority`, `clsx`, `tailwind-merge`, `@daypicker/react` for the calendar. Fully restyled to the glass design. No second button/input/modal system. |
| Server state | TanStack Query over the mock adapter |
| Forms | React Hook Form + Zod (`@hookform/resolvers`) |
| Charts | No chart library. Bar, line and progress charts are small SVG/CSS components. |
| Tests | Vitest only. Unit tests for real logic (salary, points, late rules), not for markup. No UI or E2E tests yet. |

Static export means: no Server Actions, Route Handlers, middleware, request-time APIs or dynamic route segments. Record pages take the ID as a query parameter.

## A. Design tokens

Exact values from page 1 of the PDF. Single dark theme; there is no light theme.

### Colors

| Token | Value | Use |
| --- | --- | --- |
| Deep Navy | `#0B1A37` | Background, sidebar |
| Navy Light | `#13254A` | Cards, panels |
| Sky Blue | `#47ACE4` | Primary, active, charts |
| Sky Soft | `rgba(71,172,228,.18)` | Glow, hover, focus ring |
| White | `#FFFFFF` | Headings, main text |
| Muted | `#BECBDE` | Labels, sub-text (raised for ≥ 4.5:1 on glass) |
| Body text | `#C9D5E8` | Body copy |
| Success | `#22C55E` / text `#86EFAC` | Done, +points, bonus |
| Warning | `#F59E0B` / text `#FCD34D` | In progress, late |
| Danger | `#EF4444` / text `#FCA5A5` | Blocked, −points, deduction |
| Page background | gradient `#13254A → #0B1A37` with soft sky glows | Whole app |

Two supporting values are not named on page 1 and were sampled from it: the "Leave" badge (violet `#818CF8` / text `#C7D2FE`) and the light sky text used by ghost buttons and "Open" badges (`#A9DBF6`).

### Type scale

Inter only. Format is size/line-height, weight, tracking.

| Style | Value | Utility |
| --- | --- | --- |
| Display | 32/40 · 700 · −2% | `type-display` |
| Page title | 24/32 · 700 | `type-title` |
| Section | 18/26 · 600 | `type-section` |
| Card title | 16/24 · 600 | `type-card` |
| Body | 14/22 · 400 · `#C9D5E8` | `type-body` |
| Label | 13/18 · 500 · `#BECBDE` | `type-label` |
| Eyebrow | 11/16 · 600 · caps · +10% | `type-eyebrow` |
| Numbers | tabular figures | `tabular` |

### Surfaces

| Surface | Spec | Utility |
| --- | --- | --- |
| Glass card | white 6–8%, blur 18px, 1px border white 16%, inset top highlight 18%, radius 16 | `glass` |
| Glass strong | navy 86–90%, blur 24px, radius 20. Modals, menus, toasts. | `glass-strong` |
| Glass tint | sky 8–20%, border sky 40%. Highlights, totals, "you". | `glass-tint` |

- **Radius:** card 16, button 10, badge pill.
- **Shadow:** `0 1px 2px rgba(2,8,24,.45), 0 10px 28px -8px rgba(4,16,48,.65), 0 28px 64px -28px rgba(71,172,228,.28)`.
- **Status colors** are always a tinted fill plus the lighter text shade (contrast ≥ 4.5:1). Never color alone: every status has a text label.
- **Primary button** is navy text on sky gloss (≥ 5:1).
- **Layout:** sidebar 256px, topbar 80px, content padding 28 (top) / 32 (sides), gap 24.

## B. Component list

The owner's folder names (`components/ui`, `components/layout`) map onto the `/docs` structure like this: restyled shadcn primitives in `components/ui/`, app-level components in `components/surface/`, shells in `components/shell/`.

| Component | File | Notes |
| --- | --- | --- |
| Button | `ui/button.tsx` | primary / secondary / ghost / danger × default / hover / active / disabled; sizes 36 / 44 / 52; icon button (`size="icon"`, `"icon-sm"`) |
| Input, Textarea | `ui/input.tsx` | default / focus / error (`aria-invalid`) / read-only; leading icon and trailing slot |
| Password input, Field | `surface/field.tsx` | Show / Hide; label + hint + error wrapper |
| Select | `surface/select.tsx` (parts in `ui/select.tsx`) | Options API, glass-strong menu. The only dropdown; native `<select>` fails lint. |
| DatePicker | `surface/date-picker.tsx` (`ui/calendar.tsx`, `ui/popover.tsx`) | `YYYY-MM-DD` value, Today / Apply. Native date inputs fail lint. |
| Toggle | `ui/switch.tsx` | Binary settings |
| Checkbox | `ui/checkbox.tsx` | |
| Segmented control | `surface/segmented-control.tsx` | 7 days / 30 days, Kanban / Table, Weekly / Monthly |
| Tabs | `ui/tabs.tsx` | Horizontal underline and vertical side menu (Settings) |
| Badge, StatusBadge, PointsBadge | `surface/badge.tsx` | Task, complaint and attendance status; signed points |
| GlassCard, CardHeader, StatCard | `surface/glass-card.tsx` | Three surfaces; stat card with icon, trend, hint or progress |
| Avatar | `surface/avatar.tsx` | Initials + colored ring |
| Table, Pagination | `surface/data-table.tsx` | Sortable header, horizontal scroll, pagination |
| Modal | `ui/dialog.tsx` | Modal and bottom sheet variants |
| Toast | `surface/toast.tsx` | `useToast()` |
| ProgressBar | `surface/progress-bar.tsx` | |
| OTP input | `surface/otp-input.tsx` | 6 boxes, paste and backspace |
| EmptyState | `surface/empty-state.tsx` | |
| Dropdown menu | `ui/dropdown-menu.tsx` | User menu, row actions |
| AdminSidebar, EmployeeSidebar | `shell/sidebar.tsx` (links in `shell/nav.ts`) | |
| Topbar | `shell/topbar.tsx` | Search with `/` shortcut, date, notifications, user menu |
| MobileBottomNav | `shell/mobile-bottom-nav.tsx` | Four shortcuts + "More" sheet below 1024px |
| AppShell, PageHeader | `shell/app-shell.tsx` | Frame for every signed-in page |

## C. Route map

All URLs end with a slash (static export).

### Auth

| Route | Screen |
| --- | --- |
| `/login` | Username + password |
| `/login/welcome` | First-login notice |
| `/login/new-password` | Set new password (strength meter + rules) |
| `/login/2fa-setup` | Google Authenticator setup |
| `/login/backup-codes` | 10 backup codes, shown once |
| `/login/verify` | 2FA code on every login |
| `/login/forgot` | Forgot password |

First login: login → welcome → new password → 2FA setup → backup codes → dashboard. Every later login: login → verify → dashboard.

### Admin (`/admin/...`)

`dashboard`, `employees`, `employees/new`, `employees/edit?id=IA-1024`, `departments`, `roles`, `tasks`, `attendance`, `leave`, `overtime`, `kpi-rules`, `points`, `leaderboards`, `salary`, `salary/breakdown?id=IA-1024`, `daily-reports`, `ai-reports`, `complaints`, `settings`.

"Roles / Post" (`/admin/roles`) is the job title list that older docs call designations. It is not a permission role.

### Employee (`/me/...`)

`dashboard`, `tasks`, `attendance`, `leave`, `meetings`, `lunch`, `points`, `salary`, `leaderboards`, `daily-report`, `complaints`, `profile`.

### Dev

`/dev/design-system` recreates page 1 of the PDF for visual checks.

### Mock auth

**This is a mock, not security.** The demo accounts and their passwords live in `lib/api/mock/data/demo-accounts.ts`; delete that file and the `/login` demo card when the real backend is connected.

| Role | Username | Password |
| --- | --- | --- |
| Admin | `sadia.karim` | `Glass@Sky7` |
| Employee | `rahim.uddin` | `Ember@Field9` |
| First login | `ayesha.siddika` | `Willow@Tide3` |

Mock checks (all in `lib/api/mock/mock-adapter.ts`, rules in `lib/auth/`):

| Input | Result |
| --- | --- |
| Unknown username or wrong password | "Incorrect username or password. N attempts left." |
| 6-digit code | Only the fixed demo OTP `739184` passes |
| Backup code | Eight unique one-use codes; regeneration invalidates all older codes |
| 5 wrong attempts | Account locked for 15 minutes; the form is disabled and a correct code is refused until then |

Only the username, the open sign-in step and the wrong-attempt counter are kept, in `sessionStorage`, so a reload stays signed in. Only salted credential verifiers and backup-code digests are stored; no plaintext password, raw code or token is persisted. Real auth (Sanctum session cookies) replaces this with the backend.

`/login` shows a mock-only demo card listing the accounts and the OTP. Its **Use** buttons fill the form without signing in. `NEXT_PUBLIC_SHOW_DEMO_LOGINS=false` hides the card, and it never appears outside mock mode.

### Route guard

`lib/auth/guard.ts` (`resolveRedirect`) decides, and `features/auth/route-guard.tsx` applies it in the `(auth)`, `(admin)` and `(employee)` layouts and on `/`:

- Not signed in → `/login`.
- Sign-in step still open → that step's page only. Back to an earlier step, or skipping ahead, returns to the current step.
- Signed in → own panel only (admin ↔ `/admin`, employee ↔ `/me`); auth pages and `/` go to the dashboard.
- `/dev/*` is public.

It is navigation convenience, not security.

## D. Screens without a design

Departments, Roles / Post, Admin Leaderboards, the Tasks table view, the employee Kanban toggle, the notifications dropdown and Forgot password have no design.

- Build them only from existing components and patterns.
- No new visual styles.

## E. Phases

One commit per phase. Stop after each phase and report.

| # | Phase | Contents | Status |
| --- | --- | --- | --- |
| 1 | Foundation | Tokens, global styles, all components in B, both app shells + mobile nav, mock data layer, `/dev/design-system` | Done (11 Nov 2026) |
| 2 | Auth flow | All 7 auth routes incl. mobile layouts (PDF pages 4–6), route guard, resized logo copies | Done (11 Nov 2026) |
| 3 | Admin A | First step: add the 16 missing employees (see section H). Then Dashboard, Employees, Create/Edit employee, Departments, Roles / Post | Done (11 Nov 2026) |
| 4 | Admin B | Tasks (Kanban + Table), Attendance, Overtime, KPI rules (with rule builder), Points (+ manual points modal), Leaderboards | Done (11 Nov 2026) |
| 5 | Admin C | Salary, Salary breakdown, Daily reports (PDF list + preview + AI summary), AI reports, Complaint inbox, Settings (all sub-sections) | Done (11 Nov 2026) |
| 6 | Employee panel | All 9 employee routes, desktop + mobile (mobile dashboard per PDF), notifications dropdown | Done (11 Nov 2026) |
| 7 | QA pass | Responsive check at 1440 / 1024 / 768 / 390, keyboard focus, contrast, side-by-side comparison of every screen with the PDF. No new features. | Done (14 Nov 2026): all four widths, keyboard/focus, contrast and reduced motion verified; see [QA checklist](../qa/qa-checklist.md) |
| 8 | Owner changes | [Phase 8 spec](phase-8-spec.md); 8A foundations followed by 8B reports, complaints, onboarding and productivity | Done (14 Nov 2026): C-1 through C-14; final acceptance recorded in project-documentation |

Phase 8 owner authorization: one commit per item and push only `feature/frontend-phase-8`; no merge or PR. jsPDF 4.2.1 is the sole added dependency.

## F. Rules for every phase

- Match the PDF pixel-close: spacing (content padding 28/32, gap 24), sizes, colors, copy text.
- Desktop first at 1440px, but every page must work on mobile.
- Use the mock data from the PDF: same names, numbers and dates. "Today" is Tue 10 Nov 2026 (`lib/clock.ts`).
- Logo: `frontend/public/logo.png` and `favicon.ico` stay as uploaded. The UI loads `logo-256.png` / `logo-512.png`, resized copies made by `frontend/scripts/resize-logo.mjs` (resize only). Never recolor, crop or redraw.
- Salary and points math lives in `lib/payroll.ts` and must follow:
  - net = base + bonus − point deductions − late deductions
  - 1 point = 100 BDT
  - 3 late days = 1 day's salary by default; configurable in Settings; leftover lates reset each month
  - day rate = base ÷ 30
  - late = after office start + 10 min grace
  - Example: Rahim's net = 32,000 + 1,800 − 500 − 1,067 = 32,233.
- Keep code minimal and reusable. No extra features, no refactors outside the phase, no unrelated file changes.
- Never undo or break earlier phases. Changes to shared code must be backward-compatible; re-check earlier pages.
- UI strings go in `src/messages/en.json`. The `/dev` pages are the only exception.
- From Phase 2 on, add tests only for real logic.
- Each phase ends with `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` passing, an updated [project-documentation.md](../product/project-documentation.md) and [CHANGELOG.md](../../CHANGELOG.md), and one commit on `feature/frontend-phase-<n>` (from `dev`). Never push or merge; the owner does that.

## G. Folder structure

```text
frontend/
├── public/                  # logo.png, favicon.ico (as uploaded)
├── src/
│   ├── app/
│   │   ├── layout.tsx       # Inter, providers
│   │   ├── globals.css      # design tokens + surface utilities
│   │   ├── providers.tsx    # TanStack Query, toasts
│   │   ├── (auth)/login/…   # Phase 2
│   │   ├── (admin)/admin/…  # admin shell layout + pages
│   │   ├── (employee)/me/…  # employee shell layout + pages
│   │   └── dev/design-system/
│   ├── components/
│   │   ├── ui/              # restyled shadcn/Radix primitives
│   │   ├── surface/         # app-level components
│   │   └── shell/           # sidebar, topbar, bottom nav, app shell
│   ├── features/<feature>/  # screens' components, hooks, schemas
│   ├── lib/
│   │   ├── api/             # types.ts (interface), client.ts, mock/
│   │   ├── auth/            # password rules, OTP check, lock counter, route guard (+ tests)
│   │   ├── payroll.ts       # salary / points / late helpers (+ tests)
│   │   ├── format.ts, clock.ts, i18n.ts, query-client.ts, utils.ts
│   ├── messages/en.json
│   └── types/               # shared contracts
```

## H. Mock data and API layer

- `lib/api/types.ts` defines `ApiClient`. UI code calls `api` from `lib/api/client.ts`, always through TanStack Query hooks in `features/`.
- `lib/api/mock/` holds the mock adapter and data. Nothing outside that folder imports mock data.
- `NEXT_PUBLIC_API_MODE` selects the adapter. Only `mock` exists; any other value fails fast.
- Each phase adds the data and methods its screens need. Phase 1 covers settings, departments, roles, the employees fully described in the PDF, month-to-date payroll inputs, Rahim's points and attendance, notifications and shell status. Phase 2 adds the sign-in steps.
- **Employees (owner, 11 Nov 2026):** as the first step of Phase 3, add 16 people with realistic Bangladeshi names so the mock data has all 27. Department counts: Digital Marketing 7, Graphic Design 5, Video Editing 5, Web Development 4, Sales & Content 6; 25 active, 2 on leave. Do not change the 11 people from the PDF. Every total on screen (27 employees, 24/27 present and so on) must be calculated from the mock data, never hard-coded.

## I. Open questions

- **QR code.** The 2FA setup screen draws a QR-looking placeholder that cannot be scanned, because no QR library is in the stack. The real screen needs either a QR library or an image from the backend.
- **"Keep me signed in" and "Trust this device for 30 days".** Both boxes are shown and sent to the API, but the mock ignores them. Their behavior is a backend decision.
- **Forgot password.** No design exists. The screen sends a request to the admin, who hands over a new temporary password; the backend contract is not decided.
- **Backend docs.** `backend.md` and `Database.md` still describe security-question onboarding and recovery. Left unchanged on the owner's instruction; the change to 2FA is handled when backend work starts.
