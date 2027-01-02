"""The CloakBrowser CDP fetcher, without a live browser or sidecar."""

import json
from typing import Any

import httpx
import pytest

from app.core.config import settings
from app.core.exceptions import ConfigurationError
from app.services.job_market import cloakbrowser
from app.services.job_market.cloakbrowser import (
    CloakBrowserFetcher,
    JobMarketFetchError,
    version_url,
)

pytestmark = pytest.mark.anyio

_PAGE_HTML = "<html><body>jobs</body></html>"


class FakeResponse:
    def __init__(self, status: int = 200, payload: Any = None, *, bad_json: bool = False):
        self.status_code = status
        self._payload = payload
        self._bad_json = bad_json

    def json(self) -> Any:
        if self._bad_json:
            raise ValueError("not json")
        return self._payload


class FakeHttpClient:
    def __init__(self, response: FakeResponse | Exception, seen: list[str]):
        self._response = response
        self._seen = seen

    async def __aenter__(self) -> FakeHttpClient:
        return self

    async def __aexit__(self, *exc: object) -> bool:
        return False

    async def get(self, url: str) -> FakeResponse:
        self._seen.append(url)
        if isinstance(self._response, Exception):
            raise self._response
        return self._response


class FakeSocket:
    def __init__(self, replies: list[Any], sent: list[dict[str, Any]]):
        self._replies = list(replies)
        self._sent = sent

    async def __aenter__(self) -> FakeSocket:
        return self

    async def __aexit__(self, *exc: object) -> bool:
        return False

    async def send(self, raw: str) -> None:
        self._sent.append(json.loads(raw))

    async def recv(self) -> Any:
        if not self._replies:
            raise AssertionError("the fetcher read more replies than the script provided")
        reply = self._replies.pop(0)
        return json.dumps(reply) if not isinstance(reply, str) else reply


def _http(
    monkeypatch: pytest.MonkeyPatch,
    response: FakeResponse | Exception,
    seen: list[str],
) -> None:
    def factory(**_: Any) -> FakeHttpClient:
        return FakeHttpClient(response, seen)

    monkeypatch.setattr(cloakbrowser.httpx, "AsyncClient", factory)


def _ws(
    monkeypatch: pytest.MonkeyPatch,
    replies: list[Any],
    sent: list[dict[str, Any]],
    connected: list[dict[str, Any]] | None = None,
) -> None:
    def connector(socket_url: str, **kwargs: Any) -> FakeSocket:
        if connected is not None:
            connected.append({"url": socket_url, **kwargs})
        return FakeSocket(replies, sent)

    monkeypatch.setattr(cloakbrowser, "connect", connector)


def _fetcher(**overrides: Any) -> CloakBrowserFetcher:
    values: dict[str, Any] = {
        "cdp_url": "http://cloakbrowser:9222",
        "fingerprint_seed": 12001,
        "proxy_url": None,
        "timeout_seconds": 5.0,
    }
    values.update(overrides)
    return CloakBrowserFetcher(**values)


def _success_replies(html: str = _PAGE_HTML) -> list[Any]:
    return [
        {"id": 1, "result": {"targetId": "tab-1"}},
        {"id": 2, "result": {"sessionId": "session-1"}},
        {"id": 3, "result": {}},
        {"id": 4, "result": {}},
        {"method": "Page.loadEventFired"},
        "not json",
        [1, 2],
        {"id": 5, "result": {"result": {"value": "loading"}}},
        {"id": 6, "result": {"result": {"value": "ready"}}},
        {"id": 7, "result": {"result": {"value": html}}},
        {"id": 8, "result": {}},
    ]


class TestVersionUrl:
    def test_adds_fingerprint_locale_timezone_and_proxy(self):
        url = version_url(
            "http://cloak:9222",
            fingerprint_seed=42,
            proxy_url="http://user:pass@proxy.test:8080",
        )
        assert url.startswith("http://cloak:9222/json/version?")
        assert "fingerprint=42" in url
        assert "timezone=Asia%2FSingapore" in url
        assert "locale=en-SG" in url
        assert "proxy=http%3A%2F%2Fuser%3Apass%40proxy.test%3A8080" in url

    def test_keeps_an_existing_path_and_query_and_omits_an_empty_proxy(self):
        url = version_url(
            "https://cloak.test/cdp/?token=abc",
            fingerprint_seed=7,
            timezone="Asia/Tokyo",
            locale="ja-JP",
        )
        assert url.startswith("https://cloak.test/cdp/json/version?")
        assert "token=abc" in url
        assert "fingerprint=7" in url
        assert "proxy=" not in url


