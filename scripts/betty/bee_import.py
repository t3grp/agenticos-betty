#!/usr/bin/env python3
"""Import the BEE Wave 1 sources into AgenticOS Tables as "Betty · bee_*" (issue #219).

    python scripts/betty/bee_import.py --fixtures DIR            # dry run (the default): plan only
    BEE_API_URL=... BEE_API_TOKEN=... python scripts/betty/bee_import.py --live
    BETTYOS_API_URL=... BETTYOS_TOKEN=... BEE_API_URL=... BEE_API_TOKEN=... \\
        python scripts/betty/bee_import.py --live --no-dry-run   # writes; not run in #219

Needs `pyyaml`. Reads BEE's read API v2 (`GET /v2/catalog`, then each dataset/market page with the
catalog's `permission_snapshot` and `expected_revision`). Nothing is written in dry run.

- Wave 1 only: `bee_tables.yaml` lists the 17 approved, persist bindings. A record whose binding is
  not on that list is filtered out and counted. A record that mixes listed and unlisted bindings,
  or an allowlisted source that is not persist and approved, discards the whole candidate.
- Every page is validated against the catalog manifest (revision, total, export, permission
  snapshot, cursor). Partial pages and count mismatches discard the candidate.
- Stage: the whole traversal is validated in memory first. Nothing is written until every
  dataset and market is complete.
- A BEE 409 (`revision_changed`, `permission_changed`, `permission_expired`, `source_changed`,
  `review_changed`, `generation_changed`) or 503 inventory code discards the candidate. The prior
  revision stays active.
- Promote: rows are upserted by key (`<content_revision>|<table>|<market>|<record_key>`), so a
  rerun updates in place and creates no duplicates. The pointer row in `Betty · bee_sync_runs` is
  written last, and dashboards read only rows of the pointer's revision. Old revisions are not
  deleted here; pruning needs the delete endpoint and is a follow-up.
"""

import argparse
import hashlib
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, Protocol

import yaml

DEFAULT_YAML = Path(__file__).with_name("bee_tables.yaml")
WAVE1_SIZE = 17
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


class Discard(Exception):
    """The candidate is incomplete or inconsistent. Nothing is written; the prior revision stays."""

    def __init__(self, code: str, message: str = ""):
        super().__init__(f"{code}: {message}" if message else code)
        self.code = code


class BeeError(Exception):
    def __init__(self, status: int, code: str):
        super().__init__(f"{status} {code}")
        self.status, self.code = status, code


class WriteError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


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
    require_persist_approved: bool

    def columns(self, provenance: tuple[str, ...]) -> list[tuple[str, str]]:
        return [(p, PROVENANCE_TYPES[p]) for p in provenance] + [
            (f.name, f.type) for f in self.fields
        ]


@dataclass(frozen=True)
class Config:
    prefix: str
    markets: tuple[str, ...]
    allowlist: frozenset[str]
    provenance: tuple[str, ...]
    tables: tuple[TableSpec, ...]

    def table(self, name: str) -> TableSpec:
        return next(t for t in self.tables if t.name == name)


