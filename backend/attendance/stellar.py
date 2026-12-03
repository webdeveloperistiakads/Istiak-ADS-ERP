"""Stellar RAMS attendance provider: a small client interface, a fake for dev/tests, and the
placeholder for the real cloud client.

Settings (.env):
    STELLAR_CLIENT     disabled | fake | rams      (dev default: fake; prod default: disabled)
    STELLAR_FAKE_FILE  JSON file of fake punches   (default: attendance/fixtures/stellar_fake.json)
    STELLAR_BASE_URL   confirmed HTTPS base URL of the RAMS cloud API          (real client only)
    STELLAR_ACCOUNT    RAMS account identifier                                 (real client only)
    STELLAR_API_KEY    RAMS credential; secret, never logged or serialized     (real client only)
    STELLAR_TIMEOUT_SECONDS  per-request timeout (default 15)

The live cloud calls (StellarClient) use STELLAR_AUTH_USER, STELLAR_AUTH_CODE and
STELLAR_DEVICE_IDS. RAMS allows one request per 5 minutes per IP, so every request passes the
shared guard below and nothing is ever retried.
"""

import datetime as dt
import json
import logging
import os
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol
from zoneinfo import ZoneInfo

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from filelock import FileLock, Timeout

logger = logging.getLogger("attendance.stellar")

ENDPOINT = "https://rumytechnologies.com/rams/json_api"
DEFAULT_TIMEOUT = 10.0
# Seconds between two RAMS requests: the vendor's 5 minutes plus a second of network jitter.
MIN_REQUEST_GAP = 301
# Refusals decided here: nothing reached RAMS.
NOT_SENT_ERRORS = frozenset(
    {"disabled", "credentials_not_configured", "rate_limited", "rate_guard_unavailable"}
)
DISABLED_RESULT = {"status": "error", "error": "disabled", "message": "Stellar is disabled."}
CREDENTIALS_RESULT = {
    "status": "error",
    "error": "credentials_not_configured",
    "message": "Stellar RAMS credentials not configured or set to REPLACE_ME. Set "
    "STELLAR_AUTH_USER, STELLAR_AUTH_CODE and STELLAR_DEVICE_IDS in the server .env and restart.",
}
DHAKA_TZ = ZoneInfo(getattr(settings, "BUSINESS_TIME_ZONE", "Asia/Dhaka"))

_WARNED_CREDENTIALS = False


def stellar_enabled() -> bool:
    """False is the full off switch: no code path may call RAMS."""
    return settings.STELLAR_CLIENT != "disabled"


def state_dir() -> Path:
    """Folder shared by the web and cron processes (the server's LOG_DIR in production)."""
    return Path(
        getattr(settings, "STELLAR_STATE_DIR", "")
        or getattr(settings, "LOG_DIR", "")
        or Path(settings.BASE_DIR) / "logs"
    )


def _guard_file() -> Path:
    return state_dir() / "stellar_last_request.json"


def read_last_request() -> tuple[float, str]:
    """(unix time, operation) of the last real RAMS request; (0, "") when there was none."""
    path = _guard_file()
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return float(data["at"]), str(data.get("operation", ""))
    except FileNotFoundError:
        return 0.0, ""
    except (ValueError, KeyError, TypeError):
        return path.stat().st_mtime, ""  # damaged file: still honour when it was written


def seconds_until_allowed() -> float:
    return max(0.0, read_last_request()[0] + MIN_REQUEST_GAP - time.time())


def _claim_request_slot(operation: str) -> dict[str, Any] | None:
    """Record that a request is about to be sent, or return why it must not be."""
    path = _guard_file()
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        with FileLock(f"{path}.lock", timeout=10):
            wait = seconds_until_allowed()
            if wait <= 0:
                path.write_text(
                    json.dumps({"at": time.time(), "operation": operation}), encoding="utf-8"
                )
                return None
    except (OSError, Timeout):
        logger.exception("Stellar rate-limit guard file is unavailable: %s", path)
        return {
            "status": "error",
            "error": "rate_guard_unavailable",
            "message": "The RAMS rate-limit file cannot be written, so nothing was sent.",
        }
    # Round up to the next whole minute, so retrying at the shown time always works.
    retry_at = dt.datetime.fromtimestamp(time.time() + wait + 59, DHAKA_TZ).strftime("%H:%M")
    return {
        "status": "error",
        "error": "rate_limited",
        "retry_at": retry_at,
        "message": "Rate limited: RAMS allows one request every 5 minutes. "
        f"Nothing was sent. Retry at {retry_at} (Dhaka).",
    }


def redact_payload(data: dict) -> dict:
    """Return a copy of data with secret fields redacted."""
    copy = dict(data)
    if "auth_code" in copy:
        copy["auth_code"] = "[REDACTED]"
    return copy


