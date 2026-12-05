"""One-time update of the PG13 TEST backend for the frontend on https://team.istiakads.com.

Upload pg13-test-cors-update.zip to /home/istiakads/team-backend-pg13-test, extract it there,
and run pg13_update/apply_update.py once with cPanel "Run Script". It:

1. refuses any database but the test one, and any app file that differs from the expected version;
2. backs up the app (including .env) outside the app folder;
3. installs three files and sets CORS_ALLOWED_ORIGINS in this app's .env;
4. checks the result in a fresh process, restoring the old files if the check fails.

No migrations, no package changes, nothing outside this app folder except the backup.
"""

import ast
import hashlib
import os
import subprocess
import sys
import time
import zipfile
from pathlib import Path

APP_ROOT = Path("/home/istiakads/team-backend-pg13-test")
BACKUP_ROOT = Path("/home/istiakads/backups/pg13-test")
EXPECTED_DATABASE = "istiakads_rp_pg13_test"
SITE = "https://team.istiakads.com"
API_HOST = "team-api.istiakads.com"
ENV_KEY = "CORS_ALLOWED_ORIGINS"
SETTINGS_KEY = "DJANGO_SETTINGS_MODULE"
SCRIPT_DIR = Path(__file__).resolve().parent
PAYLOAD = SCRIPT_DIR / "files"
# Target -> SHA-256 (LF line endings) of the version being replaced; None = a new file.
# Order matters: the module is written before the settings that import it.
TARGETS = {
    "core/cors.py": None,
    "core/views.py": "7aea5ef3f2b92ec32e32b709ea252a32ededdbe03950417d3d6d1b05eca40209",
    "config/settings/base.py": "eee1e6077727e45f7251ee76ae3fd1cc3c270ad13f28345a87b874f07d4922f7",
}
SKIP_DIRS = {"__pycache__", "mediafiles", "logs", "tmp", ".git", ".venv", "venv", "pg13_update"}


class Abort(Exception):
    """A safe, printable reason to stop."""


def digest(data):
    return hashlib.sha256(data.replace(b"\r\n", b"\n")).hexdigest()


def _text(node):
    return node.value if isinstance(node, ast.Constant) and isinstance(node.value, str) else None


def apply_passenger_settings(wsgi_file):
    """Select settings the way passenger_wsgi.py does, without importing (running) it."""
    if not wsgi_file.is_file():
        raise Abort("passenger_wsgi.py was not found in the app folder.")
    found = []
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


def check_current_app():
    from django.conf import settings
    from django.db import connection

    if connection.vendor != "postgresql":
        raise Abort("The configured database is not PostgreSQL.")
    with connection.cursor() as cursor:
        cursor.execute("SELECT current_database()")
        name = cursor.fetchone()[0]
    if name != EXPECTED_DATABASE:
        raise Abort(f"Connected to {name!r}, not {EXPECTED_DATABASE!r}.")
    connection.close()
    print("Database verified:", name)
    if SITE not in settings.CSRF_TRUSTED_ORIGINS:
        raise Abort(f"Add {SITE} to CSRF_TRUSTED_ORIGINS in this app's settings, then run again.")
    print("CSRF_TRUSTED_ORIGINS contains", SITE)
    if settings.SESSION_COOKIE_DOMAIN or settings.CSRF_COOKIE_DOMAIN:
        raise Abort("A cookie domain is set. Cookies must stay scoped to the API host.")
    print("Cookies are scoped to the API host.")


def read_files():
    """(new contents, old contents or None) per target, after checking both."""
    new, old = {}, {}
    for name, expected in TARGETS.items():
        source = PAYLOAD / name
        if not source.is_file():
            raise Abort(f"The update is incomplete: files/{name} is missing.")
        new[name] = source.read_bytes()
        target = APP_ROOT / name
        old[name] = target.read_bytes() if target.is_file() else None
        if old[name] is not None and digest(old[name]) == digest(new[name]):
            continue  # already updated
        if (old[name] is None) != (expected is None) or (
            old[name] is not None and digest(old[name]) != expected
        ):
            raise Abort(f"{name} on the server differs from the expected version. Send it back.")
    return new, old


def updated_env(current):
    """The .env text with exactly one CORS_ALLOWED_ORIGINS line naming the site."""
    wanted = f"{ENV_KEY}={SITE}"
    lines = current.decode("utf-8-sig").splitlines()
    kept = [line for line in lines if line.split("=", 1)[0].strip() != ENV_KEY]
    return ("\n".join([*kept, wanted]) + "\n").encode("utf-8")


