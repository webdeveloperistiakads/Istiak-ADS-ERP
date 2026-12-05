# Istiak Ads Management ERP — Executive Feature Briefing & User Guide

> **Prepared for:** Management & Leadership Briefing  
> **Application:** Istiak Ads Management ERP (`Istiak-ADS-ERP`)  
> **Scope:** Full-stack web application scan (Next.js Frontend + Django REST Backend + Local AI & Biometric Integrations)  
> **Date:** November 29, 2026

---

## 1. Executive Summary

**Istiak Ads Management ERP** is a unified, role-based internal operations and workforce management platform built specifically for **Istiak Ads**. It replaces scattered spreadsheets, manual attendance logs, ad-hoc task messages, and disconnected payroll sheets with one auditable, secure web application.

### Core Business Value
- **Single Source of Truth:** Connects biometric fingerprint attendance, daily work reports, tasks, meetings, breaks, KPI points, and monthly payroll in one end-to-end pipeline.
- **Automated Accountability & Transparency:** Employees see their own attendance, points, rankings, and salary breakdowns in real time, while admins get company-wide visibility without manual reconciliation.
- **Privacy-First Local AI (Iris):** Includes an on-premise AI assistant (**Iris**) with voice typing (English & Bangla), task/meeting intelligence, autonomous data lookups, and multimodal screenshot/video analysis—running locally without sending sensitive company data to third-party cloud LLMs.
- **Enterprise Security & Auditability:** Enforces strict role-based access control, multi-tenant company isolation, 2FA (Google Authenticator + backup codes), re-authentication for sensitive actions, and immutable audit/payroll records.

### High-Level Architecture

| Layer | Technology & Role |
| :--- | :--- |
| **Frontend Web App** | Next.js 16, React 19, TypeScript, Tailwind CSS — responsive desktop sidebar + mobile bottom navigation across Admin (`/admin/*`), Employee (`/me/*`), and Auth (`/login/*`) portals. |
| **Backend API** | Django 6.1 + Django REST Framework — session + CSRF authentication, Argon2 password hashing, Fernet-encrypted secrets, rate limiting, and atomic financial/attendance transactions. |
| **Biometric Hardware Sync** | **Stellar RAMS** cloud/device integration with background scheduler (`run_stellar_scheduler`), live punch sync, unmatched punch resolution, and 30-day history import. |
| **Local AI & Voice** | OpenAI-compatible local LLM (e.g., Ollama `qwen2.5:7b` + vision model) + CPU-local `faster-whisper` speech-to-text (no audio saved to disk). |
| **PDF & CSV Exports** | Client-side branded PDF generation (`jsPDF`) for Daily/Weekly/Monthly Reports and Payslips, plus formula-safe CSV exports across directories, attendance, and overtime. |

---

## 2. Quick Portal Map

| Portal | Primary Users | Key Capabilities |
| :--- | :--- | :--- |
| **Authentication & Onboarding** (`/login/*`) | All Staff | Sign-in, brute-force lockout, forced first-login password change, 2FA setup & backup codes, forgot-password requests. |
| **Admin Portal** (`/admin/*`) | Company Admins & Management | Executive dashboard, Iris AI, employee & org management, Stellar fingerprint sync, attendance calendar & corrections, leave/overtime approvals, task tracking, KPI rules & points approval, payroll & finalization, daily/weekly/monthly/AI reports, complaint inbox, company settings. |
| **Employee Portal** (`/me/*`) | All Employees | Personal dashboard, Iris AI, self & assigned tasks (with countdown timer), attendance & correction requests, paid leave, Meeting Zone, Lunch Zone (break lock), points, salary & PDF payslips, leaderboards, Daily/Weekly/Monthly reports, company Complaint Zone, profile & security. |

---

## 3. Detailed Feature Catalog (Purpose & How to Use)

---

### Module A: Authentication, Onboarding & Account Security

