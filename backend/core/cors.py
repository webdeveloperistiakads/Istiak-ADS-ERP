"""Credentialed CORS for a frontend on another origin. Off unless CORS_ALLOWED_ORIGINS is set.

CORS only decides which pages may read responses; CSRF checks stay in CsrfViewMiddleware and
StepSessionAuthentication.
"""

from django.conf import settings
from django.http import HttpResponse
from django.utils.cache import patch_vary_headers

ALLOW_METHODS = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
# Every non-safelisted request header the frontend sends. The second one is CSRF_HEADER_NAME.
ALLOW_HEADERS = "Content-Type, X-XSRF-TOKEN, Idempotency-Key"
# Response headers the frontend reads.
EXPOSE_HEADERS = "X-Conversation-ID"
PREFLIGHT_SECONDS = "600"


class ApiCorsMiddleware:
    """Exact-match origin allowlist for /api/. Keep it first so error responses get headers too."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        allowed_origins = settings.CORS_ALLOWED_ORIGINS
        if not allowed_origins or not request.path_info.startswith("/api/"):
            return self.get_response(request)
        origin = request.META.get("HTTP_ORIGIN", "")
        allowed = origin in allowed_origins
        preflight = (
            request.method == "OPTIONS" and "HTTP_ACCESS_CONTROL_REQUEST_METHOD" in request.META
        )
        response = HttpResponse(status=204) if allowed and preflight else self.get_response(request)
        patch_vary_headers(response, ["Origin"])
        if allowed:
            response["Access-Control-Allow-Origin"] = origin
            response["Access-Control-Allow-Credentials"] = "true"
            if preflight:
                response["Access-Control-Allow-Methods"] = ALLOW_METHODS
                response["Access-Control-Allow-Headers"] = ALLOW_HEADERS
                response["Access-Control-Max-Age"] = PREFLIGHT_SECONDS
            else:
                response["Access-Control-Expose-Headers"] = EXPOSE_HEADERS
        return response
