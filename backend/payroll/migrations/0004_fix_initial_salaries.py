from django.db import migrations

from payroll.salary_fix import convert_zero_base_employees


def run(apps, schema_editor):
    convert_zero_base_employees(
        apps.get_model("people", "Employee"),
        apps.get_model("payroll", "SalaryIncrement"),
        apps.get_model("payroll", "SalaryChange"),
    )


class Migration(migrations.Migration):
    """Safe to run more than once: employees that already have a salary history are skipped."""

    dependencies = [
        ("payroll", "0003_salary_history_types"),
        ("people", "0003_employee_salary_migrated"),
    ]
    operations = [migrations.RunPython(run, migrations.RunPython.noop)]
