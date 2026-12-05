# Release handoff: reusable 5-year backup codes (3 December 2026)

Nothing here has been deployed. Production was not contacted and no production migration was run.

## What changes

- A backup code can be used again and again until its set expires: the same Dhaka date and time
  five calendar years after the set was issued (29 February becomes 28 February). At or after that
  instant it is refused. Using a code neither consumes it nor moves the date.
- A new set (regenerate, reissue, authenticator setup or change) or an admin 2FA reset stops every
  earlier code at once.
- Backup codes work only where they already did: sign-in second step, "Confirm it's you" (still
  with the password) and "Change authenticator". Password, Google Authenticator and the attempt
  limits are unchanged.
- Each successful use writes an audit row `credentials.backup_code_used` (context and set ID, never
  the code).
- Fixed on the way: two simultaneous regenerations on PostgreSQL could leave two working sets; a
  failure while building the regenerate response could replace the codes without showing the new
  ones; one re-check could be spent twice by simultaneous requests.

## Existing codes (no database migration)

Every stored set already has a required issue time (`backup_code_generations.issued_at`), so no
date is invented.

| Existing code | After the update |
| --- | --- |
| Unused, in the user's newest set | Works, reusable, until original issue time + 5 years |
| Already used (`used_at` set) | Stays refused |
| In a replaced or reset set | Stays refused |
| In an older set left unrevoked by the old concurrency fault | Refused: only the newest set counts |

## Verification (3 December 2026)

- Backend, PostgreSQL 13.23, Python 3.12.10, Django 5.1.15, DRF 3.16.1, run in batches: all 1,112
  tests completed across the runs; 1,111 passed, 0 failed, 1 skipped on PostgreSQL (a SQLite-only
  transaction test, which passed on SQLite). This is not one uninterrupted run: two full runs were
  stopped by the system for low memory, and the rest ran separately on the same source. The 6 voice
  tests that failed without voice packages pass with `requirements-dev.txt` (30 of 30 in the file).
- Frontend: 601 of 601 tests, typecheck clean.
- **Live frontend identified:** all 425 pages, scripts, styles and text files on
  `https://team.istiakads.com/` are byte-identical to `release/frontend.zip`
  (SHA-256 `b302e989916c49ed2c10c3489cbe4fd03864dd46c1f7ddaa880d75304b1f3340`, tree `22d3878c`, 2 December).
- **Live API:** `https://team-api.istiakads.com` (health 200, CORS allows
  `https://team.istiakads.com`). `https://team.istiakads.com/api/v1/health` is 404.
- `frontend-team-api.zip` is that live tree plus 16 backup-code source files, so the live
  Fingerprint Devices page and Ask Iris fixes are unchanged.
- That exact ZIP with the patched backend passed a local two-host browser test (authenticator
  sign-in, code reuse, refused and successful regeneration, Fingerprint and Ask Iris pages).
- Upgrade and rollback rehearsed on PostgreSQL 13 from the 2 December backend.
- Not verified: which backend files are on the server. `precheck.py` aborts if the five files
  differ from what it expects.

## Files (`C:\Users\User\Desktop\App-Project\ISTIAK_ADS_Project\Istiak-ADS-ERP\release\backup-codes-2026-12-03\`)

**Both a backend and a frontend upload are needed.** No Pip install, no `.env` change, no
`migrate`, no `collectstatic`.

| ZIP | SHA-256 | Upload to, then Extract |
| --- | --- | --- |
| `backup-codes-tools.zip` | `c65a158244270124bb9479e2658709f75b15bd5b4e2688386275767e90e460a0` | `/home/istiakads/team-backend` |
| `backend-backup-codes-patch.zip` | `43ed6a3f5bbd54d36db14b40a5c15531df73365700cafcfa3c59c17f0c5d03e4` | `/home/istiakads/team-backend` |
| `frontend-team-api.zip` | `f3586afe71f602f2f7fb61c03e9a24e560e74da5fe5e1b0ece6d8509c3c8737b` | `/home/teamistiakads/public_html` |
| `rollback-frontend-live-2026-12-02.zip` | `b302e989916c49ed2c10c3489cbe4fd03864dd46c1f7ddaa880d75304b1f3340` | rollback only |

