from django.urls import path, re_path

from accounts import views as account_views
from core import errors, views

urlpatterns = [
    path("api/v1/health", views.HealthView.as_view(), name="health"),
    path("api/v1/auth/csrf", views.CsrfView.as_view(), name="csrf"),
    path("api/v1/auth/me", account_views.MeView.as_view(), name="auth-me"),
    path("api/v1/auth/login", account_views.LoginView.as_view(), name="auth-login"),
    path("api/v1/auth/logout", account_views.LogoutView.as_view(), name="auth-logout"),
    path("api/v1/auth/password", account_views.ChangePasswordView.as_view(), name="auth-password"),
    # Unknown API paths return the contract's JSON 404, also when DEBUG is on.
    re_path(r"^api/", errors.api_not_found),
]

handler404 = "core.errors.not_found_view"
handler500 = "core.errors.server_error_view"
