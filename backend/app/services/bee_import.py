"""BEE Wave 1 import core: validation, staging, promotion and the rows it writes.

Shared by scripts/betty/bee_import.py (the CLI) and the BettyOS workflow nodes. Pure: no network calls,
no env. The CLI keeps the live BEE client, the Tables writer and the env gates.
"""

import hashlib
import http.client
import json
import urllib.error
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, NoReturn, Protocol
from urllib.parse import urlsplit

import yaml

WAVE1_BINDINGS = frozenset(
    {
        "SG:dos_population",
        "SG:dos_employment_by_sector",
        "SG:mom_unemployment",
        "SG:mom_unemployment_education",
        "SG:mom_job_vacancies",
        "SG:mom_lfpr",
        "SG:mom_median_income",
        "SG:mom_retrenchments",
        "SG:worldbank_gdp",
        "SG:worldbank_tertiary_enrolment",
        "SG:worldbank_vulnerable_employment",
        "TH:worldbank_gdp",
        "TH:worldbank_population",
        "TH:worldbank_employment_ratio",
        "TH:worldbank_lfpr",
        "TH:worldbank_unemployment",
        "TH:worldbank_youth_unemployment",
    }
)
# The 13 datasets BEE v2 enumerates (docs/data-api.md). Only the three below are ever requested.
BEE_DATASETS = frozenset(
    {
        "source_sites",
        "sources",
        "runs",
        "payloads",
        "raw_records",
        "signals",
        "job_postings",
        "job_role_snapshots",
        "provenance",
        "validation_events",
        "emissions",
        "scraper_job_posts",
        "scraper_job_postings_history",
    }
)
IMPORTED_DATASETS = frozenset({"sources", "source_sites", "signals"})
MARKETS = frozenset({"SG", "TH"})
SITE_MARKET = "GLOBAL"  # BEE lists a site once, whichever countries use it
# Pinned in code so a --yaml change cannot alter what a table imports.
PINNED_FILTERS = {"signals": ("signal_type", "macro_observation")}  # keyed by BEE dataset
# A type filter that drops more than this share of a table's records discards the candidate.
MAX_TYPE_FILTERED_PERCENT = 10
PAGE_LIMIT = 100  # BEE v2 default page size; the importer asks for it explicitly
MAX_TEXT = 1_000  # the Tables text limit (MAX_TEXT in app/services/virtual_tables/types.py)
BATCH = 200  # MAX_BATCH in app/schemas/virtual_table.py
MAX_EXPORT_AGE = timedelta(seconds=172_800)  # BEE max_export_age_seconds
MAX_PERMISSION_AGE = timedelta(seconds=86_400)  # BEE max_permission_age_seconds
POINTER_ID = "pointer"
PROVENANCE_TYPES = {
    "binding_key": "text",
    "source_permission": "text",
    "legal_status": "text",
    "review_state": "text",
    "collection_state": "text",
    "export_id": "text",
    "exported_at": "datetime",
    "content_revision": "text",
    "permission_revision": "text",
    "policy_version": "text",
    "record_key": "text",
    "checksum_sha256": "text",
    "fetched_at": "datetime",
}
PROVENANCE_RECORD_FIELDS = ("source_permission", "review_state", "collection_state", "record_key")
COLUMN_TYPES = {"text", "long_text", "boolean", "integer", "datetime"}
# Words a column must never carry: they name job titles, employers, descriptions or raw capture.
FORBIDDEN_WORDS = (
    "title",
    "company",
    "description",
    "body",
    "raw",
    "requirement",
    "posting",
    "salary",
)
# BEE codes after which the candidate is discarded and the prior revision stays active.
DISCARD_CODES = frozenset(
    {
        "revision_changed",
        "permission_changed",
        "permission_expired",
        "source_changed",
        "review_changed",
        "generation_changed",
        "inventory_unavailable",
        "inventory_stale",
    }
)
PAGE_SHAPE: dict[str, tuple[type, ...]] = {
    "schema_version": (str,),
    "dataset": (str,),
    "market": (str,),
    "revision": (str,),
    "policy_version": (str,),
    "permission_revision": (str,),
    "permission_observed_at": (str,),
    "permission_snapshot": (str,),
    "export_id": (str,),
    "exported_at": (str,),
    "records": (list,),
    "total_records": (int,),
    "next_cursor": (str, type(None)),
}
CATALOG_TEXT = (
    "schema_version",
    "publication_policy",
    "pagination",
    "policy_version",
    "content_revision",
    "export_id",
    "exported_at",
    "permission_revision",
    "permission_observed_at",
    "permission_snapshot",
)


