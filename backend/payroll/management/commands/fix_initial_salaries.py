from django.core.management.base import BaseCommand

from payroll.models import SalaryChange, SalaryIncrement
from payroll.salary_fix import convert_zero_base_employees
from people.models import Employee


class Command(BaseCommand):
    help = (
        "Turn the first increment of employees with base 0 into their initial salary. "
        "Idempotent; the same fix also runs as migration payroll.0004."
    )

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true")

    def handle(self, *args, dry_run=False, **options):
        # all_companies: a management command spans every company.
        class All:
            def __init__(self, model):
                self.objects = model.all_companies

        changed = convert_zero_base_employees(
            All(Employee), All(SalaryIncrement), All(SalaryChange), dry_run=dry_run
        )
        verb = "would change" if dry_run else "changed"
        for code, amount, month in changed:
            self.stdout.write(f"{verb} {code}: initial salary {amount} from {month}")
        self.stdout.write(f"{len(changed)} employee(s) {verb}.")