Confirm the two folders in cPanel (*Setup Python App* -> Application root; *Domains* -> document
root of `team.istiakads.com`). Do **not** upload anything in `do-not-upload\`, `release/backend.zip`,
or the Stellar session's `d2cb154` zips (no CORS code, no Ask Iris fixes, wrong API address).

Scripts (*Setup Python App* -> main app -> **Execute python script**):

- `/home/istiakads/team-backend/backup_codes_tools/precheck.py`
- `/home/istiakads/team-backend/backup_codes_tools/postcheck.py`

## Deployment order (cPanel)

1. *Backup* -> download the PostgreSQL database. Compress `/home/istiakads/team-backend` to
   `/home/istiakads/backups/team-backend-before-2fa.zip` and everything in
   `/home/teamistiakads/public_html` (show hidden files) to
   `/home/teamistiakads/frontend-before-2fa.zip`. Download both.
2. Upload `backup-codes-tools.zip` to `/home/istiakads/team-backend`, **Extract**.
3. Run `precheck.py`. Continue only on `RESULT: SUCCESS`. Download the `before-<time>.zip` it names.
   Note the "more than one unrevoked set" number (expected `0`).
4. **Stop App** (main app only; leave pg13-test alone).
5. Upload `backend-backup-codes-patch.zip` to `/home/istiakads/team-backend`, **Extract** with
   overwrite.
6. Run `postcheck.py`. Expect five `NEW` lines, no check issues, `No planned migration operations`,
   `RESULT: SUCCESS`. Anything else: roll back the backend.
7. **Start App** / **Restart**. `https://team-api.istiakads.com/api/v1/health` must show
   `{"status":"ok","database":"ok"}`.
8. In `/home/teamistiakads/public_html` delete the `_next` folder only, upload
   `frontend-team-api.zip`, **Extract** with overwrite. Keep `.well-known` and `cgi-bin`.
9. Hard refresh (Ctrl+F5) and run the smoke test. Then delete `backup_codes_tools` and the uploaded
   zips from the server (keep downloaded copies; keep the tools until you are sure you will not
   roll back).

## Smoke test (a test account only)

At most 10 code or password-recheck attempts a minute from one connection; five wrong tries lock the
account for 15 minutes. An authenticator code works once: wait for the next one between uses.

1. As admin, **Employees -> Add employee** with a temporary password; name it clearly as a test.
2. Private window: sign in, set a password, set up Google Authenticator, save the eight codes.
3. *My profile*: "8 of 8 usable", valid until today's date in 2031.
4. **TOTP:** sign out; sign in with password + authenticator code: succeeds.
5. **Reuse:** sign out; password + backup code A. Repeat once. Both succeed; still 8 of 8.
6. **Regenerate:** *Regenerate codes* with a wrong password (refused), then the right password and
   a new authenticator code. Save new code B.
7. Sign out. Password + A: refused. Password + B: succeeds, and again after signing out.
8. Password + authenticator code still succeeds.
9. As admin: *Settings -> Employee 2FA* shows the test employee with 8 usable codes; **Fingerprint
   Devices** and **Ask Iris** open without errors.
10. Reset the test employee's 2FA and deactivate the account.

Do not test expiry by editing the production database; automated tests cover it.

## Rollback

Frontend:
1. In `/home/teamistiakads/public_html` delete `_next`.
2. Upload `rollback-frontend-live-2026-12-02.zip` (or your `frontend-before-2fa.zip`) there and
   **Extract** with overwrite. Ctrl+F5 and open `/login/`.

Backend:
1. **Stop App**.
2. Extract `/home/istiakads/team-backend/backup_codes_tools/before-<time>.zip` (the **first** one
   precheck made) over `/home/istiakads/team-backend`, overwrite. If it is gone, upload your
   downloaded copy first.
3. **Restart**; check the health address.
4. Run `precheck.py` again: five `OLD` lines and `RESULT: SUCCESS` confirm the old files are back.

Leave the database alone: nothing was migrated, and restoring it would lose newer data.

Effects of returning to the old code:

- Codes used under the new rule were not marked used, so each works **once more**.
- The old code enforces no expiry.
- If `precheck.py` reported users with more than one unrevoked set, their older sets work again.
- Consumed and revoked codes stay dead. The new audit rows remain.

If a code may have leaked, have that user regenerate (or reset their 2FA) after rolling back.

## Accepted behaviour to be aware of

- A written-down code now stays useful for up to five years. Sign-in and re-check still need the
  password, but **Change authenticator needs only a signed-in session and one code** (as before,
  except the code is no longer used up). Advise regenerating if a code may have been seen.
- Admins have no "Regenerate" button (unchanged). They get a new set by changing authenticator,
  which needs a current code. An admin whose set has expired needs another admin to reset their 2FA
  (the Google Authenticator sign-in keeps working). With only one admin, change authenticator
  before the set expires.
