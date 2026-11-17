"""Create a dated database backup outside any served directory.

PostgreSQL uses pg_dump (custom format); SQLite uses the online backup API so a
live database is copied consistently. Only the newest 14 backups are retained.
"""

import os
import sqlite3
import subprocess
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

KEEP = 14
PREFIX = "backup-"
POSTGRES_ENGINES = {
    "django.db.backends.postgresql",
    "django.db.backends.postgresql_psycopg2",
    "django.contrib.gis.db.backends.postgis",
}


def _validate_output(output: Path) -> None:
    resolved = output.resolve()
    roots = []
    for name in ("STATIC_ROOT", "MEDIA_ROOT"):
        value = getattr(settings, name, None)
        if value:
            roots.append(Path(value))
    backend = Path(settings.BASE_DIR).resolve()
    roots.extend(
        [
            backend / "static",
            backend / "staticfiles",
            backend / "media",
            backend.parent / "frontend" / "public",
            backend.parent / "frontend" / "out",
        ]
    )
    for root in roots:
        candidate = root.resolve()
        if resolved == candidate or candidate in resolved.parents:
            raise CommandError(
                f"Refusing to write database backups inside served folder {candidate}."
            )


def _postgres_dump(config: dict, target: Path) -> None:
    env = os.environ.copy()
    if config.get("PASSWORD"):
        env["PGPASSWORD"] = str(config["PASSWORD"])
    args = ["pg_dump", "--format=custom", f"--file={target}"]
    if config.get("HOST"):
        args.append(f"--host={config['HOST']}")
    if config.get("PORT"):
        args.append(f"--port={config['PORT']}")
    if config.get("USER"):
        args.append(f"--username={config['USER']}")
    args.append(str(config["NAME"]))
    subprocess.run(args, check=True, env=env)


def _sqlite_backup(config: dict, target: Path) -> None:
    name = str(config["NAME"])
    if name in ("", ":memory:"):
        raise CommandError("A file-backed SQLite database is required for backups.")
    source_path = Path(name)
    if not source_path.is_file():
        raise CommandError(f"SQLite database not found: {source_path}")
    source = sqlite3.connect(f"{source_path.resolve().as_uri()}?mode=ro", uri=True)
    destination = sqlite3.connect(target)
    try:
        source.backup(destination)
    finally:
        destination.close()
        source.close()


def _prune(output: Path) -> int:
    backups = sorted(
        (path for path in output.iterdir() if path.is_file() and path.name.startswith(PREFIX)),
        key=lambda path: (path.name, path.stat().st_mtime_ns),
        reverse=True,
    )
    for stale in backups[KEEP:]:
        stale.unlink()
    return max(0, len(backups) - KEEP)


class Command(BaseCommand):
    help = "Back up the configured database into backend/backups and keep the newest 14."

    def add_arguments(self, parser):
        parser.add_argument(
            "--database", default="default", help="Database alias (default: default)."
        )
        parser.add_argument(
            "--output", type=Path, help="Backup directory (default: backend/backups)."
        )

    def handle(self, *args, **options):
        output = (options["output"] or Path(settings.BASE_DIR) / "backups").resolve()
        _validate_output(output)
        output.mkdir(parents=True, exist_ok=True)

        alias = options["database"]
        config = settings.DATABASES[alias]
        engine = config["ENGINE"]
        stamp = timezone.now().strftime("%Y%m%d-%H%M%S")
        if engine in POSTGRES_ENGINES:
            suffix = "dump"
        elif engine == "django.db.backends.sqlite3":
            suffix = "sqlite3"
        else:
            raise CommandError(f"Unsupported database engine: {engine}")

        target = output / f"{PREFIX}{stamp}.{suffix}"
        temporary = output / f".{target.name}.tmp"
        try:
            if suffix == "dump":
                _postgres_dump(config, temporary)
            else:
                _sqlite_backup(config, temporary)
            os.replace(temporary, target)
        finally:
            temporary.unlink(missing_ok=True)

        removed = _prune(output)
        self.stdout.write(f"Backup written to {target} ({removed} old backup(s) removed).")
