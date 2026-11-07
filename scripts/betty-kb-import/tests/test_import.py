import importlib.util
import os
import sys

HERE = os.path.dirname(__file__)
FIXTURE = os.path.join(HERE, "..", "fixture")
spec = importlib.util.spec_from_file_location("kb_import", os.path.join(HERE, "..", "import.py"))
kb_import = importlib.util.module_from_spec(spec)
spec.loader.exec_module(kb_import)


class FakeApi(kb_import.Client):
    """In-memory stand-in for the /knowledge-bases API."""

    def __init__(self):
        self.kbs, self.docs, self.uploads = {}, {}, 0

    def list_kbs(self):
        return list(self.kbs.values())

    def list_docs(self, kb_id):
        return [{"filename": n} for n in self.docs.get(kb_id, [])]

    def create_kb(self, body):
        kb = {"id": f"kb{len(self.kbs) + 1}", "name": body["name"]}
        self.kbs[kb["name"]] = kb
        return kb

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
