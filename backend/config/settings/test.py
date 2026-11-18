"""Test settings: dev settings with debug off. DATABASE_URL still comes from .env/environment."""

from .base import REST_FRAMEWORK
from .dev import *  # noqa: F403

DEBUG = False
# Tests never call a real model; AI tests install a fake client.
AI_BASE_URL = ""
# A high ceiling keeps the exhaustive route sweeps deterministic. Individual tests
# override one scope to prove the 429 contract.
REST_FRAMEWORK = {
    **REST_FRAMEWORK,
    "DEFAULT_THROTTLE_RATES": {
        "user_read": "100000/min",
        "user_write": "100000/min",
        "user_sync": "100000/min",
        "assistant_chat": "100000/min",
    },
}
