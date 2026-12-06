from django.urls import path, re_path

from accounts import views as account_views
from accounts import views_2fa as v2fa
from ai import views as ai_views
from assistant import draft_views
from assistant import views as assistant_views
from attendance import break_views, meeting_views
from attendance import views as attendance_views
from complaints import views as complaint_views
from core import branding, errors, settings_api, views
from dashboards import views as dashboard_views
from kpi import views as kpi_views
from notifications import views as notification_views
from payroll import views as payroll_views
from people import views as people_views
from reports import views as report_views
from tasks import views as task_views

urlpatterns = [
    path("api/v1/me/productivity", ai_views.MyProductivityView.as_view()),
    path(
        "api/v1/admin/employees/<str:employee_id>/productivity",
        ai_views.ProductivityDetailsView.as_view(),
    ),
    path("api/v1/leaderboards/productivity", ai_views.ProductivityLeaderboardView.as_view()),
    path("api/v1/admin/ai/health", ai_views.AIHealthView.as_view()),
    path("api/v1/me/reports/daily/<str:date>/draft", report_views.DailyDraftView.as_view()),
    path("api/v1/me/reports/daily", report_views.SaveDailyView.as_view()),
    path("api/v1/me/reports/daily/<str:report_id>/submit", report_views.SubmitDailyView.as_view()),
    path("api/v1/me/reports/periods/generate", report_views.GeneratePeriodView.as_view()),
    path("api/v1/me/reports/periods/<str:report_id>", report_views.PeriodDraftView.as_view()),
    path(
        "api/v1/me/reports/periods/<str:report_id>/submit",
        report_views.SubmitPeriodView.as_view(),
    ),
    path("api/v1/me/reports", report_views.MyReportsView.as_view()),
    path("api/v1/admin/reports", report_views.AdminReportsView.as_view()),
    path("api/v1/reports/<str:report_id>", report_views.ReportView.as_view()),
    path("api/v1/me/meetings", meeting_views.MyMeetingsView.as_view()),
    path("api/v1/me/meetings/<str:meeting_id>", meeting_views.MyMeetingView.as_view()),
    path("api/v1/admin/meetings", meeting_views.AdminMeetingsView.as_view()),
    path("api/v1/accounts/mentions", complaint_views.MentionAccountsView.as_view()),
    path("api/v1/complaints", complaint_views.PublicComplaintsView.as_view()),
    path("api/v1/complaints/<str:complaint_id>", complaint_views.PublicComplaintView.as_view()),
    path("api/v1/admin/dashboard", dashboard_views.AdminDashboardView.as_view()),
    path("api/v1/admin", dashboard_views.AdminDataView.as_view()),
    path("api/v1/admin/work", dashboard_views.WorkDataView.as_view()),
    path("api/v1/admin/shell/status", dashboard_views.ShellStatusView.as_view()),
    path("api/v1/admin/settings/company", settings_api.CompanySettingsView.as_view()),
    path("api/v1/admin/settings", settings_api.AdminSettingsView.as_view()),
    path("api/v1/admin/integrations/stellar", settings_api.StellarIntegrationView.as_view()),
    path("api/v1/admin/settings/logo", branding.AdminLogoView.as_view()),
    path("api/v1/company/branding", branding.BrandingView.as_view()),
    path("api/v1/company/logo", branding.LogoImageView.as_view()),
    path("api/v1/me", dashboard_views.MeView.as_view()),
    path("api/v1/me/complaints", complaint_views.SendComplaintView.as_view()),
    path("api/v1/me/complaint-draft", complaint_views.ComplaintDraftView.as_view()),
    path("api/v1/notifications", notification_views.NotificationsView.as_view()),
    path("api/v1/notifications/unread-count", notification_views.UnreadCountView.as_view()),
    path("api/v1/notifications/read-all", notification_views.ReadAllView.as_view()),
    path("api/v1/notifications/<str:notice_id>/read", notification_views.ReadOneView.as_view()),
    path("api/v1/admin/complaints", complaint_views.AdminComplaintsView.as_view()),
    path(
        "api/v1/admin/complaints/<str:complaint_id>/messages",
        complaint_views.AdminReplyView.as_view(),
    ),
    path(
        "api/v1/admin/complaints/<str:complaint_id>/status",
        complaint_views.AdminStatusView.as_view(),
    ),
    path("api/v1/me/breaks", break_views.MyBreaksView.as_view()),
    path("api/v1/me/breaks/active", break_views.MyActiveBreakView.as_view()),
    path("api/v1/me/breaks/start", break_views.StartBreakView.as_view()),
    path("api/v1/me/breaks/<str:break_id>/stop", break_views.StopBreakView.as_view()),
    path("api/v1/admin/breaks/active", break_views.AdminActiveBreaksView.as_view()),
    path("api/v1/admin/breaks", break_views.AdminBreaksView.as_view()),
    path("api/v1/admin/breaks/<str:break_id>/end", break_views.AdminEndBreakView.as_view()),
    path("api/v1/employees/<str:employee_id>/salary", payroll_views.EmployeeSalaryView.as_view()),
    path("api/v1/me/salary", payroll_views.MySalaryView.as_view()),
    path("api/v1/me/salary/payslip", payroll_views.MyPayslipView.as_view()),
    path(
        "api/v1/employees/<str:employee_id>/salary/payslip",
        payroll_views.EmployeePayslipView.as_view(),
    ),
    path(
        "api/v1/admin/employees/<str:employee_id>/increments", payroll_views.IncrementView.as_view()
    ),
    path(
        "api/v1/admin/employees/<str:employee_id>/salary-changes",
        payroll_views.SalaryChangeView.as_view(),
    ),
    path("api/v1/admin/salary-changes/bulk", payroll_views.BulkSalaryView.as_view()),
    path(
        "api/v1/admin/salary-changes/<str:change_id>",
        payroll_views.SalaryChangeDetailView.as_view(),
    ),
    path("api/v1/me/salary-history", payroll_views.MySalaryHistoryView.as_view()),
    path("api/v1/admin/payroll/<str:month>/finalize", payroll_views.FinalizeView.as_view()),
    path("api/v1/health", views.HealthView.as_view(), name="health"),
    path("api/v1/auth/csrf", views.CsrfView.as_view(), name="csrf"),
    path("api/v1/auth/me", account_views.MeView.as_view(), name="auth-me"),
    path("api/v1/auth/login", account_views.LoginView.as_view(), name="auth-login"),
    path("api/v1/auth/logout", account_views.LogoutView.as_view(), name="auth-logout"),
    path("api/v1/auth/password", account_views.ChangePasswordView.as_view(), name="auth-password"),
    path("api/v1/auth/two-factor/setup", v2fa.TwoFactorSetupView.as_view()),
    path("api/v1/auth/two-factor/qr", v2fa.TwoFactorQrView.as_view()),
    path("api/v1/auth/two-factor/confirm", v2fa.TwoFactorConfirmView.as_view()),
    path("api/v1/auth/backup-codes", v2fa.BackupCodesView.as_view()),
    path("api/v1/auth/backup-codes/reissue", v2fa.BackupCodesReissueView.as_view()),
    path("api/v1/auth/onboarding/finish", v2fa.FinishOnboardingView.as_view()),
    path("api/v1/auth/verify", v2fa.VerifyView.as_view()),
    path("api/v1/auth/reauthenticate", v2fa.ReauthenticateView.as_view()),
    path("api/v1/auth/password-reset-requests", v2fa.PasswordResetRequestView.as_view()),
    path("api/v1/me/security/backup-codes/regenerate", v2fa.RegenerateBackupCodesView.as_view()),
    path(
        "api/v1/me/security/authenticator/move",
        v2fa.AuthenticatorMoveView.as_view(),
    ),
    path(
        "api/v1/admin/employees/<str:employee_id>/temporary-password",
        v2fa.AdminTemporaryPasswordView.as_view(),
    ),
    path(
        "api/v1/admin/employees/<str:employee_id>/two-factor/reset",
        v2fa.AdminResetTwoFactorView.as_view(),
    ),
    path("api/v1/admin/departments", people_views.DepartmentListView.as_view()),
    path("api/v1/admin/departments/<str:public_id>", people_views.DepartmentDetailView.as_view()),
    path("api/v1/admin/roles", people_views.RoleListView.as_view()),
    path("api/v1/admin/roles/<str:public_id>", people_views.RoleDetailView.as_view()),
    path("api/v1/admin/employees", people_views.EmployeeListView.as_view()),
    path(
        "api/v1/admin/employees/username-available",
        people_views.UsernameAvailableView.as_view(),
    ),
    path("api/v1/admin/employees/<str:employee_id>", people_views.EmployeeDetailView.as_view()),
    path("api/v1/me/password", account_views.MyPasswordView.as_view()),
    path(
        "api/v1/employees/<str:employee_id>/attendance",
        attendance_views.EmployeeAttendanceView.as_view(),
    ),
    path("api/v1/me/attendance", attendance_views.MyAttendanceView.as_view()),
    path("api/v1/admin/attendance", attendance_views.AdminAttendanceView.as_view()),
    path("api/v1/admin/attendance/sync", attendance_views.SyncStartView.as_view()),
    path("api/v1/admin/attendance/sync-status", attendance_views.SyncStatusView.as_view()),
    path(
        "api/v1/admin/attendance/<str:employee_id>/<str:work_date>",
        attendance_views.AdminAttendanceEditView.as_view(),
    ),
    path(
        "api/v1/admin/attendance/corrections",
        attendance_views.AdminAttendanceCorrectionsView.as_view(),
    ),
    path(
        "api/v1/admin/attendance/corrections/<str:correction_id>/approve",
        attendance_views.AdminAttendanceCorrectionApproveView.as_view(),
    ),
    path(
        "api/v1/admin/attendance/corrections/<str:correction_id>/reject",
        attendance_views.AdminAttendanceCorrectionRejectView.as_view(),
    ),
    path(
        "api/v1/admin/fingerprint/employees",
        attendance_views.AdminFingerprintEmployeesView.as_view(),
    ),
    path(
        "api/v1/admin/fingerprint/link",
        attendance_views.AdminFingerprintLinkView.as_view(),
    ),
    path(
        "api/v1/admin/fingerprint/add-to-machine",
        attendance_views.AdminFingerprintAddToMachineView.as_view(),
    ),
    path(
        "api/v1/admin/fingerprint/remove-from-machine",
        attendance_views.AdminFingerprintRemoveFromMachineView.as_view(),
    ),
    path(
        "api/v1/admin/fingerprint/unmatched",
        attendance_views.AdminFingerprintUnmatchedView.as_view(),
    ),
    path(
        "api/v1/admin/fingerprint/sync-now",
        attendance_views.AdminFingerprintSyncNowView.as_view(),
    ),
    path(
        "api/v1/admin/fingerprint/status",
        attendance_views.AdminFingerprintStatusView.as_view(),
    ),
    path(
        "api/v1/admin/fingerprint/machine-users",
        attendance_views.AdminFingerprintMachineUsersView.as_view(),
    ),
    path(
        "api/v1/admin/fingerprint/today",
        attendance_views.AdminFingerprintTodayView.as_view(),
    ),
    path(
        "api/v1/admin/fingerprint/import-history",
        attendance_views.AdminFingerprintImportHistoryView.as_view(),
    ),
    path(
        "api/v1/me/attendance/corrections",
        attendance_views.MyAttendanceCorrectionsView.as_view(),
    ),
    path("api/v1/me/leave", attendance_views.MyLeaveView.as_view()),
    path("api/v1/admin/leave", attendance_views.AdminLeaveView.as_view()),
    path(
        "api/v1/admin/leave/<str:leave_id>/decision",
        attendance_views.AdminLeaveDecisionView.as_view(),
    ),
    path("api/v1/me/tasks", task_views.MyTasksView.as_view()),
    path("api/v1/me/tasks/<str:task_id>", task_views.MyTaskView.as_view()),
    path("api/v1/me/tasks/<str:task_id>/date", task_views.MyTaskDateView.as_view()),
    path("api/v1/me/tasks/<str:task_id>/status", task_views.MyTaskStatusView.as_view()),
    path("api/v1/admin/tasks", task_views.AdminTasksView.as_view()),
    path("api/v1/admin/tasks/<str:task_id>", task_views.AdminTaskView.as_view()),
    path("api/v1/tasks/<str:task_id>/start", task_views.StartWorkingView.as_view()),
    path("api/tasks/<str:task_id>/start", task_views.StartWorkingView.as_view()),
    path("api/v1/tasks/<str:task_id>/decline", task_views.DeclineTaskView.as_view()),
    path("api/tasks/<str:task_id>/decline", task_views.DeclineTaskView.as_view()),
    path(
        "api/v1/iris/task-drafts/<str:draft_batch_id>",
        draft_views.TaskDraftBatchDetailView.as_view(),
    ),
    path(
        "api/iris/task-drafts/<str:draft_batch_id>",
        draft_views.TaskDraftBatchDetailView.as_view(),
    ),
    path(
        "api/v1/iris/task-drafts/<str:draft_batch_id>/confirm",
        draft_views.ConfirmTaskDraftsView.as_view(),
    ),
    path(
        "api/iris/task-drafts/<str:draft_batch_id>/confirm",
        draft_views.ConfirmTaskDraftsView.as_view(),
    ),
    path(
        "api/v1/iris/task-drafts/<str:draft_batch_id>/discard",
        draft_views.DiscardTaskDraftsView.as_view(),
    ),
    path(
        "api/iris/task-drafts/<str:draft_batch_id>/discard",
        draft_views.DiscardTaskDraftsView.as_view(),
    ),
    path("api/v1/me/overtime", attendance_views.MyOvertimeView.as_view()),
    path("api/v1/admin/overtime", attendance_views.AdminOvertimeListView.as_view()),
    path("api/v1/admin/overtime/decision", attendance_views.AdminOvertimeDecisionView.as_view()),
    path("api/v1/admin/kpi/rules", kpi_views.AdminRulesView.as_view()),
    path("api/v1/admin/kpi/rules/<str:rule_id>", kpi_views.AdminRuleView.as_view()),
    path("api/v1/admin/kpi/candidates", kpi_views.AdminCandidatesView.as_view()),
    path(
        "api/v1/admin/kpi/candidates/<str:candidate_id>/decision",
        kpi_views.CandidateDecisionView.as_view(),
    ),
    path("api/v1/me/kpi/candidates", kpi_views.MyCandidatesView.as_view()),
    path("api/v1/admin/points/manual", kpi_views.ManualPointsView.as_view()),
    path("api/v1/employees/<str:employee_id>/points", kpi_views.EmployeePointsView.as_view()),
    path("api/v1/me/points", kpi_views.MyPointsView.as_view()),
    path("api/v1/leaderboards/kpi", kpi_views.KpiLeaderboardView.as_view()),
    # Iris assistant (own chats only; streaming answers, local voice).
    path("api/v1/assistant/chat", assistant_views.ChatView.as_view()),
    path("api/v1/assistant/capabilities", assistant_views.CapabilitiesView.as_view()),
    path("api/v1/assistant/attachments", assistant_views.AttachmentUploadView.as_view()),
    path(
        "api/v1/assistant/attachments/<str:attachment_id>",
        assistant_views.AttachmentDetailView.as_view(),
    ),
    path(
        "api/v1/assistant/attachments/<str:attachment_id>/status",
        assistant_views.AttachmentStatusView.as_view(),
    ),
    path("api/v1/assistant/voice", assistant_views.VoiceView.as_view()),
    path("api/v1/assistant/transcribe", assistant_views.TranscribeView.as_view()),
    path("api/v1/assistant/tasks/optimize", assistant_views.TaskOptimizeView.as_view()),
    path("api/v1/assistant/meetings/optimize", assistant_views.MeetingOptimizeView.as_view()),
    path("api/v1/assistant/conversations", assistant_views.ConversationListView.as_view()),
    path(
        "api/v1/assistant/conversations/<str:conversation_id>",
        assistant_views.ConversationDetailView.as_view(),
    ),
    # Unknown API paths return the contract's JSON 404, also when DEBUG is on.
    re_path(r"^api/", errors.api_not_found),
]

handler404 = "core.errors.not_found_view"
handler500 = "core.errors.server_error_view"