def load_config(path: Path) -> Config:
    raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    if raw.get("version") != 1:
        raise ValueError(f"{path}: unsupported version {raw.get('version')!r}")
    allowlist = tuple(raw["allowlist"])
    if len(allowlist) != WAVE1_SIZE or len(set(allowlist)) != WAVE1_SIZE:
        raise ValueError(f"allowlist must hold exactly {WAVE1_SIZE} distinct bindings")
    markets = tuple(raw["markets"])
    for binding in allowlist:
        if binding.split(":", 1)[0] not in markets:
            raise ValueError(f"binding {binding} is outside the configured markets")
    provenance = tuple(raw["provenance"])
    if set(provenance) != set(PROVENANCE_TYPES):
        raise ValueError("provenance list must match the columns required by issue #219")
    denied = set(raw["denied_datasets"])
    tables = tuple(_table(t) for t in raw["tables"])
    names = [t.name for t in tables]
    if len(set(names)) != len(names) or "bee_sync_runs" not in names:
        raise ValueError("table names must be unique and include bee_sync_runs")
    datasets = [t.dataset for t in tables if t.dataset]
    if datasets[:1] != ["sources"]:
        raise ValueError("the sources dataset must be the first BEE table (legal_status lookups)")
    if denied & set(datasets):
        raise ValueError(f"denied datasets requested: {sorted(denied & set(datasets))}")
    for table in tables:
        for col in (f.name for f in table.fields):
            if any(word in col.casefold() for word in FORBIDDEN_WORDS):
                raise ValueError(f"{table.name}.{col} is a free-text column that is not imported")
    return Config(raw["prefix"], markets, frozenset(allowlist), provenance, tables)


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
        require_persist_approved=bool(raw.get("require_persist_approved", False)),
    )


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

    def catalog(self) -> dict[str, Any]:
        return json.loads((self.root / "catalog.json").read_text(encoding="utf-8"))

    def page(
        self,
        dataset: str,
        market: str,
        snapshot: str,
        expected_revision: str,
        cursor: str | None,
    ) -> dict[str, Any]:
        self.requests.append((dataset, market))
        entries = json.loads(
            (self.root / "pages" / f"{dataset}.{market}.json").read_text(encoding="utf-8")
        )
        index = 0 if cursor is None else int(cursor.removeprefix("p"))
        if index >= len(entries):
            raise BeeError(400, "invalid_cursor")
        entry = entries[index]
        if entry["status"] != 200:
            raise BeeError(entry["status"], entry["error"])
        return entry["body"]


