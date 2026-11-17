"""Daily cron: propose late check-ins, overdue tasks and missing reports; never apply points."""

from django.core.management.base import BaseCommand

from attendance.models import AttendanceRecord
from attendance.policy import business_today
from core.models import Company
from core.tenancy import tenant_context
from kpi.services import queue_late_checkin, queue_overdue_tasks
from payroll.models import PayrollMonth
from reports.services import queue_missing_reports


class Command(BaseCommand):
    help = "Queue pending KPI candidates for late check-ins, overdue tasks and missing reports."

    def add_arguments(self, parser):
        parser.add_argument("--company", help="Company slug; defaults to active companies.")

    def handle(self, *args, **options):
        companies = Company.objects.filter(is_active=True).order_by("slug")
        if options["company"]:
            companies = companies.filter(slug=options["company"])
        for company in companies:
            with tenant_context(company):
                today = business_today()
                closed = list(
                    PayrollMonth.objects.filter(status="finalized").values_list("month", flat=True)
                )
                count = 0
                for record in (
                    AttendanceRecord.objects.filter(check_in_at__isnull=False, work_date__lte=today)
                    .select_related("employee")
                    .order_by("work_date", "pk")
                ):
                    if record.work_date.strftime("%Y-%m") not in closed:
                        count += len(queue_late_checkin(record))
                count += len(queue_overdue_tasks(today))
                count += len(queue_missing_reports(today))
                self.stdout.write(f"{company.slug}: {count} pending KPI candidates queued")