#### 1. Secure Sign-In & Lockout Protection (`/login/`)
- **Purpose:** Protects company records from unauthorized access. Enforces CSRF validation, identical error messages for invalid credentials (preventing username enumeration), and automatic 15-minute account lockout after 5 failed attempts.
- **How to Use:**
  1. Navigate to `/login/`.
  2. Enter your **Username** and **Password** (optionally check **Remember me**).
  3. Click **Sign in**. If 2FA is enabled, you will proceed to `/login/verify/` to enter a 6-digit authenticator code or an 8-character backup code.

#### 2. Guided First-Login Onboarding (`/login/new-password/`, `/login/2fa-setup/`, `/login/backup-codes/`, `/login/welcome/`)
- **Purpose:** Ensures newly created employees immediately replace admin-issued temporary passwords and secure their accounts with two-factor authentication before accessing company data.
- **How to Use:**
  1. Sign in with the temporary password from your printed/copied **Login Slip**.
  2. **Step 1:** Create a strong permanent password meeting all complexity rules.
  3. **Step 2 (when 2FA is enabled):** Scan the QR code (or copy the setup key) into Google Authenticator and confirm with a 6-digit code.
  4. **Step 3:** Save your **8 backup codes** securely, then proceed to your dashboard. The codes can be reused for 5 years, or until you get a new set.
  *(Note: When `TWO_FACTOR_ENABLED=false` is configured on the server, onboarding skips Steps 2–3 and sends the user straight to their dashboard after changing the temporary password.)*

#### 3. Self-Service Security, Re-Authentication & Password Recovery (`/me/profile/`, `/login/forgot/`)
- **Purpose:** Enables employees to manage passwords and authenticator devices independently while guarding sensitive actions with a 5-minute **"Confirm it's you"** re-authentication dialog.
- **How to Use:**
  - **Forgot Password:** On `/login/`, click **Forgot password**, enter your username on `/login/forgot/`, and notify your Admin. The Admin issues a new one-time temporary password slip.
  - **Change Password / Authenticator / Backup Codes:** Go to **My Profile** (`/me/profile/`), update your password, click **Change authenticator** (requires one of your current backup codes), or click **Regenerate codes** (requires re-authentication; every old code stops working at once). Your profile shows when the current set expires.

---

### Module B: Dashboards & Global Workspace Shell

#### 4. Admin Executive Dashboard (`/admin/dashboard/`)
- **Purpose:** Gives leadership an instant real-time pulse of attendance, active breaks, productivity, KPI leaders, open tasks, and pending complaints.
- **How to Use:**
  1. Open `/admin/dashboard/` (default Admin home).
  2. Toggle the attendance chart between **7 days** and **30 days** to inspect punctuality trends vs. yesterday/last week.
  3. Monitor the **Active Breaks** card—any employee on break over 1 hour is flagged and can be ended directly with a reason.
  4. Use quick links to jump into **Employees**, **Attendance**, **Tasks**, **Points**, **Complaints**, or export the employee roster as CSV.

#### 5. Employee Personal Dashboard (`/me/dashboard/`)
- **Purpose:** Provides each employee with a daily command center showing their check-in status, working time, office schedule, late-policy warnings, task deadlines, monthly points/BDT impact, and leaderboard rank.
- **How to Use:**
  1. Open `/me/dashboard/`.
  2. Check **Today's Status**, **Office Hours**, and **Working Time** (automatically subtracts break duration).
  3. Review **Tasks Due** and click the primary **Submit Daily Report** shortcut at the end of the workday.

#### 6. Global Topbar, Notifications & Responsive Navigation
- **Purpose:** Keeps users informed across devices (desktop sidebar + mobile bottom navigation bar) with instant alerts and keyboard navigation.
- **How to Use:**
  - Press `/` anywhere outside an input field to focus search.
  - Click the **Bell icon** in the topbar to view unread notifications (task assignments, leave approvals, complaint mentions, 1-hour break reminders) and click **Mark all read**.

---

### Module C: People, Organization & Biometric Attendance

