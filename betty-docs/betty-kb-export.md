# Betty knowledge base: export and import into BettyOS

Read from code only (Betty `main`, AgenticOS v1.52.0 on `betty`). Nothing here was run against a live system. Every export command is a read.

## 1. Where Betty keeps it

Schema `betty_workforce`, no foreign keys (`betty-next/db/migrations/033_knowledge_base.sql:12-80`):

| Table | Holds |
|---|---|
| `kb_collection` | `collection_id`, `slug`, `name`, `description`, `enabled`, `ask_betty_enabled`; `tenant_key` added in `089_kb_collection_tenant.sql:19` |
| `kb_source` | one per upload/URL/note/Notion page: `collection_id`, `kind` (`notion`,`file`,`url`,`note`; `119_kb_note_source_kind.sql`), `label`, `locator`, `config` jsonb |
| `kb_document` | `document_id`, `source_id`, `collection_id`, `title`, `stable_url`, `content_text` (extracted text), `metadata` jsonb, `tombstoned` |
| `kb_chunk` | chunks plus `embedding vector(1536)`. Not exported: BettyOS re-embeds. |

Original files: S3, bucket `BETTY_UPLOAD_S3_BUCKET`, region `BETTY_UPLOAD_S3_REGION` or `AWS_REGION` (`lib/betty/upload-storage.ts:262-267`). Object key = `kb_source.locator` for `kind='file'` (`app/api/knowledge-base/collections/[collectionId]/sources/file/route.ts:130`, `upload-storage.ts:85`). Original file name is `kb_source.config->>'originalFileName'` (same route, line 130). Non-file kinds have no object.

## 2. Export (run on the Betty host)

Set the DB container and creds once. Find names with `docker ps`; take `PGUSER`/`PGDATABASE` from the app container env (do not paste secrets into chat).

```bash
export OUT=~/betty-kb-export; mkdir -p $OUT/files
PSQL="docker exec -i <postgres-container> psql -U <user> -d <db> -At"

# collections, one tenant only. :tenant is REQUIRED (no default): it must equal the app's
# BETTY_TENANT_ID, or 'default' when that is unset (migration 089, lib/betty/tenant.ts).
# Check: docker exec <app-container> printenv BETTY_TENANT_ID   (empty output = 'default')
TENANT=default   # or the BETTY_TENANT_ID value
# (psql does not expand :'tenant' inside -c, so the SQL goes in on stdin)
$PSQL -v tenant="$TENANT" > $OUT/collections.jsonl <<'SQL'
select row_to_json(t) from (select collection_id, slug, name, description, tenant_key
  from betty_workforce.kb_collection where enabled and tenant_key = :'tenant' order by name) t;
SQL

# documents, with extracted text and source info (same tenant filter)
$PSQL -v tenant="$TENANT" > $OUT/documents.jsonl <<'SQL'
select row_to_json(t) from (
  select d.document_id, d.collection_id, d.source_id, s.kind as source_kind, s.label as source_label,
         s.locator, s.config->>'originalFileName' as original_file_name,
         d.title, d.stable_url, d.content_hash, d.metadata, d.content_text
  from betty_workforce.kb_document d
  join betty_workforce.kb_source s on s.source_id = d.source_id
  join betty_workforce.kb_collection c on c.collection_id = d.collection_id
  where not d.tombstoned and c.enabled and c.tenant_key = :'tenant'
  order by d.collection_id, d.title) t;
SQL

# counts to compare with the import
$PSQL -v tenant="$TENANT" <<'SQL'
select c.name, count(*) from betty_workforce.kb_document d
  join betty_workforce.kb_collection c using (collection_id)
  where not d.tombstoned and c.tenant_key = :'tenant' group by 1 order by 1;
SQL

# original files (reads only). Needs the AWS CLI with the instance role on the host.
$PSQL -v tenant="$TENANT" > $OUT/file_keys.txt <<'SQL'
select distinct s.locator from betty_workforce.kb_source s
  join betty_workforce.kb_document d using (source_id)
  join betty_workforce.kb_collection c on c.collection_id = d.collection_id
  where s.kind='file' and not d.tombstoned and c.tenant_key = :'tenant';
SQL
while read -r k; do mkdir -p "$OUT/files/$(dirname "$k")"; aws s3 cp "s3://$BETTY_UPLOAD_S3_BUCKET/$k" "$OUT/files/$k" --only-show-errors; done < $OUT/file_keys.txt
```

