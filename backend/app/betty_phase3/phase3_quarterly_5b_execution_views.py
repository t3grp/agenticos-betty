"""Quarterly 5B execution views. Synthetic data only, stdlib only.

Spec: betty-docs/phase3/phase3-quarterly-5b-execution-views.md
Channel labels, quarter grain and thresholds are configuration (workshop
decisions pending); defaults are synthetic placeholders. Views are read-only
over a snapshot: building a view never mutates its inputs. Agents draft
views; named owners sign off commitments elsewhere -- nothing here commits
headcount, budget, or channel assignment.
"""

import csv
import io
import itertools
import json
import logging
import re
from dataclasses import dataclass, field
from statistics import median

logger = logging.getLogger(__name__)

CHANNELS = ("build", "buy", "borrow", "bot", "bridge")  # TBD: canonical 5B labels
_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
_QUARTER_RE = re.compile(r"^\d{4}Q[1-4]$")
ROLE_STATUSES = ("open", "filled", "cancelled")


def _check_month(month: str) -> None:
    if not isinstance(month, str) or not _MONTH_RE.match(month):
        raise ValueError(f"invalid month {month!r}, expected YYYY-MM")


def quarter_of(month: str, fiscal_offset: int = 0) -> str:
    """Calendar quarter label, shifted by fiscal_offset months if configured."""
    _check_month(month)
    if not 0 <= fiscal_offset <= 11:
        raise ValueError("fiscal_offset must be 0..11")
    y, m = int(month[:4]), int(month[5:7]) - fiscal_offset
    if m <= 0:
        m += 12
        y -= 1
    return f"{y}Q{(m - 1) // 3 + 1}"


@dataclass(frozen=True)
class ViewConfig:
    channels: tuple = CHANNELS
    quarter_grain: str = "calendar"  # calendar|fiscal (workshop decision)
    fiscal_offset_months: int = 0
    amber_pct: float = 15.0
    red_pct: float = 30.0
    stale_ageing_days: int = 60
    small_cell_min_roles: int = 3
    mix_tolerance: float = 0.001
    owner_role: str = "role:planning-lead"

    def __post_init__(self):
        if self.quarter_grain not in ("calendar", "fiscal"):
            raise ValueError("quarter_grain must be calendar|fiscal")
        if not self.channels or len(set(self.channels)) != len(self.channels):
            raise ValueError("channels must be non-empty and unique")
        if not 0 < self.amber_pct < self.red_pct:
            raise ValueError("require 0 < amber_pct < red_pct")

    @property
    def fiscal_offset(self) -> int:
        return self.fiscal_offset_months if self.quarter_grain == "fiscal" else 0


@dataclass(frozen=True)
class AmbitionLine:
    account_id: str
    rp: str
    skill_id: str
    month: str
    demand_fte: float
    delivery_mix: dict  # channel -> share, must sum to 1.0 +/- tolerance
    spine_line_id: str = ""  # Option B surrogate, stored from day one


@dataclass(frozen=True)
class AtpLine:
    rp: str
    skill_id: str
    month: str
    atp_fte: float
    official: bool  # official_submission_flag; draft never counts as committed


@dataclass(frozen=True)
class Role:
    role_id: str
    account_id: str
    rp: str
    skill_id: str
    month: str
    channel: str
    ageing_days: int
    status: str  # open|filled|cancelled


@dataclass(frozen=True)
class BookedRecord:
    role_id: str
    source_channel: str
    start_month: str  # YYYY-MM; person_ref is dropped, never rendered


