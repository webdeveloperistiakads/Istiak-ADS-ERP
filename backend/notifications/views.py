"""shell.notifications: the caller's own receipts, newest first, with read state."""

from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from attendance.policy import business_tz
from core.access import IsFullyAuthenticated, get_scoped_or_404
from notifications.models import NotificationReceipt

PAGE_SIZE = 50


class PageQuery(serializers.Serializer):
    page = serializers.IntegerField(min_value=1, default=1)


def when(instant, now):
    minutes = int((now - instant).total_seconds() // 60)
    if minutes < 1:
        return "Just now"
    if minutes < 60:
        return f"{minutes} min ago"
    days = (now.astimezone(business_tz()).date() - instant.astimezone(business_tz()).date()).days
    if days == 0:
        return f"{minutes // 60} h ago"
    if days == 1:
        return "Yesterday"
    return instant.astimezone(business_tz()).date().isoformat()


def notice_dto(receipt, now):
    notice = receipt.notification
    dto = {
        "id": notice.public_id,
        "title": notice.title,
        "body": notice.body,
        "when": when(notice.occurred_at, now),
        "read": receipt.read_at is not None,
    }
    if notice.related_type:
        dto["relatedType"] = notice.related_type
    if notice.related_public_id:
        dto["relatedId"] = notice.related_public_id
    return dto


def receipts(request):
    """Own receipts only, and only the audience that matches the caller's role."""
    return (
        NotificationReceipt.objects.filter(
            user=request.user, notification__audience=request.user.role
        )
        .select_related("notification")
        .order_by("-notification__occurred_at", "-notification__public_id")
    )


def empty_body(request):
    if request.data != {}:
        raise ValidationError({"body": ["Send an empty object."]})


def page(request):
    query = PageQuery(data=request.query_params)
    query.is_valid(raise_exception=True)
    number, now = query.validated_data["page"], timezone.now()
    rows = receipts(request)[(number - 1) * PAGE_SIZE : number * PAGE_SIZE]
    return [notice_dto(row, now) for row in rows]


class NotificationsView(APIView):
    """GET /notifications: contract AppNotification[]; `?page=` steps back 50 at a time."""

    permission_classes = [IsFullyAuthenticated]

    def get(self, request):
        from tasks.reminders import check_user_reminders

        try:
            check_user_reminders(request.user)
        except Exception:
            pass
        return Response(page(request))


class UnreadCountView(APIView):
    permission_classes = [IsFullyAuthenticated]

    def get(self, request):
        from tasks.reminders import check_user_reminders

        try:
            check_user_reminders(request.user)
        except Exception:
            pass
        return Response({"unread": receipts(request).filter(read_at__isnull=True).count()})


class ReadAllView(APIView):
    """Marks what exists now; notices arriving later stay unread."""

    permission_classes = [IsFullyAuthenticated]

    def post(self, request):
        empty_body(request)
        with transaction.atomic():
            receipts(request).filter(read_at__isnull=True).update(read_at=timezone.now())
        return Response(page(request))


class ReadOneView(APIView):
    permission_classes = [IsFullyAuthenticated]

    def post(self, request, notice_id):
        row = get_scoped_or_404(receipts(request), notification__public_id=notice_id)
        empty_body(request)
        if row.read_at is None:
            row.read_at = timezone.now()
            row.save(update_fields=["read_at", "updated_at"])
        return Response(notice_dto(row, timezone.now()))
