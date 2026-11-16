import importlib.util
from pathlib import Path

HERE = Path(__file__).parent
FIXTURE = str(HERE / ".." / "fixture")
spec = importlib.util.spec_from_file_location("kb_import", str(HERE / ".." / "import.py"))
kb_import = importlib.util.module_from_spec(spec)
spec.loader.exec_module(kb_import)


class FakeApi(kb_import.Client):
    """In-memory stand-in for the /kb API."""

    def __init__(self):
        self.kbs, self.docs, self.uploads, self.retries, self.status = {}, {}, 0, [], {}

    def list_kbs(self):
        return list(self.kbs.values())

    def list_docs(self, kb_id):
        return [
            {"id": f"id-{n}", "filename": n, "status": self.status.get(n, "done")}
            for n in self.docs.get(kb_id, [])
        ]

    def create_kb(self, body):
        kb = {"id": f"kb{len(self.kbs) + 1}", "name": body["name"]}
        self.kbs[kb["name"]] = kb
        return kb

    def retry(self, doc_id):
        self.retries.append(doc_id)
        return {}

    def upload(self, kb_id, name, data):
        self.docs.setdefault(kb_id, []).append(name)
        self.uploads += 1
        return {"id": name}


EMBED = {"embedding_provider": "openai", "embedding_model": "text-embedding-3-small"}


def test_first_run_creates_three_second_run_creates_zero():
    api = FakeApi()
    first = kb_import.run(api, FIXTURE, EMBED, dry_run=False, log=lambda *_: None)
    assert (first["kbs_created"], first["created"], first["skipped"]) == (1, 3, 0)
    second = kb_import.run(api, FIXTURE, EMBED, dry_run=False, log=lambda *_: None)
    assert (second["kbs_created"], second["created"], second["skipped"]) == (0, 0, 3)
    assert api.uploads == 3
    assert all("--d" in n for n in api.docs["kb1"])  # betty doc id in the name


def test_dry_run_changes_nothing():
    api = FakeApi()
    stats = kb_import.run(api, FIXTURE, EMBED, dry_run=True, log=lambda *_: None)
    assert stats["created"] == 3 and api.uploads == 0 and not api.kbs


def test_failed_doc_is_retried_not_recreated():
    api = FakeApi()
    kb_import.run(api, FIXTURE, EMBED, dry_run=False, log=lambda *_: None)
    failed = api.docs["kb1"][0]
    api.status[failed] = "failed"
    stats = kb_import.run(api, FIXTURE, EMBED, dry_run=False, log=lambda *_: None)
    assert (stats["created"], stats["retried"], stats["skipped"]) == (0, 1, 2)
    assert api.retries == [f"id-{failed}"] and api.uploads == 3


def test_every_http_call_has_timeout():
    seen = []

    class Resp:
        def raise_for_status(self):
            pass

        def json(self):
            return {"items": [], "total": 0, "access_token": "t", "id": "x"}

    class Sess:
        headers = {}

        def get(self, *a, **kw):
            seen.append(kw.get("timeout"))
            return Resp()

        def post(self, *a, **kw):
            seen.append(kw.get("timeout"))
            return Resp()

    c = kb_import.Client("http://x", session=Sess())
    c.login("e", "p")
    c.list_kbs()
    c.create_kb({})
    c.upload("k", "n", b"d")
    c.retry("i")
    assert seen == [60] * 5 and kb_import.TIMEOUT == 60


def test_client_paths_exist_on_router():
    """Every path import.py calls must be a route in the backend (prefix from v1/__init__.py)."""
    import re

    routes = HERE / ".." / ".." / ".." / "backend" / "app" / "api" / "routes" / "v1"
    init = (routes / "__init__.py").read_text(encoding="utf-8")
    mount = {}
    for mod, prefix in re.findall(r"include_router\(\s*(\w+)\.router,\s*prefix=\"([^\"]*)\"", init):
        mount[mod] = prefix

    def declared(mod):
        src = (routes / f"{mod}.py").read_text(encoding="utf-8")
        pairs = re.findall(r"@router\.(get|post)\(\s*\"([^\"]*)\"", src)
        return {(m.upper(), mount[mod] + p) for m, p in pairs}

    available = declared("knowledge_bases") | declared("rag") | declared("auth")
    code = (HERE / ".." / "import.py").read_text(encoding="utf-8")
    calls = []
    for verb, path in re.findall(
        r"self\.(?:s\.)?(get|post|_all|_get)\(\s*f?\"(?:\{self\.base\})?(/[^\"]*)\"", code
    ):
        calls.append(("POST" if verb == "post" else "GET", re.sub(r"\{[^}]*\}", "{x}", path)))
    assert calls, "no client paths found"
    normalized = {(m, re.sub(r"\{[^}]*\}", "{x}", p)) for m, p in available}
    for call in calls:
        assert call in normalized, f"{call} is not a backend route"
