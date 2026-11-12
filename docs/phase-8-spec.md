# Phase 8 specification

Build-ready frontend contract based on Phase 6 (`ad3a717`). Owner decisions C-1–C-14 override conflicting design requirements. Reconcile shared files with Phase 7 QA during implementation; preserve its fixes. This documentation task explicitly overrides the usual dev base, phase no-push rule and mandatory changelog/living-document updates: add this file only, commit and push the requested docs branch, never merge.

## Shared conventions

Use existing `ApiClient` (`frontend/src/lib/api/types.ts`), TanStack Query hooks, `mock-adapter.ts`, `me-store.ts`, `work-store.ts`, `admin-c-store.ts`. New contracts belong in `lib/api/phase8-types.ts`; extend existing canonical records, not parallel ledgers. Methods below are Promise-returning ApiClient additions unless identified as existing. Internal store commands can implement them. UI must not import mock data.

All routes below use trailing slashes and static pages; detail IDs use `?id=`, dates/periods use query parameters. No dynamic segments, Server Actions or Route Handlers. Add navigation in `shell/nav.ts` and mobile More sheet. All UI strings belong in `messages/en.json`.

Use current Inter/dark glass tokens: navy #0B1A37, navy-light #13254A, sky #47ACE4, white headings and muted #9FB0CC, existing radius/spacing/shadows. Reuse AppShell/PageHeader, GlassCard/CardHeader/StatCard, Field, Input/Textarea, Button, Select, DatePicker, TimePicker, SegmentedControl/Tabs, Badge/StatusBadge, Table/Pagination, EmptyState, Dialog/DialogContent and toast. No native select/date/time inputs or second component system. Below 768px stack panels/forms, wrap actions, keep 44px touch targets and scroll tables inside cards. Dialog bodies scroll within the viewport. Verify at 1440/1024/768/390; labels, keyboard focus and text status accompany colors; honor reduced motion.

Protected methods require an active completed session: no session → 401 unauthenticated; wrong role → 403 forbidden. Check before record lookup. Admin-only means employees always receive 403 (fix existing admin.get/execute returning 401). Employee-only methods reject admins with 403; derive owner ID from session, never writable input. Own-record foreign/missing IDs return indistinguishable 404; validation 422; conflicting transitions 409. Onboarding sessions can call only their auth step. Laravel later enforces company scope and equivalent policies. Public complaint projections, mention directory and leaderboard public rows are explicit exceptions to employee own-data restrictions; never include private attendance/payroll/reports/internal notes in these projections.

Use versioned, idempotent mock storage migrations; preserve existing user-entered data and historical applied entries. SessionStorage can retain domain data across reload/demo-account switches in one tab. Never persist plaintext passwords, raw backup codes, secrets or blob URLs. Logout clears Query caches. New query keys include viewer identity/period/filter. Mutations invalidate affected my-data/work/admin/dashboard/shell/attendance/salary/report/leaderboard queries; avoid current isolated invalidation paths.

All dates use Asia/Dhaka. ISOInstant means ISO timestamp normalized to UTC; date fields are YYYY-MM-DD. Weeks Monday–Sunday, months calendar months. Keep mock date 2026-11-10. Add injectable Clock.nowInstant anchored at 2026-11-10T11:30:00+06:00 plus real elapsed wall time; persist anchor across refresh. Frozen MOCK_NOW_TIME cannot measure breaks. Types described below use string IDs/date/text unless otherwise stated. Decision = pending|approved|rejected; DecisionAudit contains decidedBy?, decidedAt?:ISOInstant, decisionReason?. Page<T> contains items:T[], total/page/pageSize:number.

## C-1 — Paid Leave

**Screens.** New `/me/leave/`: left GlassCard with From/To DatePickers, read-only Paid Leave, Reason Textarea, “Apply for leave”; right request history with result badges/reasons. New `/admin/leave/`: name/department/month/status filters, request Table, detail Dialog, “Approve”/“Reject”; rejection requires reason. Calendars link here. Mobile stacks form/history and uses existing responsive Dialog.

**Rules.** Inclusive whole days; end >= start; trimmed reason 1–1000 chars; only Paid Leave, no yearly quota. Permit past corrections except ranges touching finalized payroll. Reject overlapping pending/approved requests, dates with punches/active breaks, and ranges with no scheduled workdays. Rejected range may be reapplied. No withdrawal/edit/reversal in this phase. Approval overlays scheduled dates with PL; weekly off remains Off. Preserve raw punches, do not fabricate them. Pending/rejected never mark calendars. Decisions atomic; exact retries return prior result without duplicate effects.

**Data.** LeaveRequest extends DecisionAudit: id, employeeId, from, to, reason, type:'paid', status:Decision, requestedAt:ISOInstant. Add effective AttendanceRecord.leaveRequestId? and summary paidLeaveDays:number. Keep compatible stored leave status; visible label “PL — Paid Leave”. Migrate legacy leave fixtures to approved requests.

**Mock API/access.** Employee `api.leave.mine():LeaveRequest[]`, `apply({from,to,reason}):LeaveRequest`; admin `list({month?,employeeId?,status?}):LeaveRequest[]`, `decide(id,{status:'approved'|'rejected',reason?}):LeaveRequest`. Submission notifies admins; both decisions notify requester, link `/me/leave/?id=`.

**Effects.** Both calendars/dashboard leave totals update. PL keeps full base salary with no bonus/late/absence deduction. Salary breakdown says “Paid leave — no deduction”. Exclude PL from expected reports, missing-report KPI and productivity workdays; no worked time/overtime or leaderboard reward for leave itself.

**Logic tests.** Inclusive/cross-month expansion, Off precedence, overlap/punch/finalized conflicts, rejected invisibility, paid salary, ownership, atomic retry/notifications.

