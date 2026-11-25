# Production Deployment Runbook — cPanel (Istiak Ads ERP)

This runbook deploys the **Istiak Ads ERP** (`frontend` static export + `backend` Django/DRF on Phusion Passenger + PostgreSQL) to a cPanel hosting account.

> Replace every `<OWNER: ...>` placeholder with your actual server, domain, and credential values.

---

## 1. Prerequisites on cPanel

- **Python**: cPanel *Setup Python App* supporting Python **3.12+**
- **Database**: cPanel *PostgreSQL Databases*
- **SSL**: AutoSSL / Let's Encrypt active on `<OWNER: erp.yourdomain.com>`
- **SSH access** (or cPanel Terminal) enabled

---

## 2. Create PostgreSQL Database & User

1. In cPanel → **PostgreSQL Databases**:
   - Create database: `<OWNER: cpaneluser_istiak_erp>`
   - Create user: `<OWNER: cpaneluser_erp_user>` with a strong password `<OWNER: db_password>`
   - Grant **All Privileges** to the user on the database.
2. Verify `DATABASE_URL` format:
   ```text
   postgres://<OWNER: cpaneluser_erp_user>:<OWNER: db_password>@127.0.0.1:5432/<OWNER: cpaneluser_istiak_erp>
   ```

---

## 3. Generate Production Secrets Locally

Run the helper script locally (never commit the output):

```bash
python scripts/generate_secrets.py
```

Keep the three generated values (`DJANGO_SECRET_KEY`, `FIELD_ENCRYPTION_KEYS`, `IDENTIFIER_HMAC_KEY`) ready for Step 6.

---

## 4. Build Release Archives Locally

From the repository root on Windows PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/build_release.ps1
```

This creates:
- `release/frontend.zip` — Next.js static export (`NEXT_PUBLIC_API_MODE=http`, no demo logins) + `.htaccess`
- `release/backend.zip` — Django backend (`passenger_wsgi.py`, `requirements.txt`, `.env.production.example`) without tests, `.venv`, or `.env`

---

## 5. Upload & Extract Archives on cPanel

1. **Backend** (outside `public_html`):
   - Create `/home/<OWNER: cpanel_user>/istiak-ads-erp/backend`
   - Upload `release/backend.zip` there and extract it.
   - Create sibling directories:
     ```bash
     mkdir -p /home/<OWNER: cpanel_user>/istiak-ads-erp/{staticfiles,mediafiles,logs}
     ```
2. **Frontend** (document root):
   - Upload `release/frontend.zip` into `/home/<OWNER: cpanel_user>/public_html` (or your subdomain's document root) and extract it.
   - Verify `index.html` and `.htaccess` are in the document root.

---

## 6. Configure `backend/.env`

In `/home/<OWNER: cpanel_user>/istiak-ads-erp/backend`:

```bash
cp .env.production.example .env
chmod 600 .env
```

Edit `.env` and set:
- `DJANGO_SECRET_KEY`, `FIELD_ENCRYPTION_KEYS`, `IDENTIFIER_HMAC_KEY` from Step 3
- `DJANGO_ALLOWED_HOSTS=<OWNER: erp.yourdomain.com>`
- `CSRF_TRUSTED_ORIGINS=https://<OWNER: erp.yourdomain.com>`
- `DATABASE_URL` from Step 2
- `STATIC_ROOT=/home/<OWNER: cpanel_user>/istiak-ads-erp/staticfiles`
- `MEDIA_ROOT=/home/<OWNER: cpanel_user>/istiak-ads-erp/mediafiles`
- `LOG_DIR=/home/<OWNER: cpanel_user>/istiak-ads-erp/logs`
- `STELLAR_*` credentials (`STELLAR_CLIENT=rams`, `STELLAR_BASE_URL`, `STELLAR_ACCOUNT`, `STELLAR_API_KEY`, `STELLAR_AUTH_USER`, `STELLAR_AUTH_CODE`, `STELLAR_DEVICE_IDS`)
- `IRIS_ENABLED=false` (or configure Ollama / OpenAI-compatible per `docs/deploy/iris-ai-hosting.md`)

---

## 7. Setup Python App (Phusion Passenger)

1. In cPanel → **Setup Python App** → **Create Application**:
   - **Python version**: `3.12` (or latest 3.12+)
   - **Application root**: `istiak-ads-erp/backend`
   - **Application URL**: `<OWNER: erp.yourdomain.com>/api` (so `/api/*` routes to Django while `/` serves static HTML)
   - **Application startup file**: `passenger_wsgi.py`
   - **Application Entry point**: `application`
   - **Passenger log file**: `/home/<OWNER: cpanel_user>/istiak-ads-erp/logs/passenger.log`
