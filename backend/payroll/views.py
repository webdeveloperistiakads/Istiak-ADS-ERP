"""Payroll routes; mutations return AdminData after their transaction."""

from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from attendance.policy import business_today
from core.access import IsAdmin, IsEmployee, IsFullyAuthenticated, get_scoped_or_404
from payroll import services
from payroll.serializers import BulkSalaryInput, IncrementInput, SalaryChangeInput
from people.models import Employee


def _key(request, *, required=False):
    key = request.headers.get("Idempotency-Key", "").strip()
    if len(key) > 100 or (required and not key):
        raise ValidationError({"Idempotency-Key": ["Use 1-100 characters."]})
    return key


def _salary(request, employee):
    month = request.query_params.get("month", business_today().strftime("%Y-%m"))
    row = services.breakdown(employee, month)
    return Response(
        {
            key: row[key]
            for key in (
                "base",
                "bonus",
                "pointDeductions",
                "lateDeductionDays",
                "lateDeductions",
                "dayRate",
                "net",
            )
        }
    )


class EmployeeSalaryView(APIView):
    permission_classes = [IsFullyAuthenticated]

    def get(self, request, employee_id):
        employees = Employee.objects.all()
        if request.user.role != "admin":
            employees = employees.filter(user=request.user)
        return _salary(request, get_scoped_or_404(employees, employee_code=employee_id))


class MySalaryView(APIView):
    permission_classes = [IsEmployee]

    def get(self, request):
        return _salary(request, get_scoped_or_404(Employee, user=request.user))


def _payslip(request, employee):
    from payroll.payslips import payslip

    content = payslip(
        employee,
        request.query_params.get("month", business_today().strftime("%Y-%m")),
        admin=request.user.role == "admin",
    )
    response = Response(content)
    response["Cache-Control"] = "private, no-store"
    return response


class EmployeePayslipView(APIView):
    permission_classes = [IsFullyAuthenticated]

    def get(self, request, employee_id):
        employees = Employee.objects.select_related("user", "department", "job_role")
        if request.user.role != "admin":
            employees = employees.filter(user=request.user)
        return _payslip(request, get_scoped_or_404(employees, employee_code=employee_id))


class MyPayslipView(APIView):
    permission_classes = [IsEmployee]

    def get(self, request):
        return _payslip(request, get_scoped_or_404(Employee, user=request.user))


class IncrementView(APIView):
    permission_classes = [IsAdmin]

    def post(self, request, employee_id):
        employee = get_scoped_or_404(Employee, employee_code=employee_id)
        serializer = IncrementInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.add_increment(
            request, employee, serializer.validated_data, _key(request, required=True)
        )
        from dashboards.services import admin_data

        return Response(admin_data(), status=201)


class FinalizeView(APIView):
    permission_classes = [IsAdmin]

    def post(self, request, month):
        if request.data != {}:
            raise ValidationError({"body": ["Send an empty object."]})
        services.finalize(request, month, _key(request))
        from dashboards.services import admin_data

        return Response(admin_data())


def _admin_data():
    from dashboards.services import admin_data

    return admin_data()


class SalaryChangeView(APIView):
    """Admin: set or correct a base salary (POST) and read an employee's history (GET)."""

    permission_classes = [IsAdmin]

    def get(self, request, employee_id):
        employee = get_scoped_or_404(Employee, employee_code=employee_id)
        return Response(services.salary_history(employee))

    def post(self, request, employee_id):
        employee = get_scoped_or_404(Employee, employee_code=employee_id)
        serializer = SalaryChangeInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.set_salary(request, employee, serializer.validated_data)
        return Response(_admin_data(), status=201)


class SalaryChangeDetailView(APIView):
    permission_classes = [IsAdmin]

    def put(self, request, change_id):
        serializer = SalaryChangeInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.edit_salary_change(request, change_id, serializer.validated_data)
        return Response(_admin_data())

    def delete(self, request, change_id):
        services.delete_salary_change(request, change_id)
        return Response(_admin_data())


class MySalaryHistoryView(APIView):
    """An employee reads only their own history: no names of admins, no edit flags."""

    permission_classes = [IsEmployee]

    def get(self, request):
        employee = get_scoped_or_404(Employee, user=request.user)
        return Response(services.salary_history(employee, admin=False))


class BulkSalaryView(APIView):
    """Starting salaries for several employees at once (one transaction)."""

    permission_classes = [IsAdmin]

    def post(self, request):
        serializer = BulkSalaryInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        services.set_many(request, data["effectiveMonth"], data["items"])
        return Response(_admin_data(), status=201)