**Backend notes.** leave_requests company/employee/date/status/audit indexes; derive effective attendance. GET/POST `/api/v1/me/leave`; GET `/admin/leave`, POST `/admin/leave/{id}/decision` under same API prefix. Transaction locks overlap/decision and notification outbox.

## C-2 — Calendar

**Screens.** Existing `/me/attendance/` already browses past months: preserve arrows and add “This month”; calendar/summary/Table follow selected month. Disable next beyond current month; no lower navigation bound. Existing `/admin/attendance/` adds Calendar/Table control: monthly employee-by-day matrix, sticky employee Name column, name/department filters and roster pagination. All 27 employees accessible, including no records. Mobile horizontally scrolls matrix and offers selected-date named list; never anonymous dots or omitted employees.

**Rules/data.** Missing historical data is “No attendance records”, not fabricated absence. Pre-joining dates —, weekly off Off, approved leave PL, future blank except PL; classify actual completed-day records consistently. AttendanceMonth {month,records:AttendanceRecord[],leave:LeaveRequest[],availableFrom?}. AdminAttendanceMonth adds employees:PublicEmployee[]. Separate paid-leave count.

**Mock API/access.** Employee `api.calendar.mine(month):AttendanceMonth`; admin `api.calendar.list(month,{departmentId?,search?,page?}):Page<AdminAttendanceMonth>` (one page item contains paged employees and only their records). Preserve `attendance.listForEmployee` but enforce own ID for employees, company access for admin. Use shared effective attendance selector.

**Effects.** Dashboard links preserve ?month=. CSV includes names/PL; salary/late summaries use selected month only. Reports use same workday/leave rules.

**Logic tests.** Month/year/leap rollover, empty history, named roster including missing records, pagination, own-data isolation, PL/Off/future/pre-joining precedence.

**Backend notes.** Employee/punch/attendance tables plus leave requests; GET `/me/attendance?month=` and `/admin/attendance?month=&page=`. Company-scoped employee projection/left join retains missing-punch employees.

## C-5 — Employee-owned tasks (foundation for reports)

**Screens.** Existing `/me/tasks/` has two GlassCards “Today's Task” and “Upcoming Task”; buttons “Add today's task”/“Add upcoming task” open shared Dialog with title, optional client/note, priority and upcoming DatePicker. Own status Select and “Change date” remain. Preserve useful Kanban/Table views. `/admin/tasks/` retains filters/names/details but remove New task, column add buttons, creation form, drag/drop and all status/assignment controls. Mobile stacks sections/cards, optional scrolling table.

**Rules/data.** Today's due=today; Upcoming requires future date. Open owned tasks can reschedule to today/future, never past. Selectors roll due-today Upcoming into Today; past-due open stays in Today with Overdue badge. Retain done history. Add WorkTask.createdBy, createdAt:ISOInstant, updatedAt:ISOInstant, originalDue, legacyAssignedBy?. Ownership remains employeeId derived from session. Preserve historical admin-assignment audit separately; new tasks are self-entered. No deletion needed. Stable completion event prevents repeated awards on status toggles; rescheduling does not retroactively improve points.

**Mock API/access.** Employee `api.tasks.mine():WorkTask[]`, `create(TaskInput):WorkTask`, `reschedule(id,due):WorkTask`, `setStatus(id,status:TaskStatus):WorkTask`. TaskInput {title,client?,note?,priority:'low'|'medium'|'high',bucket:'today'|'upcoming',due?}. Admin reads work.get only. Remove WorkCommand createTask/taskStatus from admin API; old me.execute(taskStatus) must delegate to same owner guard or be retired.

**Effects.** Dashboard/task counts and daily draft list seeds update. Eligible completion creates one pending C-11 candidate, no immediate award. No admin assignment notifications.

**Logic tests.** Ownership/admin-write denial, dates, reschedule/overdue grouping, legacy migration and completion-event dedupe.

**Backend notes.** tasks owner/creator/original_due/audit fields, task_events. GET/POST `/me/tasks`, PATCH `/me/tasks/{id}` and `/status`; GET `/admin/tasks` only, no admin write policies/routes.

## C-8 — Monthly late policy

**Screens.** `/admin/settings/` Late policy: “Lates per salary-day cut” defaults 3; Grace minutes defaults 10; “Save policy”. Fixed explanation “Day rate = base ÷ 30”, remove divisor editing. Employee attendance/salary and admin salary/breakdown show month count/cuts/remainder/reset date; responsive stacked explanation/inputs.

**Rules/data.** DEFAULT_SALARY_POLICY threshold=3; positive integer configurable 1–31. SalaryPolicy divisor fixed 30. Late strictly after employee officeStart + configured grace; equality on time. One qualifying day/month, no PL/Off or duplicate punches. cuts=floor(lates/threshold), remainder=lates%threshold, deduction=round(cuts*base/30), never round day rate first. 5→1 salary day; 6→2. Monthly remainder resets, no carry field. Settings immediately affect unfinalized previews; finalized snapshots retain saved policy. Example base 32000, approved +18/−5 points, three lates → 32233; two lates →33300.

**Mock API/access.** Existing admin.execute(settings) validates threshold/divisor. Employee reads policy and own attendance/salary only. Saving policy must not recreate reviewed KPI events.

**Effects.** Update warnings, salary grouping, CSV, dashboard/roster states and all 2-lates copy. Late salary deduction is independent of KPI approval: rejected late KPI does not cancel salary policy. No new absence/minute deduction.

**Logic tests.** 0/1/2/3/5/6, exact grace, month/year reset, changed threshold, rounding, duplicate/PL exclusion and finalized stability.

**Backend notes.** Company policy versions/audit and finalized payroll policy snapshots; PATCH `/admin/settings/late-policy`; existing payroll GETs calculate server-side per month.

## C-10 — Manual KPI adjustments