class TestFetch:
    async def test_reads_the_rendered_html_and_closes_the_tab(
        self, monkeypatch: pytest.MonkeyPatch
    ):
        seen_urls: list[str] = []
        sent: list[dict[str, Any]] = []
        connected: list[dict[str, Any]] = []
        _http(
            monkeypatch,
            FakeResponse(200, {"webSocketDebuggerUrl": "ws://cloak:9222/fingerprint/1/devtools/b"}),
            seen_urls,
        )
        _ws(monkeypatch, _success_replies(), sent, connected)

        html = await _fetcher().fetch("https://www.glassdoor.sg/Job/singapore-jobs.htm")

        assert html == _PAGE_HTML
        assert len(seen_urls) == 1 and seen_urls[0].startswith(
            "http://cloakbrowser:9222/json/version?"
        )
        assert connected == [
            {
                "url": "ws://cloak:9222/fingerprint/1/devtools/b",
                "max_size": None,
                "open_timeout": 5.0,
            }
        ]
        methods = [message["method"] for message in sent]
        assert methods == [
            "Target.createTarget",
            "Target.attachToTarget",
            "Page.enable",
            "Page.navigate",
            "Runtime.evaluate",
            "Runtime.evaluate",
            "Runtime.evaluate",
            "Target.closeTarget",
        ]
        assert sent[4]["sessionId"] == "session-1"
        assert sent[3]["params"] == {"url": "https://www.glassdoor.sg/Job/singapore-jobs.htm"}
        assert sent[-1]["params"] == {"targetId": "tab-1"}

    @pytest.mark.parametrize(
        ("response", "message"),
        [
            (FakeResponse(503, {}), "answered 503"),
            (FakeResponse(200, None, bad_json=True), "was not JSON"),
            (FakeResponse(200, ["not", "a", "dict"]), "no webSocketDebuggerUrl"),
            (FakeResponse(200, {"webSocketDebuggerUrl": ""}), "no webSocketDebuggerUrl"),
            (httpx.ConnectError("refused"), "browser fetch failed"),
        ],
    )
    async def test_version_endpoint_failures_become_fetch_errors(
        self, monkeypatch: pytest.MonkeyPatch, response: FakeResponse | Exception, message: str
    ):
        _http(monkeypatch, response, [])
        with pytest.raises(JobMarketFetchError, match=message):
            await _fetcher().fetch("https://example.test/jobs")

    async def test_transport_errors_while_connecting_become_fetch_errors(
        self, monkeypatch: pytest.MonkeyPatch
    ):
        _http(monkeypatch, FakeResponse(200, {"webSocketDebuggerUrl": "ws://cloak/b"}), [])

        def refuse(*_: Any, **__: Any) -> FakeSocket:
            raise OSError("connection reset")

        monkeypatch.setattr(cloakbrowser, "connect", refuse)
        with pytest.raises(JobMarketFetchError, match="browser fetch failed"):
            await _fetcher().fetch("https://example.test/jobs")

    @pytest.mark.parametrize(
        ("reply", "message"),
        [
            ({"id": 1, "error": {"message": "no tabs"}}, "refused Target.createTarget: no tabs"),
            ({"id": 1, "error": "plain error"}, "refused Target.createTarget: plain error"),
            ({"id": 1, "result": {}}, "did not open a tab"),
            ({"id": 1, "result": "not a dict"}, "did not open a tab"),
        ],
    )
    async def test_create_target_failures_are_reported(
        self, monkeypatch: pytest.MonkeyPatch, reply: dict[str, Any], message: str
    ):
        _http(monkeypatch, FakeResponse(200, {"webSocketDebuggerUrl": "ws://cloak/b"}), [])
        _ws(monkeypatch, [reply], [])
        with pytest.raises(JobMarketFetchError, match=message):
            await _fetcher().fetch("https://example.test/jobs")

    async def test_attach_without_a_session_is_reported(self, monkeypatch: pytest.MonkeyPatch):
        _http(monkeypatch, FakeResponse(200, {"webSocketDebuggerUrl": "ws://cloak/b"}), [])
        _ws(
            monkeypatch,
            [{"id": 1, "result": {"targetId": "tab-1"}}, {"id": 2, "result": {}}],
            [],
        )
        with pytest.raises(JobMarketFetchError, match="did not attach"):
            await _fetcher().fetch("https://example.test/jobs")

    async def test_chrome_error_page_is_reported_and_the_tab_still_closes(
        self, monkeypatch: pytest.MonkeyPatch
    ):
        sent: list[dict[str, Any]] = []
        replies = _success_replies()
        replies[8] = {"id": 6, "result": {"result": {"value": "error"}}}
        _http(monkeypatch, FakeResponse(200, {"webSocketDebuggerUrl": "ws://cloak/b"}), [])
        _ws(monkeypatch, replies, sent)
        with pytest.raises(JobMarketFetchError, match="could not load"):
            await _fetcher().fetch("https://example.test/jobs")
        assert sent[-1]["method"] == "Target.closeTarget"

    async def test_empty_page_is_reported(self, monkeypatch: pytest.MonkeyPatch):
        _http(monkeypatch, FakeResponse(200, {"webSocketDebuggerUrl": "ws://cloak/b"}), [])
        _ws(monkeypatch, _success_replies(html=""), [])
        with pytest.raises(JobMarketFetchError, match="empty page"):
            await _fetcher().fetch("https://example.test/jobs")

    async def test_non_string_html_is_an_empty_page(self, monkeypatch: pytest.MonkeyPatch):
        replies = _success_replies()
        replies[9] = {"id": 7, "result": {"result": {"value": 42}}}
        _http(monkeypatch, FakeResponse(200, {"webSocketDebuggerUrl": "ws://cloak/b"}), [])
        _ws(monkeypatch, replies, [])
        with pytest.raises(JobMarketFetchError, match="empty page"):
            await _fetcher().fetch("https://example.test/jobs")

    async def test_a_wait_past_the_deadline_is_a_fetch_error(self, monkeypatch: pytest.MonkeyPatch):
        _http(monkeypatch, FakeResponse(200, {"webSocketDebuggerUrl": "ws://cloak/b"}), [])
        _ws(monkeypatch, _success_replies(), [])

        async def timeout(_: float) -> None:
            raise TimeoutError

        monkeypatch.setattr(cloakbrowser, "_sleep", timeout)
        with pytest.raises(JobMarketFetchError, match="browser fetch failed"):
            await _fetcher().fetch("https://example.test/jobs")

    async def test_an_expected_wait_polls_until_ready(self, monkeypatch: pytest.MonkeyPatch):
        replies = _success_replies()
        # First two readiness polls say loading; the third says ready, then the
        # HTML read and the tab close follow under the next request ids.
        replies[8] = {"id": 6, "result": {"result": {"value": "loading"}}}
        replies.insert(8, {"id": 5, "result": {"result": {"value": "loading"}}})
        replies[10] = {"id": 7, "result": {"result": {"value": "ready"}}}
        replies[11] = {"id": 8, "result": {"result": {"value": _PAGE_HTML}}}
        replies.append({"id": 9, "result": {}})
        sleeps: list[float] = []

        async def fake_sleep(seconds: float) -> None:
            sleeps.append(seconds)

        _http(monkeypatch, FakeResponse(200, {"webSocketDebuggerUrl": "ws://cloak/b"}), [])
        _ws(monkeypatch, replies, [])
        monkeypatch.setattr(cloakbrowser, "_sleep", fake_sleep)
        assert await _fetcher().fetch("https://example.test/jobs") == _PAGE_HTML
        assert sleeps == [cloakbrowser.POLL_SECONDS, cloakbrowser.POLL_SECONDS]

    async def test_an_evaluate_reply_without_a_result_object_counts_as_loading(
        self, monkeypatch: pytest.MonkeyPatch
    ):
        replies = _success_replies()
        replies[7] = {"id": 5, "result": {"result": "not a dict"}}
        _http(monkeypatch, FakeResponse(200, {"webSocketDebuggerUrl": "ws://cloak/b"}), [])
        _ws(monkeypatch, replies, [])
        assert await _fetcher().fetch("https://example.test/jobs") == _PAGE_HTML


