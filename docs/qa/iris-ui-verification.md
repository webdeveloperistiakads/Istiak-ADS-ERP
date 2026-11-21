# B16-5 verification

Iris history and the redesigned chat workspace were verified against the local worktree database on 2026-11-19.

- Backend: 221 affected tests passed (`test_assistant`, `test_assistant_accept`, `test_assistant_voice`, `test_access_sweep`). Ruff check and format check passed across 218 Python files; `makemigrations --check` reported no changes.
- Frontend: 475 tests across 45 files passed. TypeScript and ESLint passed.
- UI tests cover date groups, title search, rename validation/cancellation, pin/unpin, delete confirmation/reset, optimistic rollback, menu dismissal, mobile Escape handling, Enter/Shift+Enter/IME, safe Markdown/Bangla, scroll behavior, and stopped/failed stream follow-ups.
- Live: real `create_admin` account in the worktree database; password supplied with `ADMIN_PASSWORD`; authenticator verified using `pyotp`.
- Servers: Django `127.0.0.1:8002`; Next `127.0.0.1:3002`, with `NEXT_PUBLIC_API_MODE=http` and `DJANGO_DEV_ORIGIN=http://127.0.0.1:8002`.
- Browser flow: create three streamed chats, rename and pin one, delete the open third chat, search, refresh, and confirm persistence. Mobile drawer, menu, inline rename, composer bounds and horizontal overflow checks passed. No browser errors. Machine-readable evidence: [live-result.json](screenshots/iris-ui-v2/live-result.json).
- Screenshots: empty new chat, streamed answer, menu, and inline rename at both 1440 and 390 pixels in [screenshots/iris-ui-v2](screenshots/iris-ui-v2).

| State | Desktop (1440) | Phone (390) |
| --- | --- | --- |
| Empty new chat | [View](screenshots/iris-ui-v2/1440-empty.png) | [View](screenshots/iris-ui-v2/390-empty.png) |
| Streamed answer | [View](screenshots/iris-ui-v2/1440-answer.png) | [View](screenshots/iris-ui-v2/390-answer.png) |
| Chat menu | [View](screenshots/iris-ui-v2/1440-menu.png) | [View](screenshots/iris-ui-v2/390-menu.png) |
| Inline rename | [View](screenshots/iris-ui-v2/1440-rename.png) | [View](screenshots/iris-ui-v2/390-rename.png) |

To reproduce, start the isolated servers and run `node scripts/verify-iris-ui.mjs` from `frontend`. The script expects a disposable admin's credentials in `%TEMP%/iris-b16-5-credentials.json`, completes TOTP using the worktree Python environment, and resets only that account's chat history. Credentials are never written to the evidence or repository.