**Screens.** `/admin/points/` and salary-breakdown Manual adjustment reuse ManualPointsModal: employee, Give/Deduct, positive integer magnitude, required Reason and “Add adjustment”; show signed points/BDT before confirming. No total editing/ledger deletion. Employee `/me/points/` shows immutable reason/admin/date. Mobile form stacks.

**Rules/data.** Retain trimmed reason 1–200 chars; no zero/fractions. Manual action applies immediately as explicitly reviewed admin action. Mistakes corrected by new opposite entry with written reason/reference, never rewriting history. Extend PointEntry with createdAt:ISOInstant, createdBy and adjustsEntryId?. Use actual session admin, not hardcoded Sadia. Current business date; no finalized-month backdating.

**Mock API/access.** Existing admin-only `work.execute({kind:'manual',value:{employeeId,direction,points,reason,notify,adjustsEntryId?},idempotencyKey})`; extend command type for key. No generic point-total setter. Same key returns same adjustment once; conflicting reuse 409.

**Effects.** Applied points/salary/KPI rank update; notify honors toggle. Finalized payroll stays unchanged. No productivity score effect.

**Logic tests.** Reason/zero/fraction/sign/BDT, admin audit, 401/403, retries, additive correction and finalized date guard.

**Backend notes.** Immutable point_entries source/reason/audit/correction FK/idempotency unique key. POST `/admin/points/manual`, no PATCH total/delete.

## C-11 — KPI Approve list

**Screens.** `/admin/points/` tabs Applied points / KPI Approve list. Table: name, event date, rule/reason, signed proposal, BDT, “Approve”/“Reject”; confirmation Dialog, required rejection reason. Pending/Approved/Rejected/All filters retain decisions. `/me/points/` shows own Pending review and decision history; pending label “Not included in your points or salary”. Mobile candidate cards expose same actions.

**Rules/data.** EVERY automatic +/- (attendance/task/report/missing-report/overtime) creates KpiCandidate, not PointEntry. Overtime approval approves time only, proposed KPI still waits. KpiCandidate extends DecisionAudit {id,employeeId,eventId,ruleId,ruleVersion,eventDate,proposedPoints:number,reason,status:Decision,createdAt:ISOInstant,appliedEntryId?}. PointEntry.candidateId? unique. Snapshot rule/amount; rule edits affect future events only. Stable source event/rule/version key prevents retries, refresh, toggles or rejection recreating awards. Read-only rule preview never enqueues. Approval creates one immutable ledger entry atomically; rejection none. Pending candidates never enter sumPoints input. Migrate known historical applied automatic points with approved audit; do not make paid history pending.

**Mock API/access.** Admin `api.kpi.candidates({status?,employeeId?,month?}):KpiCandidate[]`, `decide(id,{status:'approved'|'rejected',reason?}):KpiCandidate`; employee `mine({month?}):KpiCandidate[]` own only. Internal enqueueAutomaticPoints(event) is not a client-controlled endpoint. Replace immediate overtime insertion in work-store and all other event producers.

**Effects.** Only applied ledger feeds salary/dashboard/KPI leaderboard. Pending employee visibility is YES, clearly separated from totals. Notify once on decision (optional one pending alert). Event date governs period. Approval into finalized payroll month returns 409; retain pending, allow rejection, offer separately reasoned current-month manual adjustment. Never reopen/backdate finalized salary silently. Productivity is independent of KPI proposals.

**Logic tests.** Pending positive/negative excluded across all consumers, rejection never applies, concurrent/repeated approval once, source dedupe including rejected, rule snapshots, overtime two-stage approval, historical migration, access/finalized guard.

**Backend notes.** kpi_candidates with unique source key, point_entries.candidate_id unique, versioned rule/events. GET `/admin/kpi/candidates`, POST `/admin/kpi/candidates/{id}/decision`, GET `/me/kpi/candidates`; transaction/row lock/outbox. Scheduled report-missing excludes PL/Off.

## C-12 — Meeting Zone

**Screens.** New `/me/meetings/`: Log meeting card with date (today default), title, start/end TimePickers, optional note, “Save meeting”; filtered own list, “Edit meeting”. Admin dashboard employee time details and report detail show meetings read-only; no admin authoring. Mobile form then list.

**Rules/data.** Title 1–200, note <=1000; end>start, same day, no future end/pre-joining; inside recorded attendance interval (today may end at current clock). No own meeting overlap or break overlap. Historical edit allowed unless referenced in submitted report, then locked in this phase. Meetings count as work once, never additional/subtracted time. MeetingEntry {id,employeeId,date,title,startAt:ISOInstant,endAt:ISOInstant,note?,createdAt:ISOInstant,updatedAt:ISOInstant}.

**Mock API/access.** Employee `api.meetings.mine({from,to}):MeetingEntry[]`, `save({id?,date,title,startTime,endTime,note?}):MeetingEntry`; admin `list({employeeId,from,to}):MeetingEntry[]` view only. Own ID derived; reject writes on PL/Off without a valid attendance interval.

**Effects.** Daily draft meetings refresh; submitted snapshots feed weekly/monthly/productivity. Dashboard meeting totals refresh. No new salary/KPI award or mandatory notification solely for logging.

**Logic tests.** Time/attendance bounds, meeting/break overlap, scope, submitted-reference lock and aggregate dedupe/no double work.

**Backend notes.** meetings company/employee/interval index. GET/POST/PATCH `/me/meetings`, GET `/admin/meetings`; policies and interval validation.

## C-13 — Lunch Zone and persistent timer

**Screens.** New `/me/lunch/`: today's break history and “Start break”; dashboard Lunch Zone shortcut. Start opens centered glass-strong timer HH:MM:SS and “Stop break” over employee AppShell. Inert background locks navigation/topbar/shortcuts/notifications. Reuse Dialog with no Close button, prevent Escape/outside dismissal, trap focus. Stop commits first then centered “Break ended” confirmation with duration and “Continue”; ended state unlocks even if confirmation dismissed. Dashboard Break today / Working time StatCards. `/admin/dashboard/` active-break list shows name/start/elapsed/Over 1 hour flag and “End break” with required reason. Mobile retains centered timer/large Stop.

