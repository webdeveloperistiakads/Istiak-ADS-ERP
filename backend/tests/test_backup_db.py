import io
import re
import sqlite3
from pathlib import Path

import pytest
from django.conf import settings
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import override_settings


def _sqlite_source(tmp_path):
    source = tmp_path / "source.sqlite3"
    with sqlite3.connect(source) as database:
        database.execute("CREATE TABLE backup_probe (id INTEGER PRIMARY KEY, value TEXT)")
        database.execute("INSERT INTO backup_probe (value) VALUES ('kept')")
    return source


def _sqlite_settings(source):
    return {
        **settings.DATABASES["default"],
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": str(source),
    }


def test_sqlite_backup_is_a_consistent_copy(tmp_path):
    source = _sqlite_source(tmp_path)
    output = tmp_path / "backups"

    with override_settings(DATABASES={"default": _sqlite_settings(source)}):
        call_command("backup_db", output=output, stdout=io.StringIO())

    backups = sorted(output.glob("backup-*.sqlite3"))
    assert len(backups) == 1
    assert re.fullmatch(r"backup-\d{8}-\d{6}\.sqlite3", backups[0].name)
    with sqlite3.connect(backups[0]) as copied:
        assert copied.execute("SELECT value FROM backup_probe").fetchone() == ("kept",)


def test_backup_keeps_only_newest_14(tmp_path):
    source = _sqlite_source(tmp_path)
    output = tmp_path / "backups"
    output.mkdir()
    for number in range(15):
        (output / f"backup-20260101-0000{number:02d}.sqlite3").write_bytes(b"old")

    with override_settings(DATABASES={"default": _sqlite_settings(source)}):
        call_command("backup_db", output=output, stdout=io.StringIO())

    backups = sorted(output.glob("backup-*"))
    assert len(backups) == 14
    assert not (output / "backup-20260101-000000.sqlite3").exists()
    assert not (output / "backup-20260101-000001.sqlite3").exists()


def test_postgres_backup_calls_pg_dump(monkeypatch, tmp_path):
    captured = {}

    def fake_run(args, **kwargs):
        captured["args"] = args
        captured["kwargs"] = kwargs
        Path(next(arg for arg in args if arg.startswith("--file=")).split("=", 1)[1]).write_bytes(
            b"dump"
        )

    monkeypatch.setattr("core.management.commands.backup_db.subprocess.run", fake_run)
    config = {
        **settings.DATABASES["default"],
        "ENGINE": "django.db.backends.postgresql",
        "NAME": "erp",
        "USER": "erp_user",
        "PASSWORD": "secret",
        "HOST": "db.internal",
        "PORT": "5432",
    }

    with override_settings(DATABASES={"default": config}):
        call_command("backup_db", output=tmp_path / "backups", stdout=io.StringIO())

    args = captured["args"]
    assert args[0] == "pg_dump"
    assert args[1] == "--format=custom"
    assert any(arg.startswith("--file=") and ".dump" in arg for arg in args)
    assert any(path.suffix == ".dump" for path in (tmp_path / "backups").iterdir())
    assert "--host=db.internal" in args
    assert "--port=5432" in args
    assert "--username=erp_user" in args
    assert args[-1] == "erp"
    assert captured["kwargs"]["check"] is True
    assert captured["kwargs"]["env"]["PGPASSWORD"] == "secret"


def test_backup_refuses_a_served_directory(tmp_path):
    backend = tmp_path / "backend"
    public = tmp_path / "frontend" / "public"
    public.mkdir(parents=True)

    with override_settings(BASE_DIR=backend), pytest.raises(CommandError, match="served folder"):
        call_command("backup_db", output=public, stdout=io.StringIO())
