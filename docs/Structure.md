# Planned repository structure and naming

This document maps the planned monorepo and assigns responsibility to each directory. Trees below are design targets for later phases, not a claim that applications or infrastructure already exist; Phase 0 creates only documentation, root pointers, README, and ignore rules.

Last updated: 2026-10-17

## Table of contents

- [Monorepo](#monorepo)
- [Documentation and collaboration files](#documentation-and-collaboration-files)
- [Frontend tree](#frontend-tree)
- [Backend tree](#backend-tree)
- [Ownership boundaries](#ownership-boundaries)
- [Naming conventions](#naming-conventions)

## Monorepo

```text
istiak-ads-management/
├── frontend/                       # Next.js static export
├── backend/                        # Later: Laravel 12 API
├── sync-tool/                      # Phase 2: office PC fingerprint sync tool
├── desktop-agent/                  # Phase 5: separate desktop activity agent
├── ai-service/                     # Possible future FastAPI (not in an approved phase)
├── docker/                         # Later: local development only
│   ├── nginx/local.conf
│   ├── php/Dockerfile
│   └── frontend/Dockerfile
├── deploy/
│   └── cpanel/                     # Later: .htaccess rules and deployment notes
├── docs/
│   ├── Project.md
│   ├── frontend.md
│   ├── backend.md
│   ├── projectDesign.md
│   ├── rules.md
│   ├── Structure.md
│   ├── Agents.md
│   ├── Database.md
│   ├── Server.md
│   ├── Branching.md
│   └── project-documentation.md
├── .github/
│   ├── pull_request_template.md
│   ├── ISSUE_TEMPLATE/
│   │   ├── feature_request.md
│   │   └── bug_report.md
│   └── workflows/ci.yml            # Later: lint/test workflow
├── compose.yaml                    # Later: local services only
├── .env.example                    # Later: Compose-only configuration template
├── .gitattributes                  # Preserve existing repository settings
├── .gitignore
├── AGENTS.md
├── CLAUDE.md
├── CHANGELOG.md
└── README.md
```

Do not create empty application directories just to match a diagram. Runtime files, scripts, tests, and environment templates should appear with the implementation that needs them.

## Documentation and collaboration files

| File | Responsibility |
| --- | --- |
| [Branching.md](Branching.md) | Permanent/temporary branches, PR and release policy, protection setup, first-day onboarding |
| [project-documentation.md](project-documentation.md) | Living current state, setup status, per-feature implementation references, newest-first task log |
| [CHANGELOG.md](../CHANGELOG.md) | Keep a Changelog entries under Unreleased and future dated semantic versions |
| [PR template](../.github/pull_request_template.md) | Summary, type, linked issue, validation, screenshots, delivery checklist |
| [Feature request](../.github/ISSUE_TEMPLATE/feature_request.md) | Proposed problem, scope, acceptance criteria, data/permission implications |
| [Bug report](../.github/ISSUE_TEMPLATE/bug_report.md) | Reproduction, expected/actual behavior, environment, redacted evidence |

These files exist in Phase 0. Every task updates the living feature reference/task log and changelog; see [rules](rules.md) and [Agents](Agents.md). Application trees and CI configuration below remain planned.

## Frontend tree

```text
frontend/
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx                 # Client redirect using verified identity
│   │   ├── globals.css              # Design tokens from projectDesign.md
│   │   ├── providers.tsx
│   │   ├── not-found.tsx
│   │   ├── (auth)/
│   │   │   ├── layout.tsx
│   │   │   ├── login/page.tsx
│   │   │   ├── first-login/
│   │   │   │   ├── password/page.tsx
│   │   │   │   └── security-questions/page.tsx
│   │   │   └── forgot-password/page.tsx
│   │   ├── (admin)/
│   │   │   ├── layout.tsx
│   │   │   └── admin/
│   │   │       ├── page.tsx
│   │   │       ├── employees/
│   │   │       │   ├── page.tsx
│   │   │       │   ├── new/page.tsx
│   │   │       │   ├── view/page.tsx    # ?id= query parameter (static export)
│   │   │       │   └── edit/page.tsx    # ?id= query parameter
│   │   │       ├── departments/page.tsx
│   │   │       └── designations/page.tsx
│   │   └── (employee)/
│   │       ├── layout.tsx
│   │       └── employee/page.tsx
│   ├── components/
│   │   ├── ui/                     # shadcn primitives
│   │   └── layout/                 # Sidebar, top bar, role shells, route guards
│   ├── features/
│   │   ├── auth/                   # Login, onboarding, recovery
│   │   ├── dashboard/
│   │   ├── employees/
│   │   │   ├── components/
│   │   │   ├── hooks/
│   │   │   ├── api.ts
│   │   │   ├── schemas.ts
│   │   │   └── types.ts
│   │   ├── departments/
│   │   └── designations/           # Same feature conventions as employees
│   ├── hooks/                      # Shared non-feature hooks
│   ├── lib/
│   │   ├── api/
│   │   │   ├── types.ts            # API interface and shared contracts
│   │   │   ├── client.ts           # Adapter selection by NEXT_PUBLIC_API_MODE
│   │   │   ├── live/               # Fetch wrapper for Laravel
│   │   │   ├── mock/               # Synthetic data, latency, simulated errors
│   │   │   └── api-error.ts
│   │   ├── query-client.ts
│   │   ├── i18n.ts
│   │   ├── format.ts
│   │   └── utils.ts
│   ├── messages/en.json
│   └── types/                      # Shared contracts, no duplicated feature types
├── public/                         # Logo, favicon
├── tests/                          # Browser and cross-feature tests
├── .env.example
├── components.json                 # shadcn configuration
├── next.config.ts                  # output: 'export', trailingSlash: true
├── tsconfig.json
├── package.json
└── <dependency lockfile>            # Commit one ecosystem's lockfile
```

Only feature code imports from `lib/api` through its `api.ts`; nothing outside `lib/api/mock/` imports mock data. Keep focused component tests next to the component if supported by the chosen runner. Avoid multiple competing test folder conventions. Reserved Next.js files follow the stable version's requirements; verify version-specific configuration when scaffolding.

## Backend tree

```text
backend/
├── app/
│   ├── Actions/
│   │   ├── Auth/
│   │   │   ├── ChangePassword.php
│   │   │   ├── SetSecurityAnswers.php
│   │   │   ├── StartPasswordRecovery.php
│   │   │   ├── VerifyRecoveryAnswers.php
│   │   │   └── ResetRecoveredPassword.php
│   │   └── Employees/
│   │       ├── CreateEmployee.php
│   │       ├── IssueTemporaryPassword.php
│   │       ├── UpdateEmployeeSchedule.php
│   │       └── DeactivateEmployee.php
│   ├── Services/                   # Related orchestration when warranted
│   ├── Http/
│   │   ├── Controllers/Api/V1/
│   │   ├── Requests/Api/V1/
│   │   ├── Resources/Api/V1/
│   │   └── Middleware/
│   │       ├── ResolveTenant.php
│   │       ├── EnsureAccountIsActive.php
│   │       └── EnsureOnboardingComplete.php
│   ├── Models/
│   │   ├── Concerns/BelongsToCompany.php
│   │   ├── Scopes/CompanyScope.php
│   │   ├── Company.php
│   │   ├── User.php
│   │   ├── SecurityQuestion.php
│   │   ├── UserSecurityAnswer.php
│   │   ├── PasswordRecoveryToken.php
│   │   ├── Department.php
│   │   ├── Designation.php
│   │   ├── Employee.php
│   │   └── ActivityLog.php
│   ├── Policies/
│   ├── Events/
│   ├── Listeners/
│   ├── Jobs/
│   ├── Support/Tenancy/TenantContext.php
│   ├── Console/Commands/           # Controlled initial company/admin setup
│   └── Providers/
├── bootstrap/app.php               # Laravel 12 middleware/exception setup
├── bootstrap/providers.php
├── config/                         # auth, permission, database, session, queue, etc.
├── database/
│   ├── migrations/
│   ├── factories/
│   └── seeders/                    # Permissions and security-question catalogs
├── public/index.php
├── resources/                      # Framework assets only; no application UI
├── routes/
│   ├── api.php                     # Versioned v1 groups
│   ├── console.php                 # Scheduler definitions, including queue draining
│   └── web.php                     # Only if required by framework integration
├── storage/                        # Generated/private data; excluded from Git
├── tests/
│   ├── Feature/Api/V1/
│   ├── Feature/Tenancy/
│   ├── Unit/
│   └── Pest.php
├── .env.example
├── artisan
├── composer.json
├── composer.lock
└── phpunit.xml
```

Spatie roles and permissions use package models or reviewed custom extensions as needed for team constraints. Do not invent a parallel RBAC system. Framework-owned tables and published package migrations are documented in [Database](Database.md).

## Ownership boundaries

Frontend owns presentation, accessible interaction, client validation, client-side route guards, and query caching. Backend owns authorization, onboarding enforcement, tenant identity, business calculations (attendance status, point totals, leaderboard), persistence, and authoritative validation. Docker owns local runtime wiring; `deploy/cpanel` owns production hosting rules; docs own agreed behavior. The Phase 2 sync tool and Phase 5 desktop agent are API clients with device credentials and own no business rules. The optional AI service, once approved, owns only its specified AI/analytics API and does not bypass Laravel authorization or independently own employee records.

## Naming conventions

| Area | Convention / example |
| --- | --- |
| Frontend files/folders | kebab-case: `employee-table.tsx`, `security-questions/` |
| React symbols / types | PascalCase: `EmployeeTable`, `EmployeeSummary` |
| JS/TS functions and hooks | camelCase: `formatOfficeHours`, `useEmployees` |
| PHP files/classes | PSR-4 PascalCase: `IssueTemporaryPassword.php` |
| PHP methods | camelCase: `resolveCompany` |
| Database tables/columns | plural snake_case tables; snake_case columns, e.g. `user_security_answers`, `company_id` |
| Database indexes | Explicit short descriptive names within PostgreSQL identifier limits |
| Migrations | Laravel timestamp prefix + snake_case operation |
| API routes | plural kebab-case nouns under `/api/v1`; intentional actions such as `/deactivate` |
| JSON keys / query params | snake_case: `office_start_time`, `per_page` |
| Permission names | dotted action names: `employees.create`, `employees.issue-temporary-password` |
| Environment variables | UPPER_SNAKE_CASE; browser-public values use `NEXT_PUBLIC_` only when safe |
| Documentation | Preserve the exact case-sensitive filenames listed above |

Use string representations of bigint IDs in API/TypeScript contracts. Avoid changing established names independently across UI, API, migrations, and docs.
