"""Per-user API speed limits (docs/backend/backend-plan.md).

Auth/CSRF/health/public routes keep their own rules and are exempt here. Business reads,
business writes and the attendance sync endpoint use separate scopes so one button cannot
consume a user's whole read/write allowance.
"""

from rest_framework.permissions import SAFE_METHODS
from rest_framework.settings import api_settings
from rest_framework.throttling import SimpleRateThrottle

SYNC_PATH = "/api/v1/admin/attendance/sync"
CHAT_PATH = "/api/v1/assistant/chat"
UPLOAD_PATH = "/api/v1/assistant/attachments"
EXEMPT_PATHS = {"/api/v1/health", "/api/v1/auth/csrf", "/api/v1/complaints"}
EXEMPT_PREFIXES = ("/api/v1/auth/",)


def _path(request) -> str:
    return getattr(request, "path_info", "") or request.path


def _exempt(request) -> bool:
    path = _path(request)
    return path in EXEMPT_PATHS or path.startswith(EXEMPT_PREFIXES) or path.endswith("/csrf")


class _UserScopeThrottle(SimpleRateThrottle):
    """Base for one rate scope; unauthenticated/exempt requests are left to other rules."""

    def _matches(self, request) -> bool:  # pragma: no cover - overridden
        return False

    def get_rate(self) -> str:
        # Read live settings, not SimpleRateThrottle's import-time class snapshot, so
        # override_settings in tests and runtime config changes take effect.
        return api_settings.DEFAULT_THROTTLE_RATES[self.scope]

    def get_cache_key(self, request, view):
        if _exempt(request) or not self._matches(request):
            return None
        user = getattr(request, "user", None)
        if user is None or not user.is_authenticated:
            return None
        company_id = getattr(user, "company_id", None) or "global"
        return f"b14:{self.scope}:{company_id}:{user.pk}"


class UserReadThrottle(_UserScopeThrottle):
    scope = "user_read"

    def _matches(self, request) -> bool:
        return request.method in SAFE_METHODS and _path(request) != SYNC_PATH


class UserWriteThrottle(_UserScopeThrottle):
    scope = "user_write"

    def _matches(self, request) -> bool:
        return request.method not in SAFE_METHODS and _path(request) != SYNC_PATH


class SyncUserThrottle(_UserScopeThrottle):
    scope = "user_sync"

    def _matches(self, request) -> bool:
        return _path(request) == SYNC_PATH and request.method == "POST"


class AssistantChatThrottle(_UserScopeThrottle):
    """Istiak AI questions: 20 per minute per user, independent of other write calls."""

    scope = "assistant_chat"

    def _matches(self, request) -> bool:
        return _path(request) == CHAT_PATH and request.method == "POST"


class AssistantUploadThrottle(_UserScopeThrottle):
    """Istiak AI media uploads: 20 per hour per user."""

    scope = "assistant_upload"

    def _matches(self, request) -> bool:
        return _path(request) == UPLOAD_PATH and request.method == "POST"
