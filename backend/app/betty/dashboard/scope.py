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


def allowed_sector_scopes(industry_scopes: list[str]) -> list[str]:
    """Sectors a user's industry scopes cover (src/contracts/scope.ts `allowedSectorScopes`).

    betty-next also narrows this by NEXT_PUBLIC_BETTY_CUSTOMER_SECTORS; BettyOS has no such
    deployment setting, so every sector is a customer sector.
    """
    normalized = [s.strip().lower() for s in industry_scopes]
    if any(s in ("all", "*") for s in normalized):
        return list(SECTOR_SCOPES)
    found = {normalize_sector_scope(s) for s in industry_scopes}
    return [s for s in SECTOR_SCOPES if s != "all" and s in found]


def resolve_sector_scope(requested: str | None, industry_scopes: list[str]) -> str:
    """The sector to serve: the requested one if entitled, else the user's first sector."""
    sector = normalize_sector_scope(requested)
    allowed = allowed_sector_scopes(industry_scopes)
    if not allowed:
        raise ValueError("No sector scopes are available for this customer and user")
    return sector if "all" in allowed or sector in allowed else allowed[0]