class Discard(Exception):
    """The candidate is incomplete or inconsistent. Nothing is written; the prior revision stays."""

    def __init__(self, code: str, message: str = ""):
        super().__init__(f"{code}: {message}" if message else code)
        self.code = code


class BeeError(Exception):
    """A failed BEE call. `status` 0 means no HTTP response (network, unreadable fixture)."""

    def __init__(self, status: int, code: str):
        super().__init__(f"{status} {code}")
        self.status, self.code = status, code


class WriteError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def _refuse(code: str) -> NoReturn:
    """Raise a write refusal. Called from inside publish's try, so the raise is not written there."""
    raise WriteError(code)


@dataclass(frozen=True)
class Field:
    name: str
    type: str
    optional: bool


@dataclass(frozen=True)
class TableSpec:
    name: str
    dataset: str | None
    fields: tuple[Field, ...]
    key: tuple[str, ...]
    filter_field: str | None
    filter_value: str | None
    legal_status_from_sources: bool
    fetched_at_from_permission: bool

    def columns(self, provenance: tuple[str, ...]) -> list[tuple[str, str]]:
        return [(p, PROVENANCE_TYPES[p]) for p in provenance] + [
            (f.name, f.type) for f in self.fields
        ]


@dataclass(frozen=True)
class Config:
    prefix: str
    markets: tuple[str, ...]
    provenance: tuple[str, ...]
    tables: tuple[TableSpec, ...]


# The canonical spec ships inside the backend package, so a deployed node never reads scripts/.
DEFAULT_SPEC = Path(__file__).with_name("bee_tables.yaml")


def load_config(path: Path) -> Config:
    """Read bee_tables.yaml and check it against the constants pinned in this file."""
    raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict) or raw.get("version") != 1:
        raise ValueError(f"{path}: unsupported version")
    allowlist = raw.get("allowlist")
    if not isinstance(allowlist, list) or len(allowlist) != len(set(allowlist)):
        raise ValueError("allowlist must be a list of distinct bindings")
    if frozenset(allowlist) != WAVE1_BINDINGS:
        raise ValueError("allowlist must be exactly the 17 Wave 1 bindings pinned in bee_import.py")
    markets = tuple(raw.get("markets") or ())
    if frozenset(markets) != MARKETS or len(markets) != len(MARKETS):
        raise ValueError("markets must be SG and TH")
    provenance = tuple(raw.get("provenance") or ())
    if set(provenance) != set(PROVENANCE_TYPES) or len(provenance) != len(PROVENANCE_TYPES):
        raise ValueError("provenance must list exactly the columns the importer writes")
    tables = tuple(_table(t) for t in raw.get("tables") or ())
    names = [t.name for t in tables]
    if len(set(names)) != len(names) or "bee_sync_runs" not in names:
        raise ValueError("table names must be unique and include bee_sync_runs")
    datasets = [t.dataset for t in tables if t.dataset]
    if datasets[:1] != ["sources"]:
        raise ValueError("the sources dataset must be the first BEE table (legal_status lookups)")
    if set(datasets) - IMPORTED_DATASETS:
        raise ValueError(f"table requests a dataset the importer may not import: {datasets}")
    for table in tables:
        pinned = PINNED_FILTERS.get(table.dataset or "")
        if pinned is not None and (table.filter_field, table.filter_value) != pinned:
            raise ValueError(f"{table.name} must keep the pinned {table.dataset} filter {pinned}")
        carries = table.filter_field is not None or any(
            f.name == "signal_type" for f in table.fields
        )
        if pinned is None and carries:
            raise ValueError(f"{table.name} carries signal_type or a filter without a pin")
        for col in (f.name for f in table.fields):
            if any(word in col.casefold() for word in FORBIDDEN_WORDS):
                raise ValueError(f"{table.name}.{col} is a free-text column that is not imported")
    return Config(raw.get("prefix", ""), markets, provenance, tables)


