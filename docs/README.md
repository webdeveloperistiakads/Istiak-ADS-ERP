# Documentation index

All project documentation for Istiak Ads Management, grouped by purpose. Start with
[process/Agents.md](process/Agents.md) for the required reading order.

Last updated: 2026-11-21

```text
docs/
├── process/            How we work: agent guide, Git workflow, contribution rules
├── product/            What we build: vision/scope, repo structure, living documentation
├── design/             Visual design system, contrast report, design reference files
├── frontend/           Frontend source of truth, architecture, Phase 8 spec
├── backend/            Django backend plan, live API contract, third-party integrations
├── qa/                 QA checklist, verification reports and screenshot evidence
└── archive/laravel/    Superseded Laravel-era designs (historical only)
```

## process/

| File | Purpose |
| --- | --- |
| [Agents.md](process/Agents.md) | Shared operating guide and reading order for every AI coding agent |
| [Branching.md](process/Branching.md) | Branch names, pull requests, releases and hotfixes |
| [rules.md](process/rules.md) | Mandatory contribution, security and UI rules |

## product/

| File | Purpose |
| --- | --- |
| [Project.md](product/Project.md) | Product vision, roles, scope and phase roadmap |
| [Structure.md](product/Structure.md) | Monorepo layout, ownership boundaries and naming |
| [project-documentation.md](product/project-documentation.md) | Living record of what exists, setup, features and the task log (update every task) |

## design/

| File | Purpose |
| --- | --- |
| [projectDesign.md](design/projectDesign.md) | Product design system (frontend parts superseded by the frontend build plan) |
| [contrast-report.md](design/contrast-report.md) | Phase 1 colour-contrast measurements |
| [reference/](design/reference/) | Design HTML references; the design PDF is kept locally and not committed |

## frontend/

| File | Purpose |
| --- | --- |
| [frontend-build-plan.md](frontend/frontend-build-plan.md) | **Source of truth** for the frontend: tokens, components, routes, rules |
| [frontend.md](frontend/frontend.md) | Original frontend architecture (partly superseded) |
| [phase-8-spec.md](frontend/phase-8-spec.md) | Phase 8 build-ready frontend contract |

## backend/

| File | Purpose |
| --- | --- |
| [backend-plan.md](backend/backend-plan.md) | Python/Django backend plan: stack, schema, phases B1-B13 |
| [api-contract.md](backend/api-contract.md) | Live API contract shared by the frontend adapter and backend |
| [integrations/stellar-rams.md](backend/integrations/stellar-rams.md) | Stellar RAMS attendance-machine API notes |

## qa/

| File | Purpose |
| --- | --- |
| [qa-checklist.md](qa/qa-checklist.md) | Frontend QA checklist and final acceptance results |
| [final-check.md](qa/final-check.md) | Final end-to-end browser verification (18 Nov 2026) |
| [phase-8-verification.md](qa/phase-8-verification.md) | Phase 8 completion evidence |
| [iris-ui-verification.md](qa/iris-ui-verification.md) | Iris chat UI verification (B16-5) |
| [api-contract-check.md](qa/api-contract-check.md) | B14 API contract vs code route check |
| [screenshots/](qa/screenshots/) | Screenshot and JSON evidence referenced by the reports above |

## archive/laravel/

Superseded by [backend/backend-plan.md](backend/backend-plan.md); kept for history only.

| File | Purpose |
| --- | --- |
| [backend.md](archive/laravel/backend.md) | Laravel 12 API architecture |
| [Database.md](archive/laravel/Database.md) | Laravel-era PostgreSQL schema design |
| [Server.md](archive/laravel/Server.md) | Docker/cPanel runtime and deployment plan |

## Adding a document

Put new files in the folder that matches their purpose, add a row to this index, and use
relative links. Scripts that write evidence (for example `frontend/scripts/verify-*.mjs`)
save screenshots under `qa/screenshots/`.
