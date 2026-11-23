"""B17-2: company logo (upload rules, serving, isolation, audit), Settings round trip and the
truthful Stellar status/devices in AdminData."""

import datetime as dt
import struct
import zlib

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone

from attendance.models import AttendancePunch, SyncRun
from core.branding import inspect_image
from core.errors import ContractError
from core.models import AuditEvent, CompanySettings
from core.tenancy import tenant_context
from tests.conftest import csrf_headers, make_employee, make_user, signed_in
from tests.test_settings import body, put

pytestmark = pytest.mark.django_db


def png(width=256, height=256) -> bytes:
    def chunk(kind, data):
        return (
            struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
        )

    raw = b"".join(b"\x00" + b"\x00" * width for _ in range(height))
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 0, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw))
        + chunk(b"IEND", b"")
    )


def jpeg(width=300, height=300) -> bytes:
    app0 = b"\xff\xe0" + struct.pack(">H", 16) + b"JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"
    sof = b"\xff\xc0" + struct.pack(">HBHHB", 11, 8, height, width, 1) + b"\x01\x11\x00"
    return b"\xff\xd8" + app0 + sof + b"\xff\xd9"


def webp(width=512, height=512) -> bytes:
    vp8x = b"VP8X" + struct.pack("<I", 10) + b"\x00\x00\x00\x00"
    vp8x += (width - 1).to_bytes(3, "little") + (height - 1).to_bytes(3, "little")
    return b"RIFF" + struct.pack("<I", 4 + len(vp8x)) + b"WEBP" + vp8x


def upload(client, data: bytes, name="logo.png", content_type="image/png"):
    client.get("/api/v1/auth/csrf")
    return client.post(
        "/api/v1/admin/settings/logo",
        {"file": SimpleUploadedFile(name, data, content_type=content_type)},
        **csrf_headers(client),
    )


@pytest.fixture
def admin(company_a):
    return make_user(company_a, "brand.admin", role="admin")


@pytest.fixture
def boss(admin):
    return signed_in(admin)


# --- image rules -------------------------------------------------------------------------------


def test_header_inspection_reads_real_dimensions():
    assert inspect_image(png(256, 256)) == ("image/png", 256, 256)
    assert inspect_image(jpeg(300, 300)) == ("image/jpeg", 300, 300)
    assert inspect_image(webp(512, 512)) == ("image/webp", 512, 512)


@pytest.mark.parametrize(
    ("data", "message"),
    [
        (png(300, 256), "square"),
        (png(128, 128), "256"),
        (png(5000, 5000), "4096"),
        (b"<svg xmlns='http://www.w3.org/2000/svg'/>", "PNG, JPG or WEBP"),
        (b"GIF89a" + b"\x00" * 40, "PNG, JPG or WEBP"),
        (b"\x89PNG\r\n\x1a\n" + b"\x00" * (1024 * 1024), "1 MB"),
    ],
)
def test_bad_images_are_refused_with_the_rule(data, message):
    with pytest.raises(ContractError) as error:
        inspect_image(data)
    assert message in str(error.value.detail)


# --- upload, serve, remove ----------------------------------------------------------------------


def test_upload_serves_versioned_logo_to_signed_in_users_and_audits(company_a, admin, boss):
    assert boss.get("/api/v1/company/branding").json() == {
        "companyName": company_a.name,
        "logoVersion": None,
    }
    assert boss.get("/api/v1/company/logo").status_code == 404

    data = png()
    response = upload(boss, data, content_type="text/plain")  # the claimed type is ignored
    assert response.status_code == 200, response.content
    version = response.json()["logoVersion"]
    assert version and len(version) == 16

    employee = signed_in(make_employee(company_a, "IA-0001", "brand.viewer").user)
    assert employee.get("/api/v1/company/branding").json()["logoVersion"] == version
    image = employee.get(f"/api/v1/company/logo?v={version}")
    assert image.status_code == 200 and image.content == data
    assert image["Content-Type"] == "image/png"
    assert image["X-Content-Type-Options"] == "nosniff"
    assert "immutable" in image["Cache-Control"] and "private" in image["Cache-Control"]

    with tenant_context(company_a):
        row = CompanySettings.objects.get()
        assert row.logo_sha == version and row.logo_content_type == "image/png"
        event = AuditEvent.objects.get(action="settings.logo_replaced")
        assert event.metadata["bytes"] == len(data) and event.metadata["width"] == 256

    replaced = upload(boss, jpeg(), name="logo.jpg", content_type="image/jpeg").json()
    assert replaced["logoVersion"] != version
    assert employee.get("/api/v1/company/logo").content == jpeg()

    boss.get("/api/v1/auth/csrf")
    removed = boss.delete("/api/v1/admin/settings/logo", **csrf_headers(boss))
    assert removed.json()["logoVersion"] is None
    assert employee.get("/api/v1/company/logo").status_code == 404
    with tenant_context(company_a):
        assert AuditEvent.objects.filter(action="settings.logo_removed").count() == 1


