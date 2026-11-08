"""Executive dashboard bootstrap: workforce scope plus top insight cards.

Port of betty-next `fetchBootstrap` (lib/betty/dashboard-modules.ts) with the same JSON
shape. Reads `betty_workforce.dashboard_workforce_scope_rollup` (or `people_current` when a
sector is chosen) and the `insight_card_stream` view.
"""

import re
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.betty.dashboard.envelope import build_country_module_readiness, module_envelope
from app.betty.dashboard.scope import sector_entitlement_key

# betty-next rewrites internal table names in free text before it reaches the UI.
# Order matters: the first rules contain names the later ones would split.
_BUSINESS_TEXT_RULES: tuple[tuple[re.Pattern[str], str], ...] = tuple(
    (re.compile(p, flags), r)
    for p, r, flags in (
        (r"people \+ job_postings", "workforce census + market demand signals", re.I),
        (r"person_skills \+ market_trends", "capability inventory + market demand signals", re.I),
        (r"insight_card_stream", "approved insight stream", re.I),
        (r"seed_data_quality_dashboard", "source quality dashboard", re.I),
        (r"job_posting_skills", "market skill signals", re.I),
        (r"job_postings", "market observations", re.I),
        (r"person_skills", "capability inventory", re.I),
        (r"market_trends", "market demand signals", re.I),
        (r"market_sources", "source coverage", re.I),
        (r"betty_workforce\.", "", re.I),
        (r"fallback", "coverage", re.I),
        (r"\bDB-backed\b", "live", re.I),
        (r"\bDB\b", "live source", 0),
        (r"\bPostgres(?:QL)?\b", "live source", re.I),
    )
)


def business_text(value: Any) -> str:
    if value is None:
        return ""
    out = str(value)
    for pattern, repl in _BUSINESS_TEXT_RULES:
        out = pattern.sub(repl, out)
    return out


def format_count(value: Any) -> str:
    # betty-next formatCount = Number.toLocaleString("en-US")
    try:
        n = float(value or 0)
    except (TypeError, ValueError):
        n = 0
    return f"{int(n):,}" if n == int(n) else f"{n:,.3f}".rstrip("0")


def build_insights(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out = []
    for row in rows:
        why = row.get("why_paths")
        provenance = "; ".join(why) if isinstance(why, list) else (why or "")
        out.append(
            {
                "headline": business_text(row.get("headline")),
                "evidence": business_text(row.get("evidence_summary")),
                "evidenceSummary": business_text(row.get("evidence_summary")),
                "recommendation": business_text(row.get("recommended_action")),
                "recommendedAction": business_text(row.get("recommended_action")),
                "confidence": business_text(row.get("confidence_label")),
                "reviewState": business_text(row.get("validation_status")),
                "rbacScope": business_text(row.get("rbac_scope")),
                "provenance": business_text(provenance),
            }
        )
    return out


def build_scope_contract(rows: list[dict[str, Any]], country: str) -> dict[str, Any]:
    def in_country(row: dict[str, Any]) -> bool:
        return str(row.get("country_code") or "").upper() == country

    anchored = [r for r in rows if in_country(r) and "Anoop" in str(r.get("scope_basis") or "")]
    scoped = anchored or [r for r in rows if in_country(r)]
    countries = []
    for row in scoped:
        name = row.get("country") or row.get("country_name")
        countries.append(
            {
                "countryCode": row.get("country_code"),
                "country": name,
                "mode": row.get("default_scope_mode"),
                "defaultScope": row.get("scope_basis"),
                "sourceHeadcount": int(row.get("source_headcount") or 0),
                "scopedHeadcount": int(row.get("scoped_headcount") or 0),
                "excludedHeadcount": int(row.get("excluded_headcount") or 0),
                "explanation": (
                    f"{name}: {row.get('scope_basis')} reconciles "
                    f"{format_count(row.get('scoped_headcount'))} of "
                    f"{format_count(row.get('source_headcount'))} source records."
                ),
            }
        )
    return {
        "countries": countries,
        "defaultCountry": countries[0]["countryCode"] if countries else None,
        "filterModel": {
            "country": "country default scope is applied before other filters",
            "industryCluster": "Betty MNC / HMPS / BIG mapping preserves raw Industry fields",
            "workerType": "employee headcount and contingent workforce are split",
        },
    }


async def _rows(session: AsyncSession, sql: str, params: dict[str, Any]) -> list[dict[str, Any]]:
    result = await session.execute(text(sql), params)
    return [dict(r) for r in result.mappings().all()]


# Headcount reads use people_current, never raw people: the raw table keeps every earlier
# snapshot's rows, including leavers.
async def fetch_workforce_scope_rows(
    session: AsyncSession, country: str, sector: str
) -> list[dict[str, Any]]:
    if sector != "all":
        return await _rows(
            session,
            """
            select p.country_code,
                   coalesce(max(nullif(btrim(p.market), '')), max(p.country_code)) as country,
                   'country_plus_sector' as default_scope_mode,
                   concat('Anoop / SEA supervisory org / ', cast(:sector_key as text)) as scope_basis,
                   count(*)::int as source_headcount,
                   count(*)::int as scoped_headcount,
                   0::int as excluded_headcount
            from betty_workforce.people_current p
            where p.worker_type = 'employee' and p.country_code = :country
              and exists (select 1 from betty_workforce.workforce_industry_clusters wic
                          where wic.person_id = p.person_id and wic.leadership_cluster = :sector_key)
            group by p.country_code
            """,
            {"country": country, "sector_key": sector_entitlement_key(sector)},
        )
    return await _rows(
        session,
        """
        select country_code, country, default_scope_mode, scope_basis,
               source_headcount, scoped_headcount, excluded_headcount
        from betty_workforce.dashboard_workforce_scope_rollup
        where country_code = :country
        order by case country_code when 'SG' then 1 else 2 end
        """,
        {"country": country},
    )


async def fetch_insights(session: AsyncSession, country: str) -> list[dict[str, Any]]:
    return await _rows(
        session,
        """
        select headline, evidence_summary, recommended_action, confidence_label,
               validation_status, rbac_scope, why_paths
        from betty_workforce.insight_card_stream
        where country_scope = :country or country_scope = 'SEA'
        order by severity_score desc, headline asc
        limit 8
        """,
        {"country": country},
    )


async def fetch_bootstrap(session: AsyncSession, country: str, sector: str = "all") -> dict[str, Any]:
    scope_rows = await fetch_workforce_scope_rows(session, country, sector)
    insight_rows = await fetch_insights(session, country)
    insights = build_insights(insight_rows)
    scope = build_scope_contract(scope_rows, country)
    return module_envelope(
        "bootstrap",
        {
            "dataSource": {"type": "live", "label": "Live source data"},
            "scope": scope,
            "filters": {
                "country": [row["countryCode"] for row in scope["countries"]],
                "industryCluster": [],
                "workerType": [],
            },
            "insights": insights,
            "pendingReviewCount": sum(
                1
                for item in insights
                if not any(k in str(item["reviewState"] or "").lower() for k in ("approved", "validated"))
            ),
        },
        country,
        "live",
        build_country_module_readiness(
            country, "M2", [{"section": "workforce", "scope": "country", "rowCount": len(scope_rows)}]
        ),
    )
