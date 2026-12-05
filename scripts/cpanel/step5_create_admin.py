"""Step 5, only when there is no real admin yet: create one.

Create cpanel_tools/new_admin.txt with two lines (username, then a password of at least 12
characters). The file is deleted on every outcome.
"""

import os

import common

ACCOUNT_FILE = common.TOOLS / "new_admin.txt"
MIN_LENGTH = 12


def create():
    common.verified_database()
    common.setup_app()
    from accounts.security import password_problems
    from django.core.management import call_command

    if not ACCOUNT_FILE.is_file():
        raise common.Abort(f"Create cpanel_tools/{ACCOUNT_FILE.name} first.")
    os.chmod(ACCOUNT_FILE, 0o600)
    lines = ACCOUNT_FILE.read_text(encoding="utf-8-sig").splitlines()
    if len(lines) != 2 or any(not line or line != line.strip() for line in lines):
        raise common.Abort("The file must hold two lines: username, then password.")
    username, password = lines
    if username in common.TEST_USERNAMES:
        raise common.Abort("Choose a real username, not a test account.")
    if len(password) < MIN_LENGTH or password_problems(password):
        raise common.Abort("Use a stronger password (12+ characters, the in-app password rules).")
    from accounts.models import User

    if User.objects.filter(username=username).exists():
        raise common.Abort(f"User {username!r} already exists. Nothing was changed.")
    os.environ["ADMIN_PASSWORD"] = password
    try:
        call_command("create_admin", username=username, full_name=username)
    finally:
        os.environ.pop("ADMIN_PASSWORD", None)


def step():
    try:
        create()
    finally:
        if ACCOUNT_FILE.exists():
            ACCOUNT_FILE.unlink()
            print("new_admin.txt deleted.")


common.run(step)
