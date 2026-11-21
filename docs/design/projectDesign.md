# Product design system

> Frontend parts superseded by docs/frontend/frontend-build-plan.md (11 Nov 2026).

This document describes a premium, modern, clean, and trustworthy interface for Istiak Ads Management. It applies the Istiak Ads brand from the company website (istiakads.com), adapted for a dense administrative dashboard, and defines Phase 1 screen behavior so future implementation remains coherent across administrative and employee workflows.

Last updated: 2026-10-18

## Table of contents

- [Principles](#principles)
- [Brand palette](#brand-palette)
- [Functional colors](#functional-colors)
- [Theme tokens](#theme-tokens)
- [Skeuomorphic layer](#skeuomorphic-layer)
- [Typography](#typography)
- [Spacing, radius, shadow, and motion](#spacing-radius-shadow-and-motion)
- [Tailwind and shadcn/ui mapping](#tailwind-and-shadcnui-mapping)
- [Navigation and screens](#navigation-and-screens)
- [Component guidance](#component-guidance)
- [Interaction and states](#interaction-and-states)

## Principles

Prioritize legible information, clear hierarchy, and predictable actions. The web app must look like part of the Istiak Ads brand: navy structure, blue actions, and sky/cyan accents. Use restrained color, generous whitespace, consistent alignment, and strong table readability. Keep the employee experience simpler than the admin experience. The Phase 3 leaderboard is an approved feature that motivates productivity: show ranks clearly and positively, with the employee's own row highlighted. Attendance and point details remain private to admins and the employee concerned, apart from what the leaderboard shows.

All text meets WCAG 2.2 AA: at least 4.5:1 for normal text and 3:1 for large text (24px regular or 18.66px bold and above), focus indicators, input boundaries, and meaningful graphics. Contrast ratios below are calculated with the WCAG relative-luminance formula; reconfirm them in rendered components before acceptance.

## Brand palette

> Superseded: see [frontend-build-plan](../frontend/frontend-build-plan.md#a-design-tokens).

> Resolved (pending decision #4, brand palette): The owner approved the Istiak Ads website palette below. Brand values are kept exactly; dashboard-specific shades and functional colors are additions, not replacements.

| Token | Value | Dashboard role | Contrast rule |
| --- | --- | --- | --- |
| `brand-navy` | `#0A1C39` | Sidebar background, headings, primary text | 16.96:1 on white; safe for all text |
| `brand-blue` | `#007BFF` | Primary brand color, focus ring, large icons | 3.98:1 on white: allowed for focus rings, icons, and large text only. Not for body text, links, or white button text |
| `brand-blue-strong` | `#0062CC` | Filled primary buttons, link text | White on it 5.80:1; as text on white 5.80:1 |
| `brand-blue-hover` | `#0056B3` | Primary button and link hover | White on it 7.04:1 |
| `brand-blue-active` | `#004A99` | Primary button pressed state | White on it 8.61:1 |
| `brand-sky` | `#4A9FD9` | Active nav item, secondary accent, charts | 2.90:1 on white: **never text on light surfaces**. On navy it passes (5.86:1) |
| `brand-cyan` | `#00B2FF` | Charts and illustrations only | 2.38:1 on white: never text |
| `brand-light` | `#58C4FF` | Charts and highlights only | 1.95:1 on white: never text |
| `brand-green` | `#25D366` | Success badge backgrounds, WhatsApp features | Navy text on it 8.55:1; white text on it 1.98:1 (forbidden) |
| `white` | `#FFFFFF` | Surfaces, text on navy | White on navy 16.96:1 |

`brand-blue-strong`, `brand-blue-hover`, and `brand-blue-active` are darker dashboard shades of `brand-blue` added so white button text and link text reach AA. Links therefore use `brand-blue-strong` in light mode, not `brand-blue`. `brand-green` is a background color with navy text only; use `success-text` for green text.

## Functional colors

> Superseded: see [frontend-build-plan](../frontend/frontend-build-plan.md#a-design-tokens).

A dashboard needs colors the marketing site does not define. These are additions; use them through semantic tokens, never raw values in feature components.

**Neutral gray scale.** A cool slate scale that sits naturally beside `brand-navy`.

| Token | Value | Role | Contrast result |
| --- | --- | --- | --- |
| `gray-50` | `#F8FAFC` | Light page canvas, zebra table rows | Navy text 16.21:1 |
| `gray-100` | `#F1F5F9` | Secondary/muted surfaces, table header | Navy text 15.48:1; `gray-600` text 6.92:1 |
| `gray-200` | `#E2E8F0` | Decorative borders and dividers; sidebar text on navy | Decorative only on white (not a control boundary); on navy 13.76:1 |
| `gray-300` | `#CBD5E1` | Dark-mode muted text | 1.48:1 on white (never text on light); on navy 11.42:1 |
| `gray-400` | `#94A3B8` | Disabled icons, placeholder decoration in dark mode | 2.56:1 on white (never text on light); on navy 6.62:1 |
| `gray-500` | `#64748B` | Input borders in light mode, placeholder text | 4.76:1 on white; 4.55:1 on `gray-50`; 4.34:1 on `gray-100` (fails body text there) |
| `gray-600` | `#475569` | Muted/supporting text in light mode | 7.58:1 on white; 6.92:1 on `gray-100` |
| `gray-700` | `#334155` | Neutral badge text, strong secondary text | 10.35:1 on white |
| `gray-800` | `#1E293B` | High-emphasis neutral text | 13.98:1 on `gray-50` |
| `gray-900` | `#0F172A` | Reserved; prefer `brand-navy` for primary text | 17.85:1 on white |

**Status colors.** Each status has a fill (with its required text color), a text color for use on light surfaces, and a subtle background for badges and alerts.

| Token | Value | Role | Contrast result |
| --- | --- | --- | --- |
| `danger` | `#DC2626` | Destructive buttons, error icons, error borders | White text 4.83:1 |
| `danger-hover` | `#B91C1C` | Destructive button hover | White text 6.47:1 |
| `danger-text` | `#B91C1C` | Error messages and danger text on light surfaces | 6.47:1 on white |
| `danger-subtle` | `#FEE2E2` | Error alert / Inactive badge background, with `#991B1B` text | 6.80:1 |
| `warning` | `#F59E0B` | Warning fill and icons, with navy text | Navy text 7.90:1; never white text |
| `warning-text` | `#B45309` | Warning text on light surfaces | 5.02:1 on white |
| `warning-subtle` | `#FEF3C7` | Warning alert / badge background, with `#92400E` text | 6.37:1 |
| `success` | `#25D366` (`brand-green`) | Success badge fill, with navy text | Navy text 8.55:1 |
| `success-text` | `#15803D` | Success text on light surfaces | 5.02:1 on white |
| `success-subtle` | `#DCFCE7` | Success alert background, with `#166534` text | 6.49:1 |
| `info-subtle` | `#E6F2FF` | Informational alert / selected row, with `brand-blue-strong` text | 5.11:1 |

Phase 1 roles: `danger` covers errors, failed actions, destructive actions, and the Inactive status; `warning` covers warnings, items needing attention, and Onboarding pending; `success` covers Active, Onboarded, and completed actions. The owner also reserved `danger` for negative points and absence, and `warning` for late arrival; apply them when Phase 2 attendance and Phase 3 points are built (see [Project](../product/Project.md#phase-roadmap)). Status colors describe state, not employee worth. Never communicate status by color alone: always pair it with a text label or icon.

## Theme tokens

> Superseded: see [frontend-build-plan](../frontend/frontend-build-plan.md#a-design-tokens).

Implement these as CSS custom properties on `:root` (light) with a `.dark` override, compatible with the selected shadcn/Tailwind versions. Feature components use the semantic tokens only.

**Light theme.** White surfaces on a `gray-50` canvas, navy text, and a navy sidebar.

| Semantic token | Value | Use | Contrast result |
| --- | --- | --- | --- |
| `--background` | `#F8FAFC` | Page canvas | `--foreground` 16.21:1 |
| `--foreground` | `#0A1C39` | Primary text and headings | See above |
| `--card`, `--popover` | `#FFFFFF` | Elevated surfaces | Navy text 16.96:1 |
| `--card-foreground`, `--popover-foreground` | `#0A1C39` | Surface text | 16.96:1 |
| `--primary` | `#0062CC` | Filled primary action, links | White text 5.80:1 |
| `--primary-foreground` | `#FFFFFF` | Text on primary | 5.80:1 |
| `--primary-hover` | `#0056B3` | Primary hover | White text 7.04:1 |
| `--secondary`, `--muted` | `#F1F5F9` | Secondary buttons, muted surfaces | Navy text 15.48:1 |
| `--secondary-foreground` | `#0A1C39` | Secondary button text | 15.48:1 |
| `--muted-foreground` | `#475569` | Supporting text | 6.92:1 on muted; 7.58:1 on white |
| `--accent` | `#E6F2FF` | Hover / selected background | Navy text 14.95:1 |
| `--accent-foreground` | `#0A1C39` | Text on accent | 14.95:1 |
| `--destructive` | `#DC2626` | Destructive action | White text 4.83:1 |
| `--destructive-foreground` | `#FFFFFF` | Text on destructive | 4.83:1 |
| `--border` | `#E2E8F0` | Decorative dividers, card and table borders | Decorative only |
| `--input` | `#64748B` | Input, select, and checkbox boundaries | 4.76:1 on white (≥ 3:1 required) |
| `--ring` | `#007BFF` | Keyboard focus ring (`brand-blue`) | 3.98:1 on white; 3.80:1 on canvas (≥ 3:1 required) |
| `--sidebar` | `#0A1C39` | Sidebar background | — |
| `--sidebar-foreground` | `#E2E8F0` | Sidebar text and icons | 13.76:1 |
| `--sidebar-primary` | `#4A9FD9` | Active nav item background (`brand-sky`) | Navy text 5.86:1 |
| `--sidebar-primary-foreground` | `#0A1C39` | Active nav item text | 5.86:1 |
| `--sidebar-accent` | `#10264A` | Sidebar hover background | White text 15.02:1 |
| `--sidebar-accent-foreground` | `#FFFFFF` | Sidebar hover text | 15.02:1 |
| `--sidebar-border` | `#1A3360` | Sidebar dividers | Decorative only |
| `--sidebar-ring` | `#4A9FD9` | Focus ring inside the sidebar | 5.86:1 on navy |

**Dark theme.** Navy-based, derived from `brand-navy`, with the same brand accents.

| Semantic token | Value | Use | Contrast result |
| --- | --- | --- | --- |
| `--background` | `#0A1C39` | Page canvas (`brand-navy`) | `--foreground` 15.48:1 |
| `--foreground` | `#F1F5F9` | Primary text | See above |
| `--card`, `--popover` | `#10264A` | Elevated surfaces (lighter navy) | `#F1F5F9` text 13.71:1 |
| `--card-foreground`, `--popover-foreground` | `#F1F5F9` | Surface text | 13.71:1 |
| `--primary` | `#0062CC` | Filled primary action | White text 5.80:1 |
| `--primary-foreground` | `#FFFFFF` | Text on primary | 5.80:1 |
| `--primary-hover` | `#0056B3` | Primary hover | White text 7.04:1 |
| `--link` | `#4A9FD9` | Link text (`brand-sky`, allowed on navy) | 5.19:1 on card; 5.86:1 on canvas |
| `--secondary`, `--muted`, `--accent` | `#1A3360` | Secondary surfaces, hover / selected | `#F1F5F9` text 11.37:1 |
| `--secondary-foreground`, `--accent-foreground` | `#F1F5F9` | Text on those surfaces | 11.37:1 |
| `--muted-foreground` | `#CBD5E1` | Supporting text | 10.12:1 on card |
| `--destructive` | `#F87171` | Destructive action | Navy text 6.13:1 |
| `--destructive-foreground` | `#0A1C39` | Text on destructive | 6.13:1 |
| `--border` | `#22406E` | Decorative dividers | Decorative only |
| `--input` | `#7B8DA8` | Control boundaries | 4.45:1 on card; 3.69:1 on muted |
| `--ring` | `#4A9FD9` | Keyboard focus ring | 5.19:1 on card; 5.86:1 on canvas |
| `--sidebar` | `#061226` | Sidebar (darker than canvas) | — |
| `--sidebar-foreground` | `#E2E8F0` | Sidebar text | 15.18:1 |
| `--sidebar-primary` / `-foreground` | `#4A9FD9` / `#0A1C39` | Active nav item | 5.86:1 |
| `--sidebar-accent` / `-foreground` | `#10264A` / `#FFFFFF` | Sidebar hover | 15.02:1 |
| `--sidebar-border`, `--sidebar-ring` | `#1A3360`, `#4A9FD9` | Dividers, focus | Ring 6.46:1 on sidebar |

Dark status colors: text uses `#4ADE80` (success, 8.62:1 on card), `#FCD34D` (warning, 10.42:1), and `#FCA5A5` (danger, 7.91:1). Subtle badge pairs are success `#BBF7D0` on `#14532D` (7.52:1), warning `#FEF08A` on `#713F12` (7.45:1), danger `#FECACA` on `#7F1D1D` (6.93:1), and info `#BFDBFE` on `#1E3A8A` (7.29:1). Success badge fills keep `brand-green` with navy text.

**Charts.** Use `--chart-1` `#007BFF` (blue), `--chart-2` `#4A9FD9` (sky), `--chart-3` `#00B2FF` (cyan), `--chart-4` `#58C4FF` (light), and `--chart-5` `#0A1C39` in light mode or `#25D366` in dark mode. On white, sky, cyan, and light fall below the 3:1 graphics threshold, so every chart needs direct labels or a data table, and adjacent light-mode series need a 1px `brand-navy` or `gray-500` outline. On navy, every accent except `brand-blue` (3.77:1 on card, acceptable) exceeds 5:1.

## Skeuomorphic layer

> Superseded: see [frontend-build-plan](../frontend/frontend-build-plan.md#a-design-tokens).

> Resolved (owner, 2026-10-18): The Phase 1 dashboard uses a premium, modern **skeuomorphic** UI on the Istiak Ads deep-blue (navy) base: physical depth, light, and material that stays clean, professional, and readable in a dense admin dashboard. It is not flat, not cartoonish, and not low-contrast neumorphism. **Dark deep-blue is the default theme**; light mode stays available through the theme toggle as the secondary theme. Skeuomorphism is an addition on top of the approved brand palette, functional/status colors, typography, and every WCAG contrast rule — never a replacement for them.

> Resolved (owner, 2026-10-18): Login is temporarily bypassed in local development through `NEXT_PUBLIC_DEV_AUTH_BYPASS` (`off` | `admin` | `employee`); see [frontend](../frontend/frontend.md#authentication-and-authorization). Auth screens remain fully built and tested.

All values below are implemented as CSS variables and Tailwind utilities. Feature components never hard-code shadows or gradients.

### Approved reference prototypes

The production implementation faithfully reflects the owner-approved prototypes committed to the repository:
- `docs/design/reference/design-dashboard.html`: Full skeuomorphic admin dashboard with real logo, dynamic stat cards with meters, recently added table in recessed well, onboarding progress gauge, team capacity meters, and Asia/Dhaka schedule cards.
- `docs/design/reference/design-components.html`: Complete tactile design system tokens, button variants, recessed inputs, status badges, and segmented control.

All values are implemented in `frontend/src/app/globals.css` as CSS custom properties with utilities (`.surface-raised`, `.surface-well`, `.btn-primary`, `.btn-secondary`, `.btn-destructive`, `.input-recessed`, `.segmented-control`, `.badge-tactile-*`).

### Elevation levels

| Level | Surface | Construction |
| --- | --- | --- |
| 0 | Page background | Deep navy canvas (`#061328` in dark mode) with a very subtle radial light; optional fine noise texture |
| 1 | Cards, stat cards, secondary buttons | Raised surface: `--raised` gradient (`linear-gradient(180deg, #10264A 0%, #0A1C39 100%)`), border `--raised-border` (`rgba(74, 159, 217, 0.22)`), shadow `0 6px 20px -2px rgba(2, 8, 20, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.08)` |
| 2 | Raised panels, popovers, dropdowns | Stronger gradient and highlight `rgba(255, 255, 255, 0.12)`, outer drop shadow `0 12px 28px -4px rgba(2, 8, 20, 0.75)` |
| Recessed | Input wells, active nav item, table containers | Well surface: `--well` gradient (`linear-gradient(180deg, #061328 0%, #081730 100%)`), border `--well-border`, shadow `inset 0 2px 4px rgba(0, 0, 0, 0.55), inset 0 1px 2px rgba(0, 0, 0, 0.45)` |

Light mode uses the exact inverted physical construction (`#FFFFFF` to `#F1F5F9` gradients for raised; `#E2E8F0` to `#F1F5F9` for wells; highlights become `rgba(255, 255, 255, 0.9)`).

### Tactile controls

- **Buttons:**
  - Primary: `linear-gradient(180deg, #007BFF 0%, #0056B3 100%)` with top highlight `inset 0 1px 0 rgba(255, 255, 255, 0.35)`, outer glow shadow `0 4px 14px rgba(0, 123, 255, 0.45)`. On hover: lifts 1px (`translateY(-1px)`). On active: sinks 1px (`translateY(1px)`) with inset shadow `inset 0 2px 4px rgba(0, 0, 0, 0.35)`.
  - Secondary: tactile raised surface with 1px border.
  - Destructive: tactile danger gradient (`linear-gradient(180deg, #DC2626 0%, #991B1B 100%)`).
- **Inputs, selects, textareas:** engraved recessed well (`.input-recessed`) with dark inset shadow and visible 1px border. Focus state elevates with `--primary` glow ring (`0 0 0 3px rgba(0, 123, 255, 0.25)`). The `<Select>` trigger (`.select-trigger`) matches those metrics on the same well construction; its panel follows [Dropdown](#dropdown).
- **Cards and stat cards:** level 1 raised panels with progress meters (emerald for active, amber for onboarding pending, multi-tone blue for departments, sky for designations).
- **Top bar:** frosted glass (`backdrop-blur-md`, `rgba(10, 28, 57, 0.75)` dark / `rgba(255, 255, 255, 0.8)` light), recessed search input, dev-mode segmented role switcher (mock mode only), and profile pill opening account menu dropdown with sliding springy theme switch.
- **Sidebar:** fixed tactile container (`#061226` dark). Features real 40px company logo (`/istiakads-logo.png`) in a raised well, active item recessed well with glowing sky LED dot (`bg-[#4A9FD9] shadow-[0_0_8px_2px_rgba(74,159,217,0.75)]`), count badge, and Asia/Dhaka live company time card (`useSyncExternalStore` hydration-safe).
- **Segmented controls:** recessed track with tactile raised sliding pill button for active segment.
- **Badges:** tactile status pills with 1px inner highlight and subtle drop shadow (emerald for active, amber for onboarding, slate/red for inactive, violet for locked).

### Dropdown

The one dropdown component is `<Select>` (`frontend/src/components/surface/select.tsx`); native `<select>` is banned by [rules](../process/rules.md#ui-rule-dropdowns) and ESLint. It replaces every former `RecessedSelect`.

- **API:** `options: { value, label, badge?, disabled? }[]`, `value: string`, `onChange(value: string)`, plus `placeholder?`, `label`/`aria-label?`, `id?`, `name?` (renders a hidden input), `disabled?`, `invalid?`, `className?`, `searchable?` (defaults to `true` when there are more than six options). Works with plain `useState` and React Hook Form `<Controller>`.
- **Trigger:** 44px tall, 14px font, 14px horizontal padding, 10px radius — the same metrics as `RecessedInput` so controls align in a grid. Engraved `--well` background with `--well-shadow` inset and `--input-border`, right-aligned chevron. Hover: text brightens to `--ink` (dark) / stays `--ink` (light). Open or focus: `#4A9FD9` border (dark) / `#007BFF` (light) with a `rgba(74, 159, 217, 0.25)` / `rgba(0, 123, 255, 0.25)` glow ring. `invalid` mirrors the `RecessedInput` error style; placeholder uses `--ink-3` (dark) / `--ink-2` (light).
- **Panel:** portalled to `document.body` and positioned `fixed` from the trigger's `getBoundingClientRect()`, so cards never clip it. Width equals the trigger (minimum 220px), repositions on scroll/resize, flips upward with `transform-origin: bottom` when the space below is insufficient, and uses `z-index: 60` — above the top bar (`z-20`) and the mobile drawer (`z-50`). Level-2 raised surface, 14px radius, `0 20px 50px rgba(2, 8, 20, 0.85)` + `0 0 25px rgba(0, 123, 255, 0.15)` shadow. The search box (when enabled) is focused first; option rows are 40px with hover/active `rgba(0, 123, 255, 0.18)` tint, a check icon for the current value, an optional right-aligned badge pill, and a dimmed non-interactive state for `disabled` options (with `aria-disabled`).
- **Motion:** opens over 240ms `cubic-bezier(0.16, 1, 0.3, 1)` from `opacity: 0, translateY(-8px), scaleY(0.92)`; closes in reverse over 160ms; chevron rotates 0° → 180° in 250ms; option rows stagger in with `translateX(-6px)` + fade, 20ms steps, capped at the first 8 rows. `prefers-reduced-motion` drops transforms and stagger for an instant fade. Only `transform`/`opacity` animate.
- **Behavior and a11y:** WAI-ARIA select-only combobox — trigger `<button type="button">` with `aria-haspopup="listbox"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`; `role="listbox"` panel with `role="option"` rows carrying unique ids and `aria-selected`. <kbd>Enter</kbd>/<kbd>Space</kbd>/<kbd>ArrowDown</kbd>/<kbd>ArrowUp</kbd> open; arrows, <kbd>Home</kbd>, <kbd>End</kbd> move the active option (skipping disabled rows); <kbd>Enter</kbd> selects and closes; <kbd>Escape</kbd> closes and refocuses the trigger; <kbd>Tab</kbd> closes; letter keys type ahead when the search box is off; clicking outside closes. The panel has a `No results` empty state while filtering.
- **Examples:** plain state and React Hook Form usage are documented in [frontend](../frontend/frontend.md#components-and-rendering); tests live in `frontend/src/components/surface/select.test.tsx`.

### Motion and performance

Hover and press transitions use 150ms; elevation changes use 250–300ms. `prefers-reduced-motion` removes transforms. Backdrop blur is limited to the top bar and modals — never full pages or long lists — and texture images stay under 5 KB.

### Hard rules

- Measure WCAG 2.2 AA contrast on the real gradient backgrounds at the darkest and lightest point (text ≥ 4.5:1; large text, controls, and focus ≥ 3:1) and document the results. Verified 100% compliant in `frontend/scripts/capture.mjs`.
- Never communicate state by shadow or color alone; keep labels and icons.
- No new hue families beyond the documented palette.
- Reusable primitives (`Surface`, `TactileButton`, `RecessedInput`, `RecessedTextarea`, `Select`, `Toggle`, `SegmentedControl`, `TemporaryPasswordCard`, `PageHeader`, `EmptyState`) in `components/surface/` are shared across all routes. Native `<select>` is banned; every dropdown uses `Select` ([rules](../process/rules.md#ui-rule-dropdowns)).
- Screenshots verifying all dark/light and mobile views are recorded in `docs/qa/screenshots/frontend-skeuomorphic/`.

## Typography

> Superseded: see [frontend-build-plan](../frontend/frontend-build-plan.md#a-design-tokens).

> Resolved (pending decision #5, typography): The owner approved Montserrat for English headings and UI and reserved Hind Siliguri for Bangla. Times New Roman is not used anywhere in the product.

| Family | Use | Weights | Fallback stack |
| --- | --- | --- | --- |
| Montserrat | Headings, body, controls, tables | 400, 500, 600, 700 | `Montserrat, ui-sans-serif, system-ui, "Segoe UI", Roboto, Arial, sans-serif` |
| Hind Siliguri | Bangla text when `bn` is implemented (future i18n) | 400, 500, 600, 700 | `"Hind Siliguri", Montserrat, ui-sans-serif, system-ui, sans-serif` |

Both families are licensed under the SIL Open Font License. Self-host the approved font files (for example through the Next.js font loader, which serves them from the app's origin) to avoid runtime third-party font requests, and load only the listed weights. Load Hind Siliguri only for the Bangla locale. Use tabular numerals (`font-variant-numeric: tabular-nums`) in tables, times, points, and counts.

Size scale: **13 / 14 / 16 / 18 / 20 / 24 / 30 px**. Do not introduce other sizes.

| Text role | Size / line height | Weight |
| --- | --- | --- |
| Page title | 30px / 36px desktop; 24px / 32px mobile | 700 |
| Section heading | 20px / 28px | 600 |
| Subsection / dialog title | 18px / 28px | 600 |
| Card heading | 16px / 24px | 600 |
| Body, table cells, inputs | 14px / 22px; inputs 16px on mobile to avoid zoom | 400 |
| Labels / buttons | 14px / 20px | 500 |
| Metadata, captions, badges | 13px / 18px | 500 for badges, 400 otherwise |

## Spacing, radius, shadow, and motion

> Superseded: see [frontend-build-plan](../frontend/frontend-build-plan.md#a-design-tokens).

**Spacing.** Use the default Tailwind 4px scale: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64px. Do not reproduce the irregular values found in the website extraction (3, 5, 7, 13, 273, 293, 447px). Page gutters are 16px mobile, 24px tablet, and 32px desktop. Form sections use 24px gaps; related fields use 16px. Aim for 44px touch targets and 40px desktop controls. Keep long prose to a readable line length.

**Radius.** 4px for inputs, selects, buttons, and other small controls; 8px for cards, dialogs, popovers, and sheets; full pill (`9999px`) for badges and avatars only. Borders are 1px.

**Shadow.** Cards use the website's soft shadow, softened for dense layouts: `0 0 5px rgb(128 128 128 / 0.25)`. Popovers and dialogs use `0 4px 16px rgb(10 28 57 / 0.16)`. In dark mode, rely on surface color and `--border` instead of shadows.

**Motion.** Hover, color, background, and border transitions use `0.15s ease-in-out`. Transform and opacity transitions (dialogs, drawers, popovers, toasts) use `0.3s ease-in-out`. Respect `prefers-reduced-motion` by removing transform animation and keeping instant state changes. Avoid bouncing, continuous decoration, and animations that delay work.

### Contrast verification

Measured (2026-10-18) on the rendered static export against the production-like build:

- Dark dashboard: h1 15.48:1, sidebar inactive 15.18:1, stat muted 10.63:1, body 11.42:1. Dark form: primary button 6.52:1, input border 15.06:1, active nav 5.86:1.
- Light dashboard: h1 16.21:1, muted body 7.24:1, stat muted 6.68:1, sidebar 13.76:1.

All ≥ 4.5:1; full details and screenshots in [contrast-report.md](contrast-report.md).

## Tailwind and shadcn/ui mapping

Brand and functional colors are primitive tokens; shadcn/ui semantic variables reference them. The example below shows the intended structure for Tailwind CSS v4 (`@theme`); with Tailwind v3, expose the same variables through `theme.extend` in the Tailwind config. Values in the [Theme tokens](#theme-tokens) tables are authoritative. This is a specification, not installed code.

```css
:root {
  --brand-navy: #0A1C39;
  --brand-blue: #007BFF;
  --brand-blue-strong: #0062CC;
  --brand-blue-hover: #0056B3;
  --brand-blue-active: #004A99;
  --brand-sky: #4A9FD9;
  --brand-cyan: #00B2FF;
  --brand-light: #58C4FF;
  --brand-green: #25D366;

  --background: #F8FAFC;
  --foreground: var(--brand-navy);
  --card: #FFFFFF;
  --card-foreground: var(--brand-navy);
  --popover: #FFFFFF;
  --popover-foreground: var(--brand-navy);
  --primary: var(--brand-blue-strong);
  --primary-foreground: #FFFFFF;
  --primary-hover: var(--brand-blue-hover);
  --secondary: #F1F5F9;
  --secondary-foreground: var(--brand-navy);
  --muted: #F1F5F9;
  --muted-foreground: #475569;
  --accent: #E6F2FF;
  --accent-foreground: var(--brand-navy);
  --destructive: #DC2626;
  --destructive-foreground: #FFFFFF;
  --success: var(--brand-green);
  --success-foreground: var(--brand-navy);
  --success-text: #15803D;
  --warning: #F59E0B;
  --warning-foreground: var(--brand-navy);
  --warning-text: #B45309;
  --danger-text: #B91C1C;
  --link: var(--brand-blue-strong);
  --border: #E2E8F0;
  --input: #64748B;
  --ring: var(--brand-blue);
  --radius: 0.5rem; /* 8px cards; rounded-sm = 4px controls */
  --chart-1: var(--brand-blue);
  --chart-2: var(--brand-sky);
  --chart-3: var(--brand-cyan);
  --chart-4: var(--brand-light);
  --chart-5: var(--brand-navy);
  --sidebar: var(--brand-navy);
  --sidebar-foreground: #E2E8F0;
  --sidebar-primary: var(--brand-sky);
  --sidebar-primary-foreground: var(--brand-navy);
  --sidebar-accent: #10264A;
  --sidebar-accent-foreground: #FFFFFF;
  --sidebar-border: #1A3360;
  --sidebar-ring: var(--brand-sky);
}

.dark {
  --background: var(--brand-navy);
  --foreground: #F1F5F9;
  --card: #10264A;
  --card-foreground: #F1F5F9;
  --popover: #10264A;
  --popover-foreground: #F1F5F9;
  --secondary: #1A3360;
  --secondary-foreground: #F1F5F9;
  --muted: #1A3360;
  --muted-foreground: #CBD5E1;
  --accent: #1A3360;
  --accent-foreground: #F1F5F9;
  --destructive: #F87171;
  --destructive-foreground: var(--brand-navy);
  --success-text: #4ADE80;
  --warning-text: #FCD34D;
  --danger-text: #FCA5A5;
  --link: var(--brand-sky);
  --border: #22406E;
  --input: #7B8DA8;
  --ring: var(--brand-sky);
  --chart-5: var(--brand-green);
  --sidebar: #061226;
  /* Primary, success, warning fills and other sidebar tokens are unchanged. */
}

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-primary-hover: var(--primary-hover);
  /* Map every remaining semantic token the same way: card, popover, secondary,
     muted, accent, destructive, success, warning, link, border, input, ring,
     chart-1..5, and sidebar-*. Brand primitives map as --color-brand-*. */
  --font-sans: "Montserrat", ui-sans-serif, system-ui, "Segoe UI", Roboto, Arial, sans-serif;
  --font-bangla: "Hind Siliguri", "Montserrat", ui-sans-serif, system-ui, sans-serif;
  --text-xs: 13px;
  --text-sm: 14px;
  --text-base: 16px;
  --text-lg: 18px;
  --text-xl: 20px;
  --text-2xl: 24px;
  --text-3xl: 30px;
  --radius-sm: 4px;
  --radius-md: 8px;
  --radius-lg: 8px;
  --shadow-card: 0 0 5px rgb(128 128 128 / 0.25);
  --shadow-popover: 0 4px 16px rgb(10 28 57 / 0.16);
}
```

Tailwind's default `text-xs` is 12px; the override to 13px keeps the scale above. Leave the default spacing scale unchanged. Feature code uses semantic utilities such as `bg-primary`, `text-muted-foreground`, and `text-success-text`; brand primitives (`bg-brand-sky`) are limited to charts, illustrations, and the sidebar tokens above.

## Navigation and screens

Desktop layout: 256px sidebar, 80px top bar, content padding 28/32 and gap 24. Navigation groups and items for the Admin and Employee panels are listed in [frontend-build-plan](../frontend/frontend-build-plan.md#c-route-map). Single dark glass theme; there is no theme control.

At small sizes, collapse the sidebar into an accessible drawer with focus management. Keep primary actions visible and allow tables to scroll within a labeled region rather than causing page-wide overflow. Employee navigation contains only own profile and schedule in Phase 1, later adding own attendance, own points, the leaderboard, and own activity reports.

| Screen | Required content and behavior |
| --- | --- |
| Login | Company/product identity, email, password, show/hide password, submit status, generic credential errors, and a "Forgot password?" link to recovery. No signup. |
| First login: change password | Explains that the temporary password must be replaced; current (temporary) password, new password with live policy checklist, confirmation. Cannot be skipped; only logout is available. |
| First login: 2FA | Google Authenticator setup (QR, setup key, 6-digit code), then 10 backup codes shown once. Every later login asks for a 6-digit code. Cannot be skipped. |
| Forgot password | Step 1 email; step 2 the three questions with answer fields; step 3 new password with policy checklist. Generic errors that never confirm whether an email exists; lockout message with retry time. Success returns to login. |
| Admin dashboard | Company-scoped active employee count, department count, employees with onboarding pending, and links to employee actions. No fabricated sample metrics. |
| Employee list | Search, active/inactive and onboarding filters, department/designation filters, paginated table, create action, row detail/edit actions. Show employee code, name, email, department, designation, office hours, onboarding and account status. Confirm deactivation. |
| Employee create/edit | Account fields, profile fields, and office schedule (start time, end time, total working hours). On create, set the temporary password and show it once with a copy action. |
| Employee profile | Identity, employment information, office schedule, onboarding and account status; edit, reissue temporary password, and deactivate actions as allowed. Later phases add attendance and points tabs. |
| Department/designation management | Compact list and create/edit form. Explain why deletion is blocked when employees reference the item. |
| Employee own profile | Own identity, department, designation, and office schedule; change password and update security questions. |

## Component guidance

Use shadcn/ui Button, Input, Label, Select, Dialog, Sheet, AlertDialog, Table, Badge, Card, Tooltip, and notification primitives as appropriate. Use lucide-react icons at consistent 16/20px sizes; label icon-only buttons. One primary action per local task area, with secondary and destructive actions visually distinct.

Buttons: primary is a `brand-blue-strong` fill with white text; secondary is a `gray-100` fill with navy text; outline uses `--input` borders; destructive uses `--destructive`; links use `--link`. Badges are pill-shaped, 13px/500, and use the subtle status pairs or the `brand-green` fill with navy text. Tables use `gray-100` headers, `--border` row dividers, optional `gray-50` zebra rows, and `--accent` for hover/selected rows.

Tables need semantic headings, accessible sort controls, stable pagination, visible loading state, and a useful empty state. Avoid excessive row actions or click-only rows. Forms group related fields, show labels above controls, and keep errors near fields with a summary when needed. Required fields must be explained without relying solely on an asterisk.

Charts are not needed in Phase 1. Later attendance, points, and activity reports may justify one; add a chart dependency only for a concrete need, and prefer a summary table where it suffices. If a chart is approved, use the chart tokens, provide text/table equivalents, clear units and periods, consistent axes, and no decorative 3D or misleading scales.

## Interaction and states

Every interactive component defines all applicable states:

| State | Treatment |
| --- | --- |
| Default | Semantic tokens for the variant (for example `--primary` / `--primary-foreground`). |
| Hover | Darker shade (`--primary-hover`, `danger-hover`) or `--accent` background, 0.15s ease-in-out. Never the only way to discover an action. |
| Focus-visible | 2px `--ring` outline with 2px offset, shown for keyboard focus only; never removed without an equivalent replacement. |
| Active (pressed) | `brand-blue-active` for primary; one shade darker for other variants. Selected navigation uses `--sidebar-primary`. |
| Disabled | 50% opacity, `not-allowed` cursor, no hover change, native `disabled` or `aria-disabled` with an explanation when the reason is not obvious. Disabled controls are exempt from contrast minimums but must remain recognizable. |
| Loading | Pending label plus spinner (for example "Saving…"), control disabled to prevent duplicate submission, `aria-busy` on the affected region; skeletons approximate layout without suggesting real data. |
| Error | `--destructive` border on the field, `danger-text` message below it linked via `aria-describedby`, and an error summary for long forms. Preserve entered values and offer a retry path where safe. |
| Empty | Explain the situation and, when permitted, offer the relevant action. |

Show pending labels on submit and prevent duplicate actions; success notifications supplement persistent resulting state. Empty-state examples: "No employees yet" with "Add employee"; "No matching employees" with "Clear filters"; "No departments yet" with "Add department". Do not show an admin action to an employee.

Confirm keyboard navigation, screen-reader naming, focus order, contrast, theme persistence, and small-screen usability as part of feature completion. See [frontend](../frontend/frontend.md) for accessibility and localization implementation rules.

## Date & time pickers

DatePicker and TimePicker reuse Select's recessed trigger, portalled panel, viewport positioning, flip-up behavior, 160ms close animation, and light/dark styling. The calendar uses 36px rounded days, a sky today ring, primary selected gradient, min/max bounds, Clear/Today, arrow and PageUp/PageDown navigation, Enter to select, and Escape to return focus. Time uses hour/minute/AM-PM columns in wells; arrows navigate and Done/Enter commits. Stored values remain local YYYY-MM-DD and 24-hour HH:mm; native date/time inputs are banned by the UI rule in rules.md.
