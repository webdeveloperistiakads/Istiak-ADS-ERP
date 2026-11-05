# Frontend architecture

This document defines how the Next.js frontend is structured and how it interacts with the Laravel API. It establishes consistent boundaries for rendering, authentication, forms, server state, accessibility, and localization. The frontend ships as a static export for cPanel shared hosting.

Last updated: 2026-10-18

## Table of contents

- [Stack and structure](#stack-and-structure)
- [Routes and layouts](#routes-and-layouts)
- [Components and rendering](#components-and-rendering)
- [API and server state](#api-and-server-state)
- [Loading states](#loading-states)
- [Forms](#forms)
- [Authentication and authorization](#authentication-and-authorization)
- [Quality and localization](#quality-and-localization)
- [Verification](#verification)

## Stack and structure

Use the latest stable Next.js available when implementation begins, App Router, React, and strict TypeScript. Pin compatible versions and commit the dependency lockfile at that time. Styling uses Tailwind CSS and shadcn/ui; icons use lucide-react. Server state uses TanStack Query; forms use React Hook Form and Zod. See [Structure](Structure.md) for the detailed tree and [design](projectDesign.md) for visual tokens.

**Static export is mandatory.** Set `output: 'export'` and `trailingSlash: true` in `next.config.ts`; production serves only the generated `out/` files (see [Server](Server.md#production-runtime)). Therefore: no Server Actions, no Route Handlers, no middleware/proxy, no `cookies()`/`headers()` or other request-time APIs, no ISR or on-demand revalidation, no `next/image` optimization (use `unoptimized`), and no dynamic route segments that need unknown IDs at build time. Anything that needs a Node server is not allowed. All data loads in the browser from the Laravel API.

Use `frontend/src/app` for routes, `components/ui` for shadcn primitives, `components/layout` for shells, and `features/<feature>` for business components, API functions, schemas, hooks, and types. Shared infrastructure belongs in `lib`; text resources belong in `messages/en.json`. No business access rules should live only in a component.

## Routes and layouts

Route groups organize layouts without adding URL segments. Explicit `admin/` and `employee/` directories establish distinct public paths. Because a static export cannot pre-render unknown record IDs, record pages take the ID as a query parameter (`/admin/employees/view/?id=101`) and read it with `useSearchParams` inside a Suspense boundary.

| Route | Source under `src/app` | Access |
| --- | --- | --- |
| `/login` | `(auth)/login/page.tsx` | Public; authenticated users redirected by role or onboarding step |
| `/first-login/password` | `(auth)/first-login/password/page.tsx` | Signed in with `must_change_password` |
| `/first-login/security-questions` | `(auth)/first-login/security-questions/page.tsx` | Signed in, password changed, questions not set |
| `/forgot-password` | `(auth)/forgot-password/page.tsx` | Public; three in-page steps: email → answers → new password |
| `/admin` | `(admin)/admin/page.tsx` | Company Admin dashboard |
| `/admin/employees` | `(admin)/admin/employees/page.tsx` | Company Admin |
| `/admin/employees/new` | `(admin)/admin/employees/new/page.tsx` | Company Admin |
| `/admin/employees/view?id=` | `(admin)/admin/employees/view/page.tsx` | Company Admin |
| `/admin/employees/edit?id=` | `(admin)/admin/employees/edit/page.tsx` | Company Admin |
| `/admin/departments` | `(admin)/admin/departments/page.tsx` | Company Admin |
| `/admin/designations` | `(admin)/admin/designations/page.tsx` | Company Admin |
| `/admin/attendance/machines` | `(admin)/admin/attendance/machines/page.tsx` | Company Admin |
| `/employee` | `(employee)/employee/page.tsx` | Employee own profile and schedule |

Later phases add `/admin/attendance`, `/admin/points`, `/leaderboard`, `/admin/whatsapp`, `/admin/agent-reports`, and matching `/employee/...` pages when they are authorized. Do not add placeholder pages for them.

### Attendance machines components
- `frontend/src/app/(admin)/admin/attendance/machines/page.tsx`: Attendance machines admin page with sync status strip, Stellar account card, and machine cards list.
- `frontend/src/features/attendance-machines/stellar-account-card.tsx`: Card for viewing provider, read-only endpoint, username, password auth code with show/hide and save/test actions.
- `frontend/src/features/attendance-machines/sync-status-strip.tsx`: Status strip displaying last/next sync times, punches today, unmatched punches, and refresh interval.
- `frontend/src/features/attendance-machines/machine-card.tsx`: Card rendering device name, device ID, editable location, relative last connected time, status LED, and actions menu.
- `frontend/src/features/attendance-machines/machine-row-actions.tsx`: Tactile ⋯ menu for machine location edit and enable/disable toggle with confirm dialog.
- `frontend/src/features/attendance-machines/test-connection-dialog.tsx`: Diagnostic modal executing a 4-step sequential check (reach, auth, read machines, machine status) with rate-limit countdown.
- `frontend/src/features/attendance-machines/schema.ts`: Zod schema and validators for Stellar RAMS account, location update, auth code masking, countdown, and online status.
- `frontend/src/features/attendance-machines/hooks.ts`: TanStack Query hooks for Stellar provider settings, devices list, location/status mutation, and test execution.

Each group has a layout. The root layout owns theme, locale, and shared providers. Admin layout owns sidebar and top bar; employee layout offers simplified navigation. Add `loading.tsx`, `error.tsx`, and `not-found.tsx` where useful (the exported `404.html` is the hosting fallback). Permission-sensitive views must wait for verified identity; never flash cached data from a prior login.

## Components and rendering

- Component symbols use PascalCase (`EmployeeTable`). Files and folders use kebab-case (`employee-table.tsx`, `use-employees.ts`), except Next.js reserved filenames and route syntax. Non-component functions use camelCase; type names use PascalCase.
- Server Components render only at build time in a static export, so they suit static shells and markup. Add `"use client"` at the smallest interactive boundary for forms, query consumers, dialogs, and browser APIs; all authenticated data is fetched client-side.
- Start from shadcn/ui primitives; adapt through design tokens. Do not create competing button, input, or modal systems. Keep generated primitives generic and business behavior in features.
- The skeuomorphic layer in [projectDesign](projectDesign.md#skeuomorphic-layer) is built as shared tactile primitives (`Surface` with `raised`/`well` variants, `TactileButton` with hover lift and active press, `RecessedInput`, `RecessedTextarea`, `Select`, `Toggle`, `SegmentedControl`, `TemporaryPasswordCard`, `PageHeader`, `EmptyState`) located in `frontend/src/components/surface/`, driven entirely by CSS custom properties in `globals.css`. Shell components in `components/shell/` include the fixed tactile `Sidebar` (real 40px logo, active well with glowing LED dot, live Asia/Dhaka time card) and frosted glass `TopBar` (recessed search, DEV MODE role switch in mock mode, profile pill with sliding theme toggle). Feature screens compose these primitives without hard-coded shadows or gradients.
- Designation is shown in the UI as 'Role / Post' (job title), NOT a permission role.
- RecessedTextarea auto-grows (max 240px) and must be used for all multi-line text fields.
- `<Select>` (`components/surface/select.tsx`) is the only dropdown. Native `<select>` is banned by ESLint and [rules](rules.md#ui-rule-dropdowns); the former `RecessedSelect` was removed. It takes `options: { value, label, badge?, disabled? }[]`, a `value: string`, and `onChange(value: string)`; `placeholder`, `label`/`aria-label`, `id`, `name` (hidden input), `disabled`, `invalid`, and `searchable` (defaults to `true` above six options) are optional. It renders a portalled panel with a search box, full keyboard support, and the skeuomorphic styling specified in [projectDesign](projectDesign.md#dropdown). Use it with plain state or with React Hook Form:

```tsx
// Plain state (for example a list filter)
const [departmentId, setDepartmentId] = useState("");
<Select
  id="employee-department"
  aria-label="Filter by department"
  value={departmentId}
  onChange={(v) => setDepartmentId(v)}
  placeholder="All departments"
  options={departments.map((d) => ({ value: d.id, label: d.name }))}
/>

// React Hook Form (controlled field)
<Controller
  control={control}
  name="department_id"
  render={({ field }) => (
    <Select
      id="department_id"
      label="Department"
      placeholder="No department"
      value={field.value}
      onChange={field.onChange}
      invalid={Boolean(errors.department_id)}
      options={departments.map((d) => ({ value: d.id, label: d.name }))}
    />
  )}
/>
```
- Keep client props serializable. Server-only modules, credentials, and internal service URLs must not enter client bundles.
- The authenticated UI uses TanStack Query in client feature components. There is no server prefetching. Do not create a cross-user cache: clear it on logout and identity changes.

## API and server state

`lib/api/` defines a typed API interface with two adapters: a live adapter (central fetch wrapper against Laravel) and a mock adapter (realistic synthetic data, simulated latency, and simulated errors) for building the UI before the backend exists. `NEXT_PUBLIC_API_MODE` (`mock` or `live`) selects the adapter at build time; production builds use `live`. UI and feature code call the interface only and never import mock data directly. Feature `api.ts` files expose typed endpoint functions and query hooks. The browser uses relative `/api/v1` URLs; hosting rewrite rules route those paths to Laravel. Next.js defines no API routes.

The client sets JSON accept headers, `credentials: 'include'`, handles the XSRF header for mutations, parses the [backend response contract](backend.md#response-contract), and throws a typed `ApiError` with status, code, request ID, message, and field errors. Never swallow errors or interpret failure as an empty list.

Query keys include the verified company ID, resource, filters, pagination, and relevant user ID for personal data, for example `['company', companyId, 'employees', { page, search, status }]`. Company ID in a cache key is a namespace, not authority to choose a tenant on the server. Clear the entire query cache on logout, session expiry, or identity changes.

Set deliberate stale times by resource. Debounce search, use server pagination, cancel obsolete requests, and invalidate affected list/detail/dashboard keys after mutations. Avoid speculative optimistic updates for deactivation, password changes, or point entries. Never automatically retry non-idempotent mutations. Do not repeatedly retry authentication or validation failures.

Every data view distinguishes initial loading, background refetch, empty results, no filter matches, permission denial, and unexpected error with retry. Keep form input after server errors. Display safe messages and a request ID for troubleshooting.

## Loading states

Shared blocks and page placeholders live in `frontend/src/components/skeleton/`. Query-driven loading boundaries wait 150ms before displaying a recessed glass skeleton, then retain it for at least 300ms. Each loading region announces one hidden status and uses `aria-busy`; decorative blocks are hidden from assistive technology. Existing light/dark tokens drive the surfaces, and reduced motion disables the sweep and navigation animations.

Dashboard, employee lists/details/forms, master-data lists, employee profile/schedule, and the security-question catalog have layout-specific placeholders. The sidebar and top bar remain real during page navigation; initial `auth/me` loading uses a full shell skeleton. Errors and empty results retain their own states. The sidebar employee count also waits for its query.

To review slow loading in mock mode, set `NEXT_PUBLIC_MOCK_LATENCY_MS=2000` in `frontend/.env.local` and restart the dev server (or rebuild the static export). The commented example is in `frontend/.env.local.example`. Unset values preserve existing per-request delays; live mode ignores the override. Cached data and background refetches do not trigger skeletons.

## Forms

React Hook Form manages field state; Zod describes client validation and inferred TypeScript types. The Laravel Form Request remains authoritative. Map API `errors` to fields, using dotted field names for nested fields such as `answers.0.answer`. Render a summary for non-field errors and focus the first invalid control.

Use controlled primitives consistently with RHF adapters, visible labels, helper text, required indicators, and accessible descriptions. Prevent duplicate submits, show pending status, and preserve entered data on failure. Confirm deactivation and temporary-password reissue with the affected employee and consequences. Initial password inputs must never be logged, persisted to storage, or returned by employee API resources.

Password fields show the policy as live checklist feedback (length, letter, number, differs from temporary password, confirmation matches) and never prevent paste. Security-question selects disallow choosing the same question twice. Office times use time inputs in `HH:MM`; working hours accepts decimals between 0 and 24. Show temporary passwords only in the one-time confirmation after creation or reissue, with a copy action so the admin can hand them over in person, and never keep them in query cache or storage.

## Authentication and authorization

Use Sanctum's stateful first-party session cookies through a single browser origin. Before login or other first authenticated mutation, request `/sanctum/csrf-cookie`, then send the decoded `XSRF-TOKEN` cookie as `X-XSRF-TOKEN`. A custom fetch wrapper must implement this header behavior; fetch does not add it automatically. Login is `POST /api/v1/auth/login`; resolve identity through `GET /api/v1/auth/me`.

Do not issue browser personal access tokens or store authentication tokens in localStorage/sessionStorage. The session cookie is HttpOnly and Secure in HTTPS environments; the XSRF cookie is intentionally readable for CSRF headers. Handle `401` by clearing cached private data and returning to login, `403` by showing access denied, and `419` by refreshing CSRF state with at most one safe retry. Do not blindly replay a business mutation whose completion is uncertain.

Route protection is client-side only: group layouts call `auth/me` and redirect by role and onboarding state (`must_change_password` → `/first-login/password`, questions not set → `/first-login/security-questions`, then `/admin` or `/employee`). This is navigation convenience, not security: Laravel policies and the onboarding middleware enforce access on every request. There is no Next.js middleware or proxy. Do not query PostgreSQL directly from Next.js or duplicate Laravel business logic. Recovery tokens live only in component state for the duration of the forgot-password flow.

> Resolved (owner, 2026-10-18): Login is temporarily bypassed in local development through `NEXT_PUBLIC_DEV_AUTH_BYPASS` with values `off` (default), `admin`, or `employee`. The bypass works only with `NEXT_PUBLIC_API_MODE=mock`; in live mode the variable is ignored, an `admin`/`employee` value fails the production build with a clear error, and it is never a security boundary. Implementation is in one place: when the QueryClient is created, the `auth/me` query is seeded with the mock admin or mock employee — no conditional hooks. While active, `/` opens the correct dashboard, login and first-login onboarding are skipped, guards treat the user as signed in, sign out returns to the bypassed home, and the top bar shows a small `DEV MODE` badge with an admin/employee switch. Auth screens stay fully built and work when the bypass is `off`.

## Quality and localization

- Mobile first: functional at 320px width, keyboard-accessible sidebar drawer, readable tables with intentional overflow or compact alternatives. Test common mobile, tablet, and desktop sizes.
- Target WCAG 2.2 AA: semantic landmarks, logical headings, skip link, visible focus, sufficient contrast, labeled icon buttons, correct dialog focus trapping, and text equivalents for status and charts.
- Support reduced motion; do not communicate errors or statuses using color alone. Announce async completion and errors appropriately.
- Keep route bundles small; avoid making the entire shell a Client Component unnecessarily. Use pagination, optimize images when introduced, and lazy-load heavy charts only when required.
- Use semantic CSS variables from shadcn theming for light/dark mode; prevent theme flashes. See [projectDesign](projectDesign.md).
- Store English UI strings in namespaced message keys from the start. Use an app-owned message/formatting layer; translation-library choice needs justification when added. Set document language, avoid concatenated translatable fragments, and use `Intl` for numbers, currency, and dates with company settings.
- Treat API date-only strings as dates, without a UTC conversion that can change the calendar day. Format timestamp strings in the company timezone.

## Verification

Planned checks: TypeScript typecheck, ESLint, Prettier, a successful static export build, component behavior tests for forms/error mapping, and browser tests for login, first-login onboarding, password recovery, role navigation, and employee creation/deactivation. Select and justify frontend test dependencies during scaffolding. Include mobile, keyboard, theme, session-expiry, and cross-user cache checks for relevant features.

### Date & time picker usage

- Import `DatePicker` from `@/components/surface/date-picker`; use `<Controller name="joining_date" control={control} render={({ field }) => <DatePicker label="Joining date" value={field.value} onChange={field.onChange} />} />` with a `YYYY-MM-DD` or empty value (optional `min`/`max`).
- Import `TimePicker` from `@/components/surface/time-picker`; use `<Controller name="office_start_time" control={control} render={({ field }) => <TimePicker label="Office time" value={field.value} onChange={field.onChange} />} />` with a 24-hour `HH:mm` or empty value (`minuteStep` defaults to 5; Done/Enter commits).
