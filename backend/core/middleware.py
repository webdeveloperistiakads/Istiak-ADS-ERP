import uuid

from django.contrib.sessions.exceptions import SessionInterrupted
from django.contrib.sessions.middleware import SessionMiddleware
from django.http import JsonResponse

from core.errors import error_body


class ApiSessionMiddleware(SessionMiddleware):
    """A concurrent logout is signed-out state, not Django's generic HTTP 400."""

    def process_response(self, request, response):
        try:
            return super().process_response(request, response)
        except SessionInterrupted:
            if not request.path.startswith("/api/"):
                raise
            response = JsonResponse(error_body(request, "unauthenticated"), status=401)
            response["Cache-Control"] = "no-store"
            return response


class RequestIdMiddleware:
    """Gives every request an ID; it is echoed as X-Request-ID and in error bodies."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        request.request_id = str(uuid.uuid4())
        response = self.get_response(request)
        response["X-Request-ID"] = request.request_id
        return response


class TenantContextMiddleware:
    """Sets the tenant context from the signed-in user's company for the whole request.

    Runs after AuthenticationMiddleware. Signed-out requests get no context, so any
    tenant-scoped query fails closed.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        from core.tenancy import tenant_context

        user = getattr(request, "user", None)
        if user is not None and user.is_authenticated and user.is_active:
            with tenant_context(user.company_id):
                return self.get_response(request)
        return self.get_response(request)