#### 7. Employee Directory, Onboarding & Organizational Catalogs (`/admin/employees/`, `/admin/departments/`, `/admin/roles/`)
- **Purpose:** Centralizes HR records, department hierarchies, job designations, per-employee office hours, weekly off days, and base salaries with tenant-safe IDs (`IA-1024`, etc.).
- **How to Use:**
  1. **Departments & Roles:** Manage company departments (`/admin/departments/`) and job titles (`/admin/roles/`). Referenced records are protected from accidental deletion.
  2. **Create/Edit Employee:** Click **Add employee** (`/admin/employees/new/`) or edit an existing staff member (`/admin/employees/edit/`). Set full name, username, department, role (or quick-create inline), office start/end times, working hours, weekly off days, and base salary.
  3. **Login Slip:** On creation or password reset, copy or print the **One-Time Login Slip** to hand over credentials securely.

#### 8. Stellar RAMS Fingerprint Device Management (`/admin/fingerprint/`)
- **Purpose:** Bridges physical office biometric fingerprint machines with the ERP attendance ledger, removing manual log entry.
- **How to Use:**
  1. View live **Scheduler Status** and click **Sync Now** for an immediate pull of recent punches.
  2. Open **Today's Status** to see who has punched in, not punched yet, is on approved Paid Leave, or has an Off day.
  3. Use **Employee Linking** to map ERP employees to Stellar device user IDs, or **Add to Machine** / **Remove from Machine** to manage device enrollment.
  4. Review **Unmatched Punches** to link orphan device IDs and run **Import History (30 days)** when onboarding historical logs.

#### 9. Company Attendance Table, Calendar & Correction Workflow (`/admin/attendance/`, `/me/attendance/`)
- **Purpose:** Evaluates daily arrival punctuality against each employee's schedule + company grace period, displays color-coded monthly calendars, and supports audited corrections.
- **How to Use:**
  - **Admin (`/admin/attendance/`):** Switch between **Table** (Yesterday / Weekly / Monthly / Custom range + formula-safe CSV export), **Calendar** (all employees by name with department/search filters and day drill-down), and **Corrections** (approve or reject employee time-correction requests). Admins can also directly edit a punch time with a mandatory audit reason.
  - **Employee (`/me/attendance/`):** Browse your monthly calendar (`Present`, `Late`, `Absent`, `Paid Leave`, `Off`), track how many lates remain before a 1-day deduction, download your CSV log, or click to submit an **Attendance Correction Request** with the corrected time and reason.

---

### Module D: Leave & Overtime Management

#### 10. Paid Leave (PL) Requests & Approvals (`/me/leave/`, `/admin/leave/`)
- **Purpose:** Standardizes paid leave applications and ensures approved leave automatically protects employees from absence/late penalties while blocking invalid overlaps or punched days.
- **How to Use:**
  - **Employee (`/me/leave/`):** Pick a **From** and **To** date, enter a reason, and submit. The system prevents overlapping requests, days with existing fingerprint punches, and finalized payroll months; weekly off days inside the range automatically stay `Off`.
  - **Admin (`/admin/leave/`):** Filter requests by status (`Pending`, `Approved`, `Rejected`), department, or name. Click **Approve** or **Reject** (rejection requires a written reason). Approved PL appears immediately on both employee and admin calendars.

#### 11. Overtime Requests & KPI Integration (`/me/attendance/`, `/admin/overtime/`)
- **Purpose:** Tracks extra hours worked beyond scheduled shifts and lets admins approve/reject claims atomically while proposing KPI points for review.
- **How to Use:**
  - **Employee:** Submit an overtime request with date, duration, and note from `/me/attendance/`.
  - **Admin (`/admin/overtime/`):** Filter by period (Weekly / Monthly / Custom range) or employee, preview the proposed KPI points, select one or multiple pending rows, and click **Approve** or **Reject**.

---

### Module E: Task Management & Working-Hours Countdown

