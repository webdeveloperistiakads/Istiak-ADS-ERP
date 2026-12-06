"""Tests for Istiak AI image & video attachments (validation, EXIF, ownership, limits, cleanup)."""

import json
import struct
from datetime import timedelta

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone

from assistant.attachments import attachment_file_path, capabilities_status
from assistant.models import Attachment
from tests.conftest import csrf_headers, make_user, signed_in


def _upload(client, file_obj):
    client.get("/api/v1/auth/csrf")
    return client.post("/api/v1/assistant/attachments", {"file": file_obj}, **csrf_headers(client))


def _chat(client, payload):
    client.get("/api/v1/auth/csrf")
    return client.post(
        "/api/v1/assistant/chat",
        json.dumps(payload),
        content_type="application/json",
        **csrf_headers(client),
    )


@pytest.fixture
def employee_api(company_a):
    return signed_in(make_user(company_a, "iris.emp", role="employee"))


@pytest.fixture
def admin_api(company_a):
    return signed_in(make_user(company_a, "iris.admin", role="admin"))


@pytest.fixture
def other_company_admin_api(company_b):
    return signed_in(make_user(company_b, "iris.other.admin", role="admin"))

VALID_PNG = (
    b"\x89PNG\r\n\x1a\n"
    b"\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
    b"\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0\x00\x00\x03\x01\x01\x00\x18\xdd\x8d\xb0"
    b"\x00\x00\x00\x00IEND\xaeB`\x82"
)


def _png_with_exif() -> bytes:
    payload = b"Exif\x00\x00SECRET_GPS_DATA"
    chunk = struct.pack(">I", len(payload)) + b"eXIf" + payload + b"\x00\x00\x00\x00"
    ihdr_end = 8 + 12 + 13
    return VALID_PNG[:ihdr_end] + chunk + VALID_PNG[ihdr_end:]


def _jpeg_with_exif() -> bytes:
    exif_body = b"Exif\x00\x00GPS_LAT_23_LON_90"
    app1 = b"\xff\xe1" + struct.pack(">H", len(exif_body) + 2) + exif_body
    return b"\xff\xd8" + app1 + b"\xff\xda\x00\x08\x01\x01\x00\x00?\x00\x00\xff\xd9"


@pytest.mark.django_db
def test_capabilities_false_when_iris_disabled_or_no_vision_model(settings):
    settings.IRIS_ENABLED = False
    settings.IRIS_VISION_MODEL = "qwen2.5vl:7b"
    settings.IRIS_LLM_BASE_URL = "http://localhost:11434/v1"
    assert capabilities_status()["images"] is False
    assert capabilities_status()["videos"] is False

    settings.IRIS_ENABLED = True
    settings.IRIS_VISION_MODEL = ""
    assert capabilities_status()["images"] is False


@pytest.mark.django_db
def test_capabilities_true_when_configured_and_ffmpeg_checked(settings, monkeypatch):
    settings.IRIS_ENABLED = True
    settings.IRIS_ATTACHMENTS_ENABLED = True
    settings.IRIS_VISION_MODEL = "qwen2.5vl:7b"
    settings.IRIS_LLM_BASE_URL = "http://localhost:11434/v1"

    monkeypatch.setattr("assistant.attachments.ffmpeg_available", lambda: False)
    caps = capabilities_status()
    assert caps["images"] is True
    assert caps["videos"] is False

    monkeypatch.setattr("assistant.attachments.ffmpeg_available", lambda: True)
    caps2 = capabilities_status()
    assert caps2["images"] is True
    assert caps2["videos"] is True


@pytest.mark.django_db
def test_upload_rejects_exe_renamed_to_png(employee_api, tmp_path):
    with override_settings(
        MEDIA_ROOT=tmp_path,
        IRIS_ENABLED=True,
        IRIS_VISION_MODEL="qwen2.5vl:7b",
        IRIS_LLM_BASE_URL="http://localhost:11434/v1",
    ):
        fake_exe = SimpleUploadedFile(
            "malware.png", b"MZ\x90\x00\x03\x00\x00\x00PE\x00\x00", "image/png"
        )
        resp = _upload(employee_api, fake_exe)
        assert resp.status_code == 422


@pytest.mark.django_db
def test_upload_rejects_oversized_image(employee_api, tmp_path, monkeypatch):
    monkeypatch.setattr("assistant.attachments.IMAGE_MAX_BYTES", 20)
    with override_settings(
        MEDIA_ROOT=tmp_path,
        IRIS_ENABLED=True,
        IRIS_VISION_MODEL="qwen2.5vl:7b",
        IRIS_LLM_BASE_URL="http://localhost:11434/v1",
    ):
        img = SimpleUploadedFile("big.png", VALID_PNG, "image/png")
        resp = _upload(employee_api, img)
        assert resp.status_code == 422


