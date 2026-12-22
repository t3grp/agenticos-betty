"""Betty Phase 3 integrations: Firecrawl, BEE status, KB pdf/docx E2E.

Synthetic/public only. Firecrawl's live call is exercised against an
httpx MockTransport (no network, fake key); KB pdf/docx go through the
real multipart route and the real DocumentText reader with documents
generated in-test. Bedrock/BEE live state stays unverified by design -
these tests pin the honest status shape, not a deployment claim.
"""

import io
import uuid
from collections.abc import AsyncIterator, Callable, Iterator
from contextlib import AbstractAsyncContextManager, asynccontextmanager

import httpx
import pytest
from httpx import ASGITransport, AsyncClient

from app.api import deps
from app.betty_phase3 import phase3_firecrawl_provider as firecrawl
from app.core.config import settings
from app.core.permissions import AuthContext, OrgRoleName
from app.main import app
from app.schemas.betty_phase3 import FirecrawlScrapeRequest
from app.services import betty_phase3 as service

pytestmark = [pytest.mark.anyio, pytest.mark.security]

OpenClient = Callable[[], AbstractAsyncContextManager[AsyncClient]]
FAKE_KEY = "fc-synthetic-test-key"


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


def _source(
    url: str = "https://example.com/careers", **overrides: object
) -> firecrawl.ProviderSource:
    fields: dict[str, object] = {
        "source_id": "syn-public",
        "provider": firecrawl.ProviderKind.FIRECRAWL,
        "url": url,
        "terms": firecrawl.TermsGate.CLEARED,
        "robots_allowed": True,
    }
    fields.update(overrides)
    return firecrawl.ProviderSource(**fields)  # type: ignore[arg-type]


# Firecrawl gate + live-call wiring (mock transport, no network).


def test_firecrawl_gate_refuses_barred_hosts_and_uncleared_terms():
    for host in ("linkedin.com", "www.indeed.com", "jobs.glassdoor.com", "seek.com"):
        assert firecrawl.gate(_source(f"https://{host}/jobs")) is not None
    assert firecrawl.gate(_source(terms=firecrawl.TermsGate.UNKNOWN)) is not None
    assert firecrawl.gate(_source(terms=firecrawl.TermsGate.PROHIBITED)) is not None
    assert firecrawl.gate(_source(robots_allowed=False)) is not None
    assert firecrawl.gate(_source("http://example.com/careers")) is not None
    assert firecrawl.gate(_source()) is None


async def test_firecrawl_live_call_posts_url_only_and_labels_provenance():
    seen: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["auth"] = request.headers.get("authorization")
        seen["body"] = request.content.decode()
        return httpx.Response(
            200, json={"success": True, "data": {"markdown": "# Public page\nSAP demand."}}
        )

    result = await firecrawl.scrape_live(
        _source(),
        env={firecrawl.ENABLED_ENV: "1", firecrawl.API_KEY_ENV: FAKE_KEY},
        transport=httpx.MockTransport(handler),
    )
    assert seen["url"] == firecrawl.API_URL
    assert seen["auth"] == f"Bearer {FAKE_KEY}"
    assert "example.com/careers" in str(seen["body"])
    assert result.synthetic is False
    assert result.markdown.startswith("# Public page")
    assert result.provenance.startswith("firecrawl:https://example.com/careers:sha256=")
    assert FAKE_KEY not in result.provenance


async def test_firecrawl_disabled_or_unkeyed_is_labelled_synthetic():
    for env in ({}, {firecrawl.ENABLED_ENV: "1"}, {firecrawl.API_KEY_ENV: FAKE_KEY}):
        result = await firecrawl.scrape_live(_source(), env=env)
        assert result.synthetic is True
    status = firecrawl.status({firecrawl.API_KEY_ENV: FAKE_KEY})
    assert status["api_key_configured"] is True
    assert status["enabled"] is False
    assert FAKE_KEY not in str(status)


async def test_firecrawl_vendor_error_never_echoes_vendor_text():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"error": f"bad key {FAKE_KEY}"})

    with pytest.raises(RuntimeError) as caught:
        await firecrawl.scrape_live(
            _source(),
            env={firecrawl.ENABLED_ENV: "1", firecrawl.API_KEY_ENV: FAKE_KEY},
            transport=httpx.MockTransport(handler),
        )
    assert "401" in str(caught.value)
    assert FAKE_KEY not in str(caught.value)


