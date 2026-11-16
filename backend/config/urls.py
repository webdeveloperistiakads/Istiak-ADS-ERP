from django.urls import path, re_path

from core import errors, views

urlpatterns = [
    path("api/v1/health", views.HealthView.as_view(), name="health"),
    path("api/v1/auth/csrf", views.CsrfView.as_view(), name="csrf"),
    # Unknown API paths return the contract's JSON 404, also when DEBUG is on.
    re_path(r"^api/", errors.api_not_found),
]

handler404 = "core.errors.not_found_view"
handler500 = "core.errors.server_error_view"
