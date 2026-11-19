"""Stellar RAMS attendance provider: a small client interface, a fake for dev/tests, and the
placeholder for the real cloud client.

Settings (.env):
    STELLAR_CLIENT     disabled | fake | rams      (dev default: fake; prod default: disabled)
    STELLAR_FAKE_FILE  JSON file of fake punches   (default: attendance/fixtures/stellar_fake.json)
    STELLAR_BASE_URL   confirmed HTTPS base URL of the RAMS cloud API          (real client only)
    STELLAR_ACCOUNT    RAMS account identifier                                 (real client only)
    STELLAR_API_KEY    RAMS credential; secret, never logged or serialized     (real client only)
    STELLAR_TIMEOUT_SECONDS  per-request timeout (default 15)
"""

import datetime as dt
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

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
