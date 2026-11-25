import logging

from django.apps import AppConfig
from django.conf import settings

logger = logging.getLogger("accounts.security")


def warn_if_two_factor_disabled() -> None:
    """Log a startup warning if 2FA is disabled while DEBUG is False."""
    if not getattr(settings, "DEBUG", False) and not getattr(
        settings, "TWO_FACTOR_ENABLED", True
    ):
        logger.warning(
            "SECURITY WARNING: TWO_FACTOR_ENABLED is False while DEBUG=False. "
            "Two-factor authentication should be enabled in production."
        )


class AccountsConfig(AppConfig):
    name = "accounts"

    def ready(self) -> None:
        warn_if_two_factor_disabled()