#### 12. Employee Task Board & Countdown Timer (`/me/tasks/`)
- **Purpose:** Organizes self-created and manager/Iris-assigned tasks with an intelligent **working-hours-only countdown timer** (pauses outside office hours, on weekly offs, and on approved leave).
- **How to Use:**
  1. **Waiting for Activation:** Tasks assigned by an Admin or via Iris appear here first. Click **Start Working** to accept and begin the countdown timer, or **Decline** (requires selecting a face-to-face confirmation and reason, which notifies the assigner).
  2. **Today & Upcoming:** Click **Add task** to create a personal task. Use **Optimize with Iris** inside the modal to polish the title, priority, and notes.
  3. **Update / Reschedule:** Change task status (`Not Started`, `In Progress`, `Done`, `Blocked`) or reschedule the date (the original due date is preserved for accountability).

#### 13. Admin Task Oversight (`/admin/tasks/`)
- **Purpose:** Gives admins full company-wide visibility into active, overdue, and completed tasks without overriding employee ownership.
- **How to Use:**
  1. Open `/admin/tasks/` and toggle between **Kanban** and **Table** views.
  2. Filter by employee, department, due bucket (`Today`, `Upcoming`, `All`), or **Overdue only**.
  3. Inspect live remaining/overdue countdown badges; use **Iris AI** to assign new tasks to employees.

---

### Module F: Employee Work Zones (Meeting Zone & Lunch Zone)

#### 14. Meeting Zone (`/me/meetings/`)
- **Purpose:** Captures internal and client meetings accurately inside daily working hours (meetings count inside working time—never double-counted on top—and feed straight into Daily Reports).
- **How to Use:**
  1. Go to `/me/meetings/` and select a date (dates with already-submitted daily reports are locked).
  2. Enter **Title**, **Start Time**, **End Time**, and optional **Note** (click **Optimize with Iris** to refine meeting notes).
  3. Meetings must fall within that day's check-in/check-out window; overlapping meetings trigger a warning and are deduplicated automatically in time totals.

#### 15. Lunch Zone & Break Lock (`/me/lunch/`)
- **Purpose:** Enforces accurate, server-timed break tracking so break time is transparently subtracted from total working time and long breaks (>1 hour) trigger reminders.
- **How to Use:**
  1. Open `/me/lunch/` (requires an active daily check-in; cannot start while on leave or in a meeting).
  2. Click **Start Break**. A full-screen **Break Lock** timer appears, locking other employee actions until you click **Stop Break** (persists across page refreshes).
  3. After 1 hour, both the employee and Admin receive a reminder notification. Admins can also end an overdue break from `/admin/dashboard/` with a required reason.

---

### Module G: Iris AI Assistant & Local Voice Intelligence

