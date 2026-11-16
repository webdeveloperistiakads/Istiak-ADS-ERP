from django.utils.decorators import method_decorator
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView


class HealthView(APIView):
    """Public liveness only: no database, version or tenant details."""

    authentication_classes: list = []
    permission_classes = [AllowAny]

    def get(self, request):
        return Response({"status": "ok"})


@method_decorator(ensure_csrf_cookie, name="dispatch")
class CsrfView(APIView):
    """CSRF bootstrap: sets the XSRF-TOKEN cookie and returns 204."""

    authentication_classes: list = []
    permission_classes = [AllowAny]

    def get(self, request):
        return Response(status=204)
