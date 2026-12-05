#!/usr/bin/env python3
"""Build the cPanel zips in release/ (see release/DEPLOY.md).

    python scripts/build_release.py [--api-base https://team-api.istiakads.com] [--worktree]

Writes frontend.zip, backend.zip and cpanel-tools.zip. Builds from the current commit
(`git archive`), or with --worktree from the uncommitted files git does not ignore, so local
databases, .env files, uploads and build caches can never get in. Needs git, Node.js/npm and
network access for `npm ci`.
"""

import argparse
import hashlib
import io
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import zipfile
from pathlib import Path

DEFAULT_API_BASE = "https://team-api.istiakads.com"
ROOT = Path(__file__).resolve().parent.parent
RELEASE = ROOT / "release"

# Backend files that stay out of production: tests, demo/test data and one-off local cleanups.
EXCLUDED_DIRS = ("tests/", "attendance/fixtures/")
EXCLUDED_FILES = (
    ".env.example",  # local development template; production's is shipped under this name
    ".env.production.example",
    ".gitignore",
    "README.md",
    "pyproject.toml",
    "requirements-dev.txt",
    "accounts/management/commands/seed_demo.py",
    "attendance/demo.py",
    "attendance/management/commands/remove_test_attendance.py",
    "complaints/demo.py",
    "core/management/commands/remove_demo_data.py",
    "kpi/demo.py",
    "payroll/demo.py",
    "people/demo_data.py",
    "reports/demo.py",
    "tasks/demo.py",
)
FORBIDDEN_NAME = re.compile(
    r"(^|/)(\.env[^/]*|\.git|\.venv|node_modules|__pycache__|\.pytest_cache|backups|logs"
    r"|mediafiles|tests|release/private)(/|$)|\.(sqlite3|pyc|log|map|pem|key|dump|sql|bak)$"
)
SOURCES = ("backend", "frontend", "scripts")
LOCAL_URL = re.compile(rb"(https?|wss?)://(localhost|127\.0\.0\.1)")
SECRET_NAME = re.compile(r"SECRET|KEY|AUTH|CODE|PASSWORD|TOKEN|DEVICE")


def run(command: list[str], **kwargs) -> bytes:
    return subprocess.run(command, check=True, stdout=subprocess.PIPE, **kwargs).stdout


def git(*args: str, **kwargs) -> bytes:
    return run(["git", "-c", "core.autocrlf=false", *args], cwd=ROOT, **kwargs)


def worktree_tree(scratch: Path) -> str:
    """A git tree of the working files, made in a throwaway index: no commit, index untouched."""
    env = {**os.environ, "GIT_INDEX_FILE": str(scratch / "index")}
    git("read-tree", "HEAD", env=env)
    run(["git", "add", "--all", "--", *SOURCES], cwd=ROOT, env=env)
    return git("write-tree", env=env).decode().strip()


def export_tree(tree: str, target: Path) -> None:
    archive = git("archive", "--format=tar", tree, *SOURCES)
    with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
        tar.extractall(target, filter="data")


def files_under(folder: Path) -> dict[str, bytes]:
    return {
        path.relative_to(folder).as_posix(): path.read_bytes()
        for path in sorted(folder.rglob("*"))
        if path.is_file()
    }


def frontend_files(source: Path, api_base: str) -> dict[str, bytes]:
    npm = shutil.which("npm")
    if not npm:
        sys.exit("npm was not found.")
    env = {
        **os.environ,
        "NEXT_PUBLIC_API_MODE": "http",
        "NEXT_PUBLIC_SHOW_DEMO_LOGINS": "false",
        "NEXT_PUBLIC_API_BASE": api_base,
        "NEXT_TELEMETRY_DISABLED": "1",
    }
    env.pop("NEXT_DIST_DIR", None)
    env.pop("NODE_ENV", None)
    for command in ([npm, "ci", "--no-audit", "--no-fund"], [npm, "run", "build"]):
        subprocess.run(command, cwd=source, env=env, check=True)
    files = files_under(source / "out")
    for needed in ("index.html", "login/index.html", ".htaccess"):
        if needed not in files:
            sys.exit(f"Frontend build is missing {needed}.")
    local = [name for name, data in files.items() if LOCAL_URL.search(data)]
    if local:
        sys.exit(f"A localhost URL is baked into the frontend build: {local}")
    check_api_target(files, api_base)
    return files


def check_api_target(files: dict[str, bytes], api_base: str) -> None:
    """The build names the intended API, and no test mount or doubled version prefix."""
    scripts = [data for name, data in files.items() if name.endswith((".js", ".html", ".txt"))]
    if not any(api_base.encode() in data for data in scripts):
        sys.exit(f"{api_base} is not in the frontend build.")
    banned = [b"/api/v1/api/v1"]
    if "pg13" not in api_base:
        banned.append(b"pg13-test")
    for marker in banned:
        found = [name for name, data in files.items() if marker in data]
        if found:
            sys.exit(f"{marker.decode()} appears in the frontend build: {found[:5]}")