def _table(raw: dict[str, Any]) -> TableSpec:
    fields = tuple(
        Field(f["name"], f["type"], bool(f.get("optional", False))) for f in raw["fields"]
    )
    for f in fields:
        if f.type not in COLUMN_TYPES:
            raise ValueError(f"{raw['name']}.{f.name}: unknown type {f.type}")
    filt = raw.get("filter") or {}
    return TableSpec(
        name=raw["name"],
        dataset=raw.get("dataset"),
        fields=fields,
        key=tuple(raw["key"]),
        filter_field=filt.get("field"),
        filter_value=filt.get("equals"),
        legal_status_from_sources=raw.get("legal_status_from") == "sources",
        fetched_at_from_permission=raw.get("fetched_at_from") == "permission_observed_at",
    )


def check_base_url(url: str, name: str) -> str:
    """https only. http is allowed for localhost, for tests against a local fake server."""
    parts = urlsplit(url)
    if parts.scheme == "https" and parts.hostname:
        return url.rstrip("/")
    if parts.scheme == "http" and parts.hostname in ("localhost", "127.0.0.1"):
        return url.rstrip("/")
    raise ValueError(f"{name} must be https (http only for localhost)")


class BeeSource(Protocol):
    def catalog(self) -> dict[str, Any]: ...

    def page(
        self,
        dataset: str,
        market: str,
        snapshot: str,
        expected_revision: str,
        cursor: str | None,
    ) -> dict[str, Any]: ...


class FixtureBee:
    """Recorded BEE responses on disk: catalog.json and pages/<dataset>.<market>.json.

    A page file is a list of entries in traversal order: {"status": 200, "body": {...}} or
    {"status": 409, "error": "<code>"}. The cursor is "p<index>"; the importer must send back the
    `next_cursor` of the previous page, or the fixture refuses it.
    """

    def __init__(self, root: Path):
        self.root = root
        self.requests: list[tuple[str, str]] = []

    def _load(self, path: Path) -> Any:
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except OSError, ValueError:
            raise BeeError(0, "fixture_unreadable") from None

    def catalog(self) -> dict[str, Any]:
        doc = self._load(self.root / "catalog.json")
        if not isinstance(doc, dict):
            raise BeeError(0, "fixture_unreadable")
        return doc

    def page(
        self,
        dataset: str,
        market: str,
        snapshot: str,
        expected_revision: str,
        cursor: str | None,
    ) -> dict[str, Any]:
        if dataset not in IMPORTED_DATASETS:
            raise AssertionError(f"dataset {dataset} must never be requested")
        self.requests.append((dataset, market))
        entries = self._load(self.root / "pages" / f"{dataset}.{market}.json")
        if not isinstance(entries, list):
            raise BeeError(0, "fixture_unreadable")
        index = 0 if cursor is None else _cursor_index(cursor)
        if index >= len(entries) or not isinstance(entries[index], dict):
            raise BeeError(400, "invalid_cursor")
        entry = entries[index]
        if entry.get("status") != 200:
            raise BeeError(int(entry.get("status", 0)), str(entry.get("error", "")))
        body = entry.get("body")
        if not isinstance(body, dict):
            raise BeeError(200, "malformed_page")
        return body


def _cursor_index(cursor: str) -> int:
    if not cursor.startswith("p") or not cursor[1:].isdigit():
        raise BeeError(400, "invalid_cursor")
    return int(cursor[1:])