def normalize_time_str(time_str: str) -> str:
    """Pad unpadded time strings like '8:5:9' to '08:05:09'."""
    parts = str(time_str).strip().split(":")
    if len(parts) >= 2:
        hours = parts[0].zfill(2)
        minutes = parts[1].zfill(2)
        seconds = parts[2].zfill(2) if len(parts) > 2 else "00"
        return f"{hours}:{minutes}:{seconds}"
    return time_str.strip()


def parse_dhaka_datetime(date_str: str, time_str: str) -> dt.datetime:
    """Parse access_date ('YYYY-MM-DD') and access_time ('HH:MM:SS') into Dhaka aware datetime."""
    norm_time = normalize_time_str(time_str)
    date_part = dt.date.fromisoformat(str(date_str).strip())
    t_parts = norm_time.split(":")
    time_part = dt.time(
        int(t_parts[0]), int(t_parts[1]), int(t_parts[2]) if len(t_parts) > 2 else 0
    )
    naive = dt.datetime.combine(date_part, time_part)
    return naive.replace(tzinfo=DHAKA_TZ)


class StellarClient:
    """Client for the Stellar RAMS cloud attendance API."""

    def __init__(
        self,
        auth_user: str | None = None,
        auth_code: str | None = None,
        device_ids: list[str] | str | None = None,
        endpoint: str = ENDPOINT,
        timeout: float = DEFAULT_TIMEOUT,
    ):
        self.auth_user = (
            auth_user if auth_user is not None else os.environ.get("STELLAR_AUTH_USER", "")
        ).strip()
        self.auth_code = (
            auth_code if auth_code is not None else os.environ.get("STELLAR_AUTH_CODE", "")
        ).strip()

        raw_devices = (
            device_ids if device_ids is not None else os.environ.get("STELLAR_DEVICE_IDS", "")
        )
        if isinstance(raw_devices, list):
            self.device_ids = [str(d).strip() for d in raw_devices if str(d).strip()]
        else:
            self.device_ids = [d.strip() for d in str(raw_devices).split(",") if d.strip()]

        self.endpoint = endpoint
        self.timeout = timeout

    def is_configured(self) -> bool:
        """Check if real credentials are provided (not empty and not placeholder)."""
        if not self.auth_user or self.auth_user == "REPLACE_ME":
            return False
        if not self.auth_code or self.auth_code == "REPLACE_ME":
            return False
        if not self.device_ids or any(d == "REPLACE_ME" for d in self.device_ids):
            return False
        return True

    def _warn_if_not_configured(self) -> None:
        global _WARNED_CREDENTIALS
        if not self.is_configured() and not _WARNED_CREDENTIALS:
            logger.warning(
                "Stellar RAMS credentials not configured or set to REPLACE_ME. "
                "Fingerprint sync and terminal actions will be disabled until configured."
            )
            _WARNED_CREDENTIALS = True

    def _post(self, payload: dict[str, Any]) -> dict[str, Any]:
        """The only way to reach RAMS: one guarded POST, never retried."""
        if not stellar_enabled():
            return dict(DISABLED_RESULT)
        if not self.is_configured():
            self._warn_if_not_configured()
            return dict(CREDENTIALS_RESULT)

        req = urllib.request.Request(
            self.endpoint,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json", "User-Agent": "Mozilla/5.0"},
            method="POST",
        )
        operation = str(payload.get("operation", ""))
        refusal = _claim_request_slot(operation)
        if refusal:
            return refusal

        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as response:  # noqa: S310
                body = response.read().decode("utf-8")
        except urllib.error.HTTPError as exc:
            logger.warning("Stellar RAMS returned HTTP %d (op=%s)", exc.code, operation)
            return {
                "status": "error",
                "error": f"http_{exc.code}",
                "message": f"Stellar RAMS refused the request (HTTP {exc.code}). Not retried.",
            }
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            logger.warning("Stellar RAMS request failed (op=%s): %s", operation, exc)
            return {
                "status": "error",
                "error": "network_error",
                "message": f"Stellar RAMS request failed ({type(exc).__name__}). Not retried.",
            }
        try:
            return json.loads(body)
        except json.JSONDecodeError:
            return {
                "status": "error",
                "error": "invalid_response",
                "message": f"Non-JSON response from Stellar RAMS: {body.strip()[:200]}",
            }

    def fetch_log(
        self,
        cursor: str | int = "",
        start_date: str = "",
        end_date: str = "",
    ) -> dict[str, Any]:
        """Fetch punch logs from the machine.

        Supports incremental pagination using access_id or date filtering.
        """
        today = dt.datetime.now(DHAKA_TZ).date().isoformat()
        start_date = start_date or today
        end_date = end_date or today

        payload: dict[str, Any] = {
            "operation": "fetch_log",
            "auth_user": self.auth_user,
            "auth_code": self.auth_code,
        }
        if cursor:
            payload["access_id"] = str(cursor)
        if start_date:
            payload["start_date"] = str(start_date)
        if end_date:
            payload["end_date"] = str(end_date)

        raw = self._post(payload)
        if raw.get("status") == "error":
            return raw

        items = raw.get("log") or raw.get("data") or []
        if isinstance(items, dict):
            items = list(items.values())

        normalized_punches = []
        max_access_id = str(cursor) if cursor else ""

        for item in items:
            if not isinstance(item, dict):
                continue

            access_id = str(item.get("access_id", "")).strip()
            if access_id:
                try:
                    if not max_access_id or int(access_id) > int(max_access_id):
                        max_access_id = access_id
                except ValueError:
                    max_access_id = access_id

            rams_username = (
                item.get("registration_id")
                or item.get("registraton_id")
                or item.get("username")
                or item.get("person_id")
                or ""
            )
            rams_username = str(rams_username).strip()

            date_str = item.get("access_date") or item.get("date") or ""
            time_str = item.get("access_time") or item.get("time") or ""

            if not (rams_username and date_str and time_str):
                continue

            try:
                punched_at = parse_dhaka_datetime(str(date_str), str(time_str))
            except Exception:
                continue

            device_id = str(item.get("unit_id") or item.get("device_id") or "").strip()
            unit_name = str(item.get("unit_name") or item.get("device_name") or "").strip()

            normalized_punches.append(
                {
                    "access_id": access_id,
                    "rams_username": rams_username,
                    "punched_at": punched_at,
                    "device_id": device_id,
                    "unit_name": unit_name,
                    "raw_payload": item,
                }
            )

        return {
            "status": "success",
            "punches": normalized_punches,
            "next_cursor": max_access_id,
            "raw_count": len(normalized_punches),
        }

    def fetch_device_detail(self) -> dict[str, Any]:
        """Fetch registered terminals and connection status."""
        payload = {
            "operation": "fetch_device_detail",
            "auth_user": self.auth_user,
            "auth_code": self.auth_code,
        }
        raw = self._post(payload)
        if raw.get("status") == "error":
            return raw

        raw_devices = raw.get("devices") or raw.get("data")
        if raw_devices is None:
            raw_devices = {
                k: v
                for k, v in raw.items()
                if isinstance(v, dict) and k not in ("status", "error")
            }
        if isinstance(raw_devices, dict):
            device_list = list(raw_devices.values())
        elif isinstance(raw_devices, list):
            device_list = raw_devices
        else:
            device_list = []

        normalized = []
        for dev in device_list:
            if not isinstance(dev, dict):
                continue
            normalized.append(
                {
                    "device_id": str(dev.get("device_id") or dev.get("terminal_id") or "").strip(),
                    "unit_name": str(dev.get("unit_name") or dev.get("device_name") or "").strip(),
                    "last_activity": str(
                        dev.get("last_activity") or dev.get("last_connected") or ""
                    ).strip(),
                    "status": str(dev.get("status") or "online").strip().lower(),
                }
            )

        return {
            "status": "success",
            "devices": normalized,
        }

    def fetch_user_list(self) -> dict[str, Any]:
        """Fetch all enrolled users from the device / cloud account."""
        payload = {
            "operation": "fetch_user_list",
            "auth_user": self.auth_user,
            "auth_code": self.auth_code,
        }
        raw = self._post(payload)
        if raw.get("status") == "error":
            return raw

        user_list = raw.get("user_list") or raw.get("data") or []
        if isinstance(user_list, dict):
            user_list = list(user_list.values())

        normalized = []
        for u in user_list:
            if not isinstance(u, dict):
                continue
            reg_id = str(u.get("registration_id") or u.get("registraton_id") or "").strip()
            if not reg_id:
                continue
            name = str(u.get("username") or u.get("name") or "").strip()
            phone = str(u.get("phone") or "").strip()
            dept = str(u.get("department") or "").strip()
            normalized.append(
                {
                    "registration_id": reg_id,
                    "name_on_machine": name,
                    "phone": phone,
                    "department": dept,
                }
            )

        return {
            "status": "success",
            "users": normalized,
            "count": len(normalized),
        }

    def add_user(self, username: str, device_ids: list[str] | None = None) -> dict[str, Any]:
        """Enroll/push an employee registration signature to the terminal(s).

        The only device write. The caller must first confirm the user does not already exist.
        """
        target_devices = device_ids or self.device_ids
        payload = {
            "operation": "add_user",
            "auth_user": self.auth_user,
            "auth_code": self.auth_code,
            "username": str(username).strip(),
            "signature_type": "card",
            "signature": str(username).strip(),
            "device_id": target_devices,
        }
        res = self._post(payload)
        return res