def backend_files(stage: Path) -> dict[str, bytes]:
    source = stage / "backend"
    files = files_under(source)
    stale = [name for name in EXCLUDED_FILES if name not in files]
    if stale:
        sys.exit(f"Update EXCLUDED_FILES, these no longer exist: {stale}")
    files = {
        name: data
        for name, data in files.items()
        if name not in EXCLUDED_FILES and not name.startswith(EXCLUDED_DIRS)
    }
    for script in ("backup_db.sh", "generate_secrets.py"):
        files[script] = (stage / "scripts" / script).read_bytes()
    # On the server a plain `python manage.py ...` must use the production settings.
    dev, prod = b'"config.settings.dev"', b'"config.settings.prod"'
    if files["manage.py"].count(dev) != 1:
        sys.exit("manage.py no longer names the dev settings exactly once.")
    files["manage.py"] = files["manage.py"].replace(dev, prod)
    return unix_lines(files)


def tool_files(stage: Path) -> dict[str, bytes]:
    """The rollout scripts, extracted into the app root before backend.zip."""
    files = files_under(stage / "scripts" / "cpanel")
    return unix_lines({f"cpanel_tools/{name}": data for name, data in files.items()})


def unix_lines(files: dict[str, bytes]) -> dict[str, bytes]:
    # Linux needs LF line endings.
    return {name: data.replace(b"\r\n", b"\n") for name, data in files.items()}


def local_secrets() -> set[bytes]:
    """Secret values from this machine's private env files, to prove none were packaged."""
    secrets: set[str] = set()
    for env_file in (ROOT / "backend" / ".env", ROOT / "frontend" / ".env.local"):
        if not env_file.is_file():
            continue
        for line in env_file.read_text(encoding="utf-8", errors="replace").splitlines():
            secrets.update(re.findall(r"://[^:/\s]+:([^@\s]+)@", line))
            name, _, value = line.partition("=")
            value = value.strip().strip("\"'")
            if SECRET_NAME.search(name.upper()) and not name.lstrip().startswith("#"):
                secrets.update(part.strip() for part in value.split(","))
    return {s.encode() for s in secrets if len(s) >= 6 and s.upper() != "REPLACE_ME"}


def check(label: str, files: dict[str, bytes], secrets: set[bytes]) -> None:
    bad = [name for name in files if FORBIDDEN_NAME.search(name)]
    if bad:
        sys.exit(f"{label}: forbidden files: {bad[:10]}")
    leaked = [name for name, data in files.items() if any(secret in data for secret in secrets)]
    if leaked:
        sys.exit(f"{label}: a local secret value appears in: {leaked[:10]}")


def write_zip(target: Path, files: dict[str, bytes], stamp: tuple) -> str:
    with zipfile.ZipFile(target, "w") as archive:
        for name in sorted(files):
            info = zipfile.ZipInfo(name, date_time=stamp)
            info.create_system = 3  # Unix permissions, so extraction is not world-writable
            info.external_attr = (0o100755 if name.endswith(".sh") else 0o100644) << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, files[name])
    return hashlib.sha256(target.read_bytes()).hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--api-base",
        default=DEFAULT_API_BASE,
        help="API address built into the frontend, without /api/v1 (default: %(default)s)",
    )
    parser.add_argument(
        "--worktree", action="store_true", help="include uncommitted changes (no commit made)"
    )
    args = parser.parse_args()
    if not args.worktree and git("status", "--porcelain", "--", *SOURCES).strip():
        sys.exit("Commit your changes first, or pass --worktree.")
    commit = git("rev-parse", "HEAD").decode().strip()
    stamp = time.gmtime(int(git("log", "-1", "--format=%ct")))[:6]
    secrets = local_secrets()

    stage = Path(tempfile.mkdtemp(prefix="istiak-release-"))
    try:
        tree, source = "HEAD", f"commit {commit}"
        if args.worktree:
            tree = worktree_tree(stage)
            source = f"commit {commit} plus uncommitted changes (tree {tree})"
        checkout = stage / "source"
        export_tree(tree, checkout)
        built = {
            "backend.zip": backend_files(checkout),
            "cpanel-tools.zip": tool_files(checkout),
            "frontend.zip": frontend_files(checkout / "frontend", args.api_base.rstrip("/")),
        }
        for name, files in built.items():
            check(name, files, secrets)
        RELEASE.mkdir(exist_ok=True)
        lines = [f"# Built from {source}", f"# Frontend API base: {args.api_base}"]
        for name, files in sorted(built.items()):
            target = RELEASE / name
            digest = write_zip(target, files, stamp)
            lines.append(f"{digest}  {name}")
            print(f"{target}  {len(files)} files  {target.stat().st_size:,} bytes")
        (RELEASE / "CHECKSUMS.txt").write_text("\n".join(lines) + "\n", newline="\n")
    finally:
        shutil.rmtree(stage, ignore_errors=True)
    print("\n".join(lines))


if __name__ == "__main__":
    main()
