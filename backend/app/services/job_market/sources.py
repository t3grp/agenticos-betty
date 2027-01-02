"""The job boards the extractor knows, and where their Singapore listings live."""

from dataclasses import dataclass

from app.core.config import settings


@dataclass(frozen=True)
class SourceDefinition:
    """One job board: its stable key, display label and the setting holding its URL."""

    key: str
    label: str
    url_setting: str

    @property
    def listing_url(self) -> str:
        return str(getattr(settings, self.url_setting))


GLASSDOOR = SourceDefinition(
    key="glassdoor", label="Glassdoor", url_setting="JOB_MARKET_GLASSDOOR_URL"
)
LINKEDIN = SourceDefinition(key="linkedin", label="LinkedIn", url_setting="JOB_MARKET_LINKEDIN_URL")

SOURCES: dict[str, SourceDefinition] = {source.key: source for source in (GLASSDOOR, LINKEDIN)}


def source_definition(key: str) -> SourceDefinition | None:
    """The definition for `key`, or ``None`` for a source this build does not know."""

    return SOURCES.get(key)
