import json

import pytest
from django.contrib.sessions.models import Session
from django.http import JsonResponse
from django.test import RequestFactory

from core.middleware import ApiSessionMiddleware

pytestmark = pytest.mark.django_db


def test_loading_response_after_concurrent_logout_is_401_not_400():
    middleware = ApiSessionMiddleware(lambda request: JsonResponse({}))
    request = RequestFactory().get("/api/v1/admin/dashboard")
    middleware.process_request(request)
    request.session["signed_in"] = True
    request.session.save()
    key = request.session.session_key
    request.COOKIES["sessionid"] = key
    request.session["last_activity"] = "loading"
    # A second request logs out and deletes the shared session before this response saves.
    Session.objects.filter(session_key=key).delete()
    response = middleware.process_response(request, JsonResponse({"private": "must not leak"}))
    assert response.status_code == 401
    assert json.loads(response.content)["code"] == "unauthenticated"
    assert b"private" not in response.content
    assert response["Cache-Control"] == "no-store"
    assert not Session.objects.filter(session_key=key).exists()
    assert not response.cookies
