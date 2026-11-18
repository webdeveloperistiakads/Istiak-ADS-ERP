import copy
import sqlite3
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
from django.conf import settings
from django.db.backends.sqlite3.base import DatabaseWrapper


@pytest.mark.django_db(transaction=True)
def test_concurrent_read_then_write_transactions_serialize_without_lock_upgrade(tmp_path):
    if settings.DATABASES["default"]["ENGINE"] != "django.db.backends.sqlite3":
        pytest.skip("SQLite transaction regression")
    path = tmp_path / "concurrent.sqlite3"
    with sqlite3.connect(path) as db:
        db.execute("CREATE TABLE counter (value INTEGER)")
        db.execute("INSERT INTO counter VALUES (0)")
    config = copy.deepcopy(settings.DATABASES["default"])
    config["NAME"] = str(path)
    reader_started, writer_started = threading.Event(), threading.Event()

    def increment(first):
        db = DatabaseWrapper(config, alias="concurrency-test")
        try:
            db.ensure_connection()
            if not first:
                assert reader_started.wait(5)
                writer_started.set()
            db._start_transaction_under_autocommit()
            with db.cursor() as cursor:
                cursor.execute("SELECT value FROM counter")
                value = cursor.fetchone()[0]
                if first:
                    reader_started.set()
                    assert writer_started.wait(5)
                    time.sleep(0.1)
                cursor.execute("UPDATE counter SET value = %s", [value + 1])
            db.commit()
        finally:
            db.close()

    with ThreadPoolExecutor(max_workers=2) as pool:
        first, second = pool.submit(increment, True), pool.submit(increment, False)
        first.result(timeout=10)
        second.result(timeout=10)
    with sqlite3.connect(path) as db:
        assert db.execute("SELECT value FROM counter").fetchone()[0] == 2
