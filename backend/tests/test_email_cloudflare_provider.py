"""The Cloudflare Email Sending provider: request shape and failure handling.

No network: `httpx.AsyncClient` is swapped for one on a `MockTransport`.
"""

import json

import httpx
import pytest

from app.services.email.providers import cloudflare as cf
from app.services.email.providers.base import EmailAttachment, EmailMessage
from app.services.email.providers.cloudflare import CloudflareProvider

pytestmark = pytest.mark.anyio

TOKEN = "cf-secret-token-123"
URL = "https://api.cloudflare.com/client/v4/accounts/acct1/email/sending/send"


def _message(**kw) -> EmailMessage:
    base = {
        "to": ["someone@example.com"],
        "from_email": "betty@t3.group",
        "subject": "Your invitation",
        "html": "<p>hello</p>",
        "text": "hello",
    }
    base.update(kw)
    return EmailMessage(**base)


def _mock(monkeypatch, handler) -> list[httpx.Request]:
    seen: list[httpx.Request] = []

    def wrapped(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return handler(request)

    real = httpx.AsyncClient

    def factory(**kwargs):
        return real(transport=httpx.MockTransport(wrapped), **kwargs)

    monkeypatch.setattr(cf.httpx, "AsyncClient", factory)
    return seen


def _provider() -> CloudflareProvider:
    return CloudflareProvider(api_token=TOKEN, account_id="acct1")


async def test_success_posts_to_the_account_endpoint_and_returns_the_message_id(monkeypatch):
    seen = _mock(
        monkeypatch,
        lambda r: httpx.Response(
            200, json={"success": True, "errors": [], "result": {"message_id": "<abc@t3.group>"}}
        ),
    )

    result = await _provider().send(_message())

    assert result.accepted is True
    assert result.provider_message_id == "<abc@t3.group>"
    assert result.error is None
    (request,) = seen
    assert request.method == "POST"
    assert str(request.url) == URL
    assert request.headers["authorization"] == f"Bearer {TOKEN}"
    body = json.loads(request.content)
    assert body["from"] == "betty@t3.group"
    assert body["to"] == ["someone@example.com"]
    assert body["subject"] == "Your invitation"
    assert body["text"] == "hello" and body["html"] == "<p>hello</p>"


async def test_from_name_is_formatted_with_the_address(monkeypatch):
    seen = _mock(monkeypatch, lambda r: httpx.Response(200, json={"success": True, "result": {}}))

    await _provider().send(_message(from_name="BettyOS"))

    assert json.loads(seen[0].content)["from"] == "BettyOS <betty@t3.group>"


async def test_cc_bcc_reply_to_and_headers_are_mapped(monkeypatch):
    seen = _mock(monkeypatch, lambda r: httpx.Response(200, json={"success": True, "result": {}}))

    await _provider().send(
        _message(
            cc=["c@example.com"],
            bcc=["b@example.com"],
            reply_to="r@example.com",
            headers={"In-Reply-To": "<x@y>", "Message-ID": "<mine@y>"},
        )
    )

    body = json.loads(seen[0].content)
    assert body["cc"] == ["c@example.com"]
    assert body["bcc"] == ["b@example.com"]
    assert body["reply_to"] == "r@example.com"
    # Message-ID is Cloudflare's to set; naming it would reject the whole request.
    assert body["headers"] == {"In-Reply-To": "<x@y>"}


async def test_attachments_are_refused_not_dropped(monkeypatch):
    seen = _mock(monkeypatch, lambda r: httpx.Response(200, json={"success": True, "result": {}}))

    result = await _provider().send(
        _message(attachments=[EmailAttachment(filename="a.txt", content=b"hi")])
    )

    assert result.accepted is False
    assert "attachments" in result.error
    assert seen == []


async def test_http_error_returns_cloudflares_first_error_not_the_token(monkeypatch):
    _mock(
        monkeypatch,
        lambda r: httpx.Response(
            403,
            json={
                "success": False,
                "errors": [{"code": 10102, "message": "email.sending.error.forbidden"}],
                "result": None,
            },
        ),
    )

    result = await _provider().send(_message())

    assert result.accepted is False
    assert result.provider_message_id == ""
    assert result.error == "email.sending.error.forbidden"
    assert TOKEN not in result.error


async def test_success_false_on_a_200_is_not_accepted(monkeypatch):
    _mock(
        monkeypatch,
        lambda r: httpx.Response(
            200, json={"success": False, "errors": [{"code": 1, "message": "nope"}]}
        ),
    )

    result = await _provider().send(_message())

    assert result.accepted is False
    assert result.error == "nope"


async def test_a_non_json_error_body_still_fails_cleanly(monkeypatch):
    _mock(monkeypatch, lambda r: httpx.Response(502, text="<html>bad gateway</html>"))

    result = await _provider().send(_message())

    assert result.accepted is False
    assert result.error == "Cloudflare returned HTTP 502"


async def test_a_network_failure_is_not_accepted_and_hides_the_token(monkeypatch):
    def boom(request):
        raise httpx.ConnectError(f"cannot reach host with {TOKEN}")

    _mock(monkeypatch, boom)

    result = await _provider().send(_message())

    assert result.accepted is False
    assert TOKEN not in (result.error or "")


async def test_an_account_id_that_makes_an_invalid_url_is_not_accepted_and_does_not_raise():
    provider = CloudflareProvider(api_token=TOKEN, account_id="abc\n")

    result = await provider.send(_message())

    assert result.accepted is False
    assert TOKEN not in (result.error or "")
