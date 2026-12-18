"""Betty Phase 3 knowledge-base ingestion (refs #387): module + wire.

Synthetic only, like the surface it tests: uploads are classified, mapped
onto the talent spine, quarantined where they do not join, and turned into
draft artifacts. Nothing persists or commits; payroll/compensation columns
refuse their document and their values are never echoed.
"""

import importlib.util
import uuid
from collections.abc import AsyncIterator, Callable, Iterator
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from datetime import date

import pytest
from httpx import ASGITransport, AsyncClient

from app.api import deps
from app.betty_phase3 import phase3_kb_ingestion as kb
from app.core.config import settings
from app.core.permissions import AuthContext, OrgRoleName
from app.main import app
from app.services.betty_phase3 import ENABLED_ENV

pytestmark = [pytest.mark.anyio, pytest.mark.security]

OpenClient = Callable[[], AbstractAsyncContextManager[AsyncClient]]


def _client_for(role: str) -> Iterator[OpenClient]:
    context = AuthContext(user_id=uuid.uuid4(), organization_id=uuid.uuid4(), role=role)
    app.dependency_overrides[deps.get_auth_context] = lambda: context

    @asynccontextmanager
    async def open_client() -> AsyncIterator[AsyncClient]:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as opened:
            yield opened

    yield open_client
    app.dependency_overrides.clear()


def _url(tail: str) -> str:
    return f"{settings.API_V1_STR}/betty/phase3{tail}"


# --- Module: extraction and classification ---------------------------------


def test_classifies_each_extract_kind_from_columns():
    samples = {
        "ap27": "account_id,rp,month,ap27_revenue,ambition_headcount,extract_date\n"
        "ACCT-SYN-1,SAP,2027-02,100,10,2027-01-08\n",
        "atp": "atp_line_id,rp,skill_id,month,atp_fte,extract_date\n"
        "ATP-1,SAP,SK-SYN-1,2027-02,9,2027-01-08\n",
        "myscheduling": "role_id,account_id,rp,skill_id,ageing_days,status,extract_date\n"
        "ROLE-1,ACCT-SYN-1,SAP,SK-SYN-1,30,open,2027-01-08\n",
        "mms": "opportunity_id,account_id,rp,stage,expected_revenue,probability,extract_date\n"
        "OPP-1,ACCT-SYN-1,SAP,qualify,100,0.5,2027-01-08\n",
        "revenue": "rp,month,revenue,revenue_growth_rate,headcount_baseline,extract_date\n"
        "SAP,2027-02,100,0.09,50,2027-01-08\n",
    }
    for expected, text in samples.items():
        document = kb.extract_document("upload.csv", text.encode())
        mapped, _ = kb.map_columns(document.rows)
        kind, _scores = kb.classify(mapped, document.filename)
        assert kind.value == expected


def test_alias_headers_and_month_formats_map_onto_spine():
    text = (
        "Account,Practice,Capability,Period,Ambition FTE,Extract Date\n"
        "ACCT-SYN-1,rp_sap,SK-SYN-1,Feb-27,10,2027-01-08\n"
    )
    result = kb.ingest_batch(
        [kb.extract_document("plan.csv", text.encode())],
        reference_date=date(2027, 1, 10),
    )
    assert result["documents"][0]["classified_as"] == "ap27"
    assert result["totals"]["rows_accepted"] == 1
    join = result["spine_records"][0]["join_key"]
    assert join == {
        "rp": "SAP",
        "skill_id": "SK-SYN-1",
        "month": "2027-02",
        "account_id": "ACCT-SYN-1",
    }
    assert result["spine_records"][0]["spine_line_id"].startswith("spine_")


def test_json_and_tabular_text_extract_rows():
    json_doc = kb.extract_document(
        "revenue.json",
        b'[{"rp": "SAP", "month": "2027-02", "revenue": 100,'
        b' "revenue_growth_rate": 0.09, "headcount_baseline": 50,'
        b' "extract_date": "2027-01-08"}]',
    )
    assert len(json_doc.rows) == 1
    text_doc = kb.extract_document(
        "notes.txt",
        b"rp | skill_id | month | atp_fte | extract_date\n"
        b"SAP | SK-SYN-1 | 2027-02 | 9 | 2027-01-08\n",
    )
    assert len(text_doc.rows) == 1


@pytest.mark.skipif(importlib.util.find_spec("openpyxl") is None, reason="openpyxl not installed")
def test_xlsx_extracts_rows():
    import io

    from openpyxl import Workbook

    workbook = Workbook()
    sheet = workbook.active
    sheet.append(["account_id", "rp", "month", "ambition_headcount", "extract_date"])
    sheet.append(["ACCT-SYN-1", "SAP", "2027-02", 10, "2027-01-08"])
    buffer = io.BytesIO()
    workbook.save(buffer)
    document = kb.extract_document("plan.xlsx", buffer.getvalue())
    assert document.rows[0]["account_id"] == "ACCT-SYN-1"


# --- Module: quarantine, refusal, artifacts ---------------------------------