DEFAULT_FAKE_FILE = Path(__file__).resolve().parent / "fixtures" / "stellar_fake.json"


@dataclass(frozen=True)
class Punch:
    """Provider-neutral punch. `punched_at` must be timezone-aware."""

    person_id: str
    punched_at: dt.datetime
    event_id: str = ""
    device_id: str = ""
    direction: str = ""


@dataclass(frozen=True)
class PunchPage:
    punches: list[Punch]
    next_cursor: str
    has_more: bool = False


class AttendanceProvider(Protocol):
    name: str

    def fetch_punches(self, *, account: str, cursor: str, limit: int) -> PunchPage:
        """Return punches after `cursor` (opaque; "" means from the start)."""
        ...


class FakeStellarClient:
    """Deterministic provider for dev and tests. The cursor is the index of the next punch."""

    name = "fake"

    def __init__(self, punches: list[Punch]):
        self._punches = sorted(punches, key=lambda p: (p.punched_at, p.person_id, p.event_id))

    @classmethod
    def from_file(cls, path: Path) -> "FakeStellarClient":
        rows = json.loads(Path(path).read_text(encoding="utf-8"))
        return cls(
            [
                Punch(
                    person_id=str(row["personId"]),
                    punched_at=dt.datetime.fromisoformat(row["punchedAt"]),
                    event_id=str(row.get("eventId", "")),
                    device_id=str(row.get("deviceId", "")),
                    direction=str(row.get("direction", "")),
                )
                for row in rows
            ]
        )

    def fetch_punches(self, *, account: str, cursor: str, limit: int) -> PunchPage:
        start = int(cursor or 0)
        page = self._punches[start : start + limit]
        end = start + len(page)
        return PunchPage(page, str(end), has_more=end < len(self._punches))


