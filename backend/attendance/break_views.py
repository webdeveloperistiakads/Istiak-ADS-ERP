import datetime as dt

from django.http import JsonResponse
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from attendance.breaks import EndInput, end_break, seconds, start_break
from attendance.dto import break_dto
from attendance.meetings import DateRange
from attendance.models import BreakEntry
from core.access import IsAdmin, IsEmployee, get_scoped_or_404
from reports.time import instant
from reports.views import my_employee


def timed(row):
    """BreakEntry plus `durationSeconds`: the time taken (so far, while it runs)."""
    return {**break_dto(row), "durationSeconds": seconds(row)}


def empty_body(request):
    if request.data != {}:
        raise ValidationError({"body": ["Send an empty object."]})


def breaks():
    return BreakEntry.objects.select_related("employee", "ended_by")


def break_range(request, rows):
    data = {"from_date": request.query_params.get("from"), "to": request.query_params.get("to")}
    serializer = DateRange(data=data)
    serializer.is_valid(raise_exception=True)
    values = serializer.validated_data
    start = instant(values["from_date"], dt.time())
    end = instant(values["to"] + dt.timedelta(days=1), dt.time())
    rows = rows.filter(started_at__gte=start, started_at__lt=end)  # by Dhaka start date
    return Response([timed(row) for row in rows.order_by("started_at", "public_id")])


class MyBreaksView(APIView):
    permission_classes = [IsEmployee]

    def get(self, request):
        return break_range(request, breaks().filter(employee=my_employee(request)))


class MyActiveBreakView(APIView):
    permission_classes = [IsEmployee]

    def get(self, request):
        row = breaks().filter(employee=my_employee(request), ended_at__isnull=True).first()
        if row is None:  # contract BreakEntry/null; DRF would send an empty body
            return JsonResponse(None, safe=False)
        return Response(timed(row))


class StartBreakView(APIView):
    permission_classes = [IsEmployee]
    allowed_on_break = True  # start answers its own "already running" 409

    def post(self, request):
        employee = my_employee(request)
        empty_body(request)
        return Response(timed(start_break(request, employee)), status=201)


class StopBreakView(APIView):
    permission_classes = [IsEmployee]
    allowed_on_break = True

    def post(self, request, break_id):
        row = get_scoped_or_404(BreakEntry, public_id=break_id, employee=my_employee(request))
        empty_body(request)
        return Response(timed(end_break(request, row)))


class AdminActiveBreaksView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        active = breaks().filter(ended_at__isnull=True).order_by("started_at", "public_id")
        return Response([timed(row) for row in active])


class AdminBreaksView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        return break_range(request, breaks())


class AdminEndBreakView(APIView):
    permission_classes = [IsAdmin]

    def post(self, request, break_id):
        row = get_scoped_or_404(BreakEntry, public_id=break_id)
        serializer = EndInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        reason = serializer.validated_data["reason"]
        return Response(timed(end_break(request, row, admin=request.user, reason=reason)))