**Rules/data.** One active break/employee; multiple stopped daily breaks. Must be checked in, not checked out/PL or in meeting. Persist start before lock; hydrate active state before exposing usable app after refresh. Elapsed=clock timestamp difference, never tick count. Active refetch on focus and <=15s polling lets admin end unlock employee. Explicit Log out action allowed inside lock; same-account login restores it. No automatic stop at hour/office end. At >=3600 seconds send one employee reminder and admin flag/notification per break; evaluate on tick/read/reopen and dedupe. Closed browser cannot receive mock reminders; real scheduler later. Cross-midnight active break remains and totals split by Dhaka date. Block report submission for date with active break. Admin ends at current clock only, reason required; retry stop returns saved end. Clamp backward-clock elapsed >=0, record diagnostic; server authoritative later.

BreakEntry {id,employeeId,startedAt:ISOInstant,endedAt?:ISOInstant,endedBy?,endReason?,remindedAt?:ISOInstant,version:number}. TimeTotals {grossSeconds,breakSeconds,workingSeconds,meetingSeconds,approvedOvertimeSeconds:number}. Shared helper unions break intervals, clips to attendance/date, subtracts once: working=max(0,gross−break). Meetings inside work count once; overlap invalid. Raw break duration displayed separately from deductible overlap if missing attendance. Historical missing checkout has no invented gross interval; flag it. Current day can use current clock. Overtime uses approved after-office interval minus overlapping breaks, preserving existing full-hour threshold/daily KPI cap. Base salary gets no new per-minute deduction.

**Mock API/access.** Employee `api.breaks.mine({from,to}):BreakEntry[]`, `active():BreakEntry|null`, `start():BreakEntry`, `stop(id):BreakEntry`; admin `listActive():BreakEntry[]`, `end(id,{reason}):BreakEntry`. No writable employeeId/start/end/duration. Atomic retries/storage failure preserve prior state; failed stop cannot show unlocked success.

**Effects.** Both dashboards, attendance, reports/exports and overtime share net-work helper. Reminder itself never awards/deducts KPI. Submitted report/finalized payroll snapshots remain fixed; corrections flagged, not silently overwritten.

**Logic tests.** Refresh lock restoration, one-active conflict, stop/admin-end idempotency, 3599/3600 once, injected/backward clock, overnight/month split, interval union/clipping, nonnegative work, net overtime, report gate, access/storage failure.

**Backend notes.** break_entries audit/version, active-per-employee transaction constraint. GET `/me/breaks`, `/me/breaks/active`; POST `/me/breaks/start`, `/me/breaks/{id}/stop`; GET `/admin/breaks/active`, POST `/admin/breaks/{id}/end`. Server timestamps/scheduler/outbox; polling works on cPanel, no WebSockets required.

## C-3 — Structured daily report and real generated PDF

**Screens.** Replace `/me/daily-report/` upload with Daily/Weekly/Monthly/History tabs. Daily: read-only Name/Role, DatePicker, neat editable ordered Done/Upcoming lists with “Add completed task”/“Add pending task” and remove controls; read-only automatic Meetings/Break time/Working time with zone links. Seed from own C-5 tasks, allow free text. “Save draft”, “Preview PDF”, “Submit report”. Desktop form/preview columns, mobile stacked. History table date/kind/submitted time with View/Download PDF. `/admin/daily-reports/` becomes Daily/Weekly/Monthly submitted-report browser with employee/department/date filters and detail/PDF Dialog, view-only. Details use ?id=.

**Rules.** Date <=today and >=joining; one submitted daily per employee/date; draft editable, submitted immutable/retry-safe. Empty lists allowed with “No completed tasks”/“No pending tasks”; entirely empty report requires Day note 1–1000 chars. Each list max50, text1–500 trimmed, stable IDs. Task deletion never erases saved text. Active break on selected date blocks submission. Meetings/stopped breaks refresh draft; submit captures immutable sources. Later corrections flag source-changed detail rather than rewrite submitted PDF. No upload/file validation path.

**Data.** Replace current DailyReport file/HTML-only contract with DailyReportV2, then alias DailyReport to it after migration:

```ts
interface ReportItem { id:string; text:string; taskId?:string; dueDate?:string }
interface ReportTimeSnapshot {
  meetings:MeetingEntry[]; breaks:BreakEntry[];
  grossSeconds:number; breakSeconds:number; workingSeconds:number;
  approvedOvertimeSeconds:number;
}
interface PdfMetadata { fileName:string; contentHash:string; generatorVersion:string }
interface DailyReportV2 {
  id:string; employeeId:string; date:string; nameSnapshot:string; roleSnapshot:string;
  done:ReportItem[]; upcoming:ReportItem[]; dayNote:string; time:ReportTimeSnapshot;
  status:'draft'|'submitted'; submittedAt?:ISOInstant; sourceVersion:string; pdf?:PdfMetadata;
}
interface ReportQuery {
  kind?:'daily'|'weekly'|'monthly'; from?:string; to?:string;
  employeeId?:string; departmentId?:string; page?:number;
}
```

**Mock API/access.** Employee `api.reports.saveDailyDraft({date,done,upcoming,dayNote}):DailyReportV2`, `submitDaily(id):DailyReportV2`, `mine(query:ReportQuery):Page<EmployeeReport>` (employeeId filter forbidden); admin `list(query):Page<EmployeeReport>` submitted only. Shared `get(id):EmployeeReport`, `downloadPdf(id):Blob` allow owner or admin. EmployeeReport=DailyReportV2|PeriodReport. Retire MyCommand submitReport file payload and file-validation helpers.

