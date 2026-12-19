"""Betty Phase 3 - Firecrawl provider (default-off, public data only).

Firecrawl is an optional provider behind the market-intelligence registry.
BEE (Scrapling/Patchright/Playwright) is retained unchanged for job sources.
No client, person, payroll or compensation data may be sent to Firecrawl
cloud (US residency, zero-retention Enterprise-only). Key from env/secure
store only, never in code. Agents draft; named owners sign off.
"""

import logging
import os
from collections.abc import Mapping
from dataclasses import dataclass
from enum import Enum
from urllib.parse import urlparse

logger = logging.getLogger(__name__)

ENABLED_ENV = "BETTY_PHASE3_FIRECRAWL_ENABLED"
API_KEY_ENV = "FIRECRAWL_API_KEY"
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


def gate(source: ProviderSource) -> str | None:
    """Return block reason, or None if cleared. Terms/robots first."""
    host = (urlparse(source.url).hostname or "").removeprefix("www.")
    if source.provider is ProviderKind.FIRECRAWL and host in BLOCKED_HOSTS:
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


def scrape(source: ProviderSource, payload_text: str = "") -> ProviderResult:
    bad = FORBIDDEN_TERMS.intersection(payload_text.lower().split())
    if bad:
        raise ValueError(f"forbidden data for cloud provider: {sorted(bad)}")
    if source.provider is ProviderKind.BEE:
        raise NotImplementedError("BEE provider unchanged: use existing BEE extractor")
    if not firecrawl_enabled():
        return synthetic_scrape(source)
    raise NotImplementedError("live firecrawl call wired via secure-store key at deploy")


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
