from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from attendance.dto import meeting_dto
from attendance.meetings import DateRange, MeetingInput, save_meeting
from attendance.models import Meeting
from core.access import IsAdmin, IsEmployee, get_scoped_or_404
from core.errors import ContractError
from people.models import Employee
from reports.views import my_employee


def list_meetings(request, employee):
    data = {"from_date": request.query_params.get("from"), "to": request.query_params.get("to")}
    serializer = DateRange(data=data)
    serializer.is_valid(raise_exception=True)
    values = serializer.validated_data
    return Response(
        [
            meeting_dto(row)
            for row in Meeting.objects.filter(
                employee=employee, work_date__range=(values["from_date"], values["to"])
            )
            .select_related("employee")
            .order_by("start_at", "public_id")
        ]
    )


class MyMeetingsView(APIView):
    permission_classes = [IsEmployee]

    def get(self, request):
        return list_meetings(request, my_employee(request))

    def post(self, request):
        employee = my_employee(request)
        creating = not (isinstance(request.data, dict) and request.data.get("id"))
        if not creating:
            get_scoped_or_404(Meeting, public_id=request.data["id"], employee=employee)
        serializer = MeetingInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(
            meeting_dto(save_meeting(request, employee, serializer.validated_data)),
            status=201 if creating else 200,
        )


class MyMeetingView(APIView):
    permission_classes = [IsEmployee]

    def patch(self, request, meeting_id):
        employee = my_employee(request)
        get_scoped_or_404(Meeting, public_id=meeting_id, employee=employee)
        serializer = MeetingInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        if serializer.validated_data.get("id", meeting_id) != meeting_id:
            raise ValidationError({"id": ["Body id must match the path."]})
        return Response(
            meeting_dto(save_meeting(request, employee, serializer.validated_data, meeting_id))
        )


class AdminMeetingsView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        employee = get_scoped_or_404(Employee, employee_code=request.query_params.get("employeeId"))
        return list_meetings(request, employee)

    def post(self, request):
        raise ContractError(403, "forbidden", message="Admins can view meetings only.")

    put = patch = delete = post
