"""Module envelope, readiness and Singapore compatibility provenance.

Ported from betty-next (lib/betty/dashboard-runtime.ts, src/contracts/country-module.ts).
Only the bootstrap module (M2) is wired today; the tables below are the entries the
other module endpoints will need.
"""

from datetime import UTC, datetime
from typing import Any

from app.betty.dashboard.scope import parse_country_code

COUNTRY_MODULE_BY_ENVELOPE = {
    "bootstrap": "M2",
    "m1": "M1",
    "landscape": "M2",
    "skills": "M3",
    "market": "M4",
    "atp": "M5",
    "action": "M6",
    "m7": "M7",
}


def build_country_module_readiness(
    country: str, module: str, sections: list[dict[str, Any]]
) -> dict[str, Any]:
    out = []
    for section in sections:
        row_count = (
            0
            if section["scope"] == "sg-only" and country != "SG"
            else max(0, int(section["rowCount"]))
        )
        out.append({**section, "rowCount": row_count, "state": "active" if row_count > 0 else "pending"})
    active = sum(1 for s in out if s["state"] == "active")
    state = "pending" if active == 0 else "complete" if active == len(out) else "partial"
    return {"module": module, "country": country, "moduleState": state, "sections": out}


def _singapore_compatibility_provenance(
    module: str, readiness: dict[str, Any] | None
) -> dict[str, Any] | None:
    country_module = COUNTRY_MODULE_BY_ENVELOPE.get(module)
    if (
        not country_module
        or readiness is None
        or readiness["country"] != "SG"
        or readiness["module"] != country_module
        or readiness["moduleState"] == "pending"
    ):
        return None
    row_count = sum(max(0, s["rowCount"]) for s in readiness["sections"])
    return {
        "countryCode": "SG",
        "module": country_module,
        "batchId": f"sg-compatibility-{country_module.lower()}-v1",
        "sourceFileName": "singapore-approved-compatibility-baseline",
        "sourceSystem": "betty-sg-compatibility-adapter",
        "asOfDate": "approved-baseline",
        "provenancePathId": f"compatibility:SG:{country_module}:v1",
        "sourceIdentity": f"betty:sg-compatibility:{country_module}",
        "notionPageId": "sg-approved-compatibility-baseline",
        "notionStatus": "Final",
        "checksum": country_module[1:].rjust(2, "0") + "0" * 62,
        "rowCount": row_count,
        "derivationVersion": "sg-compatibility-v1",
        "activationState": "active" if row_count > 0 else "pending",
        "sectionScope": "all",
    }


def module_envelope(
    module: str,
    data: Any,
    country: str | None,
    source: str = "live",
    readiness: dict[str, Any] | None = None,
) -> dict[str, Any]:
    normalized = None if country is None else parse_country_code(country)
    if country is not None and normalized is None:
        raise ValueError("module_envelope requires a validated country code")
    meta: dict[str, Any] = {
        "country": normalized,
        "generatedAt": datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "source": source,
    }
    if readiness is not None:
        meta["readiness"] = readiness
    if normalized == "SG" and source != "pending":
        provenance = _singapore_compatibility_provenance(module, readiness)
        if provenance is not None:
            meta["provenance"] = provenance
    return {"module": module, "data": data, "meta": meta}
