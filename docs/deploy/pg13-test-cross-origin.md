# PG13 test: frontend on team.istiakads.com, API on team-api.istiakads.com/pg13-test

No reverse proxy. The browser calls the test backend directly with credentials.
Upload the backend first: the new frontend needs the new CSRF response.

| File (in `release/` on the build PC) | Goes to |
| --- | --- |
| `pg13-test-cors-update.zip` | `/home/istiakads/team-backend-pg13-test` |
| `frontend-pg13-test.zip` | the document root of `team.istiakads.com` |

No package changes, no migrations. The main API app is not touched.

## A. Backend

1. cPanel -> *File Manager* -> open `/home/istiakads/team-backend-pg13-test`.
2. Upload `pg13-test-cors-update.zip` there and **Extract**. A `pg13_update` folder appears.
3. *Setup Python App* -> edit the **pg13-test** app -> **Execute python script**:

   ```
   /home/istiakads/team-backend-pg13-test/pg13_update/apply_update.py
   ```

   Press **Run Script** once. It must end with `RESULT: SUCCESS`. It backs the app up (including
   `.env`) to `/home/istiakads/backups/pg13-test/app-<time>.zip`, installs `core/cors.py`,
   `core/views.py` and `config/settings/base.py`, and sets this line in the app's `.env`:

   ```
   CORS_ALLOWED_ORIGINS=https://team.istiakads.com
   ```

   `RESULT: ABORTED` means nothing was changed (or the old files were restored). If it says a file
   differs from the expected version, do not overwrite it by hand: download that file for review.
4. Press **Restart** on the app. Note the backup file name, then delete `pg13_update` and the zip.

### Check (PowerShell on your PC)

```powershell
curl.exe -si -X OPTIONS https://team-api.istiakads.com/pg13-test/api/v1/auth/login -H "Origin: https://team.istiakads.com" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type,x-xsrf-token"
curl.exe -si https://team-api.istiakads.com/pg13-test/api/v1/auth/csrf -H "Origin: https://team.istiakads.com"
```

The first returns `204` with `Access-Control-Allow-Origin: https://team.istiakads.com`,
`Access-Control-Allow-Credentials: true` and `X-XSRF-TOKEN` among the allowed headers. The second
returns `200` with `csrfToken` in the body. Don't paste that output anywhere (it contains a token).

## B. Frontend

1. cPanel -> *Domains*: note the **document root** of `team.istiakads.com`, and turn on
   **Force HTTPS Redirect** for it (an `http://` page is not an allowed origin).
2. *File Manager* -> *Settings* -> **Show Hidden Files**. Open the document root, select everything,
   **Compress** to `/home/istiakads/backups/team-frontend-<date>.zip` (outside the document root),
   and download a copy.
3. In the document root delete the old `_next` folder only. Keep `.well-known`, `cgi-bin` and any
   folder cPanel created for an app.
4. Upload `frontend-pg13-test.zip` there and **Extract** (overwrite). Confirm `index.html` and
   `.htaccess` exist, then delete the uploaded zip.

## C. Test

1. Open `https://team.istiakads.com/login/` in a private window with DevTools -> *Network*.
2. Sign in as `pg13.testadmin`. First sign-in asks for the authenticator and shows backup codes.
3. The admin dashboard loads. Requests go to
   `https://team-api.istiakads.com/pg13-test/api/v1/...`.
4. Press F5: you stay signed in.
5. Sign out and sign in again.

## Rollback

- Frontend: delete `_next`, then extract the backup zip over the document root.
- Backend: extract the **first** `app-<time>.zip` made by the script over
  `/home/istiakads/team-backend-pg13-test` (overwrite, includes `.env`), then **Restart**.
  The leftover `core/cors.py` is unused after that.

## Rebuilding

`python scripts/build_release.py --api-base https://team-api.istiakads.com/pg13-test` builds from
the current commit (`--worktree` includes uncommitted changes) and overwrites `release/frontend.zip`:
rebuild without `--api-base` before a production upload. The default is the main API
(`release/DEPLOY.md`).
