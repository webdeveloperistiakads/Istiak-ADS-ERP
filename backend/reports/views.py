from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from core.access import IsAdmin, IsEmployee, IsFullyAuthenticated, get_scoped_or_404
from people.models import Employee
from reports import periods, services
from reports.dto import report_dto
from reports.models import DailyReport, PeriodReport
from reports.periods import period_dto
from reports.serializers import (
    DailyDraftInput,
    GeneratePeriodInput,
    PeriodDraftInput,
    ReportQuery,
)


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
    kind = values.get("kind")
    daily = DailyReport.objects.select_related("employee", "time_snapshot")
    period = PeriodReport.objects.select_related("employee")
    if kind == "daily":
        period = period.none()
    elif kind in ("weekly", "monthly"):
        daily, period = daily.none(), period.filter(kind=kind)
    if admin:
        daily, period = daily.filter(status="submitted"), period.filter(status="submitted")
        if values.get("employeeId"):
            daily = daily.filter(employee__employee_code=values["employeeId"])
            period = period.filter(employee__employee_code=values["employeeId"])
    else:
        daily, period = (
            daily.filter(employee__user=request.user),
            period.filter(employee__user=request.user),
        )
    if values.get("departmentId"):
        daily = daily.filter(employee__department__public_id=values["departmentId"])
        period = period.filter(employee__department__public_id=values["departmentId"])
    if values.get("from_date"):
        daily = daily.filter(report_date__gte=values["from_date"])
        period = period.filter(period_from__gte=values["from_date"])
    if values.get("to"):
        daily = daily.filter(report_date__lte=values["to"])
        period = period.filter(period_from__lte=values["to"])
    total = daily.count() + period.count()
    page = min(values["page"], max(1, (total + 49) // 50))
    limit = page * 50
    daily = daily.order_by("-report_date", "employee__employee_code", "public_id")[:limit]
    period = period.order_by("-period_from", "employee__employee_code", "public_id")[:limit]
    rows = [(r.report_date, r, report_dto) for r in daily]
    rows += [(r.period_from, r, period_dto) for r in period]
    # Newest first; ties keep employee/id order, daily before period.
    rows.sort(key=lambda row: (-row[0].toordinal(), row[1].employee.employee_code))
    return Response(
        {
            "items": [dto(r) for _, r, dto in rows[(page - 1) * 50 : limit]],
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
        model, dto = (
            (DailyReport, report_dto)
            if not report_id.startswith(("weekly:", "monthly:"))
            else (PeriodReport, period_dto)
        )
        rows = model.objects.all()
        rows = (
            rows.filter(status="submitted")
            if request.user.role == "admin"
            else rows.filter(employee__user=request.user)
        )
        return Response(dto(get_scoped_or_404(rows, public_id=report_id)))


class GeneratePeriodView(APIView):
    permission_classes = [IsEmployee]

    def post(self, request):
        serializer = GeneratePeriodInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        report = periods.generate(request, my_employee(request), serializer.validated_data)
        return Response(period_dto(report), status=201)


class PeriodDraftView(APIView):
    permission_classes = [IsEmployee]

    def put(self, request, report_id):
        employee = my_employee(request)
        get_scoped_or_404(PeriodReport, public_id=report_id, employee=employee)
        serializer = PeriodDraftInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        report = periods.save_draft(request, employee, report_id, serializer.validated_data)
        return Response(period_dto(report))


class SubmitPeriodView(APIView):
    permission_classes = [IsEmployee]

    def post(self, request, report_id):
        employee = my_employee(request)
        get_scoped_or_404(PeriodReport, public_id=report_id, employee=employee)
        if request.data != {}:
            raise ValidationError({"body": ["Send an empty object."]})
        return Response(period_dto(periods.submit(request, employee, report_id)))