class StellarRamsClient:
    """Real RAMS cloud client.

    TODO(stellar): not implemented, because the vendor API is unconfirmed. Before enabling:
      - official HTTPS base URL, auth scheme, credential rotation/expiry, sandbox access
      - punch endpoint: request fields, pagination/cursor rules, date-window inclusivity
      - stable event IDs; person ID = fingerprint ID? unique across machines? reused?
      - timestamp timezone/offset and precision; in/out direction and missing direction
      - late uploads/corrections/deletions, backfill limits, rate limits and 429 format
    Then: pin the host, verify TLS, refuse redirects, 5 s connect / 15 s total timeouts,
    bounded retries with backoff (honour Retry-After), redact responses in logs, and add
    sanitized fixture tests against a local fake HTTP server (never live calls in tests).
    """

    name = "stellar_rams"

    def __init__(self, *, base_url: str, account: str, api_key: str, timeout: float):
        if not (base_url and account and api_key):
            raise ImproperlyConfigured("STELLAR_BASE_URL, STELLAR_ACCOUNT and STELLAR_API_KEY")
        self.base_url, self.account, self._api_key, self.timeout = (
            base_url,
            account,
            api_key,
            timeout,
        )

    def fetch_punches(self, *, account: str, cursor: str, limit: int) -> PunchPage:
        raise NotImplementedError("Stellar RAMS API details are not confirmed yet (see TODO).")


def get_fake_client() -> FakeStellarClient:
    """The deterministic fake client used by queued syncs (never the unconfirmed RAMS API)."""
    return FakeStellarClient.from_file(Path(settings.STELLAR_FAKE_FILE or DEFAULT_FAKE_FILE))


def get_client(*, account: str = "", api_key: str = "") -> AttendanceProvider | None:
    """The configured provider, or None when sync is disabled.

    `account`/`api_key` are the values saved in Settings (Stellar API); they win over .env.
    """
    kind = settings.STELLAR_CLIENT
    if kind == "disabled":
        return None
    if kind == "fake":
        return FakeStellarClient.from_file(Path(settings.STELLAR_FAKE_FILE or DEFAULT_FAKE_FILE))
    if kind == "rams":
        return StellarRamsClient(
            base_url=settings.STELLAR_BASE_URL,
            account=account or settings.STELLAR_ACCOUNT,
            api_key=api_key or settings.STELLAR_API_KEY,
            timeout=settings.STELLAR_TIMEOUT_SECONDS,
        )
    raise ImproperlyConfigured(f"Unknown STELLAR_CLIENT {kind!r}")


def saved_credentials(company) -> tuple[str, str]:
    """(account, api key) saved in Settings for `company`; ("", "") when none."""
    from accounts.crypto import decrypt
    from core.models import CompanySettings

    row = CompanySettings.all_companies.filter(company=company).first()
    if row is None:
        return "", ""
    key = decrypt(row.stellar_credential_encrypted) if row.stellar_credential_encrypted else ""
    return row.stellar_account, key
