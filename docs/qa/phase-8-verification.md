# Phase 8 completion evidence

Verified on 2026-11-14 on `feature/frontend-phase-8`. No merge, PR or deployment.

## Starting state

`git fetch origin` succeeded. HEAD and origin were identical at `7791474`.
Commits after `1dbe5d0`, oldest first:

| Commit | Existing item |
| --- | --- |
| `6b4deb8` | Stage 1 review fixes |
| `8c36950` | C-1/C-2 Paid Leave and calendars |
| `577e9d9` | C-12 Meeting Zone |
| `35b4e8a` | C-13 Lunch Zone |
| `b330328` | C-9 eight backup codes |
| `7791474` | C-6/C-7 shared complaints and statuses |

C-13 and C-9 were already committed and pushed. There were no unpublished local commits.
jsPDF was already pinned to `4.2.1` in both manifest and lockfile; no install was needed.

Modified files at handoff:

```text
CHANGELOG.md
docs/product/project-documentation.md
frontend/package-lock.json
frontend/package.json
frontend/src/components/shell/sidebar.tsx
frontend/src/features/admin-c/reports-screen.tsx
frontend/src/features/me/report-screen.tsx
frontend/src/lib/api/me-types.ts
frontend/src/lib/api/mock/me-store.ts
frontend/src/lib/api/mock/mock-adapter.ts
frontend/src/lib/api/mock/phase6.test.ts
frontend/src/lib/api/mock/phase8-kpi.test.ts
frontend/src/lib/api/mock/phase8-meetings.test.ts
frontend/src/lib/api/mock/phase8-store.ts
frontend/src/lib/api/phase8-types.ts
frontend/src/lib/api/types.ts
frontend/src/lib/logic/me.ts
frontend/src/lib/logic/time.ts
frontend/src/lib/schemas/me.ts
frontend/src/messages/en.json
```

Untracked files at handoff:

```text
frontend/src/components/shell/liquid-sidebar-indicator.tsx
frontend/src/components/shell/sidebar-indicator.css
frontend/src/components/shell/sidebar-motion.test.ts
frontend/src/components/shell/sidebar-motion.ts
frontend/src/components/surface/report-view.tsx
frontend/src/lib/api/mock/data/phase8-reports.ts
frontend/src/lib/api/mock/phase8-reports.test.ts
frontend/src/lib/api/mock/report-store.ts
frontend/src/lib/hooks/use-reports.ts
frontend/src/lib/logic/reports.ts
frontend/src/lib/reports/pdf-content.ts
frontend/src/lib/reports/pdf-render.ts
frontend/src/lib/schemas/reports.ts
```

The report work was continued and committed as C-3. Sidebar source files and their original documentation hunks remain uncommitted.
No reset, stash, checkout restoration, clean or file deletion was used.

## Delivered items

| Item | Behavior | Routes | Commit |
| --- | --- | --- | --- |
| C-3 | Editable daily lists, automatic time, locked snapshot, history/admin views and real PDFs | `/me/daily-report/`, `/admin/daily-reports/` | `e4c43d0` |
| C-4 | Reviewed editable weekly/monthly summaries, coverage and stale-source guards, notifications and PDFs | Same report routes, Weekly/Monthly tabs | `ed58d3e` |
| C-14 | Derived v1 scores, public ranks/coverage, private inputs, formula panel and company analytics | Both leaderboards/dashboards; `/admin/ai-reports/` | `d5798ac` |
| C-15 | Final QA fixes, Unicode PDF rendering, report-ID links, snapshot regression and documentation | Report/meeting/productivity views and docs | Completion commit in branch history |

## Checks

Starting baseline: 20 test files, 289 tests passing, including the existing uncommitted C-3/sidebar tests.
Final: 22 test files, 306 tests passing.
These workspace counts include the six preserved, uncommitted sidebar-motion tests.

The final required order passed: `npm.cmd run build` (42 static pages), `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd test`.
UTF-8 decoding, absence of BOMs, changed TypeScript line lengths and `git diff --check` pass.

The first sandboxed build could not fetch Inter from Google Fonts. The approved retry succeeded; subsequent cached builds passed.
One concurrent test run timed out while Chromium was active. Reusing a source snapshot per leaderboard calculation removed repeated storage reads;
the full suite then passed in 11.8 seconds without increasing timeouts.

## Browser acceptance

Installed Chromium, driven through CDP against the static export at `127.0.0.1:4328`, with isolated temporary profiles.
Both 1440px and 390px passed all three workflows. The script's final assertion found no runtime or console errors.

| User | Verified actions at both widths |
| --- | --- |
| Rahim | Two leave applications; meeting entry; start break, refresh and stop; create Today/Upcoming tasks and complete one; daily autofill, submission and PDF; edit/review/submit weekly draft and PDF; complaint with username mention and Hide my name; notifications/mark read; productivity inputs; PL on own calendar |
| Sadia | Approve leave and reject another with reason; PL in admin calendar; end an active break with reason; approve/reject KPI candidates; set complaint progress/validity; view Rahim's daily and weekly reports and download PDFs; productivity leaderboard |
| Ayesha | Temporary login, welcome, new password, authenticator confirmation, exactly eight displayed codes, save confirmation and dashboard |

Additional browser coverage verified monthly draft editing/submission and an actual monthly PDF, admin period views and derived AI analytics.
Daily PDFs with Bangla text were 357,237 bytes; weekly PDFs were 273,197 bytes. All checked files existed and began with `%PDF-`.
An earlier monthly PDF check produced a 275,741-byte file. Sizes vary with report contents and generated timestamps.

Screenshots and downloads from the final acceptance run remain in:
`C:/Users/User/AppData/Local/Temp/istiak-8a-browser-I9yfEU/`.
The source-only optimization after that run started preserves scores; the final unit/access suite verifies the optimized selectors.

## PDF bundle and specification reconciliation

- jsPDF `4.2.1` is the sole new direct dependency, with its lockfile. The main exported chunk is 418,741 bytes raw / 133,264 bytes gzip.
  `import("jspdf")` occurs only in the interaction-triggered PDF helper. Library code is excluded from initial page loading.
- The owner explicitly replaced the spec's original dependency-free PDF proposal and filename with jsPDF and
  `IstiakAds_DailyReport_<username>_<YYYY-MM-DD>.pdf`.
- Submission locks the snapshot before downloading, following the owner's requested sequence. A failed download can be retried from the locked report.
- Latin text stays selectable. Unicode lines use browser font shaping and are embedded as images; they remain visible but are not selectable text.
- Mock summaries are generated on demand. No background scheduler, external AI, backend or real TOTP provisioning was added.
- Stale period drafts require regeneration with confirmation; incomplete coverage requires explicit acknowledgement.
- PDF bytes are generated locally from authorized report snapshots rather than through a separate mock download endpoint.
- Today's unfinished activity is excluded from period rankings. Previous matching periods and all available history use the same scorer.
