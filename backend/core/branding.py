"""Company branding: the uploaded logo (sidebar, reports, browser tab icon).

Rules (also shown in Settings): PNG, JPEG or WEBP; at most 1 MB; square; 256-4096 px a side.
The type comes from the file's own bytes, never from the browser's claim, and SVG is refused
(it can carry script). The image is stored company-scoped in the database and served only to
signed-in users of that company; `logo_sha` versions the URL so caches never show an old logo.
"""

import hashlib
import struct

from django.db import transaction
from django.http import HttpResponse
from django.utils import timezone
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from core.access import IsAdmin, IsFullyAuthenticated
from core.audit import record_audit
from core.errors import ContractError
from core.models import Company, CompanySettings
from core.tenancy import require_company_id

MAX_BYTES = 1024 * 1024
MIN_SIDE, MAX_SIDE = 256, 4096
RULES = "Use a square PNG, JPG or WEBP image of at least 256 px, up to 1 MB."


def _png(data: bytes):
    if data[:8] == b"\x89PNG\r\n\x1a\n" and data[12:16] == b"IHDR" and len(data) >= 24:
        return "image/png", *struct.unpack(">II", data[16:24])
    return None


def _jpeg(data: bytes):
    if data[:2] != b"\xff\xd8":
        return None
    i = 2
    while i + 9 < len(data):
        if data[i] != 0xFF:
            return None
        marker = data[i + 1]
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:  # no length field
            i += 2
            continue
        (length,) = struct.unpack(">H", data[i + 2 : i + 4])
        if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):  # start of frame
            height, width = struct.unpack(">HH", data[i + 5 : i + 9])
            return "image/jpeg", width, height
        i += 2 + length
    return None


def _webp(data: bytes):
    if data[:4] != b"RIFF" or data[8:12] != b"WEBP" or len(data) < 30:
        return None
    chunk = data[12:16]
    if chunk == b"VP8 " and data[23:26] == b"\x9d\x01\x2a":
        width, height = struct.unpack("<HH", data[26:30])
        return "image/webp", width & 0x3FFF, height & 0x3FFF
    if chunk == b"VP8L" and data[20] == 0x2F:
        b0, b1, b2, b3 = data[21:25]
        width = 1 + (((b1 & 0x3F) << 8) | b0)
        height = 1 + (((b3 & 0x0F) << 10) | (b2 << 2) | ((b1 & 0xC0) >> 6))
        return "image/webp", width, height
    if chunk == b"VP8X":
        width = 1 + int.from_bytes(data[24:27], "little")
        height = 1 + int.from_bytes(data[27:30], "little")
        return "image/webp", width, height
    return None


def inspect_image(data: bytes) -> tuple[str, int, int]:
    """(content type, width, height) from the file's own header, or a 422 naming the rule."""
    if len(data) > MAX_BYTES:
        raise ContractError(422, "validation", message="The logo must be 1 MB or smaller.")
    found = _png(data) or _jpeg(data) or _webp(data)
    if found is None:
        raise ContractError(422, "validation", message="The logo must be a PNG, JPG or WEBP image.")
    content_type, width, height = found
    if width != height:
        raise ContractError(422, "validation", message="The logo must be square.")
    if not MIN_SIDE <= width <= MAX_SIDE:
        raise ContractError(
            422, "validation", message="The logo must be between 256 and 4096 px on each side."
        )
    return content_type, width, height


def _settings_row(lock=False) -> CompanySettings:
    rows = CompanySettings.objects.select_for_update() if lock else CompanySettings.objects
    row = rows.first()
    if row is None:  # same defaults as core.settings_api.current()
        import datetime as dt

        row = CompanySettings(
            company_id=require_company_id(), office_start=dt.time(10), office_end=dt.time(19)
        )
    return row


def branding_dto() -> dict:
    row = CompanySettings.objects.only("logo_sha").first()
    company = Company.objects.get(pk=require_company_id())
    return {"companyName": company.name, "logoVersion": (row.logo_sha if row else "") or None}


class BrandingView(APIView):
    """Any signed-in user: company name + logo version (null = use the built-in logo)."""

    permission_classes = [IsFullyAuthenticated]

    def get(self, request):
        return Response(branding_dto())


class LogoImageView(APIView):
    """The logo bytes. Versioned URL, so it may be cached for a year by this browser only."""

    permission_classes = [IsFullyAuthenticated]

    def perform_content_negotiation(self, request, force=False):
        return super().perform_content_negotiation(request, force=True)  # <img> Accept headers

    def get(self, request):
        row = CompanySettings.objects.only("logo", "logo_content_type", "logo_sha").first()
        if row is None or not row.logo_sha:
            raise ContractError(404, "not_found", message="No logo has been uploaded.")
        response = HttpResponse(bytes(row.logo), content_type=row.logo_content_type)
        response["Cache-Control"] = "private, max-age=31536000, immutable"
        response["X-Content-Type-Options"] = "nosniff"
        response["Content-Security-Policy"] = "default-src 'none'"
        response["ETag"] = f'"{row.logo_sha}"'
        return response


class AdminLogoView(APIView):
    """POST multipart `file` replaces the logo; DELETE goes back to the built-in logo."""

    permission_classes = [IsAdmin]
    parser_classes = [MultiPartParser, JSONParser]  # JSON only so CSRF/auth errors come first

    def post(self, request):
        upload = request.FILES.get("file")
        if upload is None:
            raise ContractError(422, "validation", message="Choose an image file to upload.")
        if upload.size > MAX_BYTES:
            raise ContractError(422, "validation", message="The logo must be 1 MB or smaller.")
        data = upload.read(MAX_BYTES + 1)
        content_type, width, height = inspect_image(data)
        sha = hashlib.sha256(data).hexdigest()[:16]
        with transaction.atomic():
            row = _settings_row(lock=True)
            row.logo = data
            row.logo_content_type = content_type
            row.logo_sha = sha
            row.logo_updated_at = timezone.now()
            row.version += 1
            row.save()
            record_audit(
                request,
                action="settings.logo_replaced",
                subject_type="company_settings",
                subject_public_id=Company.objects.get(pk=require_company_id()).slug,
                metadata={
                    "contentType": content_type,
                    "bytes": len(data),
                    "width": width,
                    "height": height,
                    "sha": sha,
                    "version": row.version,
                },
            )
        return Response(branding_dto())

    def delete(self, request):
        with transaction.atomic():
            row = _settings_row(lock=True)
            if row.logo_sha:
                previous = row.logo_sha
                row.logo = b""
                row.logo_content_type = ""
                row.logo_sha = ""
                row.logo_updated_at = timezone.now()
                row.version += 1
                row.save()
                record_audit(
                    request,
                    action="settings.logo_removed",
                    subject_type="company_settings",
                    subject_public_id=Company.objects.get(pk=require_company_id()).slug,
                    metadata={"previousSha": previous, "version": row.version},
                )
        return Response(branding_dto())