def test_upload_rejections_change_nothing(company_a, boss):
    assert upload(boss, png(300, 200)).status_code == 422
    assert upload(boss, b"<svg/>", name="x.svg", content_type="image/svg+xml").status_code == 422
    big = SimpleUploadedFile("big.png", png() + b"\x00" * (1024 * 1024), content_type="image/png")
    boss.get("/api/v1/auth/csrf")
    too_big = boss.post("/api/v1/admin/settings/logo", {"file": big}, **csrf_headers(boss))
    assert too_big.status_code == 422 and "1 MB" in too_big.json()["message"]
    boss.get("/api/v1/auth/csrf")
    assert boss.post("/api/v1/admin/settings/logo", {}, **csrf_headers(boss)).status_code == 422
    with tenant_context(company_a):
        assert not AuditEvent.objects.filter(action__startswith="settings.logo").exists()
    assert boss.get("/api/v1/company/branding").json()["logoVersion"] is None


def test_logo_is_company_scoped(company_a, company_b, boss):
    upload(boss, png())
    other = signed_in(make_user(company_b, "other.admin", role="admin"))
    assert other.get("/api/v1/company/branding").json()["logoVersion"] is None
    assert other.get("/api/v1/company/logo").status_code == 404


def test_employee_cannot_upload(company_a):
    employee = signed_in(make_employee(company_a, "IA-0001", "brand.employee").user)
    assert upload(employee, png()).status_code == 403


# --- Settings round trip ------------------------------------------------------------------------


def test_every_settings_section_persists_after_reload(company_a, admin, boss):
    changed = body(
        name="Istiak Ads Ltd",
        phone="+880 1711 000000",
        address="House 12, Road 5, Dhaka",
        officeStart="09:30",
        officeEnd="18:30",
        graceMinutes=15,
        latesPerDeduction=4,
        lateKpiEnabled=True,
        pointValue=150,
        notifications={"points": False, "complaints": True, "overtime": False},
    )
    assert put(boss, changed).status_code == 200
    fresh = signed_in(admin)  # a new session, as after a page refresh
    saved = fresh.get("/api/v1/admin/settings").json()
    for key, value in changed.items():
        assert saved[key] == value, key
    assert fresh.get("/api/v1/admin").json()["settings"]["name"] == "Istiak Ads Ltd"


# --- Stellar status and devices ----------------------------------------------------------------


def test_stellar_status_and_devices_are_real(company_a, boss, settings):
    settings.STELLAR_CLIENT = "disabled"
    settings.STELLAR_BASE_URL = ""
    stellar = boss.get("/api/v1/admin").json()["stellar"]
    assert stellar == {
        "provider": "disabled",
        "account": "",
        "credentialSet": False,
        "baseUrl": "",
        "lastSync": None,
    }
    assert boss.get("/api/v1/admin").json()["devices"] == []

    now = timezone.now()
    with tenant_context(company_a):
        run = SyncRun.objects.create(
            status="succeeded", started_at=now, finished_at=now, inserted_count=2
        )
        for i, device in enumerate(["GATE-1", "GATE-1", "GATE-2", ""]):
            AttendancePunch.objects.create(
                sync_run=run,
                provider_person_id=f"p{i}",
                provider_device_id=device,
                dedupe_key=f"k{i}",
                punched_at=now - dt.timedelta(minutes=i),
            )
    settings.STELLAR_CLIENT = "fake"
    data = boss.get("/api/v1/admin").json()
    assert data["stellar"]["provider"] == "test_data"
    assert data["stellar"]["lastSync"]["status"] == "succeeded"
    assert data["stellar"]["lastSync"]["inserted"] == 2
    assert [(d["id"], d["punches"]) for d in data["devices"]] == [("GATE-1", 2), ("GATE-2", 1)]