#### 16. Iris AI Chat & History (`/admin/iris/`, `/me/iris/`, & Floating "Ask Iris")
- **Purpose:** Provides an always-available, private AI copilot tailored to each user's role—capable of answering general questions (English & Bangla), looking up live ERP data, creating tasks, and analyzing screenshots/videos.
- **How to Use:**
  1. Click the floating **Ask Iris** button on any page or open `/admin/iris/` (Admin) or `/me/iris/` (Employee) for the full-screen workspace.
  2. Use the left drawer to search past conversations, **Pin**, **Rename**, or **Delete** chats (each user's conversations are strictly private).
  3. Type a question and watch word-by-word streaming responses. Use **Stop** to halt generation, **Copy**, or **Read Aloud** (browser TTS).

#### 17. Autonomous Data Lookups (Role-Scoped Tools)
- **Purpose:** Lets Iris answer real operational questions accurately by querying live database records—showing live progress indicators like *"Checking attendance for 2026-11-20…"* while enforcing strict privacy rules.
- **How to Use:**
  - **Admins can ask:** *"Who was late yesterday?"*, *"Summarize attendance for Design this week"*, *"Show pending leave requests"*, *"Which tasks are overdue?"*, *"Look up Rahim's office hours"*, or *"What is our department base salary total?"* (individual employee salaries are never exposed).
  - **Employees can ask:** *"Show my attendance this month"*, *"What are my tasks due today?"*, *"List my meetings this week"*, or *"Check my leave request status."*

#### 18. AI Task Creation from Text or Voice
- **Purpose:** Converts messy notes or spoken instructions (in English or Bangla) into structured, professionally worded tasks with smart duration estimates and interactive approval cards.
- **How to Use:**
  1. Tell Iris: *"Create a task to finalize the Eid campaign video for Client X by tomorrow, urgent"* (Admins can also assign to teammates, e.g., *"Assign @rahim to audit the Meta ad account"*).
  2. Iris generates an **Interactive Draft Card** in chat showing refined title, priority, client tag, estimated duration, and assignee.
  3. Review and click **Confirm** (idempotent creation) or **Discard**.

#### 19. Local Speech-to-Text Voice Typing & Multimodal Attachments
- **Purpose:** Enables hands-free dictation (English & Bangla via local `faster-whisper`) and visual troubleshooting via image/video uploads—all processed privately with EXIF/GPS stripping.
- **How to Use:**
  - **Voice Typing:** Click the **Microphone** icon in the Iris composer, choose `EN` or `বাং`, speak (live browser preview appears immediately), and stop to receive refined Whisper transcription.
  - **Media Attachments:** Attach up to 4 files per message (JPEG/PNG/WEBP images up to 10 MB; MP4/MOV/WEBM videos up to 100 MB / 3 min) for Iris's vision model to inspect errors, designs, or task lists.

---

### Module H: Reports, AI Insights & Deterministic Productivity

#### 20. Structured Daily Reports & Branded PDFs (`/me/daily-report/`, `/admin/daily-reports/`)
- **Purpose:** Replaces manual PDF uploads with a structured, tamper-proof daily summary auto-populated from tasks, meetings, breaks, and attendance.
- **How to Use:**
  1. **Employee (`/me/daily-report/`):** Pick the date. **Done** and **Upcoming** lists auto-fill from your tasks (you can add/edit/remove items), and **Meetings** + **Working/Break Time** attach automatically. Add an optional day note and click **Submit**.
  2. Submitting locks the daily snapshot, triggers a KPI proposal, notifies the Admin, and generates a downloadable branded PDF (`IstiakAds_DailyReport_<username>_<YYYY-MM-DD>.pdf`).
  3. **History & Admin View:** Employees browse `Submitted / Late / Missing` status in **History**; Admins inspect all employees' reports and download PDFs from `/admin/daily-reports/`.

#### 21. Weekly & Monthly Period Reports
- **Purpose:** Rolls up submitted daily reports and meetings into consolidated weekly and monthly summaries with gap accountability.
- **How to Use:**
  1. Open the **Weekly** or **Monthly** tab under `/me/daily-report/` (auto-drafts are generated on Mondays and the 1st of each month).
  2. Edit highlights/risks, review any **Missing Days** (must be acknowledged via checkbox), regenerate if newer daily reports were submitted, and submit to lock & download PDF.
  3. Admins view submitted period reports under `/admin/daily-reports/`.

#### 22. AI Reports & Deterministic Productivity v1 (`/admin/ai-reports/`)
- **Purpose:** Combines automated AI prose summaries with an objective, transparent **0–100 Productivity Score** (independent of manual KPI points, excluding Paid Leave and Weekly Offs).
- **How to Use:**
  1. Open `/admin/ai-reports/` and switch between **Weekly** and **Monthly**.
  2. Read the **AI Team Report** (highlights wins and attention areas derived from submitted reports).
  3. Inspect **Company Totals** (reports submitted, tasks done, working/break/meeting/overtime hours) and the **Productivity Leaderboard** with per-employee score breakdowns.

---

### Module I: KPI Rules, Points Ledger & Leaderboards

#### 23. KPI Rule Builder (`/admin/kpi-rules/`)
- **Purpose:** Lets leadership define clear, versioned rules for automatic positive/negative point proposals (e.g., late check-in, daily report submission, first task completion, approved overtime).
- **How to Use:**
  1. Open `/admin/kpi-rules/` and click **New Rule** to configure trigger event, condition, threshold, point direction (`+`/`-`), points amount, department scope, and daily cap.
  2. Editing an existing rule creates a new version without rewriting historical entries; unused rules can be archived.
  3. Click **Test Rules** to preview how active rules evaluate against recent company events before applying.

#### 24. Points Ledger & KPI Approval Queue (`/admin/points/`, `/me/points/`)
- **Purpose:** Ensures automated KPI rules never alter salaries silently—every automatic proposal waits in an **Approve List** for human sign-off, while manual rewards/deductions are logged with a permanent BDT rate snapshot.
- **How to Use:**
  - **KPI Approval Queue (`/admin/points/` → Queue tab):** Review pending automated proposals and click **Approve** (writes once to the ledger) or **Reject** (reason required).
  - **Manual Points:** Click **Give Points** or **Deduct Points**, select the employee, enter points and reason (e.g., *1 point = 100 BDT*), and confirm. Linked reversing corrections can be issued if a mistake occurred.
  - **Employee View (`/me/points/`):** Track your net points, BDT value, monthly chart, pending proposals, and tips.

#### 25. KPI & Productivity Leaderboards (`/admin/leaderboards/`, `/me/leaderboards/`)
- **Purpose:** Encourages healthy performance and transparency across Weekly, Monthly, and All-Time windows.
- **How to Use:**
  1. Open **Leaderboards** (`/admin/leaderboards/` or `/me/leaderboards/`).
  2. Switch metric tabs between **KPI Points** and **Productivity**, and filter by **Weekly**, **Monthly**, or **All Time** to view the top-3 podium and full ranked table. *(Employees see names, ranks, and points; BDT values stay private to the individual and Admin.)*

---

### Module J: Payroll, Increments & Payslips

#### 26. Admin Payroll, Increments & Monthly Finalization (`/admin/salary/`, `/admin/salary/breakdown/`)
- **Purpose:** Automates monthly net salary computation (`Base Salary + Point Bonus − Point Deductions − Late Deductions`) and locks finalized months so historical payouts can never be altered retroactively.
- **How to Use:**
  1. Select the **Month** and filter by department or employee on `/admin/salary/`.
  2. Click any employee row to open `/admin/salary/breakdown/` for the exact calculation equation, late-day grouping, and monthly point items.
  3. Click **Add Increment** to record a base salary raise with an effective date.
  4. At month-end, click **Finalize Month** to freeze payroll, attendance, leave, and point mutations for that month.

#### 27. Employee Salary View & PDF Payslips (`/me/salary/`)
- **Purpose:** Gives employees clear visibility into their open/closed monthly earnings, increment history, and official downloadable payslips.
- **How to Use:**
  1. Go to `/me/salary/`, select a month from the dropdown, and review your itemized earnings and deductions.
  2. Click **Download Payslip** to generate a branded PDF payslip immediately in the browser.

---

### Module K: Complaints & Internal Support

#### 28. Company Complaint Zone & Admin Inbox (`/me/complaints/`, `/admin/complaints/`)
- **Purpose:** Provides a structured, accountable channel for workplace issues, supporting `@` mentions, optional peer anonymity, and two-dimensional resolution tracking.
- **How to Use:**
  - **Employee (`/me/complaints/`):** Browse all company complaints (`All`, `Mine`, `Tagged me`, or search). Click **New Complaint**, choose a category, type `@` to tag teammates or admins, optionally toggle **Hide my name** (shows `Anonymous` to peers while visible to Admins), and submit (drafts auto-save).
  - **Admin (`/admin/complaints/`):** Filter the inbox by progress (`Review`, `Resolved`, `Unsolved`) and validity (`Not assessed`, `Valid`, `Invalid`). Update both status dimensions, send public replies, or record **Admin-only Internal Notes** (never visible to employees).

---

### Module L: Company Settings & Operational Automation

#### 29. Admin Settings Suite (`/admin/settings/*`)
- **Purpose:** Centralizes all company-wide policies and integrations across 7 dedicated sub-pages with unsaved-changes navigation protection:
  1. **Company Info & Branding** (`/admin/settings/company/`): Company name, phone, address, timezone (`Asia/Dhaka`), currency (`BDT`), and custom logo upload/replace/remove.
  2. **Late Policy** (`/admin/settings/late-policy/`): Grace minutes after office start, lates-per-day-deduction ratio, and Late KPI rule toggle with live policy preview.
  3. **Stellar Integration** (`/admin/settings/stellar/`): Base URL, account, Fernet-encrypted write-only API credential (protected by *"Confirm it's you"*), and device sync status.
  4. **Two-Factor Security** (`/admin/settings/two-factor/`): Change your own authenticator, inspect employee 2FA adoption, reset an employee's 2FA, or issue a temporary password.
  5. **Office Hours** (`/admin/settings/office-hours/`): Default company start and end times.
  6. **Points & Salary** (`/admin/settings/points-salary/`): Configure the BDT value per KPI point.
  7. **Notifications** (`/admin/settings/notifications/`): Server-enforced toggles for points, complaints, and overtime notifications.

#### 30. Scheduled Automation & Maintenance Commands (Backend CLI / Cron)
- **Purpose:** Runs background maintenance reliably without heavy external message brokers:
  - `sync_stellar` / `run_stellar_scheduler` — Periodic biometric punch sync (with heartbeat tracking).
  - `run_jobs` — Drains the database job queue (e.g., queued Stellar syncs).
  - `auto_report_drafts` — Generates weekly drafts on Mondays and monthly drafts on the 1st.
  - `summarize_reports` & `ai_team_reports` — Backfills AI daily summaries and generates AI weekly/monthly team reports.
  - `remind_breaks` & `send_reminders` — Sends 1-hour break reminders and approaching task/meeting deadline alerts.
  - `queue_kpi` — Evaluates operational KPI candidates.
  - `cleanup_iris_attachments` — Cleans up orphaned/expired Iris media uploads.
  - `backup_db` — Creates online SQLite/`pg_dump` backups outside served directories with 14-copy retention.
  - `create_admin` / `seed_demo` — Bootstraps admin accounts and demo datasets.

---

## 4. Verification & Test Results (Executed November 29, 2026)

All major automated test suites and static checks were executed directly against the current repository state on **November 29, 2026**:

| Check | Command | Scope | Result |
| :--- | :--- | :--- | :--- |
| **Frontend Unit & Feature Tests** | `npm test` (`vitest run`) | Auth, 2FA, backup codes, RBAC/access control, tasks, breaks, meetings, leave, attendance, KPI rules & approvals, manual points, daily & period reports, productivity v1, complaints, settings, Iris chat/SSE/history, speech-to-text, PDF payslips, RSC export | **58 test files passed — 561 / 561 tests passed** (0 failed) |
| **Frontend TypeScript Check** | `npm run typecheck` (`tsc --noEmit`) | Entire Next.js TypeScript codebase (`frontend/src`) | **Passed — 0 errors** |
| **Backend System Check** | `python manage.py check` | Django configuration, models, URLs, installed apps | **Passed — 0 issues** |
| **Backend Linter** | `ruff check .` | All Python backend apps and tests (`backend/`) | **Passed — All checks passed** |
| **Backend Test Suite** | `python -m pytest` | 55 backend test modules covering auth, 2FA, tenancy, people, Stellar fingerprint sync, attendance, breaks, meetings, leave, tasks, Iris AI/tools/task-creation/voice/attachments, daily & period reports, AI summaries, productivity, KPI, payroll, payslips, complaints, notifications, throttles, backups | **1,014 passed, 8 skipped** (0 failed; 8 PostgreSQL-specific race tests skipped under SQLite; 3 Django `override_settings(DATABASES=...)` warnings in `test_backup_db.py`) |
| **Frontend ESLint (`src`)** | `npx eslint src --quiet` | Static lint rules across `frontend/src` | **18 lint errors flagged** in existing source files (native `<select>` / date inputs in 3 attendance/fingerprint views and `any` types in 3 API/hook files; does not block runtime or Vitest/TypeScript). |

---

*End of Executive Feature Briefing & User Guide.*