async def test_firecrawl_service_refuses_barred_source_before_any_call(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv(service.ENABLED_ENV, "1")
    monkeypatch.delenv(firecrawl.ENABLED_ENV, raising=False)
    request = FirecrawlScrapeRequest(
        data_classification="synthetic",
        source_id="syn-linkedin",
        url="https://www.linkedin.com/jobs",
        terms="cleared",
        robots_allowed=True,
    )
    with pytest.raises(Exception) as caught:
        await service.firecrawl_scrape(request)
    assert "terms/robots" in str(getattr(caught.value, "message", caught.value))


async def test_firecrawl_service_synthetic_fallback_is_labelled(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv(service.ENABLED_ENV, "1")
    monkeypatch.delenv(firecrawl.ENABLED_ENV, raising=False)
    monkeypatch.delenv(firecrawl.API_KEY_ENV, raising=False)
    answer = await service.firecrawl_scrape(
        FirecrawlScrapeRequest(
            data_classification="synthetic",
            source_id="syn-public",
            url="https://example.com/careers",
            terms="cleared",
            robots_allowed=True,
        )
    )
    assert answer.data["mode"] == "synthetic_fallback"
    assert answer.data["synthetic_result"] is True
    assert answer.persisted is False
    assert answer.commits_nothing is True


# BEE registry/status + integrations surface: honest states only.


def test_bee_status_is_not_running_and_sources_refused(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv(service.BEE_ENABLED_ENV, raising=False)
    monkeypatch.delenv(service.BEE_ORGANIZATION_ENV, raising=False)
    status = service.bee_status()
    assert status["state"] == "not_running_default_off"
    assert status["running_verified"] is False
    assert status["workflow"]["slug"] == "bee-intake-promote"
    assert [source["host"] for source in status["sources"]] == list(service.BEE_REFUSED_SOURCES)
    assert all(source["state"] == "refused_terms_robots" for source in status["sources"])


def test_integrations_status_names_every_live_ask_without_secrets(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv(firecrawl.API_KEY_ENV, FAKE_KEY)
    status = service.integrations_status()
    assert set(status) == {"bedrock", "firecrawl", "kb_ingestion", "bee"}
    assert status["bedrock"]["live_profile_verified"] is False
    assert status["firecrawl"]["live_call_verified"] is False
    assert status["kb_ingestion"]["formats"] == ["csv", "xlsx", "pdf", "docx", "txt", "json"]
    assert status["bee"]["running_verified"] is False
    assert all(status[name]["live_ask"] for name in status)
    assert FAKE_KEY not in str(status)


async def test_integrations_routes_answer_and_gate(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv(service.ENABLED_ENV, raising=False)
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            status = await http.get(_url("/integrations/status"))
            synthetic = await http.get(_url("/integrations/synthetic"))
            bee = await http.get(_url("/bee/status"))
    # Status explains while disabled; the tab payload keeps the gate.
    assert status.status_code == 200
    assert set(status.json()["data"]) == {"bedrock", "firecrawl", "kb_ingestion", "bee"}
    assert synthetic.status_code == 503
    assert bee.status_code == 200
    assert bee.json()["data"]["state"] == "not_running_default_off"


# KB pdf/docx E2E: real bytes -> multipart route -> DocumentText -> spine.

_HEADER = "account_id | rp | skill_id | month | ambition_headcount | extract_date"
_ROW = "ACCT-SYN-1 | SAP | SK-SYN-1 | 2027-02 | 10 | 2027-01-08"


def _synthetic_pdf() -> bytes:
    import pymupdf

    document = pymupdf.open()
    page = document.new_page()
    page.insert_text((72, 72), _HEADER)
    page.insert_text((72, 92), _ROW)
    return document.tobytes()


def _synthetic_docx() -> bytes:
    from docx import Document

    document = Document()
    document.add_paragraph(_HEADER)
    document.add_paragraph(_ROW)
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


@pytest.mark.parametrize(
    ("filename", "make", "mime"),
    [
        ("plan.pdf", _synthetic_pdf, "application/pdf"),
        (
            "plan.docx",
            _synthetic_docx,
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ),
    ],
)
async def test_kb_pdf_docx_upload_classifies_and_drafts(
    monkeypatch: pytest.MonkeyPatch, filename: str, make: Callable[[], bytes], mime: str
):
    monkeypatch.setenv(service.ENABLED_ENV, "1")
    for open_client in _client_for(OrgRoleName.OWNER):
        async with open_client() as http:
            response = await http.post(
                _url("/kb-ingestion/ingest"),
                data={"data_classification": "synthetic", "reference_date": "2027-01-10"},
                files=[("files", (filename, make(), mime))],
            )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["persisted"] is False
    assert body["data"]["documents"][0]["format"] == filename.rsplit(".", 1)[-1]
    assert body["data"]["documents"][0]["classified_as"] == "ap27"
    assert body["data"]["totals"]["rows_accepted"] == 1
    assert len(body["data"]["artifacts"]) == 3
