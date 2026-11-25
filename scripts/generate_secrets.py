#!/usr/bin/env python3
"""Generate fresh cryptographic secrets for production backend/.env."""

import base64
import os
import secrets


def main() -> None:
    django_secret = secrets.token_urlsafe(50)
    # Fernet key format: 32 random bytes, URL-safe base64 encoded (44 chars).
    fernet_key = base64.urlsafe_b64encode(os.urandom(32)).decode("ascii")
    hmac_key = secrets.token_hex(32)

    print("# Paste these into your server's backend/.env (never commit or share):")
    print(f"DJANGO_SECRET_KEY={django_secret}")
    print(f"FIELD_ENCRYPTION_KEYS={fernet_key}")
    print(f"IDENTIFIER_HMAC_KEY={hmac_key}")


if __name__ == "__main__":
    main()
