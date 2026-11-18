"""Test settings: dev settings with debug off. DATABASE_URL still comes from .env/environment."""

from .dev import *  # noqa: F403

DEBUG = False
# Tests never call a real model; AI tests install a fake client.
AI_BASE_URL = ""