def _bee_error_code(exc: urllib.error.HTTPError) -> str:
    """The code of a failed BEE response. A redirect or unreadable body is a code, not a crash."""
    with exc:
        if 300 <= exc.code < 400:
            return "redirect_refused"
        try:
            raw = exc.read()
        except http.client.HTTPException, OSError:
            return "http_error"
    try:
        body = json.loads(raw)
    except ValueError:
        return "http_error"
    err = body.get("error") if isinstance(body, dict) else None
    return err if isinstance(err, str) and err else "http_error"


@dataclass
class TableRows:
    rows: list[dict[str, Any]] = field(default_factory=list)  # {"external_id", "values"}
    records: int = 0
    filtered: int = 0  # out of scope (not an allowlisted binding) or replaced by a newer version
    type_filtered: int = 0  # dropped by the table's type filter


@dataclass(frozen=True)
class Export:
    """The BEE export a candidate was staged from. Empty fields mean no export (a discard)."""

    export_id: str = ""
    exported_at: str = ""
    permission_revision: str = ""
    policy_version: str = ""


NO_EXPORT = Export()


@dataclass
class Candidate:
    revision: str
    export: Export
    tables: dict[str, TableRows]


@dataclass
class Outcome:
    status: str  # planned | promoted | discarded | failed
    code: str = ""
    revision: str = ""
    counts: dict[str, dict[str, int]] = field(default_factory=dict)
    log_written: bool = True


@dataclass
class UpsertResult:
    created: int = 0
    updated: int = 0
    unchanged: int = 0
    failed: int = 0


def canonical(obj: Any) -> str:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)


def _parse_time(value: Any, what: str) -> datetime:
    if not isinstance(value, str):
        raise Discard("malformed_catalog", f"{what} is not a timestamp")
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        raise Discard("malformed_catalog", f"{what} is not a timestamp") from None
    if parsed.tzinfo is None:
        raise Discard("malformed_catalog", f"{what} has no timezone")
    return parsed


def check_catalog(catalog: Any, now: datetime) -> dict[tuple[str, str], dict[str, Any]]:
    """Validate the catalog envelope and return the manifest keyed by (dataset, market)."""
    if not isinstance(catalog, dict):
        raise Discard("malformed_catalog", "catalog is not an object")
    for name in CATALOG_TEXT:
        if not isinstance(catalog.get(name), str) or not catalog[name]:
            raise Discard("malformed_catalog", f"catalog.{name}")
    if not catalog["schema_version"].startswith("2."):
        raise Discard("policy_mismatch", "schema_version is not 2.x")
    if catalog["publication_policy"] != "governed_inventory":
        raise Discard("policy_mismatch", "publication_policy")
    if catalog["pagination"] != "restart_on_revision_change":
        raise Discard("policy_mismatch", "pagination")
    if catalog["policy_version"] != "1":
        raise Discard("policy_mismatch", "policy_version")
    if now - _parse_time(catalog["exported_at"], "exported_at") > MAX_EXPORT_AGE:
        raise Discard("inventory_stale", "export older than 48 hours")
    observed = _parse_time(catalog["permission_observed_at"], "permission_observed_at")
    if now - observed > MAX_PERMISSION_AGE:
        raise Discard("permission_expired", "permission observed more than 24 hours ago")
    datasets = catalog.get("datasets")
    if not isinstance(datasets, list):
        raise Discard("malformed_catalog", "catalog.datasets is not a list")
    manifest: dict[tuple[str, str], dict[str, Any]] = {}
    for entry in datasets:
        if not isinstance(entry, dict):
            raise Discard("malformed_catalog", "manifest entry is not an object")
        name, revisions = entry.get("name"), entry.get("market_revisions")
        if not isinstance(name, str) or not isinstance(revisions, dict):
            raise Discard("malformed_catalog", "manifest entry name or market_revisions")
        if name not in BEE_DATASETS:
            raise Discard("manifest_unknown_dataset", name)
        for market, part in revisions.items():
            if not isinstance(part, dict):
                raise Discard("malformed_catalog", f"{name}/{market} is not an object")
            if not isinstance(part.get("revision"), str) or not part["revision"]:
                raise Discard("malformed_catalog", f"{name}/{market} revision")
            total = part.get("total_records")
            if type(total) is not int or total < 0:
                raise Discard("malformed_catalog", f"{name}/{market} total_records")
            if (name, market) in manifest:
                raise Discard("malformed_catalog", f"duplicate manifest entry {name}/{market}")
            manifest[(name, market)] = part
    return manifest


