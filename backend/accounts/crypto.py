"""Field encryption with Fernet (cryptography). Keys come from FIELD_ENCRYPTION_KEYS (.env).

The list is newest-first so MultiFernet can rotate: new values use the first key, old values
still decrypt with later keys. Losing the keys loses every authenticator enrolment.
"""

import base64
import hashlib
from functools import cache

from cryptography.fernet import Fernet, MultiFernet
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured


@cache
def _fernet() -> MultiFernet:
    keys = list(settings.FIELD_ENCRYPTION_KEYS)
    if not keys:
        if not settings.DEBUG and not getattr(settings, "ALLOW_DERIVED_ENCRYPTION_KEY", False):
            raise ImproperlyConfigured("FIELD_ENCRYPTION_KEYS must be set outside development.")
        # Development/test fallback only: derived from SECRET_KEY.
        digest = hashlib.sha256(f"field-encryption:{settings.SECRET_KEY}".encode()).digest()
        keys = [base64.urlsafe_b64encode(digest).decode()]
    return MultiFernet([Fernet(key) for key in keys])


def encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt(token: str) -> str:
    return _fernet().decrypt(token.encode()).decode()
