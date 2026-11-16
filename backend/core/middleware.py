import uuid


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