def traverse(
    source: BeeSource,
    catalog: dict[str, Any],
    manifest: dict[tuple[str, str], dict[str, Any]],
    dataset: str,
    market: str,
) -> list[dict[str, Any]]:
    """Every record of one dataset and market, validated page by page against the manifest."""
    entry = manifest.get((dataset, market))
    if entry is None:
        raise Discard("catalog_incomplete", f"{dataset}/{market} is not in the catalog")
    revision, total = entry["revision"], entry["total_records"]
    records: list[dict[str, Any]] = []
    cursor: str | None = None
    while True:
        try:
            page = source.page(dataset, market, catalog["permission_snapshot"], revision, cursor)
        except BeeError as exc:
            if exc.code in DISCARD_CODES or exc.code == "malformed_page" or exc.status == 503:
                raise Discard(exc.code, f"{dataset}/{market}") from None
            raise
        check_page(page, catalog, dataset, market, revision, total)
        page_records = page["records"]
        cursor = page["next_cursor"]
        if cursor is not None and len(page_records) != PAGE_LIMIT:
            raise Discard("partial_page", f"{dataset}/{market}: short page with a cursor")
        if len(page_records) > PAGE_LIMIT:
            raise Discard("partial_page", f"{dataset}/{market}: page over the limit")
        records.extend(page_records)
        if len(records) > total:
            raise Discard("count_mismatch", f"{dataset}/{market}: more rows than the manifest")
        if cursor is None:
            break
    if len(records) != total:
        raise Discard("partial_page", f"{dataset}/{market}: {len(records)} of {total} rows")
    keys = [r.get("record_key") for r in records]
    if len(set(keys)) != len(keys):
        raise Discard("duplicate_record", f"{dataset}/{market}")
    return records


def check_page(
    page: Any,
    catalog: dict[str, Any],
    dataset: str,
    market: str,
    revision: str,
    total: int,
) -> None:
    if not isinstance(page, dict):
        raise Discard("malformed_page", f"{dataset}/{market}: page is not an object")
    for name, types in PAGE_SHAPE.items():
        if name not in page:
            raise Discard("malformed_page", f"{dataset}/{market}: missing {name}")
        if type(page[name]) not in types:
            raise Discard("malformed_page", f"{dataset}/{market}: {name} has the wrong type")
    if any(not isinstance(r, dict) for r in page["records"]):
        raise Discard("malformed_page", f"{dataset}/{market}: a record is not an object")
    if not page["schema_version"].startswith("2."):
        raise Discard("malformed_page", "schema_version")
    if page["dataset"] != dataset or page["market"] != market:
        raise Discard("page_mismatch", f"{dataset}/{market} identity")
    if page["revision"] != revision:
        raise Discard("revision_mismatch", f"{dataset}/{market}")
    if page["total_records"] != total:
        raise Discard("count_mismatch", f"{dataset}/{market} total")
    for name in ("export_id", "exported_at", "permission_snapshot", "permission_revision"):
        if page[name] != catalog[name]:
            raise Discard("page_mismatch", f"{dataset}/{market} {name}")
    if page["policy_version"] != catalog["policy_version"]:
        raise Discard("page_mismatch", "policy_version")


def _value(name: str, value: Any, ftype: str) -> Any:
    if ftype in ("text", "long_text"):
        if isinstance(value, (dict, list)):
            value = canonical(value)
        if not isinstance(value, str):
            raise Discard("field_type", name)
        if len(value) > MAX_TEXT:
            raise Discard("field_too_long", name)
        return value
    if ftype == "boolean":
        if not isinstance(value, bool):
            raise Discard("field_type", name)
        return value
    if ftype == "integer":
        if type(value) is not int:
            raise Discard("field_type", name)
        return value
    if ftype == "datetime":
        _parse_time(value, name)
        return value
    raise Discard("field_type", name)