@pytest.mark.django_db
def test_upload_rejects_too_long_video(employee_api, tmp_path, monkeypatch):
    monkeypatch.setattr("assistant.attachments.ffmpeg_available", lambda: True)
    monkeypatch.setattr("assistant.attachments.probe_video_duration", lambda _p: 300.0)
    mp4_header = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"
    with override_settings(
        MEDIA_ROOT=tmp_path,
        IRIS_ENABLED=True,
        IRIS_VISION_MODEL="qwen2.5vl:7b",
        IRIS_LLM_BASE_URL="http://localhost:11434/v1",
    ):
        vid = SimpleUploadedFile("long.mp4", mp4_header, "video/mp4")
        resp = _upload(employee_api, vid)
        assert resp.status_code == 422


@pytest.mark.django_db
def test_upload_strips_png_and_jpeg_exif(employee_api, tmp_path):
    with override_settings(
        MEDIA_ROOT=tmp_path,
        IRIS_ENABLED=True,
        IRIS_VISION_MODEL="qwen2.5vl:7b",
        IRIS_LLM_BASE_URL="http://localhost:11434/v1",
    ):
        png_file = SimpleUploadedFile("shot.png", _png_with_exif(), "image/png")
        r1 = _upload(employee_api, png_file)
        assert r1.status_code == 201
        att1 = Attachment.all_companies.get(public_id=r1.json()["id"])
        stored1 = attachment_file_path(att1).read_bytes()
        assert b"SECRET_GPS_DATA" not in stored1
        assert b"eXIf" not in stored1

        jpg_file = SimpleUploadedFile("photo.jpg", _jpeg_with_exif(), "image/jpeg")
        r2 = _upload(employee_api, jpg_file)
        assert r2.status_code == 201
        att2 = Attachment.all_companies.get(public_id=r2.json()["id"])
        stored2 = attachment_file_path(att2).read_bytes()
        assert b"GPS_LAT_23_LON_90" not in stored2


@pytest.mark.django_db
def test_attachment_ownership_and_admin_access(
    api, employee_api, admin_api, other_company_admin_api, tmp_path
):
    with override_settings(
        MEDIA_ROOT=tmp_path,
        IRIS_ENABLED=True,
        IRIS_VISION_MODEL="qwen2.5vl:7b",
        IRIS_LLM_BASE_URL="http://localhost:11434/v1",
    ):
        admin_img = SimpleUploadedFile("admin.png", VALID_PNG, "image/png")
        r = _upload(admin_api, admin_img)
        assert r.status_code == 201
        admin_att_id = r.json()["id"]

        # Unauthenticated -> 401
        assert api.get(f"/api/v1/assistant/attachments/{admin_att_id}").status_code == 401
        # Employee cannot open admin's attachment -> 404
        assert employee_api.get(f"/api/v1/assistant/attachments/{admin_att_id}").status_code == 404
        # Other company admin cannot open -> 404
        assert (
            other_company_admin_api.get(f"/api/v1/assistant/attachments/{admin_att_id}").status_code
            == 404
        )
        # Same-company admin can open -> 200
        assert admin_api.get(f"/api/v1/assistant/attachments/{admin_att_id}").status_code == 200

        # Employee's own attachment can be opened by employee AND same-company admin
        emp_img = SimpleUploadedFile("emp.png", VALID_PNG, "image/png")
        r_emp = _upload(employee_api, emp_img)
        emp_att_id = r_emp.json()["id"]
        assert employee_api.get(f"/api/v1/assistant/attachments/{emp_att_id}").status_code == 200
        assert admin_api.get(f"/api/v1/assistant/attachments/{emp_att_id}").status_code == 200


@pytest.mark.django_db
def test_upload_rate_limit_20_per_hour(employee_api, tmp_path):
    from django.core.cache import cache

    cache.clear()
    with override_settings(
        MEDIA_ROOT=tmp_path,
        IRIS_ENABLED=True,
        IRIS_VISION_MODEL="qwen2.5vl:7b",
        IRIS_LLM_BASE_URL="http://localhost:11434/v1",
        REST_FRAMEWORK={
            **__import__("django.conf").conf.settings.REST_FRAMEWORK,
            "DEFAULT_THROTTLE_RATES": {
                **__import__("django.conf").conf.settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"],
                "assistant_upload": "2/hour",
            },
        },
    ):
        for i in range(2):
            f = SimpleUploadedFile(f"p{i}.png", VALID_PNG, "image/png")
            assert _upload(employee_api, f).status_code == 201
        f3 = SimpleUploadedFile("p3.png", VALID_PNG, "image/png")
        assert _upload(employee_api, f3).status_code == 429


