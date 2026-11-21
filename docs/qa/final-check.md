# Final browser verification

Date: 2026-11-18. Branch: `feature/final-check`.

Playwright ran from a temporary Python venv with pyotp, at 1440 x 1000 and 390 x 1000. The backend used a newly migrated/seeded SQLite file under the temporary run folder on port 8001; the HTTP frontend used port 3001 and a separate `.next-final-check` cache. A temporary middleware asserted the database path on every request and marked responses; the harness checked this marker before authentication and on mutations. Existing servers on 8000/3000 were left running.

After a 429, only the temporary runner read raised limits from process environment variables. Production throttle code was unchanged. Attendance fixtures on Nov 15-17 allowed separate immutable report/meeting scenarios per viewport; Ayesha alone was reset in the test database to repeat first-login on the phone. No real database was seeded or flushed.

## Final screen results

The last verified result after any fix/retry is shown. Earlier rate-limit hits and harness selector/TOTP timing retries are not counted as remaining product failures.

### Sadia (admin)

| Screen / action | Desktop 1440 | Phone 390 |
| --- | --- | --- |
| dashboard | PASS | PASS |
| employees | PASS | PASS |
| employee edit | PASS | PASS |
| departments | PASS | PASS |
| roles | PASS | PASS |
| attendance | PASS | PASS |
| leave | PASS | PASS |
| overtime | PASS | PASS |
| tasks read only | PASS | PASS |
| KPI rules | PASS | PASS |
| points | PASS | PASS |
| salary | PASS | PASS |
| salary breakdown | PASS | PASS |
| reports and AI summaries | PASS | PASS |
| AI team reports | PASS | PASS |
| leaderboards | PASS | PASS |
| complaints | PASS | PASS |
| settings | PASS | PASS |
| employee edit save | PASS | PASS |
| leave decision | PASS | PASS |
| overtime decision | PASS | PASS |
| KPI approve list decision | PASS | PASS |
| manual point | PASS | PASS |
| increment | PASS | PASS |
| complaint reply and status | PASS | PASS |
| settings save | PASS | PASS |
| change authenticator with backup code | PASS | PASS |
| notifications | PASS | PASS |
| logout | PASS | PASS |
| employees open | PASS | PASS |
| phone More navigation | Not applicable | PASS |

### Rahim (employee)

| Screen / action | Desktop 1440 | Phone 390 |
| --- | --- | --- |
| dashboard | PASS | PASS |
| tasks | PASS | PASS |
| attendance calendar | PASS | PASS |
| leave | PASS | PASS |
| Lunch Zone | PASS | PASS |
| meeting log | PASS | PASS |
| daily and weekly reports | PASS | PASS |
| complaints | PASS | PASS |
| points | PASS | PASS |
| salary | PASS | PASS |
| leaderboards | PASS | PASS |
| profile | PASS | PASS |
| task add and status | PASS | PASS |
| leave apply | PASS | PASS |
| Lunch Zone start lock stop | PASS | PASS |
| meeting log save | PASS | PASS |
| daily report submit and PDF download | PASS | PASS |
| weekly report review submit PDF | PASS | PASS |
| complaint with @tag | PASS | PASS |
| change authenticator with backup code | PASS | PASS |
| notifications | PASS | PASS |
| logout | PASS | PASS |

### Ayesha (first login)

| Screen / action | Desktop 1440 | Phone 390 |
| --- | --- | --- |
| first login new password | PASS | PASS |
| first login QR | PASS | PASS |
| first login authenticator code | PASS | PASS |
| first login eight backup codes and finish | PASS | PASS |
| first login dashboard | PASS | PASS |
| first login logout | PASS | PASS |

## Bugs fixed and regression coverage

- Demo login UI and mock modules: production always selects HTTP; development HTTP never evaluates the mock adapter or renders the demo card. Policy/import-laziness tests and live HTTP login checks cover this.
- Concurrent logout: Django SessionInterrupted becomes a contract 401 without exposing the in-flight response; query/mutation 401s reset client session state for the existing login redirect. Backend deletion-race and frontend redirect tests cover this.
- Empty sync time: renders an em dash instead of `12:undefined AM`; formatter regression test.
- Stored weekly/monthly AI team-report prose was not rendered by the AI page; it now renders the latest matching stored report, highlights and attention. Stored daily AI summaries were also missing from the modern admin report dialog and are now displayed. Rendering tests cover selection and unavailable states.
- Some HTTP screens still used the frozen mock day/month; their legacy clock aliases now follow live Dhaka time in HTTP/production. A year-boundary regression test covers this.
- KPI approval sent the UI command id in the body and received 422. The HTTP adapter now sends only status/reason; transport regression includes a command carrying an id.
- Simultaneous SQLite read-then-write transactions produced database-locked 500s. SQLite alone now uses IMMEDIATE transactions; a two-connection file-backed concurrency regression and browser action retries passed.
- The development proxy could time out while a submitted daily report waited for its optional summary. Its deadline now exceeds the backend 120-second summary timeout; dev/static-export configuration regression and real PDF submission/download checks passed.

## Browser and artifact evidence

Final functional checks: 117 PASS, 0 remaining screen/action FAIL. No JavaScript page crashes were observed after fixes. Initial HTTP 500s from SQLite locking and the proxy deadline were reproduced, fixed and retested; expected 401/422 responses were excluded from crash counts. Daily and weekly PDF downloads at both widths had valid %PDF headers. Authenticator changes used backup codes and produced eight replacement codes. The HTTP login had no demo box and no mock session-storage keys.

Development Google Fonts fetches were blocked in the environment, so the fallback font rendered. No deployment or production build was performed.

## Real database verification limitation

**The required unchanged-file check did not pass.** `backend/db.sqlite3` stayed 1,785,856 bytes, but its modification timestamp and SHA-256 changed from the initial baseline while the user-owned 8000/3000 servers were running. The source of that change was not established. The baseline was not reset, the real file was not restored or altered to hide the mismatch, and the original servers were not stopped. Test runners asserted their temporary database path, and checked QA markers were absent from a read-only inspection of the real ledger. All browser mutations after adding the response guard also verified the isolated-backend marker.

## Final checks and cleanup

Frontend: 40 files / 446 tests passed; full lint and typecheck passed. Backend affected tests: 189 passed; Ruff check and format check passed (204 files formatted).

Only the QA servers were stopped; ports 8001 and 3001 have no listeners. The original servers on 8000 and 3000 remain running. The temporary QA folder (including its SQLite databases, venv, credentials, browser artifacts and scripts) and isolated Next cache were deleted. The real database size still matches the original baseline, but its timestamp/hash do not; the unchanged-file requirement remains failed, with the source unconfirmed.
