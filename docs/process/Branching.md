# Branching, pull requests, and releases

This document defines the Git workflow for Istiak Ads Management, including branch names, integration, production hotfixes, releases, and developer onboarding. It applies to humans and agents; documentation-only tasks follow the same workflow as application changes.

Last updated: 2026-10-17

## Table of contents

- [Branch types](#branch-types)
- [Branch lifecycle and synchronization](#branch-lifecycle-and-synchronization)
- [Pull request rules](#pull-request-rules)
- [Releases and hotfixes](#releases-and-hotfixes)
- [Flow diagram](#flow-diagram)
- [GitHub protection setup](#github-protection-setup)
- [Command cheat sheet](#command-cheat-sheet)
- [First day for a new developer](#first-day-for-a-new-developer)
- [Initial setup exceptions](#initial-setup-exceptions)

## Branch types

| Branch | Start from | Purpose / destination |
| --- | --- | --- |
| `main` | Permanent | Production history; always deployable. Receives only release merges from `dev` or urgent fixes from `hotfix/*`. |
| `dev` | Permanent | Integration branch; all ordinary task work merges here first. |
| `feature/<description>` | `dev` | New feature, e.g. `feature/employee-crud` |
| `fix/<description>` | `dev` | Bug fix for integration work |
| `hotfix/<description>` | `main` | Urgent production repair; merge into **both** `main` and `dev` |
| `docs/<description>` | `dev` | Documentation-only work |
| `refactor/<description>` | `dev` | Internal restructuring without intended behavior change |
| `chore/<description>` | `dev` | Maintenance, configuration, or dependency work |
| `test/<description>` | `dev` | Test coverage or test infrastructure |

Temporary names use `<type>/<short-kebab-description>`, lowercase words separated by hyphens. An issue number is optional in the name: `feature/12-employee-crud`. Link the issue in the PR regardless of whether the number appears in the branch name. Do not reuse a completed task branch.

## Branch lifecycle and synchronization

One task per branch. Create it from an up-to-date `dev` (from `main` for hotfixes), keep commits focused, and aim to merge within a few working days. Split larger work into reviewable tasks rather than keeping a long-lived private integration branch.

**Use merge, not rebase, to synchronize published task branches.** Fetch and merge `origin/dev` into the task branch regularly and before final checks. Hotfix branches synchronize with `origin/main`. This preserves published history and requires no force-push. Resolve conflicts deliberately and rerun affected checks after synchronization.

Delete a temporary branch locally and remotely after its work is integrated; retain a hotfix branch until both destination merges are verified. Squash merging can leave the original branch tip outside `dev` ancestry: confirm the PR is merged and no unique work remains before using GitHub's Delete branch action or a deliberate local `git branch -D <completed-branch>`. Never force-delete unverified work. Keep `main` and `dev` permanently.

Direct pushes to `main` and `dev` are forbidden. Force-pushing shared or published branches is forbidden. Fast-forward-only pulls prevent accidentally creating integration commits on a local permanent branch. If local and remote histories diverge, inspect and resolve through the documented workflow; do not reset or rewrite shared history.

## Pull request rules

- Ordinary task PRs target `dev`; hotfix and release exceptions are below.
- Fill [the PR template](../../.github/pull_request_template.md), link the relevant issue, explain behavior and validation, and include screenshots for UI changes using synthetic data. For documentation-only work, mark UI/test items not applicable with a reason.
- All applicable checks must pass, discussions must be resolved, and the branch must include current target changes. CI is not built in Phase 0: report manual documentation checks and never describe nonexistent checks as passing.
- Once there is more than one developer, require at least **one approval from someone other than the author**. While there is one developer, the owner may self-review and merge a PR; agents cannot supply owner approval. Keep PRs required in solo mode, with approval count disabled until another reviewer is available.
- **Squash merge ordinary task PRs into `dev`**, with a Conventional Commit squash title. Delete the branch afterward.
- **Merge `dev` → `main` release PRs with a merge commit, never squash or rebase.** Preserve release ancestry between the permanent branches.
- Merge hotfix PRs into `main` and `dev` with merge commits to preserve the same repair commits in both histories. A release-ancestry synchronization PR from `main` back to `dev` also uses a merge commit; it introduces no independent feature work.

Normal PRs require issues. The owner explicitly waived PR tooling and issue creation for this initial setup task only; record that exception in the task log.

## Releases and hotfixes

Use semantic version tags on `main`: `vMAJOR.MINOR.PATCH`, for example `v0.1.0`, `v0.2.0`, or `v0.2.1`. During `0.x`, minor releases may change unstable interfaces; document breaking changes explicitly. After `1.0.0`, increment major for incompatible public contract changes, minor for backward-compatible features, and patch for fixes.

1. Prepare release notes on a `chore/<release-description>` branch from `dev`. Move relevant entries from [CHANGELOG.md](../../CHANGELOG.md)'s `Unreleased` section into a dated version section, leaving `Unreleased` in place. Merge that PR into `dev` normally.
2. Open a release PR from `dev` to `main`, validate deployability, and obtain the required review. Merge using a merge commit.
3. Tag the actual release commit on `main` with an annotated tag, for example `git tag -a v0.1.0 -m "Release v0.1.0"`, and push that specific tag with `git push origin v0.1.0`. Never move a published tag.
4. Synchronize release ancestry back into `dev` through a reviewed `main` → `dev` merge PR when necessary. Do not squash permanent branch history. Application deployment is a separate owner-authorized action; a tag alone does not mean deployment happened.

For urgent production issues, branch `hotfix/<description>` from updated `main`, make the smallest tested repair, and update the living docs/task log and changelog. Open a PR into `main`, merge with a merge commit, and issue the appropriate patch tag after release-note preparation. Open a second PR from the **same hotfix branch** into `dev` and merge with a merge commit. Handle conflicts without rewriting the production repair; verify both merges before deletion. A later `main` → `dev` synchronization PR brings over any release-only metadata still missing.

This documentation task creates no version tag: its changes remain under `Unreleased` until the owner authorizes a release version.

## Flow diagram

This gitGraph shows integration destinations and the hotfix path. The ordinary task integration edge is schematic: use squash merge in GitHub even though the graph displays a merge connection.

```mermaid
gitGraph
    commit id: "production baseline"
    branch dev
    checkout dev
    branch feature/employee-crud
    commit id: "task work"
    checkout dev
    merge feature/employee-crud id: "task PR (squash)"
    checkout main
    merge dev id: "release merge" tag: "v0.1.0"
    branch hotfix/login-fix
    commit id: "urgent repair"
    checkout main
    merge hotfix/login-fix id: "production hotfix" tag: "v0.1.1"
    checkout dev
    merge hotfix/login-fix id: "same repair into dev"
    merge main id: "release ancestry sync"
```

## GitHub protection setup

These are recommended owner-applied settings, not configuration installed by these documents. Check private-repository plan support first; if unavailable, document the limitation and enforce the workflow manually. See [GitHub's protection instructions](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/managing-a-branch-protection-rule).

1. Open the repository's **Settings → Branches → Add classic branch protection rule**. Enter the exact branch name `main`.
2. Enable **Require a pull request before merging** and conversation resolution. Once a second developer joins, require one approval and dismiss stale approvals after changes; keep approval requirements off while no independent reviewer exists.
3. After CI jobs exist and have run, select their actual names as required status checks and require up-to-date branches. Until then, use recorded manual checks; do not require imaginary job names.
4. Keep force pushes and deletions disabled. Enable **Do not allow bypassing the above settings**. Do not enable **Require linear history**, because releases and hotfixes need merge commits.
5. Save the rule; repeat for `dev` with the same baseline. Keep linear history off there too, since hotfix and release-ancestry merges are intentional exceptions to ordinary squash integration.
6. In **Settings → General → Pull Requests**, allow both squash merging and merge commits; disable rebase merging to match this workflow. Select the correct method per destination. GitHub's [merge-method documentation](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/about-merge-methods-on-github) explains these distinct methods.
7. Verify a task PR targets `dev` and a release PR uses `dev` → `main`. Classic protection does not itself restrict source branch names or enforce destination-specific merge methods; review these manually until separately authorized automation/rules are added. Never claim those checks are automatic.
8. Test enforcement using a harmless PR. Do not weaken protection to complete a task; if repository rules block an authorized setup push, report the exact rejection to the owner.

## Command cheat sheet

Replace the clone URL with the owner's confirmed repository URL; `<repository-url>` is a placeholder, not a command to run unchanged. Commands assume Git is installed and origin points to the intended repository.

```bash
git clone <repository-url>
cd <cloned-directory>
git fetch origin
git switch dev
git pull --ff-only origin dev
git switch -c feature/12-employee-crud

# Work in small steps; update living docs and changelog; run relevant checks.
git status --short
git add docs/product/project-documentation.md CHANGELOG.md
# Stage other intended task files explicitly, then inspect everything staged.
git diff --cached --check
git diff --cached
git commit -m "feat(employees): add employee management"
git push -u origin feature/12-employee-crud

# If authenticated GitHub CLI is available:
gh pr create --base dev --head feature/12-employee-crud --web
# Otherwise open GitHub → Pull requests → New pull request.

# Synchronize while on the task branch; no force-push or rebase.
git fetch origin
git merge origin/dev
# Resolve conflicts if present, rerun checks, commit resolutions, then:
git push
```

Fill the PR template and link the issue in either interface. After merge, fetch, switch to `dev`, and pull with `--ff-only`; verify integration before deleting the task branch. Do not blindly run deletion examples against unmerged work.

## First day for a new developer

1. Obtain repository access and confirm the clone URL with the owner. Configure Git name/email and the account's required authentication; never share credentials.
2. Read [Agents](Agents.md), [rules](rules.md), [Project](../product/Project.md), this workflow, and [the living developer documentation](../product/project-documentation.md). Continue with the reading matrix for your assigned task.
3. Inspect the current state and setup section. There is no runnable application in Phase 0; do not install packages or scaffold a framework just to onboard.
4. Review the assigned issue, acceptance criteria, and pending decisions with the owner as needed. Create the correct temporary branch from updated `dev`.
5. Make a small change, validate it, update the affected feature section, task log, and changelog, then open a PR to `dev`. Request an independent review when another developer is available.

## Initial setup exceptions

The first documentation foundation was explicitly authorized directly on `main`, with `dev` created from it. For the follow-up branching/documentation setup only, the owner authorizes branch `docs/branching-and-dev-docs` from `dev`, a branch push, a local `--no-ff` merge into `dev` if GitHub CLI is unavailable, a `dev` push, and a fast-forward or merge into `main` followed by a push. This narrow exception overrides ordinary PR/squash/direct-push requirements for that task only. It does not authorize force-pushes, bypassing GitHub protection, or changing remotes. If a push fails, stop Git publication and report the exact error.
