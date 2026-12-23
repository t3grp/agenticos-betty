"""Betty Phase 3 - Firecrawl provider (default-off, public data only).

Firecrawl is an optional provider behind the market-intelligence registry.
BEE (Scrapling/Patchright/Playwright) is retained unchanged for job sources.
No client, person, payroll or compensation data may be sent to Firecrawl
cloud (US residency, zero-retention Enterprise-only). Key from env/secure
store only, never in code. Agents draft; named owners sign off.
"""

import hashlib
import logging
import os
import re
from collections.abc import Mapping
from dataclasses import dataclass
from enum import Enum
from typing import TYPE_CHECKING
from urllib.parse import urlparse

if TYPE_CHECKING:
    import httpx

logger = logging.getLogger(__name__)

ENABLED_ENV = "BETTY_PHASE3_FIRECRAWL_ENABLED"
API_KEY_ENV = "FIRECRAWL_API_KEY"
# Firecrawl cloud scrape endpoint (docs.firecrawl.dev): POST {url, formats}
# with a Bearer key; the page markdown returns at data.markdown.
API_URL = "https://api.firecrawl.dev/v2/scrape"
MAX_MARKDOWN_CHARS = 50_000
BLOCKED_HOSTS = frozenset(
    {"linkedin.com", "indeed.com", "glassdoor.com", "jobstreet.com", "seek.com", "glints.com"}
)
FORBIDDEN_TERMS = frozenset({"payroll", "compensation", "salary", "person_name", "email"})


class ProviderKind(Enum):
    BEE = "bee"
    FIRECRAWL = "firecrawl"


class TermsGate(Enum):
    CLEARED = "cleared"
    UNKNOWN = "unknown"
    PROHIBITED = "prohibited"


@dataclass(frozen=True)
class ProviderSource:
    source_id: str
    provider: ProviderKind
    url: str
    terms: TermsGate
    robots_allowed: bool
    public_data_only: bool = True
    owner_role: str = "TP&O"
    tier: int = 2

    def __post_init__(self) -> None:
        if self.tier not in (1, 2, 3):
            raise ValueError("tier in 1..3 required")
        if not self.public_data_only:
            raise ValueError("firecrawl provider is public-data only")


@dataclass(frozen=True)
class ProviderResult:
    source_id: str
    provider: ProviderKind
    markdown: str
    provenance: str
    confidence: float
    synthetic: bool = True


def firecrawl_enabled(env: Mapping[str, str] | None = None) -> bool:
    values: Mapping[str, str] = os.environ if env is None else env
    return values.get(ENABLED_ENV) == "1" and bool(values.get(API_KEY_ENV))


def _host_blocked(host: str) -> bool:
    return any(host == blocked or host.endswith(f".{blocked}") for blocked in BLOCKED_HOSTS)


def gate(source: ProviderSource) -> str | None:
    """Return block reason, or None if cleared. Terms/robots first."""
    parsed = urlparse(source.url)
    host = (parsed.hostname or "").removeprefix("www.")
    if parsed.scheme != "https" or not host:
        return "only https public URLs may be scraped"
    if source.provider is ProviderKind.FIRECRAWL and _host_blocked(host):
        return f"{host} barred for firecrawl: terms/robots, use BEE or official feed"
    if source.terms is not TermsGate.CLEARED:
        return f"terms {source.terms.value}: blocked from real load, synthetic only"
    if not source.robots_allowed:
        return "robots disallowed"
    return None


def confidence(source: ProviderSource, extract_ok: bool) -> float:
    base = {1: 0.9, 2: 0.75, 3: 0.55}[source.tier]
    return round(base if extract_ok else base / 2, 3)


def synthetic_scrape(source: ProviderSource) -> ProviderResult:
    """Synthetic stand-in. Real call only when enabled + key in env."""
    reason = gate(source)
    if reason:
        raise ValueError(reason)
    return ProviderResult(
        source_id=source.source_id,
        provider=source.provider,
        markdown="# synthetic public page\nSAP skills demand signal (synthetic).",
        provenance=f"synthetic:{source.provider.value}:{source.url}",
        confidence=confidence(source, True),
    )


def _refuse_forbidden(payload_text: str) -> None:
    bad = FORBIDDEN_TERMS.intersection(re.split(r"[^a-z_]+", payload_text.lower()))
    if bad:
        raise ValueError(f"forbidden data for cloud provider: {sorted(bad)}")