def backup():
    BACKUP_ROOT.mkdir(parents=True, exist_ok=True)
    os.chmod(BACKUP_ROOT, 0o700)
    target = BACKUP_ROOT / f"app-{time.strftime('%Y%m%d-%H%M%S')}.zip"
    with zipfile.ZipFile(target, "x", zipfile.ZIP_DEFLATED) as archive:
        os.chmod(target, 0o600)
        for folder, dirs, files in os.walk(APP_ROOT):
            dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
            for file in files:
                path = Path(folder) / file
                if path.is_file() and path.suffix != ".zip":
                    archive.write(path, path.relative_to(APP_ROOT).as_posix())
    with zipfile.ZipFile(target) as archive:
        names = set(archive.namelist())
        needed = {name for name, expected in TARGETS.items() if expected} | {"passenger_wsgi.py"}
        if archive.testzip() is not None or not needed <= names:
            raise Abort("The backup could not be verified. Nothing was changed.")
    print("Backup written:", target.as_posix())


def write(path, data):
    mode = path.stat().st_mode & 0o777 if path.exists() else None
    temporary = path.with_name(path.name + ".new")
    temporary.write_bytes(data)
    if mode is not None:
        os.chmod(temporary, mode)
    os.replace(temporary, path)


CHECK = f"""
import django
django.setup()
from django.test import Client
client = Client()
extra = {{"HTTP_HOST": "{API_HOST}", "HTTP_ORIGIN": "{SITE}", "secure": True}}
preflight = client.options("/api/v1/auth/login", HTTP_ACCESS_CONTROL_REQUEST_METHOD="POST", **extra)
assert preflight.status_code == 204, preflight.status_code
assert preflight["Access-Control-Allow-Origin"] == "{SITE}"
assert "X-XSRF-TOKEN" in preflight["Access-Control-Allow-Headers"]
token = client.get("/api/v1/auth/csrf", **extra)
assert token.status_code == 200 and token.json()["csrfToken"]
"""


def check_updated_app():
    environment = dict(os.environ)
    environment.pop(ENV_KEY, None)  # read the new value from .env, as a restarted app will
    result = subprocess.run(
        [sys.executable, "-c", CHECK], cwd=APP_ROOT, env=environment, capture_output=True, text=True
    )
    if result.returncode:
        last = (result.stderr.strip().splitlines() or ["no output"])[-1]
        raise Abort(f"The updated app failed its check: {last[:200]}")


def update():
    if SCRIPT_DIR.parent != APP_ROOT.resolve():
        raise Abort(f"Extract the update into {APP_ROOT.as_posix()} and run it from there.")
    os.chdir(APP_ROOT)
    sys.path.insert(0, str(APP_ROOT))
    apply_passenger_settings(APP_ROOT / "passenger_wsgi.py")
    environment_override = os.environ.get(ENV_KEY)
    if environment_override not in (None, SITE):
        raise Abort(f"{ENV_KEY} is set in Setup Python App. Change it to {SITE} or remove it.")

    import django

    django.setup()
    check_current_app()
    new, old = read_files()
    env_file = APP_ROOT / ".env"
    if not env_file.is_file():
        raise Abort(".env was not found in the app folder.")
    old[".env"] = env_file.read_bytes()
    new[".env"] = updated_env(old[".env"])
    backup()
    try:
        for name, data in new.items():
            write(APP_ROOT / name, data)
            print("Installed:", name)
        check_updated_app()
    except BaseException:
        for name, data in old.items():
            if data is None:
                (APP_ROOT / name).unlink(missing_ok=True)
            else:
                write(APP_ROOT / name, data)
        print("The previous files were restored.")
        raise
    print("Preflight and CSRF bootstrap checks passed.")
    (APP_ROOT / "tmp").mkdir(exist_ok=True)
    (APP_ROOT / "tmp" / "restart.txt").touch()
    print("Restart requested. Also press Restart in Setup Python App.")


def main():
    try:
        update()
    except Abort as reason:
        print("RESULT: ABORTED -", reason)
        return 1
    except Exception as error:  # type only: messages could carry private values
        print("RESULT: FAILED -", type(error).__name__)
        return 1
    print("RESULT: SUCCESS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
