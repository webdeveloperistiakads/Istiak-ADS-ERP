"""Shared checks for the cPanel rollout scripts of the MAIN API app (see release/DEPLOY.md).

The scripts live in <app root>/cpanel_tools and run with cPanel "Execute python script".
They print database names and versions, never passwords, keys or .env contents.
"""

import ast
import json
import os
import re
import shutil
import subprocess
import sys
import time
import zipfile
from importlib import metadata
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
APP_ROOT = TOOLS.parent
# ISTIAK_APP_ROOT is only for rehearsing these scripts on a PC.
EXPECTED_ROOT = Path(os.environ.get("ISTIAK_APP_ROOT", "/home/istiakads/team-backend"))
BACKUP_ROOT = APP_ROOT.parent / "backups" / "team-backend"

SITE = "https://team.istiakads.com"
API_HOST = "team-api.istiakads.com"
PG_MAJOR = 13
SETTINGS_KEY = "DJANGO_SETTINGS_MODULE"
SETTINGS_MODULE = "config.settings.prod"
# Accounts and companies that exist only in demo or test databases.
TEST_USERNAMES = ("pg13.testadmin",)
DEMO_COMPANY_SLUG = "istiak-ads-demo"

EXPECTED_FILE = TOOLS / "expected_database.txt"
MANUAL_BACKUP_FILE = TOOLS / "manual_database_backup.txt"
BACKUP_RECORD = BACKUP_ROOT / "last_backup.json"
BACKUP_MAX_AGE = 24 * 60 * 60
SKIP_DIRS = {"__pycache__", "mediafiles", "logs", "tmp", ".git", ".venv", "venv", "cpanel_tools"}


class Abort(Exception):
    """A safe, printable reason to stop."""


def run(step) -> None:
    """Runs one step and ends with exactly one RESULT line."""
    status = 1
    try:
        if APP_ROOT != EXPECTED_ROOT.resolve():
            raise Abort(f"Extract the tools into {EXPECTED_ROOT.as_posix()}/cpanel_tools.")
        os.chdir(APP_ROOT)
        sys.path.insert(0, str(APP_ROOT))
        step()
        status = 0
        print("RESULT: SUCCESS")
    except Abort as reason:
        print("RESULT: ABORTED -", reason)
    except Exception as error:  # type only: messages could carry private values
        print("RESULT: FAILED -", type(error).__name__)
    sys.stdout.flush()
    sys.exit(status)


def _text(node):
    return node.value if isinstance(node, ast.Constant) and isinstance(node.value, str) else None


def apply_passenger_settings() -> None:
    """Selects settings the way passenger_wsgi.py does, without importing (running) it."""
    wsgi_file = APP_ROOT / "passenger_wsgi.py"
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
    if os.environ[SETTINGS_KEY] != SETTINGS_MODULE:
        raise Abort(f"The app uses {os.environ[SETTINGS_KEY]}, not {SETTINGS_MODULE}.")


def load_settings():
    apply_passenger_settings()
    from django.conf import settings

    settings.DATABASES  # noqa: B018 - forces the settings import (and its validation)
    return settings


def database_config() -> dict:
    config = load_settings().DATABASES["default"]
    if not config["ENGINE"].endswith(("postgresql", "postgresql_psycopg2")):
        raise Abort("The configured database is not PostgreSQL.")
    return config


def _connect(config: dict, name: str | None = None):
    # psycopg directly: this must also work while an incompatible Django version is installed.
    import psycopg

    wanted = {
        "dbname": name or config["NAME"],
        "user": config.get("USER"),
        "password": config.get("PASSWORD"),
        "host": config.get("HOST"),
        "port": config.get("PORT"),
        "connect_timeout": 10,
    }
    try:
        return psycopg.connect(**{k: v for k, v in wanted.items() if v})
    except psycopg.OperationalError:
        raise Abort(
            f"Could not connect to database {wanted['dbname']!r}. Check DATABASE_URL, and that "
            "the database user is added to that database in cPanel."
        ) from None


def inspect_database(config: dict, name: str | None = None) -> dict:
    """What this connection really reaches. Read-only."""
    with _connect(config, name) as connection:
        connection.read_only = True
        cursor = connection.cursor()

        def one(sql, *params):
            cursor.execute(sql, params)
            return cursor.fetchone()[0]

        info = {
            "name": one("SELECT current_database()"),
            "version": one("SHOW server_version"),
            "tables": one(
                "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'"
            ),
            "migrations": 0,
            "users": 0,
            "companies": [],
            "test_markers": [],
        }

        def exists(table):
            return one("SELECT to_regclass(%s) IS NOT NULL", f"public.{table}")

        if exists("django_migrations"):
            info["migrations"] = one("SELECT count(*) FROM django_migrations")
        if exists("users"):
            info["users"] = one("SELECT count(*) FROM users")
            cursor.execute(
                "SELECT username FROM users WHERE username = ANY(%s)", (list(TEST_USERNAMES),)
            )
            info["test_markers"] += [row[0] for row in cursor.fetchall()]
        if exists("companies"):
            cursor.execute("SELECT slug FROM companies ORDER BY slug")
            info["companies"] = [row[0] for row in cursor.fetchall()]
            if DEMO_COMPANY_SLUG in info["companies"]:
                info["test_markers"].append(DEMO_COMPANY_SLUG)
    return info


