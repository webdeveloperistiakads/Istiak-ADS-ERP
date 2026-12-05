"""Step 1 (changes nothing): which database does the main app use, and is backup possible?"""

import platform

import common


def step():
    print("Python:", platform.python_version())
    if not platform.python_version().startswith("3.12."):
        raise common.Abort("The app must use Python 3.12.")
    print("Installed packages:")
    print(common.installed_versions(), end="")
    config = common.database_config()
    info = common.inspect_database(config)
    common.print_database(info)
    common.refuse_test_database(info)
    for tool in ("pg_dump", "pg_restore"):
        try:
            print(common.pg_version(tool))
        except common.Abort as reason:
            print("WARNING:", reason)
    print("Confirm the database name above in cPanel -> PostgreSQL Databases, then write it into")
    print("cpanel_tools/expected_database.txt.")


common.run(step)