@dataclass
class View:
    config: ViewConfig = field(default_factory=ViewConfig)
    as_of: str = ""
    source_extract_date: str = ""
    snapshot_label: str = "draft"  # signed-off | draft (explicitly labelled)
    exceptions_list: list = field(default_factory=list)

    # Back-compat convenience used by the scaffold.
    @property
    def channels(self) -> tuple:
        return self.config.channels

    @property
    def exceptions(self) -> list:
        return self.exceptions_list

    def _exc(self, code, ref, detail, fte=0.0):
        self.exceptions_list.append(
            {
                "reason_code": code,
                "ref": ref,
                "detail": detail,
                "fte": round(fte, 3),
                "owner_role": self.config.owner_role,
            }
        )

    def _in_quarter(self, month, quarter):
        return quarter_of(month, self.config.fiscal_offset) == quarter

    def build(self, ambition, atp, roles, quarter, booked=(), rp=None):
        """One row per quarter x rp x skill_id x channel, variance desc.

        ATP has no channel grain, so it lands in an explicit 'unallocated'
        channel row per rp/skill rather than an invented channel split.
        """
        if not _QUARTER_RE.match(quarter or ""):
            raise ValueError(f"invalid quarter {quarter!r}, expected YYYYQn")
        if self.snapshot_label not in ("signed-off", "draft"):
            raise ValueError("snapshot_label must be signed-off|draft")
        self.exceptions_list = []
        rows = {}

        def row(rp_, skill, ch):
            return rows.setdefault(
                (rp_, skill, ch),
                {
                    "quarter": quarter,
                    "rp": rp_,
                    "skill_id": skill,
                    "channel": ch,
                    "planned_fte": 0.0,
                    "atp_fte": 0.0,
                    "draft_atp_fte": 0.0,
                    "open_roles": 0,
                    "booked_fte": 0.0,
                    "unmatched_fte": 0.0,
                    "role_count": 0,
                    "_ageing": [],
                },
            )

        for a in ambition:
            _check_month(a.month)
            if a.demand_fte < 0:
                raise ValueError(f"negative demand_fte on {a.account_id}")
            if not self._in_quarter(a.month, quarter) or (rp and a.rp != rp):
                continue
            if abs(sum(a.delivery_mix.values()) - 1.0) > self.config.mix_tolerance:
                self._exc("BAD_DELIVERY_MIX", a.account_id, a.skill_id, a.demand_fte)
                row(a.rp, a.skill_id, "unallocated")["unmatched_fte"] += a.demand_fte
                continue
            for ch in sorted(a.delivery_mix):
                share = a.delivery_mix[ch]
                if share < 0:
                    raise ValueError(f"negative delivery_mix share on {a.account_id}")
                if ch not in self.config.channels:
                    self._exc("UNKNOWN_CHANNEL", a.account_id, ch, a.demand_fte * share)
                    row(a.rp, a.skill_id, "unallocated")["unmatched_fte"] += a.demand_fte * share
                    continue
                row(a.rp, a.skill_id, ch)["planned_fte"] += a.demand_fte * share

        for t in atp:
            _check_month(t.month)
            if t.atp_fte < 0:
                raise ValueError("negative atp_fte")
            if not self._in_quarter(t.month, quarter) or (rp and t.rp != rp):
                continue
            r = row(t.rp, t.skill_id, "unallocated")
            r["atp_fte" if t.official else "draft_atp_fte"] += t.atp_fte

        booked_ids = {b.role_id for b in booked}
        for b in booked:
            _check_month(b.start_month)
            if b.source_channel not in self.config.channels:
                self._exc("UNKNOWN_CHANNEL", b.role_id, b.source_channel, 1.0)

        for role in roles:
            _check_month(role.month)
            if role.status not in ROLE_STATUSES:
                raise ValueError(f"unknown role status {role.status!r}")
            if role.ageing_days < 0:
                raise ValueError(f"negative ageing_days on {role.role_id}")
            if not self._in_quarter(role.month, quarter) or role.status == "cancelled":
                continue
            if rp and role.rp != rp:
                continue
            if role.channel not in self.config.channels:
                self._exc("UNKNOWN_CHANNEL", role.role_id, role.channel, 1.0)
                row(role.rp, role.skill_id, "unallocated")["unmatched_fte"] += 1.0
                continue
            r = row(role.rp, role.skill_id, role.channel)
            r["role_count"] += 1
            if role.status == "open":
                r["open_roles"] += 1
                r["_ageing"].append(role.ageing_days)
                if role.ageing_days > self.config.stale_ageing_days:
                    self._exc("STALE_ROLE", role.role_id, f"ageing_days={role.ageing_days}", 1.0)
            elif role.status == "filled" or role.role_id in booked_ids:
                # Booked definition pending workshop: filled status OR a
                # booked record; counted once either way.
                r["booked_fte"] += 1.0

        out = []
        for r in rows.values():
            r = dict(r)
            ageing = r.pop("_ageing")
            for k in ("planned_fte", "atp_fte", "draft_atp_fte", "booked_fte", "unmatched_fte"):
                r[k] = round(r[k], 3)
            r["median_ageing_days"] = median(ageing) if ageing else None
            r["variance_fte"] = round(r["booked_fte"] - r["planned_fte"], 3)
            r["variance_pct"] = (
                round(100 * r["variance_fte"] / r["planned_fte"], 1) if r["planned_fte"] else None
            )
            pct = abs(r["variance_pct"]) if r["variance_pct"] is not None else None
            r["variance_band"] = (
                "red"
                if pct is not None and pct > self.config.red_pct
                else "amber"
                if pct is not None and pct > self.config.amber_pct
                else "green"
            )
            # Small-cell suppression: < N roles -> FTE only, no drill-down.
            r["drilldown_suppressed"] = r["role_count"] < self.config.small_cell_min_roles
            r.update(
                as_of=self.as_of,
                source_extract_date=self.source_extract_date,
                owner_role=self.config.owner_role,
                snapshot_label=self.snapshot_label,
            )
            out.append(r)
        self.exceptions_list.sort(key=lambda e: (e["reason_code"], e["ref"], e["detail"]))
        return sorted(out, key=lambda r: (-r["variance_fte"], r["rp"], r["skill_id"], r["channel"]))

    # Spec-named alias.
    def quarterly_5b_view(self, ambition, atp, roles, quarter, booked=(), rp=None):
        return self.build(ambition, atp, roles, quarter, booked=booked, rp=rp)

    def funnel(self, ambition, atp, roles, quarter, rp, booked=()):
        """demand -> ATP (official) -> open -> booked, per quarter x rp.

        A step conversion >100% is flagged, never clamped.
        """
        saved = self.exceptions_list
        rows = self.build(ambition, atp, roles, quarter, booked=booked, rp=rp)
        self.exceptions_list = saved  # funnel must not clobber view exceptions
        demand = round(sum(r["planned_fte"] for r in rows), 3)
        committed = round(sum(r["atp_fte"] for r in rows), 3)
        draft = round(sum(r["draft_atp_fte"] for r in rows), 3)
        open_ = sum(r["open_roles"] for r in rows)
        booked_fte = round(sum(r["booked_fte"] for r in rows), 3)
        steps = [
            ("demand", demand),
            ("atp_official", committed),
            ("open", float(open_)),
            ("booked", booked_fte),
        ]
        conversions, flags = {}, []
        for (n1, v1), (n2, v2) in itertools.pairwise(steps):
            ratio = round(v2 / v1, 4) if v1 else None
            conversions[f"{n1}_to_{n2}"] = ratio
            if ratio is not None and ratio > 1.0:
                flags.append(
                    {
                        "reason_code": "FUNNEL_OVER_100",
                        "ref": rp,
                        "detail": f"{n1}_to_{n2}={ratio}",
                        "owner_role": self.config.owner_role,
                    }
                )
        return {
            "quarter": quarter,
            "rp": rp,
            "demand_fte": demand,
            "atp_fte": committed,
            "draft_atp_fte": draft,
            "open_roles": open_,
            "booked_fte": booked_fte,
            "conversions": conversions,
            "flags": flags,
            "as_of": self.as_of,
            "snapshot_label": self.snapshot_label,
        }

    def exceptions_report(self, ambition, atp, roles, quarter, booked=()):
        self.build(ambition, atp, roles, quarter, booked=booked)
        exc = list(self.exceptions_list)
        for rp in sorted({a.rp for a in ambition} | {t.rp for t in atp}):
            exc.extend(self.funnel(ambition, atp, roles, quarter, rp, booked=booked)["flags"])
        return sorted(exc, key=lambda e: (e["reason_code"], e["ref"], e["detail"]))

    def export_json(self, rows, quarter) -> str:
        header = {
            "quarter": quarter,
            "as_of": self.as_of,
            "source_extract_date": self.source_extract_date,
            "quarter_grain": self.config.quarter_grain,
            "snapshot_label": self.snapshot_label,
        }
        return json.dumps({"provenance": header, "rows": rows}, sort_keys=True, indent=2) + "\n"

    def export_csv(self, rows, quarter) -> str:
        buf = io.StringIO()
        buf.write(
            f"# quarter={quarter} as_of={self.as_of} "
            f"extract={self.source_extract_date} "
            f"grain={self.config.quarter_grain} "
            f"snapshot={self.snapshot_label}\n"
        )
        cols = [
            "quarter",
            "rp",
            "skill_id",
            "channel",
            "planned_fte",
            "atp_fte",
            "draft_atp_fte",
            "open_roles",
            "booked_fte",
            "variance_fte",
            "variance_pct",
            "variance_band",
            "median_ageing_days",
            "unmatched_fte",
            "drilldown_suppressed",
            "owner_role",
        ]
        w = csv.DictWriter(buf, fieldnames=cols, extrasaction="ignore", lineterminator="\n")
        w.writeheader()
        w.writerows(rows)
        return buf.getvalue()