def _object(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def read_record(
    dataset: str, rec: dict[str, Any], site_bindings: dict[str, list[str]]
) -> dict[str, Any]:
    """One BEE v2 record with the nested values the spec names lifted to the top level.

    A value BEE does not carry is lifted as None, so the checks in _build_row refuse the record.
    """
    if dataset == "sources":
        # BEE publishes the reviewed file and the running database. Only what both say counts.
        config, stored = _object(rec.get("configuration")), _object(rec.get("database"))
        return {
            **rec,
            **{
                name: config.get(name) if config.get(name) == stored.get(name) else None
                for name in ("mode", "enabled", "legal_status")
            },
        }
    if dataset == "source_sites":
        # A site names no binding itself. Its bindings are the Wave 1 sources that collect from it.
        return {**rec, "source_keys": site_bindings.get(str(rec.get("site_key")), [])}
    labels, dimensions = _object(rec.get("labels")), _object(rec.get("dimensions"))
    return {
        **rec,
        "indicator": labels.get("indicator"),
        "period": labels.get("period"),
        "unit": labels.get("unit") or None,
        "value": dimensions.get("value"),
        "dimensions": {k: v for k, v in dimensions.items() if k != "value"} or None,
    }


def latest_versions(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """BEE keeps every published version of a figure. Only the newest one is current."""

    def versioned(rec: dict[str, Any]) -> bool:
        return isinstance(rec.get("natural_key"), str) and type(rec.get("version")) is int

    newest: dict[str, int] = {}
    for rec in filter(versioned, records):
        newest[rec["natural_key"]] = max(rec["version"], newest.get(rec["natural_key"], 0))
    return [r for r in records if not versioned(r) or r["version"] == newest[r["natural_key"]]]


@dataclass(frozen=True)
class Built:
    row: dict[str, Any] | None  # None: dropped by the table's type filter
    keys: list[str]  # the record's allowlisted bindings; empty when the record is out of scope


def stage(source: BeeSource, cfg: Config, now: datetime) -> Candidate:
    catalog = source.catalog()
    manifest = check_catalog(catalog, now)
    export = Export(
        export_id=catalog["export_id"],
        exported_at=catalog["exported_at"],
        permission_revision=catalog["permission_revision"],
        policy_version=catalog["policy_version"],
    )
    observed = catalog["permission_observed_at"]
    legal: dict[str, str] = {}
    site_bindings: dict[str, list[str]] = {}
    tables: dict[str, TableRows] = {}
    for spec in cfg.tables:
        if spec.dataset is None:
            continue
        out = TableRows()
        seen: set[str] = set()
        kept: set[str] = set()
        for market in (SITE_MARKET,) if spec.dataset == "source_sites" else cfg.markets:
            records = traverse(source, catalog, manifest, spec.dataset, market)
            current = latest_versions(records)
            out.records += len(records)
            out.filtered += len(records) - len(current)
            for raw in current:
                rec = read_record(spec.dataset, raw, site_bindings)
                built = _build_row(spec, cfg, rec, market, catalog, observed, legal)
                if not built.keys:
                    out.filtered += 1
                    continue
                seen.update(built.keys)
                if built.row is None:
                    out.type_filtered += 1
                    continue
                kept.update(built.keys)
                out.rows.append(built.row)
                if spec.dataset == "sources":
                    for key in built.keys:
                        legal[key] = built.row["values"]["legal_status"]
                        site_bindings.setdefault(str(rec.get("source_name")), []).append(key)
        silent = sorted(seen - kept)
        if silent:
            raise Discard("filter_empty", f"{spec.name}: records but no rows for {silent}")
        in_scope = out.records - out.filtered
        if out.type_filtered * 100 > in_scope * MAX_TYPE_FILTERED_PERCENT:
            raise Discard(
                "filter_fraction", f"{spec.name}: {out.type_filtered} of {in_scope} in scope"
            )
        tables[spec.name] = out
        if spec.dataset == "sources":
            missing = sorted(WAVE1_BINDINGS - set(legal))
            if missing:
                raise Discard("allowlist_missing", f"no source record for {missing}")
    return Candidate(catalog["content_revision"], export, tables)


def _build_row(
    spec: TableSpec,
    cfg: Config,
    rec: dict[str, Any],
    market: str,
    catalog: dict[str, Any],
    observed: str,
    legal: dict[str, str],
) -> Built:
    keys = rec.get("source_keys")
    if keys == [] and (
        spec.dataset == "source_sites"
        or (spec.dataset == "signals" and rec.get("signal_type") == "job_posting")
    ):
        return Built(None, [])  # a site no Wave 1 source uses, or a job ad: never imported
    if not isinstance(keys, list) or not keys or not all(isinstance(k, str) for k in keys):
        raise Discard("unbound_record", str(rec.get("record_key")))
    inside = [k for k in keys if k in WAVE1_BINDINGS]
    if not inside:
        return Built(None, [])
    if len(inside) != len(keys):
        raise Discard("mixed_bindings", str(rec.get("record_key")))
    for key in keys:
        own = market if spec.dataset == "source_sites" else key.split(":", 1)[0]
        if own != market or rec.get("market") != market:
            raise Discard("market_mismatch", key)
    # The policy gate is code, not YAML: a Wave 1 source must be persist and approved.
    if spec.dataset == "sources" and not (
        rec.get("mode") == "persist"
        and rec.get("enabled") is True
        and rec.get("legal_status") == "approved"
    ):
        raise Discard("policy_mismatch", ";".join(keys))
    if (
        spec.filter_field is not None
        and _need(rec, spec.filter_field, spec.name) != spec.filter_value
    ):
        return Built(None, keys)
    values: dict[str, Any] = {}
    if spec.legal_status_from_sources:
        statuses = {legal.get(k) for k in keys}
        if len(statuses) != 1 or None in statuses:
            raise Discard("unindexed_binding", ";".join(keys))
        legal_status = statuses.pop()
    else:
        legal_status = _need(rec, "legal_status", spec.name)
    for name in PROVENANCE_RECORD_FIELDS:
        values[name] = _need(rec, name, spec.name)
    values["binding_key"] = ";".join(sorted(keys))
    values["legal_status"] = legal_status
    values["export_id"] = catalog["export_id"]
    values["exported_at"] = catalog["exported_at"]
    values["content_revision"] = catalog["content_revision"]
    values["permission_revision"] = catalog["permission_revision"]
    values["policy_version"] = catalog["policy_version"]
    values["fetched_at"] = (
        observed if spec.fetched_at_from_permission else _need(rec, "fetched_at", spec.name)
    )
    for f in spec.fields:
        if rec.get(f.name) is None:
            if not f.optional:
                raise Discard("missing_field", f"{spec.name}.{f.name}")
            values[f.name] = None
            continue
        values[f.name] = _value(f.name, rec[f.name], f.type)
    for name in cfg.provenance:
        if name in values:
            _value(name, values[name], PROVENANCE_TYPES[name])
    values["checksum_sha256"] = hashlib.sha256(canonical(values).encode()).hexdigest()
    key = "|".join(str(_need(rec, k, spec.name)) for k in spec.key)
    row = {
        "external_id": f"{catalog['content_revision']}|{spec.name}|{market}|{key}",
        "values": {c: values[c] for c, _ in spec.columns(cfg.provenance)},
    }
    return Built(row, keys)


def _need(rec: dict[str, Any], name: str, table: str) -> Any:
    if name not in rec or rec[name] is None:
        raise Discard("missing_field", f"{table}.{name}")
    return rec[name]


class Writer(Protocol):
    def ensure_tables(self, cfg: Config) -> None: ...

    def upsert(self, table: str, rows: list[dict[str, Any]]) -> UpsertResult: ...


def _log_row(
    sync_id: str,
    status: str,
    error_code: str,
    counts: dict[str, Any],
    now: datetime,
    export: Export,
    revision: str,
) -> dict[str, Any]:
    """A bee_sync_runs row: a run log entry, or the pointer row (sync_id "pointer")."""
    values: dict[str, Any] = {
        "binding_key": "WAVE1",
        "source_permission": "not_applicable",
        "legal_status": "not_applicable",
        "review_state": "not_applicable",
        "collection_state": "not_applicable",
        "export_id": export.export_id or "none",
        "exported_at": export.exported_at or now.isoformat(),
        "content_revision": revision or "none",
        "permission_revision": export.permission_revision or "none",
        "policy_version": export.policy_version or "none",
        "record_key": sync_id,
        "fetched_at": now.isoformat(),
        "sync_id": sync_id,
        "status": status,
        "error_code": error_code or None,
        "counts": canonical(counts),
        "started_at": now.isoformat(),
    }
    values["checksum_sha256"] = hashlib.sha256(canonical(values).encode()).hexdigest()
    return {"external_id": sync_id, "values": values}


def _log_outcome(
    writer: Writer | None,
    cfg: Config,
    outcome: Outcome,
    now: datetime,
    run_id: str,
    export: Export,
) -> bool:
    """Write the run's log row. Returns False if the log write failed; the run then exits 1."""
    if writer is None:
        return True
    row = _log_row(
        f"run-{run_id}",
        outcome.status,
        outcome.code,
        outcome.counts,
        now,
        export,
        outcome.revision,
    )
    try:
        writer.ensure_tables(cfg)  # a discard reaches here before any data table was created
        res = writer.upsert("bee_sync_runs", [row])
    except WriteError:
        return False
    return res.failed == 0


def publish(cand: Candidate, cfg: Config, writer: Writer, now: datetime, run_id: str) -> Outcome:
    """Write the data rows, then move the pointer. Any refused record keeps the old pointer."""
    counts: dict[str, dict[str, int]] = {}
    status, code = "failed", ""
    try:
        writer.ensure_tables(cfg)
        for name, out in cand.tables.items():
            res = writer.upsert(name, out.rows)
            counts[name] = {
                "created": res.created,
                "updated": res.updated,
                "unchanged": res.unchanged,
            }
            if res.failed:
                _refuse(f"write_failed:{name}")
        pointer = writer.upsert(
            "bee_sync_runs",
            [
                _log_row(
                    POINTER_ID,
                    "active",
                    "",
                    {"revision": cand.revision},
                    now,
                    cand.export,
                    cand.revision,
                )
            ],
        )
        if pointer.failed:
            _refuse("pointer_refused")
        status = "promoted"
    except WriteError as exc:
        code = exc.code
    outcome = Outcome(status, code, cand.revision, counts)
    outcome.log_written = _log_outcome(writer, cfg, outcome, now, run_id, cand.export)
    return outcome


def run(
    source: BeeSource,
    cfg: Config,
    writer: Writer | None,
    now: datetime,
    run_id: str,
) -> Outcome:
    """Stage a candidate. With no writer this is a dry run: the plan only, nothing written."""
    try:
        cand = stage(source, cfg, now)
    except Discard as exc:
        outcome = Outcome("discarded", exc.code)
    except BeeError as exc:
        status = "discarded" if exc.code in DISCARD_CODES or exc.status == 503 else "failed"
        outcome = Outcome(status, exc.code)
    else:
        if writer is None:
            counts = {
                name: {
                    "rows": len(out.rows),
                    "filtered": out.filtered,
                    "type_filtered": out.type_filtered,
                    "records": out.records,
                }
                for name, out in cand.tables.items()
            }
            return Outcome("planned", "", cand.revision, counts)
        return publish(cand, cfg, writer, now, run_id)
    outcome.log_written = _log_outcome(writer, cfg, outcome, now, run_id, NO_EXPORT)
    return outcome
