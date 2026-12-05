"""Heartbeat helpers for Stellar RAMS auto-sync (server cron or the local scheduler)."""

import datetime as dt
import json
import os
from pathlib import Path
from typing import Any

from django.utils import timezone

from attendance.stellar import state_dir

DEFAULT_SYNC_INTERVAL_SECONDS = 300
STALE_SYNC_MINUTES = 15


def heartbeat_file() -> Path:
    return state_dir() / "stellar_scheduler.json"


def write_scheduler_heartbeat(
    interval_seconds: int = DEFAULT_SYNC_INTERVAL_SECONDS,
    next_sync_at: dt.datetime | None = None,
) -> None:
    """Persist scheduler liveness and next scheduled sync timestamp."""
    now = timezone.now()
    target = next_sync_at or (now + dt.timedelta(seconds=interval_seconds))
    payload = {
        "pid": os.getpid(),
        "interval_seconds": interval_seconds,
        "updated_at": now.isoformat(),
        "next_sync_at": target.isoformat(),
    }
    path = heartbeat_file()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload), encoding="utf-8")


def clear_scheduler_heartbeat() -> None:
    """Remove the scheduler heartbeat file on clean shutdown."""
    try:
        heartbeat_file().unlink(missing_ok=True)
    except OSError:
        pass


def read_scheduler_status(last_success_at: dt.datetime | None) -> dict[str, Any]:
    """Return scheduler_active, sync_interval_minutes, next_sync_at, and stale flag."""
    now = timezone.now()
    scheduler_active = False
    interval_minutes = DEFAULT_SYNC_INTERVAL_SECONDS // 60
    next_sync_at: str | None = None

    path = heartbeat_file()
    if path.exists():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            updated_raw = data.get("updated_at")
            interval_sec = int(data.get("interval_seconds") or DEFAULT_SYNC_INTERVAL_SECONDS)
            if updated_raw:
                updated_at = dt.datetime.fromisoformat(updated_raw)
                # Consider scheduler active if heartbeat is fresher than interval + 120s grace
                if (now - updated_at).total_seconds() <= interval_sec + 120:
                    scheduler_active = True
                    interval_minutes = max(1, round(interval_sec / 60))
                    next_raw = data.get("next_sync_at")
                    if next_raw:
                        next_sync_at = next_raw
        except (OSError, ValueError, TypeError):
            pass

    stale = (
        last_success_at is None
        or (now - last_success_at) > dt.timedelta(minutes=STALE_SYNC_MINUTES)
    )

    return {
        "scheduler_active": scheduler_active,
        "sync_interval_minutes": interval_minutes,
        "next_sync_at": next_sync_at,
        "stale": stale,
    }
