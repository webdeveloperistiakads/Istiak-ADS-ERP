# Contribution and security rules

This document defines mandatory working rules for every human contributor and AI agent. It protects the agreed product scope, company data, and repository history while keeping future implementation changes small, reviewable, and verifiable.

Last updated: 2026-10-18

## Table of contents

- [Golden rules](#golden-rules)
- [Git workflow](#git-workflow)
- [Commits and review](#commits-and-review)
- [Security rules](#security-rules)
- [Backend](#backend)
- [UI rule: dropdowns](#ui-rule-dropdowns)
- [Pull request checklist](#pull-request-checklist)
- [Definition of done](#definition-of-done)

## Golden rules

1. Read [Agents](Agents.md), this document, and relevant `/docs` files before coding. Docs are the source of truth.
2. If code and docs disagree, stop the affected implementation and update docs first **with owner approval**. Do not silently rewrite requirements to match existing code.
3. Keep one task per correctly named temporary branch from `dev` (`hotfix/*` from `main`) and make small, focused commits. Follow [Branching](Branching.md); do not mix unrelated formatting or infrastructure changes into a feature.
4. Never commit secrets. Use local `.env` files and maintain safe `.env.example` templates alongside configuration changes.
5. Add no dependency without a written justification in the PR, including purpose, maintenance/licensing considerations, and why existing tools are insufficient.
6. Every implemented feature includes meaningful tests and updated docs. Do not claim tests passed unless they ran successfully. Documentation-only changes use documentation verification instead of application tests.
7. Do not change the fixed stack or add future modules without owner approval. Confirm pending decisions before implementing dependent behavior.
8. Preserve user work and data. Never delete production data, rewrite shared history, or edit migrations already applied in production.
9. **A task is NOT done until [docs/product/project-documentation.md](../product/project-documentation.md) (task log + affected feature section) and [CHANGELOG.md](../../CHANGELOG.md) are updated.** Refresh current state when it changes; this includes documentation, maintenance, and test tasks.

## Git workflow

| Branch | Purpose |
| --- | --- |
| `main` | Production, always deployable; only release merges from `dev` or urgent `hotfix/*` merges |
| `dev` | Integration branch for the next release |
| `feature/<name>`, `fix/<name>`, `docs/<name>` | One feature, integration fix, or documentation task from current `dev` |
| `refactor/<name>`, `chore/<name>`, `test/<name>` | One focused restructuring, maintenance, or test task from current `dev` |
| `hotfix/<name>` | Urgent production repair from `main`, merged into both `main` and `dev` |

Follow [Branching.md](Branching.md) for the complete workflow, protection setup, commands, and onboarding. Open an issue-linked PR using [the template](../../.github/pull_request_template.md) into `dev`; squash merge ordinary tasks. Synchronize published task branches by merging `origin/dev`, never rebasing. Release `dev` into `main` with a merge commit, never squash. Hotfixes start at `main` and merge into both permanent branches with merge commits. Release-ancestry synchronization PRs from `main` to `dev` also preserve merge commits. Production deployment requires separate owner authorization. Direct pushes to `main` and `dev`, force-pushes to shared branches, and bypassing configured protections are forbidden.

The owner explicitly authorized two narrow setup exceptions: the original Phase 0 documentation bootstrap on `main`, and this follow-up `docs/branching-and-dev-docs` task's branch push, local `--no-ff` merge into `dev` if `gh` is unavailable, `dev` push, and initial fast-forward or merge promotion to `main` and push. No PR/issue is required for this follow-up setup. These exceptions do not carry forward to other tasks or permit protection bypasses or force-pushes. Stop publication and report the exact error if a push fails. Preserve pre-existing history and remotes.

Configure protected `main` and `dev` using the [step-by-step guide](Branching.md#github-protection-setup): require PRs, applicable successful checks, resolved discussions, and one independent approval once more than one developer is available. Do not require nonexistent CI checks or linear history that would block release/hotfix merges. Documenting protection does not configure it; record any private-repository plan limitation and follow the workflow manually.

## Commits and review

Use Conventional Commits: `feat:`, `fix:`, `docs:`, `refactor:`, `chore:`, and `test:`. Add an optional meaningful scope such as `feat(employees): add deactivation action`. Use imperative, specific subjects; explain behavior changes and validation in the PR.

Review for correctness, tenant isolation, authorization, API compatibility, data integrity, accessible UX, tests, and documentation. Review migrations and environment changes explicitly. Once more than one developer is available, at least one reviewer other than the author must approve. While the owner is the only maintainer, they may self-review and merge PRs; agents cannot grant themselves owner approval. Record releases as semantic version tags on `main` and move changelog entries into dated versions during release preparation; see [release rules](Branching.md#releases-and-hotfixes).

## Security rules

- Validate inputs on the backend using DRF serializers and whitelist writable fields. Frontend validation improves UX but is not trusted.
- Authenticate protected requests and authorize every endpoint using permissions and policies. Public login/CSRF routes are explicit exceptions, with relevant throttling and CSRF controls.
- Scope every business query to the authenticated company. Validate related IDs and deny cross-tenant access without disclosing existence. Review raw queries, queues, cache keys, package behavior, and nested resources.
- Use framework password hashing and secure initial credential handoff. Never log, email casually, or return plaintext passwords. Deactivated accounts cannot continue using sessions or tokens.
- Use Django session cookies, CSRF checks, HTTPS, secure cookie flags, strict allowed origins, and login/action rate limits. Never use wildcard credentialed CORS or browser localStorage tokens.
- Use parameterized database queries, safe sort/filter allowlists, output escaping, and safe URL redirects. Avoid raw HTML rendering of names, comments, or future report content.
- Follow OWASP guidance for broken access control, injection, XSS, CSRF, sensitive data exposure, authentication, and dependency risks. Review any later file-upload feature for type/size validation, private storage, and download authorization.
- Redact secrets and private employee information from logs. Do not commit production database exports, backups, screenshots containing real employee data, or real credentials in fixtures.
- Keep PostgreSQL and internal services off the public Internet; on shared hosting expose only the static export and the backend's public entry point. Use least-privilege service credentials and restrict administrative access.
- Store secrets outside source control, rotate exposed credentials promptly, disable production debug output, and keep dependencies patched through reviewed changes.

## Backend

- Stack and phases are defined in [backend-plan](../backend/backend-plan.md): Python 3.12+, Django 6.1 + DRF, PostgreSQL, code in `backend/`. The wire contract is [api-contract](../backend/api-contract.md).
- One branch per phase: `feature/backend-bN` (for example `feature/backend-b3`) from current `dev`; a large phase may use `feature/backend-bN-<topic>`. PRs target `dev`, never `main`.
- Each PR passes `ruff check .`, `ruff format --check .` and `pytest` from `backend/` on real PostgreSQL, and covers 401/403/404 access and two-company isolation for its endpoints.
- Validate input in DRF serializers with explicit writable fields; business logic lives in services, not views. Settings come from `.env`; never commit it.

## UI rule: dropdowns

Native date/time inputs (`date`, `time`, `datetime-local`, `month`, `week`) are banned; use `<DatePicker>` / `<TimePicker>` from `frontend/src/components/surface/`.
Use controlled values (`YYYY-MM-DD` / `HH:mm`) and RHF `<Controller>`; ESLint enforces the rule, excluding only the two picker components.

Every dropdown in the frontend uses the shared custom `<Select>` component from `frontend/src/components/surface/select.tsx`. Native `<select>` elements are not allowed anywhere else.

- Import `<Select>` from `@/components/surface/select` and pass `options`, `value`, and `onChange(value)`. The trigger matches `RecessedInput` (44px height, 14px font) so it aligns inside forms; `searchable` defaults to on when there are more than six options.
- The component provides the dark skeuomorphic look, a portalled panel that never clips, WAI-ARIA listbox keyboard support (arrows, Home/End, Enter, Escape, type-ahead, search box), disabled options, badges, `invalid` error styling, and reduced-motion behavior. Do not rebuild these behaviors per screen.
- Works with plain `useState` and with React Hook Form via `<Controller>`; the `name` prop renders a hidden input for plain HTML forms. See [frontend](../frontend/frontend.md#components-and-rendering) for usage examples and [projectDesign](../design/projectDesign.md#dropdown) for the full spec.
- ESLint enforces this rule: `no-restricted-syntax` in `frontend/eslint.config.mjs` fails the build on any `<select>` outside `select.tsx` with the message "Use <Select> from @/components/surface/select — native <select> is not allowed (docs/process/rules.md)".
- Use dropdowns only for genuinely selectable lists. Binary settings use `Toggle`; 2–4 exclusive filters use `SegmentedControl` (for example the status filter on the employees page).

## Pull request checklist

- [ ] Scope matches the authorized task and relevant docs were read.
- [ ] Behavior, API, schema, and UX changes are described with useful examples.
- [ ] Pending decisions and any docs/code conflict received owner resolution.
- [ ] Tenant, ownership, role, and inactive-account checks are covered.
- [ ] Validation, error, loading, and empty states work where applicable.
- [ ] Meaningful tests, lint, typecheck, and formatting checks (`npm.cmd run format:check`) passed; exact commands/results are reported.
- [ ] Relevant docs and safe environment templates are updated.
- [ ] `docs/product/project-documentation.md` affected feature section, task log, and current state where needed are updated.
- [ ] `CHANGELOG.md` records this task under `Unreleased`, or under the dated version during release preparation.
- [ ] Dependencies are justified; lockfiles are committed when dependencies change.
- [ ] Migrations are additive and rollback/data impact is explained.
- [ ] No secrets or real personal data are included.
- [ ] Accessibility, mobile layout, and dark mode were checked for UI changes.
- [ ] Reviewer concerns are resolved; deployment/recovery implications are clear.

## Definition of done

A feature is done when it meets documented acceptance criteria, respects company isolation and permissions, includes meaningful passing tests, passes required checks, has accurate docs, and receives authorized review before merge. **Every task also requires an updated [living developer reference](../product/project-documentation.md), including its task log and affected feature section, and an updated [changelog](../../CHANGELOG.md).** Update current state when necessary. A release is done only after authorized deployment, migrations, smoke tests, and monitoring checks succeed. "Implemented locally," "merged," and "deployed" must be reported as different states.

For Phase 0, completion means the requested Markdown and `.gitignore` exist, links/structure/decisions are checked, no application scaffolding or secrets are introduced, the documentation is committed, and the authorized private GitHub repository plus `main` and `dev` are published. Any missing GitHub access must be reported explicitly.