**PDF.** Must generate actual application/pdf bytes on Submit, not HTML/toast/print dialog. Unchanged public/logo-256.png, company heading/name/role/date, both lists, meetings/break/work totals, submission timestamp/page numbers. Wrap/paginate long text. Fixed-stack proposal: deterministic minimal PDF writer `lib/reports/pdf.ts` renders paginated content/logo via browser Canvas to JPEG and embeds JPEG pages in PDF containers; no new npm package. Wait for fonts/logo; support Unicode via loaded Inter/browser fallback, escape text. Raster PDF text is not selectable, a documented tradeoff until server PDFs. Generate bytes before atomic submit; failure leaves draft, shows retryable error, no KPI/notification. Store canonical content/metadata, regenerate download bytes, never persist blob URLs; revoke on viewer close. Filename `istiak-ads-daily-<employeeId>-YYYY-MM-DD.pdf`.

**Effects.** Counts derive from submitted records/expected scheduled dates (exclude PL/Off/pre-joining); late subset of submitted when submission Dhaka date is after report date, preserving current reportStatus logic. Admin notification on submit. Matching report KPI rule creates pending candidate only. Snapshots supply C-4/C-14.

**Logic tests.** Lists/date/owner/unique submission, snapshot immutability/autofill, missing-day exclusions, atomic PDF failure, PDF header/xref/page layout/escaping with injected raster fixture; no UI markup tests.

**Backend notes.** daily_reports unique company/employee/date, report_items, report_time_snapshots/private report_files. PUT `/me/reports/daily`, POST `/me/reports/{id}/submit`; GET `/me/reports`, `/admin/reports`, authorized `/reports/{id}` and `/reports/{id}/pdf`. Server PDF/private storage, transaction/idempotency/outbox.

## C-4 — Weekly and monthly reports

**Screens.** Weekly/Monthly tabs above: period picker, source days/coverage, “Generate summary”, editable summary, “Save draft”, review checkbox, “Submit weekly report”/“Submit monthly report”. Admin submitted report tabs show everyone's individual summaries; `/admin/ai-reports/` retains company aggregate analytics, links to submissions. Mobile stacks facts/editor.

**Rules/data.** Closed Monday–Sunday weeks/calendar months only; open shows Available after end date. Summarize submitted daily directly (monthly never weekly+daily). Missing expected days visible; allow incomplete submission after explicit acknowledgement. No sources cannot generate. Deterministic mock summary includes Done/Upcoming, meetings, break/work/overtime; no real AI/network. Require “I reviewed this summary”; edits optional. Regenerate edited draft only after confirmation. New daily sources mark draft stale; regenerate or explicitly acknowledge current coverage before submit. One immutable employee/kind/period submission, retry-safe.

PeriodReport {id,employeeId,kind:'weekly'|'monthly',from,to,sourceReportIds:string[],sourceVersion,generatedSummary,editedSummary,coverage:{submitted:number,expected:number,missingDates:string[]},totals:ReportTimeSnapshot,reviewed:boolean,acknowledgedIncomplete:boolean,status:'draft'|'submitted',submittedAt?:ISOInstant,pdf?:PdfMetadata}. Deduplicate meeting/break snapshots by ID.

**Mock API/access.** Owner-only `api.reports.generatePeriod({kind,from}):PeriodReport`, `savePeriodDraft(id,{editedSummary,reviewed,acknowledgedIncomplete}):PeriodReport`, `submitPeriod(id):PeriodReport`. Reuse C-3 own/admin read/list/download and branded PDF generator. Admin sees submitted only, never edits drafts.

**Effects.** Kind-specific counters/admin notifications. Period text/submission never double-counts time or creates daily-report KPI/productivity credit. Draft staleness updates from daily sources.

**Logic tests.** Week/year/leap boundaries, missing coverage/review gates, dedupe, editing/regeneration/stale detection, immutable retry.

**Backend notes.** period_reports unique employee/kind/from, period_report_sources/private PDF. POST `/me/reports/periods/generate`, PUT `/me/reports/periods/{id}`, POST `/me/reports/periods/{id}/submit`; shared lists. Mock deterministic service until separate AI authorization.

## C-6 — Shared complaints and mentions

**Screens.** `/me/complaints/`: narrow left card with “New complaint”, right shared list, All/Mine/Tagged filters, search and detail/public-message view. Button opens centered Dialog: subject/category/body, Hide my name, mention chips, “Save draft”/“Send complaint”. Typing @ opens keyboard-operable filtered usernames from every company account, including admins, using existing Popover/glass-strong styling. `/admin/complaints/` keeps inbox/detail and separate internal-note composer. Mobile action card above list, centered viewport-bounded modal.

**Rules.** Every employee sees all company complaints regardless of tags/status/validity. Hide my name returns Anonymous to every other employee; author sees “You (hidden)”; admin sees actual identity/Hidden badge. Redact author ID/username/avatar/message author leaks throughout DTOs/notifications/exports. User-written self-identification cannot be prevented. Internal notes and their existence/count never enter employee responses. Public visibility grants no status/internal-note rights; employees create and read only in this phase. Mention tokens bind account IDs, not display names; validate company IDs, dedupe recipients, own mention no self-notification. Directory includes inactive accounts labeled Inactive, but they receive no notifications. Only Send committed tags notifies; drafts/typing never do.

**Animation.** Extend current Dialog open/closed state classes: 160ms opacity0→1 and scale.96→1, reversed on close; retain Radix presence for exit. Existing focus trap/return/Escape preserved. Reduced motion skips scaling/duration. Targeted primitive enhancement must preserve other dialogs.

**Data.** MentionAccount {id,username,displayName,role:'admin'|'employee',active:boolean}, separate from PublicEmployee. ComplaintInput uses taggedAccountIds:string[], migrate employee tags. PublicComplaint replaces MyComplaint: {id,title,category,body,raisedAt,resolution:ComplaintResolution,validity:ComplaintValidity,mine:boolean,authorLabel,tagged:{id,username}[],messages:PublicComplaintMessage[]}. Public messages contain sanitized labels, no hidden author IDs/internal flag. Admin retains private Complaint type. selectMyData must use same sanitizer.