2. Click **Create**, then copy the virtual environment activation command shown at the top of the page.

---

## 8. Install Dependencies, Migrate, & Collect Static

In cPanel Terminal / SSH:

```bash
source /home/<OWNER: cpanel_user>/virtualenv/istiak-ads-erp/backend/3.12/bin/activate
cd /home/<OWNER: cpanel_user>/istiak-ads-erp/backend
pip install --upgrade pip
pip install -r requirements.txt
python manage.py check --deploy --settings=config.settings.prod
python manage.py migrate --settings=config.settings.prod
python manage.py collectstatic --noinput --settings=config.settings.prod
```

---

## 9. Create Production Tenant & First Admin

Run a one-time Django shell or `createsuperuser` to create your production company and initial admin account (never run `seed_demo` in production; it is blocked when `DEBUG=False`):

```bash
python manage.py shell --settings=config.settings.prod -c "
from core.models import Company
c, _ = Company.objects.get_or_create(slug='<OWNER: company-slug>', defaults={'name': '<OWNER: Company Name>'})
print('Company ready:', c.slug)
"
python manage.py createsuperuser --settings=config.settings.prod
```

Restart the Python App in cPanel (**Setup Python App → Restart**).

---

## 10. Configure Cron Jobs (Stellar Sync & Nightly Backups)

In cPanel → **Cron Jobs**, add:

1. **Stellar fingerprint sync (every 5 minutes):**
   ```cron
   */5 * * * * cd /home/<OWNER: cpanel_user>/istiak-ads-erp/backend && /home/<OWNER: cpanel_user>/virtualenv/istiak-ads-erp/backend/3.12/bin/python manage.py sync_stellar --company <OWNER: company-slug> --settings=config.settings.prod >> /home/<OWNER: cpanel_user>/istiak-ads-erp/logs/stellar_cron.log 2>&1
   ```

2. **Nightly PostgreSQL backup (02:15 AM daily, 14-day retention):**
   Upload `scripts/backup_db.sh` to `/home/<OWNER: cpanel_user>/istiak-ads-erp/backup_db.sh` and `chmod +x` it, then add:
   ```cron
   15 2 * * * BACKUP_DIR=/home/<OWNER: cpanel_user>/backups/istiak-ads ENV_FILE=/home/<OWNER: cpanel_user>/istiak-ads-erp/backend/.env /home/<OWNER: cpanel_user>/istiak-ads-erp/backup_db.sh >> /home/<OWNER: cpanel_user>/istiak-ads-erp/logs/backup.log 2>&1
   ```

3. **Iris attachment 30-day cleanup (03:00 AM daily):**
   ```cron
   0 3 * * * cd /home/<OWNER: cpanel_user>/istiak-ads-erp/backend && /home/<OWNER: cpanel_user>/virtualenv/istiak-ads-erp/backend/3.12/bin/python manage.py cleanup_iris_attachments --days 30 --settings=config.settings.prod >> /home/<OWNER: cpanel_user>/istiak-ads-erp/logs/cleanup_attachments.log 2>&1
   ```

---

## 11. Smoke Test Checklist

1. `curl -s https://<OWNER: erp.yourdomain.com>/api/v1/health` → `{"status":"ok","database":"ok"}`
2. Open `https://<OWNER: erp.yourdomain.com>/login/` → confirm **no** demo login buttons appear.
3. Sign in with your admin user → complete Google Authenticator 2FA setup → save backup codes.
4. Open `/admin/fingerprint/` → confirm Stellar status and test **Sync Now**.
5. Open `/admin/iris/` → if `IRIS_ENABLED=false`, confirm it shows `"Iris is offline right now"` cleanly (no 500).

---

## 12. Turn on HSTS (After 1–2 Days of Verified HTTPS)

Once HTTPS has worked reliably across your domain for 1–2 days:

1. Edit `/home/<OWNER: cpanel_user>/istiak-ads-erp/backend/.env` and change:
   ```env
   SECURE_HSTS_SECONDS=31536000
   ```
2. Restart the Python App in cPanel (**Setup Python App → Restart**).

---

## 13. Future Updates & Rollback

- **Update:** Build new `frontend.zip` / `backend.zip`, extract, run `pip install -r requirements.txt`, `migrate`, `collectstatic`, and **Restart** Python App in cPanel.
- **Rollback:** Restore the previous `backend` / `public_html` archive and, if migrations changed the schema, restore the latest `.sql.gz` from `/home/<OWNER: cpanel_user>/backups/istiak-ads/`.