def print_database(info: dict) -> None:
    print("Database name:    ", info["name"])
    print("PostgreSQL:       ", info["version"])
    print("Tables:           ", info["tables"])
    print("Applied migrations:", info["migrations"])
    print("Users:            ", info["users"])
    print("Companies:        ", ", ".join(info["companies"]) or "none")


def refuse_test_database(info: dict) -> None:
    if "pg13_test" in info["name"].lower():
        raise Abort(f"{info['name']!r} is the TEST database. The main app must never use it.")
    if info["test_markers"]:
        raise Abort(f"This database holds demo/test accounts: {', '.join(info['test_markers'])}.")
    if not info["version"].startswith(f"{PG_MAJOR}."):
        raise Abort(f"Expected PostgreSQL {PG_MAJOR}, found {info['version']}.")


def _one_line(path: Path) -> str:
    lines = [line.strip() for line in path.read_text(encoding="utf-8-sig").splitlines()]
    lines = [line for line in lines if line]
    if len(lines) != 1:
        raise Abort(f"{path.name} must hold exactly one line.")
    return lines[0]


def verified_database() -> tuple[dict, dict]:
    """(config, info) only for the database named by the owner in expected_database.txt."""
    config = database_config()
    info = inspect_database(config)
    print_database(info)
    refuse_test_database(info)
    if not EXPECTED_FILE.is_file():
        raise Abort(
            f"Create cpanel_tools/{EXPECTED_FILE.name} holding the production database name as "
            "shown in cPanel -> PostgreSQL Databases."
        )
    expected = _one_line(EXPECTED_FILE)
    if info["name"] != expected:
        raise Abort(f"Connected to {info['name']!r}, but you expect {expected!r}.")
    print("Database matches expected_database.txt.")
    return config, info


def pg_tool(name: str) -> str:
    for candidate in (
        shutil.which(name),
        f"/usr/pgsql-{PG_MAJOR}/bin/{name}",
        f"/usr/bin/{name}",
        f"/usr/local/pgsql/bin/{name}",
    ):
        if candidate and Path(candidate).is_file():
            return candidate
    raise Abort(f"{name} was not found on this server.")


def pg_command(config: dict, tool: str, *args: str) -> str:
    env = dict(os.environ)
    if config.get("PASSWORD"):
        env["PGPASSWORD"] = str(config["PASSWORD"])
    command = [pg_tool(tool), "--no-password"]
    for flag, key in (("--host", "HOST"), ("--port", "PORT"), ("--username", "USER")):
        if config.get(key):
            command.append(f"{flag}={config[key]}")
    result = subprocess.run([*command, *args], env=env, capture_output=True, text=True)
    if result.returncode:
        last = (result.stderr.strip().splitlines() or ["no output"])[-1]
        raise Abort(f"{tool} failed: {last[:300]}")
    return result.stdout


def pg_version(name: str) -> str:
    result = subprocess.run([pg_tool(name), "--version"], capture_output=True, text=True)
    if result.returncode:
        raise Abort(f"{name} could not run.")
    return result.stdout.strip()


def backup_files(stamp: str) -> Path:
    target = BACKUP_ROOT / f"app-{stamp}.zip"
    with zipfile.ZipFile(target, "x", zipfile.ZIP_DEFLATED) as archive:
        os.chmod(target, 0o600)
        for folder, dirs, files in os.walk(APP_ROOT):
            dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
            for file in files:
                path = Path(folder) / file
                if path.is_file() and path.suffix != ".zip":
                    archive.write(path, path.relative_to(APP_ROOT).as_posix())
    with zipfile.ZipFile(target) as archive:
        if archive.testzip() is not None or "passenger_wsgi.py" not in archive.namelist():
            raise Abort("The file backup could not be verified.")
    return target


def installed_versions() -> str:
    found = {d.metadata["Name"]: d.version for d in metadata.distributions()}
    return "".join(f"{name}=={found[name]}\n" for name in sorted(found, key=str.lower))


