#!/usr/bin/env python3
"""Import a Betty knowledge-base export into BettyOS (AgenticOS knowledge bases).

Input: the folder written by docs/betty-kb-export.md.
Output: one knowledge base per Betty collection (same name), every document
uploaded through /api/v1/kb/{id}/documents.

Idempotent: a document already present with status `failed` is retried
(POST /rag/documents/{id}/retry), not re-uploaded. A document is identified by the file name it is uploaded under,
`<title-slug>--<betty-document-id>.<ext>`. The upload API has no metadata
field, so the Betty document id lives in that name; a re-run lists each KB's
documents and skips names already present.

Auth (env only): BETTYOS_URL plus BETTYOS_TOKEN, or BETTYOS_EMAIL + BETTYOS_PASSWORD.
Embedding choice for NEW knowledge bases (env; the API has no default):
BETTYOS_EMBED_PROVIDER, BETTYOS_EMBED_MODEL, and BETTYOS_EMBED_SECRET_ID (keyed
provider) or BETTYOS_EMBED_ENDPOINT_ID (keyless provider such as ollama).
"""

import argparse
import json
import os
import re
import sys
from pathlib import Path

import requests

NATIVE_EXTS = {".txt", ".md", ".docx", ".pdf"}  # app/services/rag/config.py:20,37
PAGE = 100  # list limit max, knowledge_bases.py:154
TIMEOUT = 60  # seconds, every HTTP call


def slugify(text: str) -> str:
    s = re.sub(r"[^A-Za-z0-9]+", "-", text or "").strip("-").lower()
    return s[:80] or "untitled"


def upload_name(doc: dict, ext: str) -> str:
    return f"{slugify(doc.get('title') or '')}--{doc['document_id']}{ext}"


def pick_payload(doc: dict, export_dir: str, name_ext_hint: str = ".md"):
    """Original file when exported and readable by AgenticOS, else extracted text."""
    locator = doc.get("locator") or ""
    original = Path(export_dir) / "files" / locator
    ext = Path(doc.get("original_file_name") or locator).suffix.lower()
    if locator and ext in NATIVE_EXTS and original.is_file():
        with original.open("rb") as f:
            return ext, f.read()
    return name_ext_hint, (doc.get("content_text") or "").encode("utf-8")


class Client:
    def __init__(self, base: str, session=None):
        self.base = base.rstrip("/") + "/api/v1"
        self.s = session or requests.Session()

    def login(self, email: str, password: str) -> None:
        r = self.s.post(
            f"{self.base}/auth/login",
            data={"username": email, "password": password},
            timeout=TIMEOUT,
        )
        r.raise_for_status()
        self.s.headers["Authorization"] = "Bearer " + r.json()["access_token"]

    def _get(self, path, **params):
        r = self.s.get(f"{self.base}{path}", params=params, timeout=TIMEOUT)
        r.raise_for_status()
        return r.json()

    def _all(self, path):
        items, skip = [], 0
        while True:
            page = self._get(path, skip=skip, limit=PAGE)
            items += page["items"]
            skip += PAGE
            if skip >= page["total"] or not page["items"]:
                return items

    def list_kbs(self):
        return self._all("/kb")

    def list_docs(self, kb_id):
        return self._all(f"/kb/{kb_id}/documents")

    def create_kb(self, body):
        r = self.s.post(f"{self.base}/kb", json=body, timeout=TIMEOUT)
        r.raise_for_status()
        return r.json()

    def upload(self, kb_id, name, data):
        r = self.s.post(
            f"{self.base}/kb/{kb_id}/documents", files={"file": (name, data)}, timeout=TIMEOUT
        )
        r.raise_for_status()
        return r.json()

    def retry(self, doc_id):
        r = self.s.post(f"{self.base}/rag/documents/{doc_id}/retry", timeout=TIMEOUT)
        r.raise_for_status()
        return r.json()


