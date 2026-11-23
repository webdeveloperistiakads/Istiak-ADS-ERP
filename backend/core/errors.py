"""Contract error format (docs/backend/api-contract.md, "Access and errors").

Every error body is {"message", "code", "details", "errors", "requestId"} and X-Request-ID
repeats requestId. Messages are safe English; no SQL, stack traces or model names.
"""

import logging
import re
import uuid

from django.http import Http404, JsonResponse
from rest_framework import exceptions
from rest_framework.response import Response

logger = logging.getLogger(__name__)

MESSAGES = {
    "unauthenticated": "Please sign in to continue.",
    "forbidden": "You do not have access to this action.",
    "not_found": "The requested item was not found.",
    "validation": "Some fields need attention.",
    "csrf_token_mismatch": "Your session security token expired. Please try again.",
    "rate_limited": "Too many requests. Please wait and try again.",
    "method_not_allowed": "This action is not supported here.",
    "not_acceptable": "This response format is not available here.",
    "internal_error": "Something went wrong. Please try again.",
    "invalid_credentials": "The username or password is incorrect.",
    "locked": "Too many failed attempts. Try again later.",
    "invalid_code": "That code is not valid. Check your authenticator or backup code.",
    "conflict": "This action conflicts with the current state.",
}


class ContractError(exceptions.APIException):
    """An error with an exact contract code, optional details and extra headers."""

    def __init__(self, status: int, code: str, *, message=None, details=None, headers=None):
        super().__init__(message or MESSAGES[code])
        self.status_code = status
        self.contract_code = code
        self.contract_message = message
        self.details = details or {}
        self.extra_headers = headers or {}


def _request_id(request) -> str:
    request_id = getattr(request, "request_id", None)
    if request_id is None:
        request_id = str(uuid.uuid4())
        if request is not None:
            request.request_id = request_id
    return request_id


def error_body(request, code, message=None, *, details=None, errors=None) -> dict:
    return {
        "message": message or MESSAGES[code],
        "code": code,
        "details": details or {},
        "errors": errors or {},
        "requestId": _request_id(request),
    }


def _camel(segment: str) -> str:
    head, *rest = segment.split("_")
    return head + "".join(part[:1].upper() + part[1:] for part in rest)


def _flatten_errors(detail, prefix="") -> dict[str, list[str]]:
    """DRF error detail -> {"camelCase.path": ["message", ...]}."""
    result: dict[str, list[str]] = {}
    if isinstance(detail, dict):
        for key, value in detail.items():
            name = "" if key == "non_field_errors" else _camel(str(key))
            path = f"{prefix}.{name}" if prefix and name else (name or prefix)
            for k, v in _flatten_errors(value, path).items():
                result.setdefault(k, []).extend(v)
    elif isinstance(detail, list):
        if all(not isinstance(item, dict | list) for item in detail):
            result.setdefault(prefix, []).extend(str(item) for item in detail)
        else:
            for index, item in enumerate(detail):
                path = f"{prefix}.{index}" if prefix else str(index)
                for k, v in _flatten_errors(item, path).items():
                    result.setdefault(k, []).extend(v)
    else:
        result.setdefault(prefix, []).append(str(detail))
    return result


def api_exception_handler(exc, context):
    request = context.get("request")
    headers = {}

    if isinstance(exc, ContractError):
        status, code = exc.status_code, exc.contract_code
        body = error_body(request, code, exc.contract_message, details=exc.details)
        headers.update(exc.extra_headers)
    elif isinstance(exc, Http404 | exceptions.NotFound):
        status, code = 404, "not_found"
        body = error_body(request, code)
    elif isinstance(exc, exceptions.NotAuthenticated | exceptions.AuthenticationFailed):
        status, code = 401, "unauthenticated"
        body = error_body(request, code)
    elif isinstance(exc, exceptions.PermissionDenied) and re.match(
        r"^CSRF Failed", str(exc.detail)
    ):
        status, code = 419, "csrf_token_mismatch"
        body = error_body(request, code)
    elif isinstance(exc, exceptions.PermissionDenied):
        status, code = 403, "forbidden"
        body = error_body(request, code)
    elif isinstance(exc, exceptions.ValidationError):
        status, code = 422, "validation"
        body = error_body(request, code, errors=_flatten_errors(exc.detail))
    elif isinstance(exc, exceptions.ParseError | exceptions.UnsupportedMediaType):
        status, code = 422, "validation"
        body = error_body(request, code)
    elif isinstance(exc, exceptions.Throttled):
        status, code = 429, "rate_limited"
        body = error_body(request, code)
        if exc.wait is not None:
            headers["Retry-After"] = str(int(exc.wait + 0.999))
    elif isinstance(exc, exceptions.MethodNotAllowed):
        status, code = 405, "method_not_allowed"
        body = error_body(request, code)
    elif isinstance(exc, exceptions.NotAcceptable):
        # Unsupported Accept header: a clean 406, never a 500. DRF renders it as JSON.
        status, code = 406, "not_acceptable"
        body = error_body(request, code)
    else:
        logger.exception("Unhandled API error", extra={"request_id": _request_id(request)})
        status, code = 500, "internal_error"
        body = error_body(request, code)

    response = Response(body, status=status, headers=headers)
    response["X-Request-ID"] = body["requestId"]
    return response


def _json(request, status, code) -> JsonResponse:
    body = error_body(request, code)
    response = JsonResponse(body, status=status)
    response["X-Request-ID"] = body["requestId"]
    return response


def api_not_found(request, *args, **kwargs):
    return _json(request, 404, "not_found")


def not_found_view(request, exception=None):
    return _json(request, 404, "not_found")


def server_error_view(request):
    return _json(request, 500, "internal_error")


def csrf_failure(request, reason=""):
    return _json(request, 419, "csrf_token_mismatch")
