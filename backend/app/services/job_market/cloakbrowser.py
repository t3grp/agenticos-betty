"""Read a page through the CloakBrowser CDP sidecar.

CloakBrowser (`cloakhq/cloakbrowser cloakserve`) is a CDP multiplexer in front
of a patched stealth Chromium: each ``fingerprint`` seed gets its own browser
profile, timezone, locale and optional residential proxy. Its ``/json/version``
endpoint launches that browser and rewrites ``webSocketDebuggerUrl`` to route
through the multiplexer, so the backend only needs an HTTP GET and a WebSocket
- the CDP calls here are the handful a listing read needs, not a browser
automation dependency.
"""

import asyncio
import json
from contextlib import suppress
from typing import Any, Protocol
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import httpx
from websockets.asyncio.client import ClientConnection, connect
from websockets.exceptions import WebSocketException

from app.core.config import settings
from app.core.exceptions import ConfigurationError, ExternalServiceError

DEFAULT_TIMEZONE = "Asia/Singapore"
DEFAULT_LOCALE = "en-SG"
POLL_SECONDS = 0.25
# Module attribute so tests can keep the wait loop instant.
_sleep = asyncio.sleep
_LOADED = (
    "location.href.startsWith('chrome-error://') ? 'error' : "
    "(document.readyState === 'complete' && location.href !== 'about:blank' "
    "? 'ready' : 'loading')"
)


class JobMarketFetchError(ExternalServiceError):
    """The browser or the board's page could not be reached or read."""

    message = "The job board page could not be fetched"
    code = "JOB_MARKET_FETCH_FAILED"


class JobMarketFetcher(Protocol):
    """What the service needs from anything that can return a page's HTML."""

    async def fetch(self, url: str) -> str: ...


def version_url(
    cdp_url: str,
    *,
    fingerprint_seed: int,
    timezone: str = DEFAULT_TIMEZONE,
    locale: str = DEFAULT_LOCALE,
    proxy_url: str | None = None,
) -> str:
    """The multiplexer's ``/json/version`` URL with this collection's fingerprint.

    CloakBrowser reads these query parameters from ``/json/version``; the URL it
    returns already carries the same seed, so the WebSocket call needs no extra
    routing.
    """

    parts = urlsplit(cdp_url)
    query = dict(parse_qsl(parts.query))
    query.update(
        {
            "fingerprint": str(fingerprint_seed),
            "timezone": timezone,
            "locale": locale,
        }
    )
    if proxy_url:
        query["proxy"] = proxy_url
    path = parts.path.rstrip("/") + "/json/version"
    return urlunsplit((parts.scheme, parts.netloc, path, urlencode(query), ""))


class _Cdp:
    """One browser-level CDP WebSocket, with flat session commands."""

    def __init__(self, socket: ClientConnection) -> None:
        self._socket = socket
        self._next_id = 0

    async def call(
        self,
        method: str,
        params: dict[str, Any] | None = None,
        *,
        session_id: str | None = None,
    ) -> dict[str, Any]:
        self._next_id += 1
        request_id = self._next_id
        message: dict[str, Any] = {"id": request_id, "method": method, "params": params or {}}
        if session_id is not None:
            message["sessionId"] = session_id
        await self._socket.send(json.dumps(message))
        while True:
            raw = await self._socket.recv()
            try:
                reply: Any = json.loads(raw)
            except json.JSONDecodeError:
                continue
            if not isinstance(reply, dict) or reply.get("id") != request_id:
                continue
            if "error" in reply:
                error = reply["error"]
                detail = error.get("message") if isinstance(error, dict) else str(error)
                raise JobMarketFetchError(
                    f"The browser refused {method}: {detail}", details={"method": method}
                )
            result = reply.get("result")
            return result if isinstance(result, dict) else {}