**Mock API/access.** Employee `api.complaints.listPublic({filter:'all'|'mine'|'tagged',search?,page?}):Page<PublicComplaint>`, `getPublic(id):PublicComplaint`; shared authenticated `mentionAccounts():MentionAccount[]` permits admin as well. Creation/draft keep me.execute sendComplaint/saveComplaintDraft with new payload. Admin detailed read remains admin.get. All public data company-scoped; no raw employee/account payload expansion.

**Effects.** Tags notify employees/admins once; dedupe admin inbox alert and mention for same recipient. Routes `/me/complaints/?id=` or `/admin/complaints/?id=` by role. No salary/KPI/report/leaderboard consequences for filing/tagging/validity.

**Logic tests.** Untagged viewer sees complaint, deep anonymity/internal-note redaction including notifications, admin mentions/inactive/duplicate/self handling, draft no send, foreign IDs denied.

**Backend notes.** complaints/complaint_messages/complaint_mentions referencing users; company public Resource separate from admin Resource. GET `/complaints`, `/complaints/{id}`, `/accounts/mentions`; POST `/me/complaints`, PUT `/me/complaint-draft`; policies/outbox, restricted internal message queries.

## C-7 — Complaint statuses

**Screens.** Admin detail two Selects: Resolution Review/Resolved/Unsolved; Validity Not assessed/Valid/Invalid; “Save status”. Employee list/detail read-only badges; both pages combine filters; mobile wraps controls.

**Rules/data.** Clean model: ComplaintResolution='review'|'resolved'|'unsolved', ComplaintValidity='unassessed'|'valid'|'invalid'. New review/unassessed. All nine combinations permitted: Invalid can be Resolved by closure; Valid can be Unsolved. Validity never auto-resolves. Review can reopen. Unassessed is neutral initial state, not another owner resolution status. Migrate open/in_review→review, resolved→resolved, validity unassessed. ComplaintStatusEvent {id,complaintId,by,at:ISOInstant,fromResolution,toResolution,fromValidity,toValidity} audits changes.

**Mock API/access.** Admin-only `api.complaints.setStatus(id,{resolution,validity}):Complaint` atomically replaces AdminCommand complaintStatus. Employees 403. No-op sends no audit/notification; real change notifies author with sanitized result.

**Effects.** Unresolved sidebar/dashboard count=Review+Unsolved, regardless of validity. Migrate badges/counts/filter labels. No automatic KPI penalty.

**Logic tests.** Migration/all combinations/reopening/no-op, counts, authorization and public projection.

**Backend notes.** resolution/validity columns, complaint_status_events; PATCH `/admin/complaints/{id}/status` policy/audit transaction.

## C-9 — First login and eight backup codes

**Screens.** `/admin/employees/new/` and edit security Dialog allow admin-set Temporary password, Show/Hide, “Set temporary password”, private in-person handoff/login slip. Preserve welcome→new-password→2fa-setup→backup-codes routes. Password change before Google Authenticator setup; confirmation before exactly 8 codes. `/me/profile/` Security “Regenerate backup codes” requests current password+OTP; show eight once with Copy/Download/“I saved my codes”. Admin can reset setup but cannot view codes. Mobile existing auth card/two-column code grid.

**Rules/data.** Eight unique one-use codes; regeneration invalidates all old and restores8, reset clears codes. Only OTP confirms a newly provisioned authenticator, never backup code. Auth-step checks inside adapter prevent skipping. Existing fixed OTP and non-scannable QR remain clearly marked mock. Mock admin-issued credentials/new employees must actually authenticate and persist onboarding completion; retain only salted verifier/digest state, never plaintext credentials/raw backup codes. This mock digest strategy is not production password security. Existing named demos remain usable. Internal BackupCodeState {generationId,codeDigests:string[],usedDigests:string[]}; MySecurity.backupCodesLeft derived. Do not return credentials from employee list/get.

**Mock API/access.** Admin `api.employees.setTemporaryPassword({employeeId,temporaryPassword}):void`, sets must-change and invalidates prior credential/onboarding state. Existing auth method signatures remain; backupCodes returns eight only at display step, verifyCode consumes unused code digest. Owner `api.security.regenerateBackupCodes({currentPassword,otp}):string[]` preferred over old bare MyCommand; retire bare command bypass. Clear raw codes/form inputs after one-time display; code-display reload must never regenerate silently (show “Generate replacement codes” with confirmation and invalidate old generation).

**Effects.** Update fixture arrays, login copy, security counters, reset helper hardcoded10, recovery tests and slip. Notify reset/regeneration without secret values. No KPI/payroll effects.

**Logic tests.** Eight uniqueness/one-use, old invalidation, OTP setup gate, wrong password/OTP, first-login order/reload, admin credential/new-account authentication and secret-free DTOs.

**Backend notes.** Laravel password hashing, must_change_password/onboarding flags, encrypted TOTP secret, hashed backup codes and audit. POST `/admin/employees/{id}/temporary-password`; password/setup/confirm endpoints; POST `/me/security/backup-codes/regenerate`, rate limits/session invalidation. Provision scannable Google Authenticator QR in backend task.

## C-14 — Mock AI productivity

**Screens.** Extend existing Productivity tab on `/me/leaderboards/` and `/admin/leaderboards/` using surface/leaderboards. Preserve Weekly/Monthly/All, podium/Table; add score/100, coverage, Mock AI label and “How score is calculated” Dialog. Employee sees own detailed inputs via “My score details”; other rows public name/department/rank/score/coverage only. Admin may open every employee breakdown. Employee dashboard own score, admin dashboard average/link. Mobile cards/scrolling table; no private inputs in public rows.

