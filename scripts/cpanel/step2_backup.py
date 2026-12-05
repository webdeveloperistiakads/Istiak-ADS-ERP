"""Step 2: back up the app files (with .env), the package list and the production database.

Run it BEFORE extracting backend.zip.
"""

import json
import os
import time

import common


def step():
    config, info = common.verified_database()
    common.BACKUP_ROOT.mkdir(parents=True, exist_ok=True)
    os.chmod(common.BACKUP_ROOT, 0o700)
    stamp = time.strftime("%Y%m%d-%H%M%S")

    files = common.backup_files(stamp)
    print("File backup:     ", files.as_posix())
    packages = common.BACKUP_ROOT / f"packages-{stamp}.txt"
    packages.write_text(common.installed_versions(), encoding="utf-8")
    print("Package list:    ", packages.as_posix())

    dump = common.BACKUP_ROOT / f"database-{stamp}.dump"
    try:
        common.pg_command(
            config, "pg_dump", "--format=custom", f"--file={dump}", f"--dbname={info['name']}"
        )
        os.chmod(dump, 0o600)
        common.pg_command(config, "pg_restore", "--list", str(dump))
    except common.Abort as reason:
        dump.unlink(missing_ok=True)
        raise common.Abort(
            f"{reason} The files are backed up, the DATABASE IS NOT. Download a backup in cPanel "
            f"-> Backup, then write the database name into cpanel_tools/"
            f"{common.MANUAL_BACKUP_FILE.name}."
        ) from None
    print("Database backup: ", dump.as_posix(), f"({dump.stat().st_size:,} bytes)")
    common.BACKUP_RECORD.write_text(
        json.dumps({"database": info["name"], "dump": str(dump), "time": time.time()}),
        encoding="utf-8",
    )
    print("Download copies of these files to your PC.")


common.run(step)
