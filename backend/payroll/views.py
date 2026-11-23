"""Payroll routes; mutations return AdminData after their transaction."""

from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from attendance.policy import business_today
from core.access import IsAdmin, IsEmployee, IsFullyAuthenticated, get_scoped_or_404
from payroll import services
from payroll.serializers import IncrementInput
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