@pytest.mark.django_db
def test_chat_max_4_attachments_and_delete_conversation_cleans_files(
    employee_api, tmp_path, monkeypatch
):
    with override_settings(
        MEDIA_ROOT=tmp_path,
        IRIS_ENABLED=True,
        IRIS_VISION_MODEL="qwen2.5vl:7b",
        IRIS_LLM_BASE_URL="http://localhost:11434/v1",
    ):
        ids = []
        for i in range(5):
            f = SimpleUploadedFile(f"img{i}.png", VALID_PNG, "image/png")
            r = _upload(employee_api, f)
            assert r.status_code == 201
            ids.append(r.json()["id"])

        # 5 attachments -> rejected
        r_bad = _chat(employee_api, {"message": "check these", "attachmentIds": ids})
        assert r_bad.status_code == 422

        monkeypatch.setattr(
            "assistant.views.analyze_image_attachment",
            lambda _att, _msg: "A screenshot of a login error.",
        )

        class FakeStreamClient:
            def stream_chat(self, _messages, _tools=None):
                yield ("content", "This shows a login error.")

        monkeypatch.setattr("assistant.services.get_client", lambda *a, **k: FakeStreamClient())

        r_ok = _chat(
            employee_api,
            {"message": "what is on this screen?", "attachmentIds": ids[:1]},
        )
        assert r_ok.status_code == 200
        body = b"".join(r_ok.streaming_content).decode("utf-8")
        assert "Analyzing image" in body
        conv_id = r_ok["X-Conversation-ID"]

        att = Attachment.all_companies.get(public_id=ids[0])
        stored = attachment_file_path(att)
        assert stored.is_file()

        # Deleting conversation deletes attachment rows and files
        employee_api.get("/api/v1/auth/csrf")
        assert (
            employee_api.delete(
                f"/api/v1/assistant/conversations/{conv_id}", **csrf_headers(employee_api)
            ).status_code
            == 204
        )
        assert not Attachment.all_companies.filter(public_id=ids[0]).exists()
        assert not stored.exists()


@pytest.mark.django_db
def test_cleanup_iris_attachments_command_deletes_older_than_30_days(
    employee_api, tmp_path
):
    with override_settings(
        MEDIA_ROOT=tmp_path,
        IRIS_ENABLED=True,
        IRIS_VISION_MODEL="qwen2.5vl:7b",
        IRIS_LLM_BASE_URL="http://localhost:11434/v1",
    ):
        old_f = SimpleUploadedFile("old.png", VALID_PNG, "image/png")
        new_f = SimpleUploadedFile("new.png", VALID_PNG, "image/png")
        old_id = _upload(employee_api, old_f).json()["id"]
        new_id = _upload(employee_api, new_f).json()["id"]

        old_att = Attachment.all_companies.get(public_id=old_id)
        Attachment.all_companies.filter(pk=old_att.pk).update(
            created_at=timezone.now() - timedelta(days=31)
        )
        old_path = attachment_file_path(old_att)
        new_path = attachment_file_path(Attachment.all_companies.get(public_id=new_id))

        call_command("cleanup_iris_attachments", "--days", "30")
        assert not Attachment.all_companies.filter(public_id=old_id).exists()
        assert not old_path.exists()
        assert Attachment.all_companies.filter(public_id=new_id).exists()
        assert new_path.exists()


# transaction=True: closing the database connection here must not end a test transaction
# (PostgreSQL; SQLite's in-memory test database ignores close).
@pytest.mark.django_db(transaction=True)
def test_video_analysis_falls_back_to_3_frames_on_context_limit(
    employee_api, tmp_path, monkeypatch
):
    from ai.client import AIUnavailable
    from assistant.attachments import _analyze_video_sync

    monkeypatch.setattr("assistant.attachments.ffmpeg_available", lambda: True)
    monkeypatch.setattr("assistant.attachments.probe_video_duration", lambda _p: 10.0)
    monkeypatch.setattr("assistant.attachments.start_video_analysis_async", lambda *_a: None)

    def fake_run(cmd, **_kwargs):
        if "frame_%02d.jpg" in cmd[-1]:
            out_dir = __import__("pathlib").Path(cmd[-1]).parent
            for i in range(1, 7):
                (out_dir / f"frame_{i:02d}.jpg").write_bytes(b"\xff\xd8\xff\xd9")
        return None

    monkeypatch.setattr("assistant.attachments.subprocess.run", fake_run)

    seen_counts = []

    class FakeVisionClient:
        base_url = "http://localhost:11434/v1"

        def vision_complete(self, _sys, _prompt, images_b64):
            seen_counts.append(len(images_b64))
            if len(images_b64) > 3:
                raise AIUnavailable("HTTPError")
            return "A short 3-frame video summary."

    monkeypatch.setattr("assistant.attachments.get_vision_client", lambda: FakeVisionClient())

    mp4_header = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"
    with override_settings(
        MEDIA_ROOT=tmp_path,
        IRIS_ENABLED=True,
        IRIS_VISION_MODEL="qwen2.5vl:7b",
        IRIS_LLM_BASE_URL="http://localhost:11434/v1",
        WHISPER_ENABLED=False,
    ):
        vid = SimpleUploadedFile("clip.mp4", mp4_header, "video/mp4")
        resp = _upload(employee_api, vid)
        assert resp.status_code == 201
        att = Attachment.all_companies.get(public_id=resp.json()["id"])
        _analyze_video_sync(att.pk, att.company_id)
        att.refresh_from_db()
        assert seen_counts == [6, 3]
        assert att.analysis_status == Attachment.AnalysisStatus.READY
        assert att.analysis_text == "A short 3-frame video summary."