**Formula v1 (proposed deterministic default).** Score each eligible completed scheduled day since joining, excluding Off/approved PL; average eligible day scores for period. Today provisional, excluded from rank until complete. Missing evidence contributes zero, never disappears from denominator. S=scheduled office seconds; W=net worked seconds (meetings included once); B=break seconds overlapping attendance; M=union meeting seconds within net work; O=approved net overtime capped10800 seconds and <=W. D=distinct completed task IDs plus free-text Done items in submitted daily report, deduping task references and case/whitespace-equivalent free text; U=distinct Upcoming items. R=1 submitted daily report else0; D/U credit zero without report.

```text
reportQuality = R * (0.5 + 0.3*min(D/5,1) + 0.2*min(U/3,1))
workCoverage = min(max(W-O,0)/S,1)
breakEfficiency = W+B>0 ? W/(W+B) : 0
overtimeContribution = min(O/10800,1)
meetingBalance = M==0 ? 0.5 : min(M/1800,1)*min(1,(0.4*W)/M)
score = round(40*reportQuality + 30*workCoverage + 15*breakEfficiency
              + 10*overtimeContribution + 5*meetingBalance)
```

Clamp all components0..1/score0..100; S<=0 ineligible. No meetings receives neutral half-credit; proportionate meetings up to5 points, meeting-heavy days limited. Overtime contributes at most10 and excluded from core workCoverage. Example S28800,W27000,B1800,M1800,O0,D5,U3,R1 → round(40+28.125+14.0625+0+5)=87. UI “Demo estimate from recorded activity”; this transparent heuristic is not validated employee evaluation.

Period=round(sum daily scores/eligible days); no eligible dates score null, No data, unranked. Coverage=submitted daily/eligible dates. All=all available eligible history with displayed range. Descending score, equal scores share competition ranks1,1,3; stable name then ID ordering. Previous matching period rank, none for All. Submitted dates use locked report/time snapshots; missing-report days use canonical time and zero report credit. Draft/weekly/monthly wording never changes score; later source corrections flag snapshots, never silently rewrite.

**Data/API.** ProductivityInputs {date,scheduledSeconds:number,workingSeconds:number,breakSeconds:number,meetingSeconds:number,approvedOvertimeSeconds:number,doneCount:number,upcomingCount:number,reportSubmitted:boolean}. ProductivityScore {employeeId,from,to,score:number|null,coverage:number,eligibleDays:number,formulaVersion:'v1',inputs:ProductivityInputs[],components:Record<string,number>,provisional:boolean}. Employee `api.productivity.mine({period}):ProductivityScore`; admin `details(employeeId,{period}):ProductivityScore`; shared authenticated `leaderboard({period}):ProductivityRank[]`, where ProductivityRank {employee:PublicEmployee,rank:number|null,score:number|null,coverage:number}. period is existing LeaderboardPeriod. Replace fixture-only ProductivityRecord consumers with shared pure scorer; public DTO excludes source text/time breakdown.

**Effects.** Daily submission, net time, approved overtime/leave refresh scores and company AI report derived averages. KPI approvals/manual points do not change productivity; productivity never changes salary/KPI. Approved-only KPI totals still govern any KPI values displayed alongside this separate metric.

**Logic tests.** Example87, bounds/missing report/time, no-eligible unranked, PL/Off, duplicate items, meetings no double-count, overtime cap, coverage denominator, boundaries/ties, private-input scope.

**Backend notes.** Optional productivity_snapshots company/employee/date/formula/input hash; derive from reports/attendance/breaks/meetings/overtime without external AI. GET `/me/productivity`, `/admin/employees/{id}/productivity`, `/leaderboards/productivity`; source-version cache invalidation.

## Conflicts and reconciliation checklist

Design PDF `docs/design-reference/Istiak Ads Management.pdf` is absent in this worktree (documented as local/uncommitted). PDF conflicts below are supported by build-plan/living documentation and code, not fresh visual page inspection. Build agents should inspect PDF if available for spacing/details; owner decisions win. Preserve dark glass.

| Current source/behavior | Required change |
| --- | --- |
| Build-plan route map lacks zones/leave | Add four routes: /me/leave, /admin/leave, /me/meetings, /me/lunch and mobile nav. |
| Generic Leave fixtures/status without approval | Approved Paid Leave projection/PL, pending/rejected absent, paid, no annual limit; migrate existing leave. |
| Employee attendance already has arrows; history sparse | Preserve browsing, full selected-month query/empty distinction; admin named roster calendar. |
| me/report-screen, submitReport payload and file schemas implement upload | Replace with structured lists/time snapshots and actual branded PDF/history; retire file validators. |
| DailyReport pages/sizeMb and admin preview/download are mock HTML/toasts | Canonical structured records, real PDF bytes, snapshot sources, derived report counts. |
| AiReport fixtures are static company summaries | Separate individual reviewed weekly/monthly submissions; company analysis derives updated facts. |
| work/tasks-screen has New task/column add/status/assignment controls | Remove all admin write controls AND API paths; employee self-owned creation/rescheduling. |
| complaintForViewer returns author/tagged only | All employees see sanitized company complaints. |
| Complaint anonymity only protects tagged viewer; raw message author names | Redact for every other employee, including nested messages/notifications; notes never leave admin DTO. |
| Current employee complaint form/layout and colleague tagging | Left New complaint/right list, centered enter/exit animation, @username account directory includes admins. |
| ComplaintStatus open/in_review/resolved and hardcoded store whitelist | Two dimensions Review/Resolved/Unsolved + Not assessed/Valid/Invalid; update schemas/badges/counts. |
| payroll default/fixtures/build-plan/messages/tests use 2-late cut | Default3, monthly reset, updated warning/grouping/examples; divisor fixed30. |
| Settings allows day-divisor edits | Remove editability for this contract; keep historical finalized snapshots. |
| Auth fixture/comments/copy/reset helper use ten reusable fixed codes | Eight unique one-use codes, invalidation/regeneration; setup OTP only. |
| New employee credentials do not extend fixed demo login; onboarding restarts | Admin-entered temp verifier supports login/forced change/persisted steps without plaintext storage. |
| QR placeholder non-scannable | Keep explicit mock label; real scannable provisioning later backend. |
| Manual points already requires reason but by-name hardcoded | Additive-only everywhere, real admin audit/idempotency/correction, no total editor. |
| work-store overtime inserts PointEntry immediately; dashboard suggests instant bonuses | Every automatic +/- queues; approval alone inserts ledger; update optimistic copy/event producers. |
| workWithHistory/payroll/rank aggregate ledger arrays | Keep pending separate, applied-only inputs; historical approved migration. |
| Work-time selectors use gross punches | Shared break subtraction/meeting inclusion, no double counting; shell-level persisted lock. |
| MOCK_NOW_TIME frozen and query invalidations isolated | Persist elapsed anchor, use common source selectors and invalidation graph. |
| Productivity seeded dated scores | Formula v1/coverage/tie ranks from source snapshots, private detailed projections. |
| admin.get/execute sends401 to employee | No session401, employee403 across admin surface. |
| Backend docs still security-question onboarding | Later Laravel must adopt temp password→Authenticator→8-code contract. |
| PDF task actions/upload/10-code grid/2-late salary examples/immediate KPI wording | Owner workflow supersedes these documented old designs; recompute totals, reuse glass components. |
| Ordinary dev-base/changelog/no-push rules | Spec-only owner exception; implementation runs resume normal requirements. |

