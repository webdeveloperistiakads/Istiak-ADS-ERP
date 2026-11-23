"""Complaint send, admin reply/status, mention directory and the sanitized public view."""

import uuid

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers

from accounts.models import User
from attendance.leave import iso_utc
from attendance.policy import local_time
from complaints.models import (
    CATEGORIES,
    RESOLUTIONS,
    VALIDITIES,
    Complaint,
    ComplaintDraft,
    ComplaintMessage,
    ComplaintStatusEvent,
)
from core.audit import record_audit
from notifications.services import enabled as notifications_enabled
from notifications.services import notify
from people.models import Employee
from reports.serializers import StrictSerializer


class ComplaintInput(StrictSerializer):
    subject = serializers.CharField(max_length=120, trim_whitespace=True)
    category = serializers.ChoiceField(choices=CATEGORIES)
    body = serializers.CharField(max_length=2000, trim_whitespace=True)
    taggedIds = serializers.ListField(child=serializers.CharField(max_length=200), max_length=50)
    hideName = serializers.BooleanField()


class DraftInput(ComplaintInput):
    """Same shape and maximums; subject, category and body may be empty."""

    subject = serializers.CharField(max_length=120, allow_blank=True, trim_whitespace=True)
    category = serializers.ChoiceField(choices=["", *CATEGORIES])
    body = serializers.CharField(max_length=2000, allow_blank=True, trim_whitespace=True)


class ReplyInput(StrictSerializer):
    body = serializers.CharField(max_length=2000, trim_whitespace=True)
    internal = serializers.BooleanField()


class StatusInput(StrictSerializer):
    resolution = serializers.ChoiceField(choices=RESOLUTIONS, required=False)
    validity = serializers.ChoiceField(choices=VALIDITIES, required=False)

    def validate(self, values):
        if not values:
            raise serializers.ValidationError({"body": ["Send a resolution or validity."]})
        return values


class ComplaintQuery(serializers.Serializer):
    filter = serializers.ChoiceField(choices=["all", "mine", "tagged"], default="all")
    search = serializers.CharField(max_length=200, required=False, allow_blank=True)
    page = serializers.IntegerField(min_value=1, default=1)


def accounts():
    """Mention directory: employees by employee ID, admins by username. id -> (user, account)."""
    found = {}
    for employee in Employee.objects.select_related("user").order_by("employee_code"):
        found[employee.employee_code] = employee.user
    for admin in User.scoped.filter(role="admin").order_by("username"):
        found[admin.username] = admin
    return found


def mention_dto(account_id, user):
    return {
        "id": account_id,
        "username": user.username,
        "displayName": user.full_name,
        "role": user.role,
        "active": user.is_active,
    }


def account_id(user, directory):
    return next((key for key, value in directory.items() if value.pk == user.pk), None)


def hhmm(instant):
    return local_time(instant).strftime("%H:%M")


@transaction.atomic
def send(request, values):
    user, directory = request.user, accounts()
    tags = []
    for key in values["taggedIds"]:
        if key in directory and directory[key].pk != user.pk and key not in tags:
            tags.append(key)
    now = timezone.now()
    complaint = Complaint.objects.create(
        company_id=user.company_id,
        public_id=f"C-{uuid.uuid4().hex[:10]}",
        author=user,
        title=values["subject"],
        category=values["category"],
        body=values["body"],
        tagged_ids=tags,
        hide_name=values["hideName"],
        raised_at=now,
    )
    ComplaintMessage.objects.create(
        company_id=user.company_id,
        public_id=f"CM-{uuid.uuid4().hex[:10]}",
        complaint=complaint,
        author=user,
        body=values["body"],
        sent_at=now,
    )
    ComplaintDraft.objects.filter(user=user).delete()
    tagged = [directory[key] for key in tags if directory[key].is_active]
    for audience in ("employee", "admin"):
        users = [u for u in tagged if u.role == audience]
        if users and notifications_enabled(user.company_id, "complaints"):
            notify(
                company_id=user.company_id,
                event_key=f"complaint-tagged:{complaint.public_id}",
                title="You were tagged in a complaint",
                body=complaint.title,
                audience=audience,
                users=users,
                related=("complaint", complaint.public_id),
            )
    record_audit(
        request,
        action="complaint.sent",
        subject_type="complaint",
        subject_public_id=complaint.public_id,
    )
    return complaint


@transaction.atomic
def reply(request, complaint, values):
    row = ComplaintMessage.objects.create(
        company_id=complaint.company_id,
        public_id=f"CM-{uuid.uuid4().hex[:10]}",
        complaint=complaint,
        author=request.user,
        body=values["body"],
        internal=values["internal"],
        sent_at=timezone.now(),
    )
    record_audit(
        request,
        action="complaint.note_added" if row.internal else "complaint.replied",
        subject_type="complaint",
        subject_public_id=complaint.public_id,
    )
    return row