class CloakBrowserFetcher:
    """Fetches one URL per call in a fresh tab of this deployment's seed browser."""

    def __init__(
        self,
        *,
        cdp_url: str,
        fingerprint_seed: int,
        proxy_url: str | None = None,
        timeout_seconds: float = 45.0,
        timezone: str = DEFAULT_TIMEZONE,
        locale: str = DEFAULT_LOCALE,
    ) -> None:
        self._version_url = version_url(
            cdp_url,
            fingerprint_seed=fingerprint_seed,
            timezone=timezone,
            locale=locale,
            proxy_url=proxy_url,
        )
        self._timeout = timeout_seconds

    @classmethod
    def from_settings(cls) -> CloakBrowserFetcher:
        cdp_url = settings.JOB_MARKET_CLOAKBROWSER_CDP_URL
        if not cdp_url:
            raise ConfigurationError(
                "Job market extraction needs JOB_MARKET_CLOAKBROWSER_CDP_URL pointing at "
                "the CloakBrowser CDP sidecar, for example http://cloakbrowser:9222."
            )
        return cls(
            cdp_url=cdp_url,
            fingerprint_seed=settings.JOB_MARKET_FINGERPRINT_SEED,
            proxy_url=settings.JOB_MARKET_PROXY_URL,
            timeout_seconds=settings.JOB_MARKET_NAV_TIMEOUT_SECONDS,
        )

    async def fetch(self, url: str) -> str:
        try:
            async with asyncio.timeout(self._timeout):
                socket_url = await self._browser_socket_url()
                async with connect(socket_url, max_size=None, open_timeout=self._timeout) as socket:
                    return await self._read_page(_Cdp(socket), url)
        except JobMarketFetchError:
            raise
        except (
            httpx.HTTPError,
            OSError,
            TimeoutError,
            WebSocketException,
            json.JSONDecodeError,
        ) as exc:
            raise JobMarketFetchError(f"The browser fetch failed: {exc}") from exc

    async def _browser_socket_url(self) -> str:
        async with httpx.AsyncClient(timeout=self._timeout) as client:
            response = await client.get(self._version_url)
        if response.status_code != 200:
            raise JobMarketFetchError(
                f"CloakBrowser's CDP endpoint answered {response.status_code}",
                details={"status": response.status_code},
            )
        try:
            data = response.json()
        except ValueError as exc:
            raise JobMarketFetchError("CloakBrowser's CDP version endpoint was not JSON") from exc
        socket_url = data.get("webSocketDebuggerUrl") if isinstance(data, dict) else None
        if not isinstance(socket_url, str) or not socket_url:
            raise JobMarketFetchError(
                "CloakBrowser's CDP version endpoint returned no webSocketDebuggerUrl"
            )
        return socket_url

    async def _read_page(self, cdp: _Cdp, url: str) -> str:
        target = await cdp.call("Target.createTarget", {"url": "about:blank"})
        target_id = target.get("targetId")
        if not isinstance(target_id, str) or not target_id:
            raise JobMarketFetchError("CloakBrowser did not open a tab")
        try:
            attached = await cdp.call(
                "Target.attachToTarget", {"targetId": target_id, "flatten": True}
            )
            session_id = attached.get("sessionId")
            if not isinstance(session_id, str) or not session_id:
                raise JobMarketFetchError("CloakBrowser did not attach to the tab")
            await cdp.call("Page.enable", {}, session_id=session_id)
            await cdp.call("Page.navigate", {"url": url}, session_id=session_id)
            await self._wait_until_loaded(cdp, session_id)
            evaluated = await cdp.call(
                "Runtime.evaluate",
                {"expression": "document.documentElement.outerHTML", "returnByValue": True},
                session_id=session_id,
            )
            remote = evaluated.get("result")
            html = remote.get("value") if isinstance(remote, dict) else None
            if not isinstance(html, str) or not html:
                raise JobMarketFetchError("CloakBrowser returned an empty page")
            return html
        finally:
            with suppress(Exception):
                await cdp.call("Target.closeTarget", {"targetId": target_id})

    async def _wait_until_loaded(self, cdp: _Cdp, session_id: str) -> None:
        while True:
            evaluated = await cdp.call(
                "Runtime.evaluate",
                {"expression": _LOADED, "returnByValue": True},
                session_id=session_id,
            )
            remote = evaluated.get("result")
            state = remote.get("value") if isinstance(remote, dict) else None
            if state == "ready":
                return
            if state == "error":
                raise JobMarketFetchError("The browser could not load the job board page")
            await _sleep(POLL_SECONDS)
