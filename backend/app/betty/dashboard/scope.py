"""Country and sector scope parsing, ported from betty-next (src/contracts/country.ts, scope.ts)."""

COUNTRY_CODES = ("SG", "TH", "MY", "ID")
DEFAULT_COUNTRY = "SG"
SECTOR_SCOPES = ("all", "hps", "mnc", "big")


def parse_country_code(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    code = value.strip().upper()
    return code if code in COUNTRY_CODES else None


def normalize_country_filter(value: str | None) -> str:
    """No value means the default country; an unknown value is an error (HTTP 400)."""
    if value is None:
        return DEFAULT_COUNTRY
    country = parse_country_code(value)
    if country is None:
        raise ValueError(f"Invalid country filter: {value}")
    return country


def normalize_sector_scope(value: str | None) -> str:
    match (value or "").strip().lower():
        case "hps" | "hmps":
            return "hps"
        case "mnc":
            return "mnc"
        case "big":
            return "big"
        case _:
            return "all"


def sector_entitlement_key(sector: str) -> str:
    return "HMPS" if sector == "hps" else sector.upper()
