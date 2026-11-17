"""Company settings (settings.get, admin.execute settings) and the write-only Stellar credential.

Late policy is read live by every open (unfinalized) month; finalized months keep their frozen
payroll snapshot, so a change applies from the next unfinalized month without replaying history.
"""

import datetime as dt

from django.db import transaction
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.crypto import encrypt
from accounts.views_2fa import _require_reauth, _use_reauth
from core.access import IsAdmin
from core.audit import record_audit
from core.models import Company, CompanySettings
from core.tenancy import require_company_id
from people.dto import number
from reports.serializers import StrictSerializer

MASKS = ("configured", "not_set")  # keep-existing markers; never a secret


def current():
    """The company's settings row, or unsaved defaults when none exists yet."""
    return CompanySettings.objects.first() or CompanySettings(
        company_id=require_company_id(), office_start=dt.time(10), office_end=dt.time(19)
    )


def company_dto(row, company):
    return {
        "name": company.name,
        "timezone": company.timezone,
        "currency": company.currency,
        "officeStart": row.office_start.strftime("%H:%M"),
        "officeEnd": row.office_end.strftime("%H:%M"),
        "pointValue": number(row.point_value),
        "latesPerDeduction": row.lates_per_deduction,
        "salaryDayDivisor": row.salary_day_divisor,
        "graceMinutes": row.grace_minutes,
    }


def admin_dto(row, company):
    return {
        **company_dto(row, company),
        "phone": row.phone,
        "address": row.address,
        "lateKpiEnabled": row.late_kpi_enabled,
        "syncInterval": row.sync_interval_minutes,
        "stellarKey": "configured" if row.stellar_credential_encrypted else "not_set",
        "notifications": {
            "points": row.notify_points,
            "complaints": row.notify_complaints,
            "overtime": row.notify_overtime,
        },
    }


class NotificationToggles(StrictSerializer):
    points = serializers.BooleanField()
    complaints = serializers.BooleanField()
    overtime = serializers.BooleanField()


class AdminSettingsInput(StrictSerializer):
    name = serializers.CharField(max_length=80, trim_whitespace=True)
    timezone = serializers.ChoiceField(choices=["Asia/Dhaka"])
    currency = serializers.ChoiceField(choices=["BDT"])
    officeStart = serializers.TimeField(input_formats=["%H:%M"])
    officeEnd = serializers.TimeField(input_formats=["%H:%M"])
    pointValue = serializers.IntegerField(min_value=1, max_value=10000)
    latesPerDeduction = serializers.IntegerField(min_value=1, max_value=31)
    salaryDayDivisor = serializers.ChoiceField(choices=[30])
    graceMinutes = serializers.IntegerField(min_value=0, max_value=60)
    phone = serializers.CharField(max_length=30, allow_blank=True, trim_whitespace=True)
    address = serializers.CharField(max_length=250, allow_blank=True, trim_whitespace=True)
    lateKpiEnabled = serializers.BooleanField()
    syncInterval = serializers.ChoiceField(choices=[1, 5, 10, 15, 30])
    stellarKey = serializers.CharField(max_length=200)
    notifications = NotificationToggles()

    def validate_stellarKey(self, value):
        if value not in MASKS:
            raise serializers.ValidationError(
                "Replace the Stellar key through the Stellar integration settings."
            )
        return value

    def validate(self, values):
        if values["officeEnd"] <= values["officeStart"]:
            raise serializers.ValidationError({"officeEnd": ["End must be after start."]})
        return values


class StellarInput(StrictSerializer):
    account = serializers.CharField(max_length=120, trim_whitespace=True)
    credential = serializers.CharField(max_length=2000, trim_whitespace=False)


