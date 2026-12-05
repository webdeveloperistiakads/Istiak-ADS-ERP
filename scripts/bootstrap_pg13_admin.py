"""One-time bootstrap of the PG13 TEST admin through cPanel "Run Script".

Upload to /home/istiakads/team-backend-pg13-test, create pg13_admin_password.txt next to it
(one line), and run it once. It reuses `manage.py create_admin`, takes the password only from
that file, deletes the file on every outcome, and refuses any database but the test one.
Delete this script from the server afterwards.
"""

import ast
import os
import sys
from pathlib import Path

APP_ROOT = Path("/home/istiakads/team-backend-pg13-test")
SCRIPT_DIR = Path(__file__).resolve().parent
EXPECTED_DATABASE = "istiakads_rp_pg13_test"
USERNAME = "pg13.testadmin"
FULL_NAME = "PG13 Test Admin"
PASSWORD_FILE_NAME = "pg13_admin_password.txt"
PASSWORD_ENV = "ADMIN_PASSWORD"
MIN_LENGTH = 12
SETTINGS_KEY = "DJANGO_SETTINGS_MODULE"


class Abort(Exception):
    """A safe, printable reason to stop."""


def _text(node):
    return node.value if isinstance(node, ast.Constant) and isinstance(node.value, str) else None


def apply_passenger_settings(wsgi_file):
    """Select settings the way passenger_wsgi.py does, without importing (running) it."""
    if not wsgi_file.is_file():
        raise Abort("passenger_wsgi.py was not found in the app folder.")
    found = []  # (settings module, overrides an existing environment value)
    for node in ast.walk(ast.parse(wsgi_file.read_text(encoding="utf-8-sig"))):
        if (
            isinstance(node, ast.Call)
            and ast.unparse(node.func) == "os.environ.setdefault"
            and len(node.args) == 2
            and _text(node.args[0]) == SETTINGS_KEY
        ):
            found.append((_text(node.args[1]), False))
        elif isinstance(node, ast.Assign):
            for target in node.targets:
                if (
                    isinstance(target, ast.Subscript)
                    and ast.unparse(target.value) == "os.environ"
                    and _text(target.slice) == SETTINGS_KEY
                ):
                    found.append((_text(node.value), True))
    if len(found) != 1 or not found[0][0]:
        raise Abort("Could not read exactly one settings module from passenger_wsgi.py.")
    module, override = found[0]
    if override:
        os.environ[SETTINGS_KEY] = module
    else:
        os.environ.setdefault(SETTINGS_KEY, module)
    return os.environ[SETTINGS_KEY]


def verify_database():
    """Ask the server which database this connection is really on."""
    from django.db import connection

    if connection.vendor != "postgresql":
        raise Abort("The configured database is not PostgreSQL.")
    with connection.cursor() as cursor:
        cursor.execute("SELECT current_database()")
        name = cursor.fetchone()[0]
    if name != EXPECTED_DATABASE:
        raise Abort(f"Connected to {name!r}, not {EXPECTED_DATABASE!r}.")


def read_password(path):
    if not path.is_file():
        raise Abort(f"{PASSWORD_FILE_NAME} was not found next to this script.")
    os.chmod(path, 0o600)
    lines = path.read_text(encoding="utf-8-sig").splitlines()
    if len(lines) != 1 or lines[0] != lines[0].strip() or len(lines[0]) < MIN_LENGTH:
        raise Abort(
            f"The password file must hold one line of at least {MIN_LENGTH} characters, "
            "with no spaces at either end."
        )
    return lines[0]


def bootstrap():
    if SCRIPT_DIR != APP_ROOT.resolve():
        raise Abort(f"This script only runs from {APP_ROOT.as_posix()}.")
    os.chdir(SCRIPT_DIR)
    sys.path.insert(0, str(SCRIPT_DIR))
    print("Settings:", apply_passenger_settings(SCRIPT_DIR / "passenger_wsgi.py"))

    import django

    django.setup()
    verify_database()
    print("Database verified:", EXPECTED_DATABASE)

    from django.core.management import call_command

    from accounts.models import User
    from accounts.security import password_problems

    if User.objects.filter(username=USERNAME).exists():
        raise Abort(f"User {USERNAME!r} already exists. Nothing was changed.")

    password = read_password(SCRIPT_DIR / PASSWORD_FILE_NAME)
    if password_problems(password):
        raise Abort("The password does not meet the in-app password rules. Choose a stronger one.")

    previous = os.environ.get(PASSWORD_ENV)
    os.environ[PASSWORD_ENV] = password
    try:
        call_command("create_admin", username=USERNAME, full_name=FULL_NAME, stdout=sys.stdout)
    finally:
        if previous is None:
            os.environ.pop(PASSWORD_ENV, None)
        else:
            os.environ[PASSWORD_ENV] = previous


def main():
    status = 1
    try:
        bootstrap()
        status = 0
        print("RESULT: SUCCESS")
    except Abort as reason:
        print("RESULT: ABORTED -", reason)
    except Exception as error:  # type only: messages and tracebacks could carry private values
        print("RESULT: FAILED -", type(error).__name__)
    finally:
        password_file = SCRIPT_DIR / PASSWORD_FILE_NAME
        try:
            existed = password_file.exists()
            password_file.unlink(missing_ok=True)
            print("Password file deleted." if existed else "No password file to delete.")
        except OSError:
            status = 1
            print(f"WARNING: delete {PASSWORD_FILE_NAME} by hand now.")
    return status


if __name__ == "__main__":
    sys.exit(main())
