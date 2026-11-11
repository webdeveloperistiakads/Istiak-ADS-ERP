# Changelog

All notable changes to Istiak Ads Management are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Frontend Phase 1 (Foundation): Next.js static-export app in `frontend/` with the dark glass design tokens from the design PDF, shared UI components, admin and employee app shells, mobile bottom navigation, a typed mock data layer and the `/dev/design-system` page.
- Salary, points and late-rule helpers (`frontend/src/lib/payroll.ts`) with Vitest unit tests.
- `docs/frontend-build-plan.md` as the source of truth for the frontend (tokens, components, routes, phases, rules).
- Root `.gitignore` (Node/Next defaults; the 25 MB design PDF stays local) and this changelog.

### Changed

- Frontend direction: the dark glass design, Google Authenticator 2FA flow, `/login/*`, `/admin/*` and `/me/*` routes and the wider module scope replace the skeuomorphic design, security-question flow and earlier routes. Older docs carry a "superseded" note and corrected lines.
- `docs/project-documentation.md` now describes only what exists in the repository.