FIELDS = {  # wire key -> model attribute
    "officeStart": "office_start",
    "officeEnd": "office_end",
    "pointValue": "point_value",
    "latesPerDeduction": "lates_per_deduction",
    "salaryDayDivisor": "salary_day_divisor",
    "graceMinutes": "grace_minutes",
    "phone": "phone",
    "address": "address",
    "lateKpiEnabled": "late_kpi_enabled",
    "syncInterval": "sync_interval_minutes",
}
TOGGLES = {
    "points": "notify_points",
    "complaints": "notify_complaints",
    "overtime": "notify_overtime",
}


def plain(value):
    return value.strftime("%H:%M") if isinstance(value, dt.time) else number(value)


def sync_late_rule(request, row):
    """The linked late rule follows grace/enabled for future source events (new rule version)."""
    from kpi.models import KpiRule
    from kpi.services import save_rule

    rule = KpiRule.objects.filter(condition="late_minutes", archived_at__isnull=True).first()
    if rule and (rule.threshold != row.grace_minutes or rule.enabled != row.late_kpi_enabled):
        departments = [link.department for link in rule.departments.select_related("department")]
        save_rule(
            request,
            {
                "threshold": row.grace_minutes,
                "enabled": row.late_kpi_enabled,
                "departments": departments,
            },
            rule,
        )


@transaction.atomic
def save_settings(request, values):
    company = Company.objects.select_for_update().get(pk=require_company_id())
    row = CompanySettings.objects.select_for_update().first() or current()
    changes = {}
    if company.name != values["name"]:
        changes["name"] = [company.name, values["name"]]
        company.name = values["name"]
        company.save(update_fields=["name"])
    wanted = {attr: values[key] for key, attr in FIELDS.items()}
    wanted.update({attr: values["notifications"][key] for key, attr in TOGGLES.items()})
    wire = {**FIELDS, **{f"notifications.{k}": v for k, v in TOGGLES.items()}}
    for key, attr in wire.items():
        old, new = getattr(row, attr), wanted[attr]
        if plain(old) != plain(new):
            changes[key] = [plain(old), plain(new)]
            setattr(row, attr, new)
    if changes:
        row.version += 1
        row.save()
        if {"graceMinutes", "lateKpiEnabled"} & set(changes):
            sync_late_rule(request, row)
        record_audit(
            request,
            action="settings.updated",
            subject_type="company_settings",
            subject_public_id=company.slug,
            metadata={"changes": changes, "version": row.version},
        )
    return row, company


@transaction.atomic
def save_stellar(request, values):
    row = CompanySettings.objects.select_for_update().first() or current()
    changes = {"credential": "replaced"}  # the secret itself is never logged
    if row.stellar_account != values["account"]:
        changes["account"] = [row.stellar_account, values["account"]]
    row.stellar_account = values["account"]
    row.stellar_credential_encrypted = encrypt(values["credential"])
    row.version += 1
    row.save()
    record_audit(
        request,
        action="settings.stellar_replaced",
        subject_type="company_settings",
        subject_public_id=Company.objects.get(pk=require_company_id()).slug,
        metadata={"changes": changes, "version": row.version},
    )
    return row


def company():
    return Company.objects.get(pk=require_company_id())


class CompanySettingsView(APIView):
    """settings.get: the safe CompanySettings subset."""

    permission_classes = [IsAdmin]

    def get(self, request):
        return Response(company_dto(current(), company()))


class AdminSettingsView(APIView):
    """GET is a read of AdminData.settings; PUT returns the settings slice of AdminData."""

    permission_classes = [IsAdmin]

    def get(self, request):
        return Response(admin_dto(current(), company()))

    def put(self, request):
        serializer = AdminSettingsInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        row, owner = save_settings(request, serializer.validated_data)
        return Response({"settings": admin_dto(row, owner)})


class StellarIntegrationView(APIView):
    """Write-only: the credential is encrypted at rest and only "configured" ever comes back."""

    permission_classes = [IsAdmin]

    def put(self, request):
        _require_reauth(request, "credential_admin")
        serializer = StellarInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        save_stellar(request, serializer.validated_data)
        _use_reauth(request)
        return Response({"configured": True})
