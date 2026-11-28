"""One-off cleanup: detach named punches from a test employee and delete named derived rows.

Dry run unless --apply. Database only: nothing is sent to RAMS or the device. Raw punch rows,
the employee and its biometric mapping are left in place.
"""

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from attendance.models import AttendancePunch, AttendanceRecord, OvertimeEntry
from people.models import Employee


class Command(BaseCommand):
    help = "Unassign listed punches and delete listed attendance/overtime rows of one employee."

    def add_arguments(self, parser):
        parser.add_argument("--company", required=True, help="Company slug.")
        parser.add_argument("--employee", required=True, help="Employee code.")
        parser.add_argument("--punches", type=int, nargs="+", required=True)
        parser.add_argument("--records", type=int, nargs="+", required=True)
        parser.add_argument("--overtime", type=int, nargs="+", required=True)
        parser.add_argument("--apply", action="store_true", help="Write the changes.")

    @transaction.atomic
    def handle(self, *args, **options):
        employee = Employee.all_companies.filter(
            company__slug=options["company"], employee_code=options["employee"]
        ).first()
        if employee is None:
            raise CommandError("Employee not found in that company.")

        rows = {}
        for name, model in (
            ("punches", AttendancePunch),
            ("records", AttendanceRecord),
            ("overtime", OvertimeEntry),
        ):
            ids = set(options[name])
            rows[name] = model.all_companies.filter(
                pk__in=ids, company_id=employee.company_id, employee_id=employee.pk
            )
            if rows[name].count() != len(ids):
                raise CommandError(f"Not every listed {name} row belongs to this employee.")

        if options["apply"]:
            rows["punches"].update(employee=None)
            rows["overtime"].delete()
            rows["records"].delete()

        verb = "Applied" if options["apply"] else "Dry run (nothing written)"
        self.stdout.write(
            f"{verb}: unassign punches {sorted(options['punches'])}; "
            f"delete attendance {sorted(options['records'])}; "
            f"delete overtime {sorted(options['overtime'])}."
        )