def embed_body_from_env(env) -> dict:
    body = {}
    for key, var in (
        ("embedding_provider", "BETTYOS_EMBED_PROVIDER"),
        ("embedding_model", "BETTYOS_EMBED_MODEL"),
        ("embedding_secret_id", "BETTYOS_EMBED_SECRET_ID"),
        ("embedding_endpoint_id", "BETTYOS_EMBED_ENDPOINT_ID"),
    ):
        if env.get(var):
            body[key] = env[var]
    return body


def read_export(export_dir: str):
    root = Path(export_dir)
    with (root / "collections.jsonl").open(encoding="utf-8") as f:
        collections = [json.loads(line) for line in f if line.strip()]
    with (root / "documents.jsonl").open(encoding="utf-8") as f:
        documents = [json.loads(line) for line in f if line.strip()]
    return collections, documents


def run(client: Client, export_dir: str, embed: dict, dry_run: bool, log=print) -> dict:
    collections, documents = read_export(export_dir)
    kbs = {kb["name"]: kb for kb in client.list_kbs()}
    stats = {"kbs_created": 0, "created": 0, "skipped": 0, "retried": 0}
    for col in collections:
        kb = kbs.get(col["name"])
        if kb is None:
            stats["kbs_created"] += 1
            if dry_run:
                log(f"[dry-run] create KB {col['name']!r}")
                kb = {"id": None}
            else:
                if not embed.get("embedding_provider") or not embed.get("embedding_model"):
                    sys.exit(
                        "Set BETTYOS_EMBED_PROVIDER and BETTYOS_EMBED_MODEL (+ SECRET_ID or ENDPOINT_ID) to create KBs."
                    )
                kb = client.create_kb(
                    {
                        "name": col["name"],
                        "description": col.get("description"),
                        "scope": "org",
                        **embed,
                    }
                )
                log(f"created KB {col['name']!r} {kb['id']}")
        have = {d["filename"]: d for d in client.list_docs(kb["id"])} if kb["id"] else {}
        for doc in documents:
            if doc["collection_id"] != col["collection_id"]:
                continue
            ext, data = pick_payload(doc, export_dir)
            name = upload_name(doc, ext)
            if name in have:
                existing = have[name]
                if existing.get("status") == "failed":
                    # worker failed it (e.g. no embedding key then); re-index, don't re-upload
                    stats["retried"] += 1
                    if dry_run:
                        log(f"[dry-run] retry failed {name}")
                    else:
                        client.retry(existing["id"])
                        log(f"retried {name}")
                else:
                    stats["skipped"] += 1
                continue
            stats["created"] += 1
            if dry_run:
                log(f"[dry-run] upload {name} ({len(data)} bytes) to {col['name']!r}")
                continue
            if not data:
                stats["created"] -= 1
                stats["skipped"] += 1
                log(f"skip empty document {name}")
                continue
            client.upload(kb["id"], name, data)
            log(f"uploaded {name}")
    log(json.dumps(stats))
    return stats


def main(argv=None, env=None) -> int:
    env = os.environ if env is None else env
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("export_dir")
    p.add_argument("--dry-run", action="store_true", help="print what would happen, change nothing")
    args = p.parse_args(argv)
    if not env.get("BETTYOS_URL"):
        sys.exit("BETTYOS_URL is required")
    client = Client(env["BETTYOS_URL"])
    if env.get("BETTYOS_TOKEN"):
        client.s.headers["Authorization"] = "Bearer " + env["BETTYOS_TOKEN"]
    elif env.get("BETTYOS_EMAIL") and env.get("BETTYOS_PASSWORD"):
        client.login(env["BETTYOS_EMAIL"], env["BETTYOS_PASSWORD"])
    else:
        sys.exit("Set BETTYOS_TOKEN, or BETTYOS_EMAIL and BETTYOS_PASSWORD")
    run(client, args.export_dir, embed_body_from_env(env), args.dry_run)
    return 0


if __name__ == "__main__":
    sys.exit(main())
