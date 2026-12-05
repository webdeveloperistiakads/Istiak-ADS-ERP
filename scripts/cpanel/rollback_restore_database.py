"""Rollback only: restore the last database backup into a NEW, EMPTY database.

Nothing is dropped or overwritten. Create the database in cPanel, add the app's database user to
it, and write its name into cpanel_tools/restore_into.txt. Afterwards point DATABASE_URL at it.
"""

import json
from pathlib import Path

import common

TARGET_FILE = common.TOOLS / "restore_into.txt"


def step():
    config = common.database_config()
    if not common.BACKUP_RECORD.is_file() or not TARGET_FILE.is_file():
        raise common.Abort(f"Needs a backup from step2 and cpanel_tools/{TARGET_FILE.name}.")
    record = json.loads(common.BACKUP_RECORD.read_text(encoding="utf-8"))
    dump = Path(record["dump"])
    if not dump.is_file():
        raise common.Abort("The recorded backup file no longer exists.")
    target = common._one_line(TARGET_FILE)
    info = common.inspect_database(config, target)
    common.print_database(info)
    if "pg13_test" in target.lower() or info["tables"] != 0:
        raise common.Abort("The target must be a new, empty database (never the test database).")
    common.pg_command(
        config,
        "pg_restore",
        "--no-owner",
        "--no-privileges",
        "--single-transaction",
        "--exit-on-error",
        f"--dbname={target}",
        str(dump),
    )
    common.print_database(common.inspect_database(config, target))
    print(f"Restored {dump.name} into {target}. Now set that name in DATABASE_URL and restart.")


common.run(step)
