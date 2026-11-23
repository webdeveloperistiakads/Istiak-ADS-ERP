"""People endpoints (admin only): departments, roles, employees, username availability."""

from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import TotpCredential, User
from attendance.views import today_statuses
from core.access import IsAdmin, get_scoped_or_404
from people import services
from people.dto import department_dto, employee_dto, role_dto
from people.models import Department, Employee, JobRole
from people.validation import validate_employee_input, validate_name_input


def _employees():
    return Employee.objects.select_related("user", "department", "job_role", "reports_to").order_by(
        "employee_code"
    )


def _two_factor_user_ids(user_ids) -> set[int]:
    return set(
        TotpCredential.all_companies.filter(
            user_id__in=list(user_ids), confirmed_at__isnull=False
        ).values_list("user_id", flat=True)
    )


def _one(employee: Employee) -> dict:
    return employee_dto(
        employee,
        two_factor_on=bool(_two_factor_user_ids([employee.user_id])),
        today=today_statuses([employee]).get(employee.pk),
    )


class DepartmentListView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        rows = Department.objects.select_related("lead_employee").order_by("name", "public_id")
        return Response([department_dto(d) for d in rows])

    def post(self, request):
        values = validate_name_input(request.data, with_department=False)
        return Response(department_dto(services.save_department(request, values)), status=201)


class DepartmentDetailView(APIView):
    permission_classes = [IsAdmin]

    def patch(self, request, public_id):
        department = get_scoped_or_404(Department, public_id=public_id)
        values = validate_name_input(request.data, with_department=False)
        return Response(department_dto(services.save_department(request, values, department)))


class RoleListView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        rows = JobRole.objects.select_related("department").order_by("name", "public_id")
        return Response([role_dto(r) for r in rows])

    def post(self, request):
        values = validate_name_input(request.data, with_department=True)
        return Response(role_dto(services.save_role(request, values)), status=201)


class RoleDetailView(APIView):
    permission_classes = [IsAdmin]

    def patch(self, request, public_id):
        role = get_scoped_or_404(JobRole, public_id=public_id)
        values = validate_name_input(request.data, with_department=True)
        return Response(role_dto(services.save_role(request, values, role)))


class EmployeeListView(APIView):
    """List never includes credentials; create provisions profile + login atomically."""

    permission_classes = [IsAdmin]

    def get(self, request):
        employees = list(_employees())
        on = _two_factor_user_ids(e.user_id for e in employees)
        today = today_statuses(employees)
        return Response(
            [
                employee_dto(e, two_factor_on=e.user_id in on, today=today.get(e.pk))
                for e in employees
            ]
        )

    def post(self, request):
        values = validate_employee_input(request.data, creating=True)
        employee = services.create_employee(request, values)
        return Response(_one(_employees().get(pk=employee.pk)), status=201)


class EmployeeDetailView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request, employee_id):
        return Response(_one(get_scoped_or_404(_employees(), employee_code=employee_id)))

    def patch(self, request, employee_id):
        employee = get_scoped_or_404(_employees(), employee_code=employee_id)
        values = validate_employee_input(request.data, creating=False)
        services.update_employee(request, employee, values)
        return Response(_one(_employees().get(pk=employee.pk)))


class UsernameAvailableView(APIView):
    """Usernames are global (username-only login), so availability is checked across users."""

    permission_classes = [IsAdmin]

    def get(self, request):
        username = (request.query_params.get("username") or "").strip().lower()
        exclude_id = (request.query_params.get("excludeId") or "").strip()
        if not username:
            raise ValidationError({"username": ["This field is required."]})
        taken = User.objects.filter(username=username)
        if exclude_id:
            excluded = Employee.objects.filter(employee_code=exclude_id).first()
            if excluded is None:
                raise ValidationError({"excludeId": ["Unknown employee."]})
            taken = taken.exclude(pk=excluded.user_id)
        return Response(not taken.exists())