`row_to_json` emits one line per row, newlines escaped, so the files are JSONL. Without the original files the importer uploads `content_text` as `.md`.

## 3. Import (any host with Python and `requests`)

```bash
export BETTYOS_URL=https://bettyos-api.t3.group
export BETTYOS_TOKEN=...            # or BETTYOS_EMAIL + BETTYOS_PASSWORD
export BETTYOS_EMBED_PROVIDER=openai BETTYOS_EMBED_MODEL=text-embedding-3-small
export BETTYOS_EMBED_SECRET_ID=<vault key id>   # or BETTYOS_EMBED_ENDPOINT_ID for ollama
# --dry-run still logs in and reads KB/document lists; it writes nothing
python3 scripts/betty-kb-import/import.py $OUT --dry-run
python3 scripts/betty-kb-import/import.py $OUT
```

Re-runs skip documents already uploaded. The upload API has no metadata field, so the Betty `document_id` is kept in the uploaded file name (`<title>--<document_id>.<ext>`), which is also the idempotency key.

## 4. AgenticOS embedding facts (v1.52.0)

- **Provider and model:** chosen per knowledge base, no deployment default. Catalog: OpenRouter, OpenAI, Ollama (`backend/app/core/catalog/embedding_providers.json:3,21,29`). Create refuses without `embedding_provider` and `embedding_model` (`app/services/knowledge_base.py:655-661`, `app/services/ingestion_config.py:450-455`). Model must be in `EMBEDDING_DIMENSIONS` (`app/services/rag/config.py:148-171`). The model is frozen at creation, provider and key can change later (`app/schemas/knowledge_base.py:94-97`).
- **Env vars:** none. `backend/.env.example:150-154` says so. The key is an organization vault secret (`embedding_secret_id`); a keyless provider uses a `local_services` row of kind `embedding` (`embedding_endpoint_id`) (`app/db/models/knowledge_base.py:72-84`). No deployment-wide key (`app/services/embedding_resolution.py:11`).
- **Nothing new configured?** No. A new KB must name a vault key (`knowledge_base.py:688-693`) or an Ollama endpoint (`knowledge_base.py:676-686`). There is no built-in local model; Ollama is a server somebody runs. So: an OpenAI or OpenRouter key in the vault, or a deployed Ollama (e.g. `bge-m3`, 1024), is the minimum.
- **Bedrock / Cohere embed v4:** not supported. Embedding catalog has neither (`embedding_providers.json`); the only Bedrock code is for chat models (`app/agents/model_resolver.py:325`). Betty's vectors are 1536-wide (`betty-next/lib/betty/knowledge-base/embed.ts:8`, Cohere via its model gateway, `embed.ts:30,52`), so they cannot be copied across anyway. `text-embedding-3-small` is also 1536 (`config.py:149`) but a different space: re-embed.
- **Upload before embeddings work:** the KB itself cannot be created without a key or endpoint, but once it exists, upload only stores the file, writes a tracked document and queues a job (`app/services/rag_document.py:373-408`). Embedding happens in the worker, which fails the document with the reason when no key resolves (`app/worker/tasks/rag_tasks.py:89-95`, `545`). Failed documents are re-indexed with `POST /api/v1/rag/documents/{doc_id}/retry` (`app/api/routes/v1/rag.py:528-541`), and `PATCH /knowledge-bases/{id}` can supply a key later (`knowledge_bases.py:111-124`). So: create KBs with a key, or create with a placeholder and fix later, and retry failures.
- **Formats:** `.txt .md .docx` native, `.pdf` with the default parser (`config.py:20,126`).