def status(env: Mapping[str, str] | None = None) -> dict[str, object]:
    """Configuration shape only: the key value is never echoed."""
    values: Mapping[str, str] = os.environ if env is None else env
    return {
        "enabled": firecrawl_enabled(values),
        "enable_env": ENABLED_ENV,
        "api_key_env": API_KEY_ENV,
        "api_key_configured": bool(values.get(API_KEY_ENV)),
        "api_url": API_URL,
        "public_data_only": True,
        "blocked_hosts": sorted(BLOCKED_HOSTS),
        "terms_gate": "cleared terms + robots_allowed required before any live call",
        "synthetic_fallback": True,
        "live_call_verified": False,
        "owner_sign_off_required": True,
    }


def scrape(source: ProviderSource, payload_text: str = "") -> ProviderResult:
    """Synchronous entry: synthetic stand-in unless live is configured.

    The live call is async (`scrape_live`); a sync caller with live
    configured is told so instead of silently getting synthetic data
    dressed as real.
    """
    _refuse_forbidden(payload_text)
    if source.provider is ProviderKind.BEE:
        raise NotImplementedError("BEE provider unchanged: use existing BEE extractor")
    if not firecrawl_enabled():
        return synthetic_scrape(source)
    raise RuntimeError("live firecrawl call is async: use scrape_live")


async def scrape_live(
    source: ProviderSource,
    payload_text: str = "",
    *,
    env: Mapping[str, str] | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
) -> ProviderResult:
    """One live Firecrawl scrape, or the labelled synthetic stand-in.

    Gate order: forbidden-field refusal, BEE refusal, terms/robots/host
    gate, then default-off env + key. Only a cleared public https URL
    reaches Firecrawl cloud, and only the URL is sent - never caller
    payload text. Vendor errors raise with the status/type only; vendor
    text (which can echo the URL or key) is never propagated.
    """
    _refuse_forbidden(payload_text)
    if source.provider is ProviderKind.BEE:
        raise NotImplementedError("BEE provider unchanged: use existing BEE extractor")
    reason = gate(source)
    if reason:
        raise ValueError(reason)
    values: Mapping[str, str] = os.environ if env is None else env
    if not firecrawl_enabled(values):
        return synthetic_scrape(source)
    import httpx  # lazy: provider module stays importable without the stack

    async with httpx.AsyncClient(
        timeout=60.0,
        transport=transport,
        follow_redirects=False,
    ) as client:
        response = await client.post(
            API_URL,
            headers={"Authorization": f"Bearer {values[API_KEY_ENV]}"},
            json={"url": source.url, "formats": ["markdown"], "onlyMainContent": True},
        )
    if response.status_code != 200:
        raise RuntimeError(f"firecrawl scrape failed: HTTP {response.status_code}")
    try:
        payload = response.json()
        markdown = str(payload["data"]["markdown"])[:MAX_MARKDOWN_CHARS]
    except (KeyError, TypeError, ValueError) as exc:
        raise RuntimeError(f"firecrawl scrape failed: {type(exc).__name__}") from exc
    if not markdown.strip():
        raise RuntimeError("firecrawl scrape failed: empty markdown")
    digest = hashlib.sha256(markdown.encode("utf-8")).hexdigest()
    return ProviderResult(
        source_id=source.source_id,
        provider=source.provider,
        markdown=markdown,
        provenance=f"firecrawl:{source.url}:sha256={digest}",
        confidence=confidence(source, True),
        synthetic=False,
    )


def synthetic_example() -> ProviderResult:
    src = ProviderSource(
        "syn-public-careers",
        ProviderKind.FIRECRAWL,
        "https://example.com/careers",
        TermsGate.CLEARED,
        robots_allowed=True,
    )
    return scrape(src)


if __name__ == "__main__":
    result = synthetic_example()
    assert result.synthetic and result.confidence > 0
    blocked = ProviderSource(
        "syn-linkedin",
        ProviderKind.FIRECRAWL,
        "https://www.linkedin.com/jobs",
        TermsGate.CLEARED,
        True,
    )
    assert gate(blocked) is not None
    logger.info("firecrawl provider synthetic ok confidence=%s", result.confidence)
