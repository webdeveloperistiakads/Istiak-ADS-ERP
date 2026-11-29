"""cPanel Phusion Passenger WSGI entrypoint for Istiak Ads ERP."""

import os
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.prod")

from django.core.wsgi import get_wsgi_application  # noqa: E402

django_application = get_wsgi_application()


def application(environ, start_response):
    # cPanel mounts this app at <domain>/api, so Passenger moves "/api" into SCRIPT_NAME.
    # The URL patterns include "api/", so put it back in front of the path.
    if environ.get("SCRIPT_NAME", "").rstrip("/") == "/api":
        environ["PATH_INFO"] = "/api" + environ.get("PATH_INFO", "")
        environ["SCRIPT_NAME"] = ""
    return django_application(environ, start_response)