class BeeLive:
    """BEE read API v2 over the private path. Not exercised in #219 (see the plan, D2 and D3)."""

    def __init__(self, base: str, token: str, timeout: float = 60.0):
        self.base = base.rstrip("/")
        self.token = token
        self.timeout = timeout

    def _get(self, path: str, params: dict[str, Any]) -> dict[str, Any]:
        url = f"{self.base}{path}?{urllib.parse.urlencode(params)}"
        req = urllib.request.Request(  # noqa: S310 - operator-set BEE_API_URL, not user input
            url, headers={"Authorization": f"Bearer {self.token}", "Accept": "application/json"}
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as res:  # noqa: S310 - as above
                return json.loads(res.read())
        except urllib.error.HTTPError as exc:
            code = "http_error"
            try:
                code = json.loads(exc.read()).get("error", code)
            except (ValueError, AttributeError):
                pass
            raise BeeError(exc.code, code) from None
        except (urllib.error.URLError, OSError):
            raise BeeError(0, "network_error") from None

    def catalog(self) -> dict[str, Any]:
        return self._get("/v2/catalog", {})

    def page(
        self,
        dataset: str,
        market: str,
        snapshot: str,
        expected_revision: str,
        cursor: str | None,
    ) -> dict[str, Any]:
        params: dict[str, Any] = {
            "market": market,
            "limit": PAGE_LIMIT,
            "permission_snapshot": snapshot,
            "expected_revision": expected_revision,
        }
        if cursor is not None:
            params["cursor"] = cursor  # the query name for the opaque cursor is unverified
        return self._get(f"/v2/datasets/{dataset}", params)


@dataclass
class TableRows:
    rows: list[dict[str, Any]] = field(default_factory=list)  # {"external_id", "values"}
    records: int = 0
    filtered: int = 0


@dataclass
class Candidate:
    revision: str
    export_id: str
    exported_at: str
    tables: dict[str, TableRows]


@dataclass
class Outcome:
    status: str  # planned | promoted | discarded | failed
    code: str = ""
    revision: str = ""
    counts: dict[str, dict[str, int]] = field(default_factory=dict)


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
        raise Discard("catalog_invalid", f"{what} is not a timestamp")
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        raise Discard("catalog_invalid", f"{what} is not a timestamp") from None
    if parsed.tzinfo is None:
        raise Discard("catalog_invalid", f"{what} has no timezone")
    return parsed


def check_catalog(catalog: dict[str, Any], now: datetime) -> dict[tuple[str, str], dict[str, Any]]:
    """Validate the catalog envelope and return the manifest keyed by (dataset, market)."""
    if not str(catalog.get("schema_version", "")).startswith("2."):
        raise Discard("catalog_invalid", "schema_version is not 2.x")
    if catalog.get("publication_policy") != "governed_inventory":
        raise Discard("catalog_invalid", "publication_policy")
    if catalog.get("pagination") != "restart_on_revision_change":
        raise Discard("catalog_invalid", "pagination")
    if catalog.get("policy_version") != "1":
        raise Discard("policy_mismatch", "policy_version")
    for name in ("content_revision", "export_id", "permission_snapshot", "permission_revision"):
        if not isinstance(catalog.get(name), str) or not catalog[name]:
            raise Discard("catalog_invalid", f"missing {name}")
    exported = _parse_time(catalog.get("exported_at"), "exported_at")
    observed = _parse_time(catalog.get("permission_observed_at"), "permission_observed_at")
    if now - exported > MAX_EXPORT_AGE:
        raise Discard("inventory_stale", "export older than 48 hours")
    if now - observed > MAX_PERMISSION_AGE:
        raise Discard("permission_expired", "permission observed more than 24 hours ago")
    manifest = {(d["name"], d["market"]): d for d in catalog.get("datasets", [])}
    if len(manifest) != len(catalog.get("datasets", [])):
        raise Discard("catalog_invalid", "duplicate dataset and market in manifest")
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
    if not isinstance(total, int) or total < 0:
        raise Discard("catalog_invalid", f"{dataset}/{market} total")
    records: list[dict[str, Any]] = []
    cursor: str | None = None
    while True:
        try:
            page = source.page(dataset, market, catalog["permission_snapshot"], revision, cursor)
        except BeeError as exc:
            if exc.code in DISCARD_CODES or exc.status == 503:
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
    page: dict[str, Any],
    catalog: dict[str, Any],
    dataset: str,
    market: str,
    revision: str,
    total: int,
) -> None:
    if not str(page.get("schema_version", "")).startswith("2."):
        raise Discard("page_mismatch", "schema_version")
    if page.get("dataset") != dataset or page.get("market") != market:
        raise Discard("page_mismatch", f"{dataset}/{market} identity")
    if page.get("revision") != revision:
        raise Discard("revision_mismatch", f"{dataset}/{market}")
    if page.get("total_records") != total:
        raise Discard("count_mismatch", f"{dataset}/{market} total")
    for name in ("export_id", "exported_at", "permission_snapshot", "permission_revision"):
        if page.get(name) != catalog[name]:
            raise Discard("page_mismatch", f"{dataset}/{market} {name}")
    if page.get("policy_version") != catalog.get("policy_version"):
        raise Discard("page_mismatch", "policy_version")
    if not isinstance(page.get("records"), list):
        raise Discard("page_mismatch", "records is not a list")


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
        if not isinstance(value, int) or isinstance(value, bool):
            raise Discard("field_type", name)
        return value
    if ftype == "datetime":
        _parse_time(value, name)
        return value
    raise Discard("field_type", name)


def stage(source: BeeSource, cfg: Config, now: datetime) -> Candidate:
    catalog = source.catalog()
    manifest = check_catalog(catalog, now)
    observed = catalog["permission_observed_at"]
    revision = catalog["content_revision"]
    legal: dict[str, str] = {}
    tables: dict[str, TableRows] = {}
    for spec in cfg.tables:
        if spec.dataset is None:
            continue
        out = TableRows()
        for market in cfg.markets:
            for rec in traverse(source, catalog, manifest, spec.dataset, market):
                out.records += 1
                row = _build_row(spec, cfg, rec, market, catalog, observed, legal)
                if row is None:
                    out.filtered += 1
                    continue
                row, keys = row
                out.rows.append(row)
                if spec.name == "bee_sources":
                    for key in keys:
                        legal[key] = row["values"]["legal_status"]
        tables[spec.name] = out
        if spec.name == "bee_sources":
            missing = sorted(cfg.allowlist - set(legal))
            if missing:
                raise Discard("allowlist_missing", f"no source record for {missing}")
    return Candidate(revision, catalog["export_id"], catalog["exported_at"], tables)


