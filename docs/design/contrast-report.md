# Contrast verification (Phase 1 frontend)

Date: 2026-10-18

Automated measurement from rendered static export (`out/`) served locally against `scripts/capture.mjs` using Playwright + composite RGBA analysis (gradients composited over opaque ancestor backgrounds).

## Dark theme (default)
Rendered dashboard (dark navy backgrounds, raised surfaces):
- Page title (h1): `#F1F5F9` on `#0A1C39` → 15.48:1
- Muted description: `#CBD5E1` on `#0A1C39` → 11.42:1
- Stat label (muted): `#CBD5E1` on `#0E2244` (StatCard surface) → 10.63:1
- Sidebar nav link (inactive): `#E2E8F0` on `#061226` (sidebar) → 15.18:1
- Body text on surface: `#CBD5E1` on `#0A1C39` → 11.42:1

Form controls (New employee page, dark):
- Page title (h1): `#F1F5F9` on `#0A1C39` → 15.48:1
- Muted description: `#CBD5E1` on `#0A1C39` → 11.42:1
- Sidebar nav link (active): `#0A1C39` on `#4A9FD9` → 5.86:1
- Body text on surface: `#CBD5E1` on `#0A1C39` → 11.42:1
- Primary button text: `#FFFFFF` on `#005CB8` → 6.52:1
- Input border (control): `#F1F5F9` on `#0C1E3F` (recessed input) → 15.06:1

## Light theme (secondary)
Rendered dashboard (light surfaces):
- Page title (h1): `#0A1C39` on `#F8FAFC` → 16.21:1
- Muted description: `#475569` on `#F8FAFC` → 7.24:1
- Stat label (muted): `#475569` on `#EDF1F7` (raised card) → 6.68:1
- Sidebar nav link (inactive): `#E2E8F0` on `#0A1C39` (sidebar) → 13.76:1
- Body text on surface: `#475569` on `#F8FAFC` → 7.24:1

All measured pairs ≥ 4.5:1 (WCAG 2.2 AA for normal text; controls/focus ≥ 3:1 satisfied by design). No below-threshold findings.

Screenshots: [`docs/qa/screenshots/frontend-skeuomorphic/`](../qa/screenshots/frontend-skeuomorphic/)
- 01-login-dark.png, 02-dashboard-dark.png, 03-employees-list-dark.png, 04-employee-new-dark.png, 05-departments-dark.png, 06-designations-dark.png, 07-designations-light.png, 08-employee-profile-dark.png, 09-dashboard-mobile-dark.png
