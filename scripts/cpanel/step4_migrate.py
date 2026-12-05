"""Step 4: migrate the verified production database. Needs a backup unless it is empty."""

import common


def step():
    _, info = common.verified_database()
    common.require_recent_backup(info)
    common.setup_app()
    common.check_settings()
    from django.core.management import call_command

    call_command("migrate", interactive=False)
    call_command("migrate", check_unapplied=True)
    print("No unapplied migrations remain.")
    common.check_requests()
    from django.test import Client

    health = Client().get("/api/v1/health", HTTP_HOST=common.API_HOST, secure=True)
    if health.status_code != 200 or health.json() != {"status": "ok", "database": "ok"}:
        raise common.Abort("The health check failed.")
    print("Health: ok. Now press Restart in Setup Python App.")


common.run(step)