def _build_row(
    spec: TableSpec,
    cfg: Config,
    rec: dict[str, Any],
    market: str,
    catalog: dict[str, Any],
    observed: str,
    legal: dict[str, str],
) -> tuple[dict[str, Any], list[str]] | None:
    keys = rec.get("source_keys")
    if not isinstance(keys, list) or not keys or not all(isinstance(k, str) for k in keys):
        raise Discard("unbound_record", str(rec.get("record_key")))
    inside = [k for k in keys if k in cfg.allowlist]
    if not inside:
        return None
    if len(inside) != len(keys):
        raise Discard("mixed_bindings", str(rec.get("record_key")))
    for key in keys:
        if key.split(":", 1)[0] != market or rec.get("market") != market:
            raise Discard("market_mismatch", key)
    if spec.filter_field is not None:
        if _need(rec, spec.filter_field, spec.name) != spec.filter_value:
            return None
    values: dict[str, Any] = {}
    if spec.require_persist_approved:
        if not (
            rec.get("mode") == "persist"
            and rec.get("enabled") is True
            and rec.get("legal_status") == "approved"
        ):
            raise Discard("policy_mismatch", ";".join(keys))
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
    values["fetched_at"] = observed if spec.fetched_at_from_permission else _need(
        rec, "fetched_at", spec.name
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
    return row, keys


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
    export_id: str,
    exported_at: str,
    revision: str,
) -> dict[str, Any]:
    """A bee_sync_runs row: a run log entry, or the pointer row (sync_id "pointer")."""
    values: dict[str, Any] = {
        "binding_key": "WAVE1",
        "source_permission": "not_applicable",
        "legal_status": "not_applicable",
        "review_state": "not_applicable",
        "collection_state": "not_applicable",
        "export_id": export_id,
        "exported_at": exported_at,
        "content_revision": revision,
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
    writer: Writer | None, outcome: Outcome, now: datetime, run_id: str, export: tuple[str, str]
) -> None:
    if writer is None:
        return
    writer.upsert(
        "bee_sync_runs",
        [
            _log_row(
                f"run-{run_id}",
                outcome.status,
                outcome.code,
                outcome.counts,
                now,
                export[0] or "none",
                export[1] or now.isoformat(),
                outcome.revision or "none",
            )
        ],
    )


def publish(cand: Candidate, cfg: Config, writer: Writer, now: datetime, run_id: str) -> Outcome:
    """Write the data rows, then move the pointer. A failed write keeps the old pointer."""
    counts: dict[str, dict[str, int]] = {}
    writer.ensure_tables(cfg)
    status, code = "failed", ""
    try:
        for name, out in cand.tables.items():
            res = writer.upsert(name, out.rows)
            counts[name] = {
                "created": res.created,
                "updated": res.updated,
                "unchanged": res.unchanged,
            }
            if res.failed:
                raise WriteError(f"write_failed:{name}")
        writer.upsert(
            "bee_sync_runs",
            [
                _log_row(
                    POINTER_ID,
                    "active",
                    "",
                    {"revision": cand.revision},
                    now,
                    cand.export_id,
                    cand.exported_at,
                    cand.revision,
                )
            ],
        )
        status = "promoted"
    except WriteError as exc:
        code = exc.code
    outcome = Outcome(status, code, cand.revision, counts)
    _log_outcome(writer, outcome, now, run_id, (cand.export_id, cand.exported_at))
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
        _log_outcome(writer, outcome, now, run_id, ("", ""))
        return outcome
    except BeeError as exc:
        status = "discarded" if exc.code in DISCARD_CODES else "failed"
        outcome = Outcome(status, exc.code)
        _log_outcome(writer, outcome, now, run_id, ("", ""))
        return outcome
    if writer is None:
        counts = {
            name: {"rows": len(out.rows), "filtered": out.filtered, "records": out.records}
            for name, out in cand.tables.items()
        }
        return Outcome("planned", "", cand.revision, counts)
    return publish(cand, cfg, writer, now, run_id)


