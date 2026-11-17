from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from core.access import IsAdmin, IsEmployee, IsFullyAuthenticated, get_scoped_or_404
from people.models import Employee
from reports import services
from reports.dto import report_dto
from reports.models import DailyReport
from reports.serializers import DailyDraftInput, ReportQuery


def my_employee(request):
    return get_scoped_or_404(Employee.objects.select_related("user", "job_role"), user=request.user)


class DailyDraftView(APIView):
    permission_classes = [IsEmployee]

    def get(self, request, date):
        from rest_framework import serializers

        day = serializers.DateField(input_formats=["%Y-%m-%d"]).run_validation(date)
        return Response(services.daily_draft(my_employee(request), day))


class SaveDailyView(APIView):
    permission_classes = [IsEmployee]

    def put(self, request):
        serializer = DailyDraftInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        report = services.save_draft(request, my_employee(request), serializer.validated_data)
        return Response(report_dto(report))


class SubmitDailyView(APIView):
    permission_classes = [IsEmployee]

    def post(self, request, report_id):
        employee = my_employee(request)
        get_scoped_or_404(DailyReport, public_id=report_id, employee=employee)
        if request.data != {}:
            raise ValidationError({"body": ["Send an empty object."]})
        return Response(report_dto(services.submit(request, employee, report_id)))


def report_page(request, *, admin):
    params = request.query_params.copy()
    if "from" in params:
        params["from_date"] = params["from"]
    serializer = ReportQuery(data=params)
    serializer.is_valid(raise_exception=True)
    values = serializer.validated_data
    rows = DailyReport.objects.select_related("employee", "time_snapshot")
    if admin:
        rows = rows.filter(status="submitted")
        if values.get("employeeId"):
            rows = rows.filter(employee__employee_code=values["employeeId"])
    else:
        rows = rows.filter(employee__user=request.user)
    if values.get("kind") in ("weekly", "monthly"):
        rows = rows.none()  # period reports belong to B8b
    if values.get("departmentId"):
        rows = rows.filter(employee__department__public_id=values["departmentId"])
    if values.get("from_date"):
        rows = rows.filter(report_date__gte=values["from_date"])
    if values.get("to"):
        rows = rows.filter(report_date__lte=values["to"])
    total = rows.count()
    page = min(values["page"], max(1, (total + 49) // 50))
    rows = rows.order_by("-report_date", "employee__employee_code", "public_id")
    return Response(
        {
            "items": [report_dto(r) for r in rows[(page - 1) * 50 : page * 50]],
            "total": total,
            "page": page,
            "pageSize": 50,
        }
    )


class MyReportsView(APIView):
    permission_classes = [IsEmployee]

    def get(self, request):
        return report_page(request, admin=False)


class AdminReportsView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        return report_page(request, admin=True)


class ReportView(APIView):
    permission_classes = [IsFullyAuthenticated]

    def get(self, request, report_id):
        rows = DailyReport.objects.all()
        rows = (
            rows.filter(status="submitted")
            if request.user.role == "admin"
            else rows.filter(employee__user=request.user)
        )
        return Response(report_dto(get_scoped_or_404(rows, public_id=report_id)))
