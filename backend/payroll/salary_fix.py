"""One-time, idempotent fix: a starting salary that was typed as an "increment".

An employee whose base is 0, who has increments and no salary history had their first salary
entered through "Add increment" (for example +80,000 on "Joined 0"). The first increment becomes
the `initial` entry (same amount, same month); later increments become `increment` entries.
Works on real or historical models; `dry_run` only reports.
"""

import uuid

from payroll.legacy_salary import convert_legacy


def convert_zero_base_employees(Employee, SalaryIncrement, SalaryChange, *, dry_run=False):
    changed = []
    for employee in Employee.objects.filter(base_salary=0).order_by("pk"):
        if SalaryChange.objects.filter(employee_id=employee.pk).exists():
            continue
        increments = list(SalaryIncrement.objects.filter(employee_id=employee.pk))
        if not increments:
            continue
        first = sorted(increments, key=lambda i: (i.effective_date, i.pk))[0]
        changed.append(
            (employee.employee_code, first.amount, first.effective_date.strftime("%Y-%m"))
        )
        if dry_run:
            continue

        def make(*, change_type, amount, month, reason, user_id, employee=employee):
            return SalaryChange.objects.create(
                company_id=employee.company_id,
                public_id=f"salary-{uuid.uuid4().hex[:12]}",
                employee_id=employee.pk,
                amount=amount,
                old_amount=0,
                new_amount=0,
                change_type=change_type,
                effective_month=month,
                reason=reason,
                changed_by_id=user_id,
            )

        convert_legacy(employee, increments, make)
        Employee.objects.filter(pk=employee.pk).update(salary_migrated=True)
        running = 0
        for entry in SalaryChange.objects.filter(employee_id=employee.pk).order_by(
            "effective_month", "pk"
        ):
            old = running
            running = (
                entry.amount
                if entry.change_type in ("initial", "correction")
                else (
                    old + entry.amount if entry.change_type == "increment" else old - entry.amount
                )
            )
            SalaryChange.objects.filter(pk=entry.pk).update(old_amount=old, new_amount=running)
    return changed