class BettyTables:
    """AgenticOS Tables API, the way import_dashboard_tables.py uses it. Not run in #219."""

    def __init__(self, base: str, token: str):
        self.base = base.rstrip("/") + "/api/v1"
        self.token = token
        self.ids: dict[str, tuple[str, dict[str, str]]] = {}

    def _call(self, method: str, path: str, body: Any = None) -> Any:
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(  # noqa: S310 - operator-set BETTYOS_API_URL, not user input
            self.base + path,
            data=data,
            method=method,
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=120) as res:  # noqa: S310 - as above
                raw = res.read()
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as exc:
            code = "HTTP_ERROR"
            try:
                code = json.loads(exc.read()).get("error", {}).get("code", code)
            except (ValueError, AttributeError):
                pass
            raise WriteError(code) from None
        except (urllib.error.URLError, OSError):
            raise WriteError("NETWORK_ERROR") from None

    def ensure_tables(self, cfg: Config) -> None:
        for spec in cfg.tables:
            label = cfg.prefix + spec.name
            columns = spec.columns(cfg.provenance)
            query = urllib.parse.urlencode({"q": label, "limit": 100})
            found = self._call("GET", "/tables?" + query)
            match = next((t for t in found["items"] if t["name"] == label), None)
            if match is None:
                created = self._call(
                    "POST",
                    "/tables",
                    {
                        "name": label,
                        "description": "Imported from BEE read API v2 (issue #219)",
                        "visibility": "org",
                        "columns": [{"label": c, "type": t} for c, t in columns],
                    },
                )
                table_id, cols = created["id"], created["columns"]
            else:
                table_id = match["id"]
                cols = self._call("GET", f"/tables/{table_id}")["columns"]
            by_label = {c["label"]: c["id"] for c in cols if not c.get("archived")}
            missing = [c for c, _ in columns if c not in by_label]
            if missing:
                raise WriteError(f"COLUMNS_MISSING:{spec.name}")
            self.ids[spec.name] = (table_id, {c: by_label[c] for c, _ in columns})

    def upsert(self, table: str, rows: list[dict[str, Any]]) -> UpsertResult:
        table_id, col_ids = self.ids[table]
        res = UpsertResult()
        for start in range(0, len(rows), BATCH):
            batch = rows[start : start + BATCH]
            body = {
                "records": [
                    {
                        "external_id": r["external_id"],
                        "values": {col_ids[k]: v for k, v in r["values"].items() if v is not None},
                    }
                    for r in batch
                ],
                "update_existing": True,
            }
            out = self._call("POST", f"/tables/{table_id}/records/batch", body)
            res.created += out["created"]
            res.updated += out.get("updated", 0)
            res.failed += len(out["failed"])
            updated = out.get("updated", 0)
            res.unchanged += len(batch) - out["created"] - updated - len(out["failed"])
        return res


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--yaml", type=Path, default=DEFAULT_YAML)
    source_group = parser.add_mutually_exclusive_group(required=True)
    source_group.add_argument("--fixtures", type=Path, help="recorded BEE responses (synthetic)")
    source_group.add_argument(
        "--live", action="store_true", help="pull BEE_API_URL (not run in #219)"
    )
    parser.add_argument(
        "--dry-run",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="plan only; nothing is written (default). --no-dry-run writes to BettyOS.",
    )
    args = parser.parse_args(argv)
    cfg = load_config(args.yaml)
    if args.fixtures is not None:
        source: BeeSource = FixtureBee(args.fixtures)
    else:
        base, token = os.environ.get("BEE_API_URL"), os.environ.get("BEE_API_TOKEN")
        if not base or not token:
            parser.error("--live needs BEE_API_URL and BEE_API_TOKEN")
        source = BeeLive(base, token)
    writer: Writer | None = None
    if not args.dry_run:
        base, token = os.environ.get("BETTYOS_API_URL"), os.environ.get("BETTYOS_TOKEN")
        if not base or not token:
            parser.error("--no-dry-run needs BETTYOS_API_URL and BETTYOS_TOKEN")
        writer = BettyTables(base, token)
    outcome = run(source, cfg, writer, datetime.now(UTC), uuid.uuid4().hex)
    summary = {
        "mode": "dry_run" if args.dry_run else "write",
        "status": outcome.status,
        "code": outcome.code,
        "revision": outcome.revision,
        "bindings": len(cfg.allowlist),
        "counts": outcome.counts,
    }
    print(json.dumps(summary, indent=2, sort_keys=True))
    return 0 if outcome.status in ("planned", "promoted") else 1


if __name__ == "__main__":
    sys.exit(main())
