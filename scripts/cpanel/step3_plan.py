"""Step 3 (changes nothing): packages, settings, CORS/CSRF and the migration plan."""

import common


def step():
    common.verified_database()
    common.setup_app()
    common.check_settings()
    from django.core.management import call_command

    call_command("check", deploy=True)
    common.check_requests()
    call_command("migrate", plan=True)


common.run(step)
