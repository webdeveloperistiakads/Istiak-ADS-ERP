# How to Run Locally (Windows PowerShell)

Project root: `C:\Users\User\Desktop\App-Project\ISTIAK_ADS_Project\Istiak-ADS-ERP`

---

## 1. Stop Old Servers (if ports 8000 or 3001 are in use)

Find the process ID (PID) listening on port `8000` or `3001`, then kill it:

```powershell
netstat -ano | findstr :8000
netstat -ano | findstr :3001
taskkill /PID <id> /F
```

---

## 2. Backend (Terminal 1)

```powershell
cd C:\Users\User\Desktop\App-Project\ISTIAK_ADS_Project\Istiak-ADS-ERP\backend
.\.venv\Scripts\Activate.ps1
python manage.py migrate
python manage.py runserver 127.0.0.1:8000
```

> If PowerShell blocks script execution (`Activate.ps1 cannot be loaded because running scripts is disabled`), run this once, then re-run `.\.venv\Scripts\Activate.ps1`:
> ```powershell
> Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
> ```

---

## 3. Frontend (Terminal 2)

```powershell
cd C:\Users\User\Desktop\App-Project\ISTIAK_ADS_Project\Istiak-ADS-ERP\frontend
npm install   # first time only
npm run dev -- -p 3001
```

---

## 4. Stellar Auto-Sync (Terminal 3, recommended)

Run the local 5-minute Stellar auto-sync scheduler in a third terminal:

```powershell
cd C:\Users\User\Desktop\App-Project\ISTIAK_ADS_Project\Istiak-ADS-ERP\backend
.\.venv\Scripts\Activate.ps1
python manage.py run_stellar_scheduler
```

Or run a single manual sync once:

```powershell
python manage.py sync_stellar --company istiak-ads
```

---

## 5. Open the App

Always open **`http://localhost:3001/login`** (never `127.0.0.1`, so session & CSRF cookies match):

- **Admin login:** `demo_admin` / `Demo@Admin2026`
- **Employee login:** `demo_employee` / `Demo@Emp2026`

*(Local `backend/.env` has `TWO_FACTOR_ENABLED=false`, so there is no 2FA prompt locally.)*

---

## 6. Common Problems & Fixes

| Problem | Fix |
| :--- | :--- |
| **"Another next dev server is already running"** (or `.next/dev/lock` error) | Kill any stale `node.exe` on port `3001` (`netstat -ano \| findstr :3001` then `taskkill /PID <id> /F`), or delete `frontend\.next\dev\lock` and restart `npm run dev -- -p 3001`. |
| **"Session security token expired"** / CSRF error | Use `http://localhost:3001` (not `127.0.0.1`), hard-refresh (`Ctrl+Shift+R`), or open an Incognito window. |
| **Port already in use (8000 or 3001)** | Run `netstat -ano \| findstr :8000` (or `:3001`) and `taskkill /PID <id> /F`. |
| **Venv not activated** (`ModuleNotFoundError: No module named 'django'`) | `cd backend` and run `.\.venv\Scripts\Activate.ps1` (run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` first if blocked). |
