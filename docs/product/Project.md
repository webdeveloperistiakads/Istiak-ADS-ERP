# Project vision and scope

> Frontend parts superseded by docs/frontend/frontend-build-plan.md (11 Nov 2026).

This document defines the product purpose, users, boundaries, and phased roadmap for Istiak Ads Management. It is the product source of truth for implementation planning. Each product phase is implemented only after its own owner-authorized task; later phases are described so that earlier data models leave room for them.

Last updated: 2026-10-17

## Table of contents

- [Vision and users](#vision-and-users)
- [Roles](#roles)
- [Phase roadmap](#phase-roadmap)
- [Phase 1 scope](#phase-1-scope)
- [Phase 2 — Fingerprint attendance](#phase-2--fingerprint-attendance)
- [Phase 3 — Points and leaderboard](#phase-3--points-and-leaderboard)
- [Phase 4 — WhatsApp messaging](#phase-4--whatsapp-messaging)
- [Phase 5 — Desktop activity agent](#phase-5--desktop-activity-agent)
- [Company defaults](#company-defaults)
- [Possible future modules](#possible-future-modules)
- [Non-goals](#non-goals)
- [Glossary](#glossary)

## Vision and users

Istiak Ads, a digital marketing agency in Dhaka, Bangladesh, needs one reliable place to manage employee accounts, office schedules, attendance, productivity points, and employee communication. Admins replace disconnected records with structured, searchable information. Employees sign in securely and see their own schedule, attendance, and points, plus the company leaderboard.

The initial customer is Istiak Ads. Later, other companies may subscribe to the product. Every business record must therefore belong to a company from the first implementation. Initial deployment may contain just one company, but must never assume that all authenticated users share that company.

Phase 1 success means an administrator can create employee accounts with a temporary password and set each employee's office hours; each employee can sign in, is forced to replace the temporary password and set three security questions, and can later recover a forgotten password with those questions. Authentication, deactivation, and tenant isolation are release requirements.

## Roles

| Role | Availability | Responsibilities and boundaries |
| --- | --- | --- |
| Super Admin | Future SaaS | Platform owner; company provisioning and platform administration. No active implementation or tenant bypass. |
| Company Admin | Phase 1 | Manage employees, departments, designations, and office schedules within their company; later attendance, points, WhatsApp messages, and agent settings. "Admin" in these docs means Company Admin. |
| Employee | Phase 1 | Read own profile and schedule; later own attendance, own points, the company leaderboard, and own agent reports. No directory, employee editing, or other employees' records. |
| Manager / Team Lead | Future | Reserved role concept; permissions and reporting hierarchy require a future specification. |
| HR | Future | Reserved role concept; HR workflows require a future specification. |

Use explicit permissions plus policies; role names alone are not a tenant security boundary. The initial Company Admin is created through a controlled setup command/seeder. Public signup and creating additional admins through employee endpoints are outside every phase.

## Phase roadmap

The owner approved this order. Each phase needs its own authorized implementation task; a later phase never starts implicitly.

| Phase | Features |
| --- | --- |
| 1 | Auth and accounts: admin creates employees with a temporary password; forced password change on first login; three security questions set on first login and used for password recovery (answers hashed like passwords); admin sets each employee's office start time, end time, and total working hours |
| 2 | Fingerprint attendance: the office Stellar fingerprint device syncs check-in/check-out into an attendance table through a small sync tool on an office PC; Excel import as fallback; device user ID mapped to employee; admin sees all, employee sees only their own |
| 3 | Points and leaderboard: positive/negative points, 1 point = 100 BDT added or deducted; every point records reason, given by, and timestamp (audit log); leaderboard ranking to motivate productivity |
| 4 | WhatsApp: welcome message to the employee on login; daily 12:00 PM message with admin-editable text, through the WhatsApp Business Cloud API |
| 5 | Desktop agent (separate application, later): mouse and keyboard active time only (never keystroke content), screenshots with an admin-set daily count; daily/hourly, weekly, monthly, and yearly reports and summary; employee consent and a visible tray icon required |

Frontend scope (owner, 11 Nov 2026): Tasks, KPI rules and points, Leaderboards, Overtime, Salary, Daily reports, AI reports and Complaints are committed and are built with mock data as listed in [frontend-build-plan](../frontend/frontend-build-plan.md#e-phases). They are no longer "possible" or "dropped". Backend work for them still needs its own authorized task.

## Phase 1 scope

- **Authentication:** login, logout, current user, CSRF protection, rate limiting, and session invalidation. No public registration.
- **Employee accounts:** admin creates a linked login account and employee profile atomically with a temporary password; lists, searches, views, edits, and deactivates employees; can issue a new temporary password.
- **First-login onboarding:** an account with a temporary password must change it, then turn on Google Authenticator 2FA and save 10 backup codes. Every later login asks for a 6-digit code. (Frontend mock only for now.)
- **Password recovery:** the `/login/forgot` screen; an admin can reset a person's 2FA from Settings. The backend recovery contract is not decided yet.
- **Office schedule:** admin sets each employee's office start time, office end time, and total working hours; the employee sees their own schedule. Phase 2 attendance uses it to evaluate arrivals.
- **Organization:** company-scoped departments and designations (shown in the UI as "Roles / Post", `/admin/roles`) (owner confirmed for Phase 1 on 2026-10-17); assign either to an employee. Protect referenced records from deletion.
- **Employee portal:** the signed-in employee's own profile and schedule.
- **Admin dashboard (owner confirmed for Phase 1):** basic active-employee, department, and onboarding-status counts derived from authorized company data.
- **Audit:** record security and material business changes (account creation, temporary-password issue, password change and recovery, security-question changes, schedule edits, deactivation) without storing passwords, answers, session identifiers, or recovery tokens.

> Resolved (owner, 2026-10-17): Office hours are same-day times in the company timezone (no overnight shifts); total working hours is entered separately (it may exclude breaks) and must be greater than 0 and at most 24. Security questions are chosen from a predefined catalog; answers are trimmed, lower-cased, and whitespace-collapsed before hashing. Recovery locks for 30 minutes after 5 failed answer attempts per account, and never reveals whether an email exists (unknown emails receive decoy questions). The password policy is in [Server](../archive/laravel/Server.md#environment-variables).

> Resolved (owner, 2026-10-17): Employee fields are employee code, full name, login email, optional phone, optional department, optional designation, joining date, office start time, office end time, total working hours, and active status. The admin hands over the temporary password to the employee in person; no invitation or reset email is sent.

Deactivation sets the user inactive, revokes sessions/tokens, and blocks subsequent API access. It retains employee history and audit records. There is no employee hard-delete endpoint. Company Admin account management is separate from employee management; the last active admin must never be deactivated by a generic employee action.

## Phase 2 — Fingerprint attendance

Planned, not authorized for implementation. A Stellar fingerprint device in the office records punches. A small sync tool on an office PC reads new punches from the device and sends them to the API with a device-scoped credential; the API stores raw punches and derives a daily attendance record per employee using the Phase 1 office schedule. Admin can import an Excel/CSV export of the device log when the sync tool is unavailable. Each device user ID is mapped to exactly one employee in the company; unmapped punches are held for admin review rather than discarded. Admin sees all attendance; an employee sees only their own.

> Decision pending — default assumed: The exact Stellar model and its integration method (vendor SDK, network protocol, or log export) are unconfirmed; the sync tool design waits for the model. The office PC runs Windows 10/11 and is on the same network as the device. If no programmatic access exists, the Excel import becomes the primary path. First punch of the day is check-in and last punch is check-out; arrival after the scheduled start time is "late", with no grace period until the owner sets one.

## Phase 3 — Points and leaderboard

Planned, not authorized for implementation. Admin gives positive or negative points to an employee. One point equals 100 BDT added or deducted; the BDT value is snapshotted on every entry so a later rate change never rewrites history. Every entry records the points, reason, the admin who gave it, and the timestamp, and is append-only: corrections are new reversing entries, and every entry is also written to the audit log. A leaderboard ranks employees to motivate productivity; leaderboards are an approved feature.

> Decision pending — default assumed: Points are given manually by an admin only; no automatic points from attendance or other modules. Points produce a monthly per-employee BDT total that an admin applies to salary outside the system; there is no payroll integration. The leaderboard ranks active employees by net points for the current calendar month (company timezone), is visible to all employees of the same company, and shows name, rank, and net points, while BDT amounts are visible only to admins and to the employee concerned.

## Phase 4 — WhatsApp messaging

Planned, not authorized for implementation. Through the WhatsApp Business Cloud API, the system sends a welcome message to an employee on login and a daily message at 12:00 PM company time whose text the admin can edit. Messages go through the queue, record delivery status, and never contain passwords or recovery information. Employee phone numbers must be present and verified for delivery.

> Decision pending — default assumed: The welcome message is sent once, on the employee's first successful login. The daily message is sent individually to each active employee with a WhatsApp number, using an approved message template whose variable text the admin edits; sending to WhatsApp groups is not assumed, pending confirmation of the Cloud API's group capabilities and limits. Meta business verification, template approval, and messaging costs are owner responsibilities before go-live.

## Phase 5 — Desktop activity agent

Planned, not authorized for implementation; a separate desktop application released later. The agent measures mouse and keyboard **active time only**; it never records keystroke content, typed text, clipboard contents, or key sequences. It takes screenshots up to an admin-set daily count. Reports cover daily (by hour), weekly, monthly, and yearly active time with a summary. The agent runs only after the employee gives recorded consent, shows a visible tray icon whenever it is running, and cannot be hidden.

> Decision pending — default assumed: Screenshots are kept for 30 days, then deleted automatically, and are stored privately (never web-accessible) and viewable only by admins and the employee concerned. The agent's technology, supported operating systems, and idle threshold are chosen when Phase 5 is authorized. Hosting storage capacity for screenshots must be confirmed before Phase 5.

## Company defaults

Company settings begin with timezone `Asia/Dhaka`, currency `BDT`, and locale `en`. Store timestamps in UTC and render in the company timezone. Store joining dates and attendance work dates as calendar dates and office hours as local times. Avoid hardcoded currency symbols, month names, or user-facing strings; Bangla (`bn`) can be added later. Company settings are stored from day one; an owner-facing settings editor is not required in Phase 1. The Phase 3 point value (100 BDT) becomes a company setting when that phase is built.

## Possible future modules

All items below are **possible, not committed**. Their inclusion, order, and acceptance criteria require owner approval.

| Module | Possible scope |
| --- | --- |
| KPI performance reviews | Committed for the frontend (see frontend-build-plan). Periodic scored reviews against company criteria (dropped from the approved roadmap) |
| Leave management | Requests, balances, approval workflows |
| Task management | Committed for the frontend (see frontend-build-plan). Assignments, status, due dates |
| Daily work reports | Committed for the frontend (see frontend-build-plan). Employee updates and manager review |
| Payroll / salary | Committed for the frontend (see frontend-build-plan). Salary records and calculations, including applying point totals, after financial requirements are agreed |
| Intern program and exams | Cohorts, exams, assessment workflows |
| In-app notifications | Committed for the frontend (see frontend-build-plan). Notification center beyond WhatsApp |
| Analytics dashboard | Trends and company-level reporting |
| AI insights | Committed for the frontend (see frontend-build-plan). Optional FastAPI service, with separately approved privacy and model requirements |
| Bangla language | Translated UI and localized formatting |
| Multi-company SaaS billing | Tenant onboarding, plans, subscriptions, platform administration |

## Non-goals

Phase 1 excludes public registration, email delivery, SaaS billing, platform Super Admin workflows, self-service profile edits beyond password and security questions, attendance, points, WhatsApp, the desktop agent, payroll, and production Bangla translation. Phases 2–5 add only their listed features. No phase records keystroke content or monitors employees without consent and a visible indicator. The architecture should accommodate later phases without adding unused business behavior early.

## Glossary

| Term | Meaning |
| --- | --- |
| Company / tenant | One isolated customer organization; represented by `companies` |
| Company Admin / Admin | User administering a single company |
| User | Login identity; company-bound |
| Employee | Company employee profile linked one-to-one to a user |
| Temporary password | Admin-issued password that must be changed at the next login |
| Security questions | Three catalog questions with hashed answers, used for password recovery |
| Office schedule | An employee's office start time, end time, and total working hours |
| Department / Designation | Company organizational grouping / company job title |
| Device user ID | The identifier the fingerprint device assigns to a person, mapped to one employee |
| Punch | One raw fingerprint event from the device or an import |
| Attendance record | Derived daily check-in/check-out summary for one employee |
| Point entry | Append-only positive or negative points with reason, giver, timestamp, and BDT snapshot |
| Leaderboard | Ranking of employees by points for a period |
| Active time | Time with mouse or keyboard activity measured by the desktop agent, without content |
| Tenant context | Trusted current company resolved from the authenticated user |