def test_synthetic_batch_quarantines_and_refuses():
    result = kb.synthetic_example()
    assert result["totals"]["documents"] == 5
    assert result["totals"]["documents_refused"] == 1
    reasons = " ".join(e["reason"] for e in result["exceptions"])
    assert "duplicate primary key" in reasons
    assert "unmatched account_id ACCT-UNKNOWN" in reasons
    assert "stale extract_date" in reasons
    assert "payroll/compensation columns refused" in reasons
    assert "unknown document type" in reasons
    # No revenue document: placeholder affordability, flagged everywhere.
    assert result["affordability_placeholder"] is True
    assert "PLACEHOLDER" in result["artifacts"][0]["body_markdown"]


def test_artifacts_are_drafts_requiring_owner_sign_off():
    result = kb.synthetic_example()
    assert [a["kind"] for a in result["artifacts"]] == [
        "executive_brief",
        "reconciliation_report",
        "exception_report",
    ]
    for artifact in result["artifacts"]:
        assert artifact["state"] == "draft"
        assert artifact["persisted"] is False
        assert artifact["commits_nothing"] is True
        assert artifact["sign_off_required"] is True
        assert artifact["owner_role"].endswith("_role")
    assert len(result["reconciliations"]) == 3
    assert result["persisted"] is False
    assert result["commits_nothing"] is True


def test_payroll_values_never_echoed():
    marker = "synthetic-payroll-marker"
    document = kb.extract_document(
        "payroll.csv", f"account_id,rp,month,salary\nACCT-SYN-1,SAP,2027-02,{marker}\n".encode()
    )
    result = kb.ingest_batch([document], reference_date=date(2027, 1, 10))
    assert marker not in str(result)
    assert result["documents"][0]["refused"] is True


def test_revenue_document_clears_placeholder():
    revenue = kb.extract_document(
        "revenue.csv",
        b"rp,month,revenue,revenue_growth_rate,headcount_baseline,extract_date\n"
        b"SAP,2027-02,1000000,0.09,100,2027-01-08\n",
    )
    atp = kb.extract_document(
        "atp.csv",
        b"atp_line_id,rp,skill_id,month,atp_fte,official_submission_flag,extract_date\n"
        b"ATP-1,SAP,SK-SYN-1,2027-02,103,true,2027-01-08\n",
    )
    result = kb.ingest_batch([revenue, atp], reference_date=date(2027, 1, 10))
    assert result["affordability_placeholder"] is False
    revenue_rec = result["reconciliations"][0]
    assert revenue_rec["id"] == "revenue_to_atp"
    assert revenue_rec["left_total"] == 103.0  # 100 baseline, +9%/3 growth cap
    assert revenue_rec["variance_pct"] == 0.0


# --- Wire: gate, envelope, multipart upload ---------------------------------


async def test_kb_synthetic_refuses_until_enabled(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv(ENABLED_ENV, raising=False)
    for open_client in _client_for(OrgRoleName.ADMIN):
        async with open_client() as http:
            response = await http.get(_url("/kb-ingestion/synthetic"))
    assert response.status_code == 503
    assert ENABLED_ENV in response.text


async def test_kb_member_without_betty_view_is_refused(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    for open_client in _client_for(OrgRoleName.MEMBER):
        async with open_client() as http:
            response = await http.get(_url("/kb-ingestion/synthetic"))
    assert response.status_code == 403


async def test_kb_synthetic_is_a_labelled_draft(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            response = await http.get(_url("/kb-ingestion/synthetic"))
    assert response.status_code == 200
    body = response.json()
    assert body["synthetic"] is True
    assert body["state"] == "draft"
    assert body["persisted"] is False
    assert body["commits_nothing"] is True
    assert body["source_modules"] == ["kb_ingestion"]
    assert len(body["data"]["artifacts"]) == 3


async def test_kb_ingest_upload_classifies_and_drafts(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    csv_bytes = (
        b"account_id,rp,skill_id,month,ambition_headcount,demand_fte,extract_date\n"
        b"ACCT-SYN-1,SAP,SK-SYN-1,2027-02,10,10,2027-01-08\n"
    )
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            response = await http.post(
                _url("/kb-ingestion/ingest"),
                data={"data_classification": "synthetic", "reference_date": "2027-01-10"},
                files=[("files", ("plan.csv", csv_bytes, "text/csv"))],
            )
    assert response.status_code == 200
    body = response.json()
    assert body["persisted"] is False
    assert body["data"]["documents"][0]["classified_as"] == "ap27"
    assert body["data"]["totals"]["rows_accepted"] == 1
    assert len(body["data"]["reconciliations"]) == 3


async def test_kb_ingest_unlabelled_upload_is_refused(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ENABLED_ENV, "1")
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            response = await http.post(
                _url("/kb-ingestion/ingest"),
                data={"data_classification": "client"},
                files=[("files", ("plan.csv", b"rp,month\nSAP,2027-02\n", "text/csv"))],
            )
    assert response.status_code == 422