def synthetic():
    ambition = [
        AmbitionLine(
            "ACC-001", "RP-A", "SK-1", "2027-01", 10.0, {"build": 0.6, "buy": 0.4}, "SP-1"
        ),
        AmbitionLine("ACC-002", "RP-A", "SK-1", "2027-02", 5.0, {"borrow": 1.0}, "SP-2"),
        AmbitionLine(
            "ACC-003", "RP-B", "SK-2", "2027-01", 4.0, {"build": 0.5}, "SP-3"
        ),  # bad mix -> quarantine
        AmbitionLine(
            "ACC-004", "RP-A", "SK-1", "2027-03", 2.0, {"mystery": 1.0}, "SP-4"
        ),  # unknown channel
        AmbitionLine(
            "ACC-005", "RP-A", "SK-1", "2027-04", 7.0, {"build": 1.0}, "SP-5"
        ),  # next quarter, excluded
    ]
    atp = [
        AtpLine("RP-A", "SK-1", "2027-01", 12.0, True),
        AtpLine("RP-A", "SK-1", "2027-02", 99.0, False),
    ]  # draft must not count
    roles = [
        Role("R1", "ACC-001", "RP-A", "SK-1", "2027-01", "buy", 20, "filled"),
        Role("R2", "ACC-001", "RP-A", "SK-1", "2027-01", "buy", 75, "open"),
        Role("R3", "ACC-002", "RP-A", "SK-1", "2027-02", "borrow", 10, "cancelled"),
        Role("R4", "ACC-001", "RP-A", "SK-1", "2027-03", "odd", 5, "open"),
    ]
    return ambition, atp, roles


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    ambition, atp, roles = synthetic()
    v = View(as_of="2027-03-31", source_extract_date="2027-03-01")
    rows = v.build(ambition, atp, roles, "2027Q1")
    by = {(r["rp"], r["channel"]): r for r in rows}
    assert by[("RP-A", "build")]["planned_fte"] == 6.0
    assert by[("RP-A", "buy")]["planned_fte"] == 4.0
    assert by[("RP-A", "borrow")]["planned_fte"] == 5.0
    assert by[("RP-A", "unallocated")]["atp_fte"] == 12.0  # official only
    assert by[("RP-A", "unallocated")]["draft_atp_fte"] == 99.0  # draft separate
    assert by[("RP-A", "buy")]["booked_fte"] == 1.0
    assert by[("RP-A", "buy")]["open_roles"] == 1
    assert by[("RP-A", "buy")]["median_ageing_days"] == 75
    assert by[("RP-A", "buy")]["drilldown_suppressed"] is True  # 2 roles < 3
    codes = {(e["reason_code"], e["ref"]) for e in v.exceptions}
    assert ("BAD_DELIVERY_MIX", "ACC-003") in codes
    assert ("UNKNOWN_CHANNEL", "ACC-004") in codes
    assert ("UNKNOWN_CHANNEL", "R4") in codes
    assert ("STALE_ROLE", "R2") in codes
    assert all(e["owner_role"] for e in v.exceptions)
    # Quarter rollup == sum of the three monthly slices (planned FTE).
    monthly = 0.0
    for m in ("2027-01", "2027-02", "2027-03"):
        sub = View()
        monthly += sum(
            r["planned_fte"]
            for r in sub.build(
                [a for a in ambition if a.month == m],
                [t for t in atp if t.month == m],
                [r for r in roles if r.month == m],
                "2027Q1",
            )
        )
    assert monthly == sum(r["planned_fte"] for r in rows) == 15.0
    # Deterministic / byte-identical re-run and exports.
    assert v.export_json(rows, "2027Q1") == View(
        as_of="2027-03-31", source_extract_date="2027-03-01"
    ).export_json(
        View(as_of="2027-03-31", source_extract_date="2027-03-01").build(
            ambition, atp, roles, "2027Q1"
        ),
        "2027Q1",
    )
    assert v.export_csv(rows, "2027Q1").startswith("# quarter=2027Q1")
    f = v.funnel(ambition, atp, roles, "2027Q1", "RP-A")
    assert f["demand_fte"] == 15.0 and f["atp_fte"] == 12.0 and f["booked_fte"] == 1.0
    assert f["conversions"]["demand_to_atp_official"] == 0.8
    # Fiscal grain is config, not code.
    assert quarter_of("2027-01", fiscal_offset=3) == "2026Q4"
    for bad in (lambda: quarter_of("2027-13"), lambda: v.build(ambition, atp, roles, "2027Q5")):
        try:
            bad()
            raise AssertionError("should reject")
        except ValueError:
            pass
    for r in rows:
        logger.info("%s", r)
    logger.info("funnel: %s", f)
    logger.info("exceptions: %s", v.exceptions)
    logger.info("OK")