@transaction.atomic
def set_status(request, complaint, values):
    complaint = Complaint.objects.select_for_update().get(pk=complaint.pk)
    new = (
        values.get("resolution", complaint.resolution),
        values.get("validity", complaint.validity),
    )
    old = (complaint.resolution, complaint.validity)
    if new == old:
        return complaint  # no-op: no event, notice or audit
    event = ComplaintStatusEvent.objects.create(
        company_id=complaint.company_id,
        public_id=f"CE-{uuid.uuid4().hex[:10]}",
        complaint=complaint,
        by=request.user,
        at=timezone.now(),
        from_resolution=old[0],
        to_resolution=new[0],
        from_validity=old[1],
        to_validity=new[1],
    )
    complaint.resolution, complaint.validity = new
    complaint.version += 1
    complaint.save()
    if (
        complaint.author_id
        and complaint.author.is_active
        and notifications_enabled(complaint.company_id, "complaints")
    ):
        notify(
            company_id=complaint.company_id,
            event_key=f"complaint-status:{event.public_id}",
            title="Complaint status updated",
            body=f"{complaint.title}: {new[0]}, {new[1]}",
            audience="employee",
            users=[complaint.author],
            related=("complaint", complaint.public_id),
        )
    record_audit(
        request,
        action="complaint.status_set",
        subject_type="complaint",
        subject_public_id=complaint.public_id,
        metadata={"resolution": new[0], "validity": new[1]},
    )
    return complaint


def complaint_dto(complaint, directory):
    """Admin view: author identity, internal notes and events included."""
    author = complaint.author
    body = {
        "id": complaint.public_id,
        "title": complaint.title,
        "category": complaint.category,
        "taggedIds": complaint.tagged_ids,
        "hideName": complaint.hide_name,
        "raisedAt": iso_utc(complaint.raised_at),
        "resolution": complaint.resolution,
        "validity": complaint.validity,
        "messages": [
            {
                "id": m.public_id,
                "author": m.author.full_name if m.author_id else "Anonymous",
                "body": m.body,
                "time": hhmm(m.sent_at),
                "internal": m.internal,
            }
            for m in complaint.messages.select_related("author").order_by("sent_at", "public_id")
        ],
        "events": [
            {
                "id": e.public_id,
                "complaintId": complaint.public_id,
                "by": e.by.username,
                "at": iso_utc(e.at),
                "fromResolution": e.from_resolution,
                "toResolution": e.to_resolution,
                "fromValidity": e.from_validity,
                "toValidity": e.to_validity,
            }
            for e in complaint.events.select_related("by").order_by("at", "public_id")
        ],
    }
    if author:
        body["employeeId"] = account_id(author, directory)
    return body


def public_dto(complaint, viewer, directory):
    """Employee view: hidden author absent everywhere; internal notes and their count absent."""
    mine = complaint.author_id == viewer.pk
    hidden = complaint.hide_name or complaint.author_id is None
    if mine:
        label = "You (hidden)" if hidden else "You"
    else:
        label = "Anonymous" if hidden else complaint.author.full_name
    messages = []
    for m in (
        complaint.messages.filter(internal=False)
        .select_related("author")
        .order_by("sent_at", "public_id")
    ):
        from_author = complaint.author_id is not None and m.author_id == complaint.author_id
        messages.append(
            {
                "id": m.public_id,
                "authorLabel": label
                if from_author
                else (m.author.full_name if m.author_id else "Anonymous"),
                "body": m.body,
                "time": hhmm(m.sent_at),
                "fromAuthor": from_author,
            }
        )
    return {
        "id": complaint.public_id,
        "title": complaint.title,
        "category": complaint.category,
        "body": complaint.body,
        "raisedAt": iso_utc(complaint.raised_at),
        "resolution": complaint.resolution,
        "validity": complaint.validity,
        "mine": mine,
        "authorLabel": label,
        "tagged": [
            {"id": key, "username": directory[key].username}
            for key in complaint.tagged_ids
            if key in directory
        ],
        "messages": messages,
    }


def public_rows(viewer, values, directory):
    """Filter and search on sanitized fields only: a hidden author's name never matches."""
    rows = Complaint.objects.select_related("author")
    if values["filter"] == "mine":
        rows = rows.filter(author=viewer)
    elif values["filter"] == "tagged":
        me = account_id(viewer, directory)
        tagged = [pk for pk, ids in rows.values_list("pk", "tagged_ids") if me in ids]
        rows = rows.filter(pk__in=tagged)
    text = (values.get("search") or "").strip()
    if text:
        rows = rows.filter(
            Q(title__icontains=text)
            | Q(category__icontains=text)
            | Q(body__icontains=text)
            | Q(hide_name=False, author__full_name__icontains=text)
        )
    return rows.order_by("-raised_at", "-public_id")


def draft_dto(draft):
    if draft is None:
        return None
    return {
        "subject": draft.subject,
        "category": draft.category,
        "body": draft.body,
        "taggedIds": draft.tagged_ids,
        "hideName": draft.hide_name,
    }


@transaction.atomic
def save_draft(request, values):
    user = request.user
    draft, _ = ComplaintDraft.objects.select_for_update().get_or_create(
        user=user, defaults={"company_id": user.company_id}
    )
    draft.subject, draft.category, draft.body = (
        values["subject"],
        values["category"],
        values["body"],
    )
    draft.tagged_ids = list(dict.fromkeys(values["taggedIds"]))
    draft.hide_name = values["hideName"]
    draft.save()
    return draft
