from django.http import JsonResponse
from rest_framework.response import Response
from rest_framework.views import APIView

from complaints import services
from complaints.models import Complaint, ComplaintDraft
from core.access import IsAdmin, IsEmployee, IsFullyAuthenticated, get_scoped_or_404


def page_of(rows, page, dto):
    total = rows.count()
    page = min(page, max(1, (total + 9) // 10))
    return Response(
        {
            "items": [dto(row) for row in rows[(page - 1) * 10 : page * 10]],
            "total": total,
            "page": page,
            "pageSize": 10,
        }
    )


class MentionAccountsView(APIView):
    permission_classes = [IsFullyAuthenticated]

    def get(self, request):
        directory = services.accounts()
        return Response([services.mention_dto(key, user) for key, user in directory.items()])


class PublicComplaintsView(APIView):
    permission_classes = [IsEmployee]

    def get(self, request):
        query = services.ComplaintQuery(data=request.query_params)
        query.is_valid(raise_exception=True)
        directory = services.accounts()
        rows = services.public_rows(request.user, query.validated_data, directory)
        return page_of(
            rows,
            query.validated_data["page"],
            lambda row: services.public_dto(row, request.user, directory),
        )


class PublicComplaintView(APIView):
    permission_classes = [IsEmployee]

    def get(self, request, complaint_id):
        row = get_scoped_or_404(Complaint.objects.select_related("author"), public_id=complaint_id)
        return Response(services.public_dto(row, request.user, services.accounts()))


class SendComplaintView(APIView):
    """me.execute sendComplaint: returns MyCommandResult ({"data": MyData})."""

    permission_classes = [IsEmployee]

    def post(self, request):
        serializer = services.ComplaintInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.send(request, serializer.validated_data)
        from dashboards.services import my_data

        return Response({"data": my_data(request.user)})


class ComplaintDraftView(APIView):
    """me.execute saveComplaintDraft (PUT returns MyCommandResult) and its read."""

    permission_classes = [IsEmployee]

    def get(self, request):
        draft = ComplaintDraft.objects.filter(user=request.user).first()
        if draft is None:  # contract ComplaintInput | null; DRF would send an empty body
            return JsonResponse(None, safe=False)
        return Response(services.draft_dto(draft))

    def put(self, request):
        serializer = services.DraftInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.save_draft(request, serializer.validated_data)
        from dashboards.services import my_data

        return Response({"data": my_data(request.user)})


class AdminComplaintsView(APIView):
    """Admin inbox read until AdminData.complaints arrives with B11."""

    permission_classes = [IsAdmin]

    def get(self, request):
        query = services.ComplaintQuery(data=request.query_params)
        query.is_valid(raise_exception=True)
        directory = services.accounts()
        rows = Complaint.objects.select_related("author").order_by("-raised_at", "-public_id")
        return page_of(
            rows,
            query.validated_data["page"],
            lambda row: services.complaint_dto(row, directory),
        )


class AdminReplyView(APIView):
    """admin.execute reply: returns AdminData."""

    permission_classes = [IsAdmin]

    def post(self, request, complaint_id):
        row = get_scoped_or_404(Complaint, public_id=complaint_id)
        serializer = services.ReplyInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.reply(request, row, serializer.validated_data)
        from dashboards.services import admin_data

        return Response(admin_data())


class AdminStatusView(APIView):
    permission_classes = [IsAdmin]

    def patch(self, request, complaint_id):
        row = get_scoped_or_404(Complaint, public_id=complaint_id)
        serializer = services.StatusInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        row = services.set_status(request, row, serializer.validated_data)
        return Response(services.complaint_dto(row, services.accounts()))