def require_recent_backup(info: dict) -> None:
    if info["tables"] == 0:
        print("The database is empty: nothing to back up before the first migration.")
        return
    if MANUAL_BACKUP_FILE.is_file() and _one_line(MANUAL_BACKUP_FILE) == info["name"]:
        if time.time() - MANUAL_BACKUP_FILE.stat().st_mtime < BACKUP_MAX_AGE:
            print("Using your confirmation of a manual database backup.")
            return
    if BACKUP_RECORD.is_file():
        record = json.loads(BACKUP_RECORD.read_text(encoding="utf-8"))
        dump = Path(record.get("dump") or "")
        if (
            record.get("database") == info["name"]
            and dump.is_file()
            and time.time() - record.get("time", 0) < BACKUP_MAX_AGE
        ):
            print("Database backup from the last 24 hours:", dump.as_posix())
            return
    raise Abort("No database backup from the last 24 hours. Run step2_backup.py first.")


def check_packages() -> None:
    """Installed versions equal the pins, and pip finds no broken requirement."""
    pins = {}
    for line in (APP_ROOT / "requirements.txt").read_text(encoding="utf-8").splitlines():
        match = re.match(r"([A-Za-z0-9_.-]+)(?:\[[^\]]*\])?==([^\s#;]+)", line)
        if match:
            pins[match.group(1)] = match.group(2)
    if pins.get("Django", "").split(".")[:2] != ["5", "1"]:
        raise Abort("requirements.txt is not the new one: extract backend.zip first.")
    wrong = []
    for name, version in pins.items():
        try:
            found = metadata.version(name)
        except metadata.PackageNotFoundError:
            found = "missing"
        if found != version:
            wrong.append(f"{name} {found} (need {version})")
    if wrong:
        raise Abort("Run Pip Install on requirements.txt first: " + "; ".join(wrong))
    print(f"All {len(pins)} pinned packages are installed.")
    result = subprocess.run([sys.executable, "-m", "pip", "check"], capture_output=True, text=True)
    print("pip check:", result.stdout.strip() or result.stderr.strip())
    if result.returncode:
        raise Abort("pip check found broken requirements.")


def check_settings() -> None:
    settings = load_settings()
    problems = []

    def need(ok, message):
        if not ok:
            problems.append(message)

    need(not settings.DEBUG, "DEBUG must be off")
    need(API_HOST in settings.ALLOWED_HOSTS, f"DJANGO_ALLOWED_HOSTS must contain {API_HOST}")
    need("*" not in settings.ALLOWED_HOSTS, "DJANGO_ALLOWED_HOSTS must not contain *")
    need(SITE in settings.CSRF_TRUSTED_ORIGINS, f"CSRF_TRUSTED_ORIGINS must contain {SITE}")
    need(
        list(getattr(settings, "CORS_ALLOWED_ORIGINS", [])) == [SITE],
        f"CORS_ALLOWED_ORIGINS must be exactly {SITE}",
    )
    need(settings.SECURE_SSL_REDIRECT, "SECURE_SSL_REDIRECT must be true")
    need(settings.SESSION_COOKIE_SECURE and settings.CSRF_COOKIE_SECURE, "cookies must be Secure")
    need(settings.SESSION_COOKIE_HTTPONLY, "the session cookie must be HttpOnly")
    need(
        not settings.SESSION_COOKIE_DOMAIN and not settings.CSRF_COOKIE_DOMAIN,
        "cookie domains must stay unset (host-only cookies)",
    )
    need(settings.TWO_FACTOR_ENABLED, "TWO_FACTOR_ENABLED must be true")
    if problems:
        raise Abort("Fix .env: " + "; ".join(problems) + ".")
    print("Settings: HTTPS, host-only cookies, CSRF, CORS, hosts and 2FA are correct.")


def check_requests() -> None:
    """Preflight and CSRF bootstrap through the app itself (no network)."""
    from django.test import Client

    client = Client()
    extra = {"HTTP_HOST": API_HOST, "HTTP_ORIGIN": SITE, "secure": True}
    preflight = client.options(
        "/api/v1/auth/login", HTTP_ACCESS_CONTROL_REQUEST_METHOD="POST", **extra
    )
    token = client.get("/api/v1/auth/csrf", **extra)
    if (
        preflight.status_code != 204
        or preflight.get("Access-Control-Allow-Origin") != SITE
        or "X-XSRF-TOKEN" not in preflight.get("Access-Control-Allow-Headers", "")
    ):
        raise Abort("The CORS preflight check failed.")
    if token.status_code != 200 or not token.json().get("csrfToken"):
        raise Abort("The CSRF bootstrap check failed.")
    print("CORS preflight and CSRF bootstrap: OK.")


def setup_app() -> None:
    check_packages()
    load_settings()
    import django

    django.setup()
