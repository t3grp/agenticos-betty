"""Dashboard layout profiles: default, merge and sanitize rules.

Port of betty-next lib/betty/dashboard-profile.ts. The chart registry
(`chart_registry.json`) is betty-next's `BETTY_DASHBOARD_CHART_REGISTRY` exported verbatim
(78 charts across m1-m9); regenerate it when betty-next adds a chart.
"""

import json
from functools import cache
from pathlib import Path
from typing import Any

SCHEMA_VERSION = "dashboard-layout-v1"
GRID_COLUMNS = 12
DEFAULT_PROFILE_NAME = "Executive profile"
MODULE_IDS = ("m1", "m2", "m3", "m4", "m5", "m6", "m7", "m8", "m9")


@cache
def chart_registry() -> list[dict[str, Any]]:
    return json.loads((Path(__file__).parent / "chart_registry.json").read_text())


def definitions_for_module(module_id: str) -> list[dict[str, Any]]:
    return [d for d in chart_registry() if d["moduleId"] == module_id]


def _clean_text(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


def _plain_record(value: Any) -> dict[str, Any]:
    return dict(value) if isinstance(value, dict) else {}


def _int_in_range(value: Any, low: int, high: int, label: str) -> int:
    # JS Number.isInteger accepts 3.0; bool is not a number there.
    if isinstance(value, bool) or not isinstance(value, int | float) or value != int(value):
        raise ValueError(f"Dashboard layout {label} must be between {low} and {high}.")
    n = int(value)
    if n < low or n > high:
        raise ValueError(f"Dashboard layout {label} must be between {low} and {high}.")
    return n


def _definition_to_item(definition: dict[str, Any]) -> dict[str, Any]:
    return {
        "chartId": definition["chartId"],
        "title": definition["title"],
        "description": definition["description"],
        "visible": definition.get("defaultHidden") is not True,
        "config": {},
        **definition["defaultLayout"],
    }


def build_default_profile(
    actor_identifier: str, module_id: str, profile_name: str = DEFAULT_PROFILE_NAME
) -> dict[str, Any]:
    return {
        "schemaVersion": SCHEMA_VERSION,
        "actorIdentifier": actor_identifier,
        "profileName": profile_name,
        "moduleId": module_id,
        "layoutItems": [_definition_to_item(d) for d in definitions_for_module(module_id)],
    }


def sanitize_profile(profile: dict[str, Any]) -> dict[str, Any]:
    if profile.get("schemaVersion") != SCHEMA_VERSION:
        raise ValueError("Dashboard profile schema version is not supported.")
    if not _clean_text(profile.get("actorIdentifier")):
        raise ValueError("Dashboard profile actor identifier is required.")
    if not _clean_text(profile.get("profileName")):
        raise ValueError("Dashboard profile name is required.")
    by_id = {d["chartId"]: d for d in chart_registry()}
    seen: set[str] = set()
    items = []
    for item in profile.get("layoutItems") or []:
        chart_id = item.get("chartId") if isinstance(item, dict) else None
        definition = by_id.get(chart_id)
        if definition is None:
            raise ValueError(f"Dashboard chart {chart_id} is not registered.")
        if definition["moduleId"] != profile.get("moduleId"):
            raise ValueError(f"Dashboard chart {chart_id} does not belong to module {profile.get('moduleId')}.")
        if chart_id in seen:
            raise ValueError(f"Dashboard chart {chart_id} appears more than once.")
        seen.add(chart_id)
        x = _int_in_range(item.get("x"), 0, GRID_COLUMNS - 1, "x")
        y = _int_in_range(item.get("y"), 0, 2000, "y")
        w = _int_in_range(item.get("w"), 1, GRID_COLUMNS, "w")
        h = _int_in_range(item.get("h"), 2, 80, "h")
        if x + w > GRID_COLUMNS:
            raise ValueError(f"Dashboard chart {chart_id} must stay within the 12-column grid.")
        items.append(
            {
                "chartId": chart_id,
                "x": x,
                "y": y,
                "w": w,
                "h": h,
                "title": _clean_text(item.get("title")) or definition["title"],
                "description": _clean_text(item.get("description")) or definition["description"],
                "visible": item.get("visible") is not False,
                "config": _plain_record(item.get("config")),
            }
        )
    return {
        "schemaVersion": SCHEMA_VERSION,
        "actorIdentifier": _clean_text(profile["actorIdentifier"]),
        "profileName": _clean_text(profile["profileName"]) or DEFAULT_PROFILE_NAME,
        "moduleId": profile.get("moduleId"),
        "layoutItems": items,
    }


def merge_profile_with_registry(profile: dict[str, Any]) -> dict[str, Any]:
    """Drop charts the registry no longer has, append new ones at their default slot."""
    definitions = definitions_for_module(profile["moduleId"])
    by_id = {d["chartId"]: d for d in definitions}
    seen: set[str] = set()
    merged = []
    for item in profile.get("layoutItems") or []:
        definition = by_id.get(item.get("chartId"))
        if definition is None or item["chartId"] in seen:
            continue
        seen.add(item["chartId"])
        merged.append(
            {
                **_definition_to_item(definition),
                **item,
                "title": _clean_text(item.get("title")) or definition["title"],
                "description": _clean_text(item.get("description")) or definition["description"],
                "visible": item.get("visible") is not False,
                "config": _plain_record(item.get("config")),
            }
        )
    merged.extend(_definition_to_item(d) for d in definitions if d["chartId"] not in seen)
    return sanitize_profile(
        {
            **profile,
            "schemaVersion": SCHEMA_VERSION,
            "profileName": _clean_text(profile.get("profileName")) or DEFAULT_PROFILE_NAME,
            "layoutItems": merged,
        }
    )