class TestFromSettings:
    def test_unconfigured_sidecar_is_refused_with_the_setting_name(
        self, monkeypatch: pytest.MonkeyPatch
    ):
        monkeypatch.setattr(settings, "JOB_MARKET_CLOAKBROWSER_CDP_URL", None)
        with pytest.raises(ConfigurationError, match="JOB_MARKET_CLOAKBROWSER_CDP_URL"):
            CloakBrowserFetcher.from_settings()

    async def test_configured_settings_reach_the_request(self, monkeypatch: pytest.MonkeyPatch):
        monkeypatch.setattr(settings, "JOB_MARKET_CLOAKBROWSER_CDP_URL", "http://cloak:9333")
        monkeypatch.setattr(settings, "JOB_MARKET_FINGERPRINT_SEED", 77)
        monkeypatch.setattr(settings, "JOB_MARKET_PROXY_URL", "http://proxy.test:8080")
        monkeypatch.setattr(settings, "JOB_MARKET_NAV_TIMEOUT_SECONDS", 12.0)
        seen_urls: list[str] = []
        connected: list[dict[str, Any]] = []
        _http(monkeypatch, FakeResponse(200, {"webSocketDebuggerUrl": "ws://cloak/b"}), seen_urls)
        _ws(monkeypatch, _success_replies(), [], connected)

        fetcher = CloakBrowserFetcher.from_settings()
        assert await fetcher.fetch("https://example.test/jobs") == _PAGE_HTML
        assert "fingerprint=77" in seen_urls[0]
        assert "proxy=http%3A%2F%2Fproxy.test%3A8080" in seen_urls[0]
        assert connected[0]["open_timeout"] == 12.0