## Demo data changes

Keep 27 names/IDs, department distribution and branding; preserve admin/employee/first-login demos. Versioned idempotent migrations preserve edits; historical paid points stay applied. All totals derive from records, never force old PDF aggregates.

- August–November attendance, named rows including missing-history employees, Off/pre-joining/PL cases, monthly late counts0/2/3/5/6 and prior-month remainder. Finalized October retains its saved policy. Leap/year boundary unit fixtures.
- Pending/approved/rejected leave with reasons, month boundary/Off range; current two leave employees backed by approved requests, no conflicting punches.
- Today/Upcoming/overdue/rescheduled/done/blocked own tasks, legacy assignment audit; stable completion event references.
- Structured daily reports over two closed weeks/closed month, today's draft, missing workdays, long/Unicode PDF text, generated/edited/incomplete/submitted period examples. Real sources determine coverage/counts.
- Untagged-viewer complaint, anonymous author, admin/multiple/inactive tags, all status dimensions, public reply/internal note; sanitized notifications.
- Pending positive/negative, approved/rejected automatic candidates, approved overtime pending KPI, manual +/-/correction reasons, finalized-month pending example. Ledger links reconcile exactly.
- Multiple stopped breaks, active below/above hour, admin-ended reason, missing checkout; non-overlapping meetings and locked report snapshots; overnight unit fixture. Active fixtures use elapsed clock.
- Derived high/medium/low/tied/unranked productivity with missing evidence and PL exclusions; no hardcoded podium.
- Temporary credential onboarding/new account, eight-code generation/partially used/regenerated state, own leave/mentions/KPI/reminder/report notifications and viewer read-state. No secrets in aggregate DTOs.

## Two build prompts

### 8A — Foundations and operational workflows

Implement C-1, C-2, C-5, C-8, C-10, C-11, C-12, C-13: shared typed contracts, authorization, migrations/invalidation, paid leave/calendars, self-owned tasks/admin view-only, monthly late policy, immutable manual adjustments/KPI approval queue, Meeting/Lunch Zones, persistent shell lock and net-time dashboards. Reuse existing stores/components. Define shared source selectors/report-time contracts for 8B; keep current report screen functional until replaced, but its KPI effects must queue. Preserve Phase7 fixes. New routes limited to four listed above.

Acceptance: direct admin task writes denied; no pending/rejected automatic points in salary/rank; approved PL paid and visible; monthly resets/net-time math consistent; timer survives refresh/admin end. Add meaningful logic tests specified here. Run project lint/typecheck/Vitest/static build, update normal implementation docs/changelog; report actual checks and stop after this part under that build task's Git instructions. This is the larger foundation run; omit PDF/summary/productivity redesign to bound scope.

### 8B — Reports, complaint sharing, onboarding and productivity

After8A integration, implement C-3, C-4, C-6, C-7, C-9, C-14: structured reports/real branded PDFs/history, reviewed period summaries, sanitized shared complaints/@mentions/status model/animation, admin-set temporary credentials/eight one-use codes and deterministic derived Productivity tab/company rollups. Reuse8A source selectors and complete demo migrations; remove obsolete upload/instant-award/ten-code copy.

Acceptance: own private reports/score inputs only, every employee reads all sanitized complaints, zero internal-note leakage, immutable PDF/source snapshots, review gates/deduped periods, exactly8 codes with invalidation, formula example87 and derived ranks. Add specified logic tests; run required implementation checks/update docs/changelog. No backend/real AI/new packages. Verify shared8A effects through existing tests; no unrelated refactor.

## Open questions

None block the mock frontend build. Proposed defaults above resolve underspecified details: orthogonal complaint status, visible pending KPI, closed-period summaries, immutable submitted reports, finalized-month correction path, formula v1 and dependency-free raster PDF. These are spec proposals, not claims of additional owner decisions. Missing local PDF limits fresh visual verification, not implementing final owner workflows. Production QR/TOTP/server PDF/scheduler/AI/deployment belong to later tasks.

## Verification for this documentation task

Only this file changes. Review C-1–C-14 coverage (screens/rules/data/API/access/effects/logic tests/backend), static routes, referenced code paths, balanced fences and whitespace. No npm/install/build/application tests needed. Commit `docs: phase 8 spec`, push only `docs/phase-8-spec`, leave worktree in place; never merge.
