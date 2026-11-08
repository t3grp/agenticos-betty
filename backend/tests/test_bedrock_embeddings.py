"""Bedrock (Cohere Embed v4) embeddings: input_type, width, batching, catalog and wiring."""

import io
import json
from unittest.mock import MagicMock

import pytest

from app.core.exceptions import ConfigurationError
from app.services.embedding_resolution import EmbeddingKeySource
from app.services.rag import embedding_providers
from app.services.rag.bedrock_embeddings import (
    MAX_CHARS_PER_CALL,
    MAX_TEXTS_PER_CALL,
    OUTPUT_DIMENSION,
    BedrockEmbeddingProvider,
)
from app.services.rag.config import EmbeddingsConfig, RAGSettings
from app.services.rag.embeddings import EmbeddingService

MODEL = "global.cohere.embed-v4:0"


def _client(float_key: bool = False) -> MagicMock:
    def invoke_model(*, modelId: str, body: str, contentType: str, accept: str) -> dict:
        texts = json.loads(body)["texts"]
        vectors = [[0.1] * OUTPUT_DIMENSION for _ in texts]
        payload = {"embeddings": {"float": vectors} if float_key else vectors}
        return {"body": io.BytesIO(json.dumps(payload).encode())}

    return MagicMock(invoke_model=MagicMock(side_effect=invoke_model))


def _bodies(client: MagicMock) -> list[dict]:
    return [json.loads(c.kwargs["body"]) for c in client.invoke_model.call_args_list]


def _document(count: int) -> MagicMock:
    return MagicMock(chunked_pages=[MagicMock(chunk_content=f"c{n}") for n in range(count)])


class TestInputType:
    def test_indexing_sends_search_document(self):
        client = _client()
        BedrockEmbeddingProvider(MODEL, client=client).embed_document(_document(2))

        assert [b["input_type"] for b in _bodies(client)] == ["search_document"]
        assert client.invoke_model.call_args.kwargs["modelId"] == MODEL

    def test_searching_sends_search_query(self):
        client = _client()
        BedrockEmbeddingProvider(MODEL, client=client).embed_queries(["q"])

        assert _bodies(client)[0]["input_type"] == "search_query"


class TestVectors:
    @pytest.mark.parametrize("float_key", [False, True])
    def test_have_the_chosen_dimension_in_either_response_shape(self, float_key):
        client = _client(float_key)
        out = BedrockEmbeddingProvider(MODEL, client=client).embed_queries(["a", "b"])

        assert len(out) == 2
        assert {len(v) for v in out} == {1536}
        assert _bodies(client)[0]["output_dimension"] == 1536

    def test_wrong_count_is_refused(self):
        client = _client()
        provider = BedrockEmbeddingProvider(MODEL, client=client)
        client.invoke_model.side_effect = lambda **_: {
            "body": io.BytesIO(json.dumps({"embeddings": [[0.0]]}).encode())
        }
        with pytest.raises(ConfigurationError):
            provider.embed_queries(["a", "b"])


class TestBatching:
    def test_splits_above_the_limit_and_keeps_order(self):
        client = _client()
        total = MAX_TEXTS_PER_CALL * 2 + 5
        out = BedrockEmbeddingProvider(MODEL, client=client).embed_document(_document(total))

        sizes = [len(b["texts"]) for b in _bodies(client)]
        assert sizes == [96, 96, 5]
        assert len(out) == total
        assert _bodies(client)[2]["texts"][0] == f"c{MAX_TEXTS_PER_CALL * 2}"

    def test_a_call_closes_before_its_characters_pass_the_token_budget(self):
        """Dense spreadsheet chunks reach the token cap at 96 texts, so the cap is characters."""
        client = _client()
        pages = [MagicMock(chunk_content="x" * 2500) for _ in range(100)]
        out = BedrockEmbeddingProvider(MODEL, client=client).embed_document(
            MagicMock(chunked_pages=pages)
        )

        bodies = _bodies(client)
        assert [len(b["texts"]) for b in bodies] == [40, 40, 20]
        assert all(sum(len(t) for t in b["texts"]) <= MAX_CHARS_PER_CALL for b in bodies)
        assert len(out) == 100


class TestCatalogAndWiring:
    def test_both_model_ids_are_served_at_1536(self):
        entry = embedding_providers.require("bedrock", model="cohere.embed-v4:0", dim=1536)
        assert entry.env_credentials and entry.keyless and entry.base_url is None
        assert entry.serves(MODEL, 1536)

    def test_embedding_service_routes_bedrock_and_checks_the_dimension(self):
        settings = RAGSettings(embeddings_config=EmbeddingsConfig(model=MODEL))
        service = EmbeddingService(settings=settings, expected_dim=1536, provider="bedrock")
        assert isinstance(service.provider, BedrockEmbeddingProvider)
        service.provider._client = _client()
        assert len(service.embed_query("hi")) == 1536

    def test_environment_source_can_embed(self):
        assert not EmbeddingKeySource.ENVIRONMENT.is_degraded

    def test_missing_region_is_a_configuration_error(self, monkeypatch):
        monkeypatch.delenv("AWS_REGION", raising=False)
        monkeypatch.delenv("AWS_DEFAULT_REGION", raising=False)
        with pytest.raises(ConfigurationError):
            BedrockEmbeddingProvider(MODEL).embed_queries(["x"])


class TestBedrockIsNotALocalService:
    def test_bedrock_is_not_local_and_ollama_still_is(self):
        assert not embedding_providers.get("bedrock").is_local_service
        assert embedding_providers.get("ollama").is_local_service

    def test_the_create_form_is_not_told_bedrock_is_keyless_local(self):
        local = {e.provider for e in embedding_providers.providers() if e.is_local_service}
        assert "bedrock" not in local and "ollama" in local

    def test_a_local_embedding_service_cannot_be_bedrock(self):
        from app.core.exceptions import BadRequestError
        from app.services.local_service import _check_provider_fits

        _check_provider_fits(kind="embedding", provider="ollama")
        with pytest.raises(BadRequestError) as refusal:
            _check_provider_fits(kind="embedding", provider="bedrock")
        assert "bedrock" not in refusal.value.message.split("choose one of:")[1]


@pytest.mark.anyio
async def test_the_embedder_cache_is_keyed_by_provider():
    import uuid
    from unittest.mock import AsyncMock

    from app.services.embedding_resolution import ResolvedEmbeddings
    from app.services.rag.vectorstore import PgVectorStore

    def resolved(provider: str) -> ResolvedEmbeddings:
        return ResolvedEmbeddings(
            model=MODEL,
            dim=1536,
            api_key="",
            key_source=EmbeddingKeySource.ENVIRONMENT,
            base_url="",
            provider=provider,
            vector_scope=MagicMock(),
        )

    current = {"value": resolved("bedrock")}
    store = PgVectorStore(
        RAGSettings(),
        MagicMock(),
        AsyncMock(side_effect=lambda *_: current["value"]),
        engine=MagicMock(),
    )
    first, _ = await store._for_collection("c", uuid.uuid4())
    current["value"] = resolved("openrouter")
    second, _ = await store._for_collection("c", uuid.uuid4())
    assert first is not second
    assert len(store._services) == 2


class TestAppScopedCollections:
    def test_app_scoped_accepts_bedrock_and_refuses_a_keyed_provider(self):
        from app.core.exceptions import BadRequestError
        from app.services.knowledge_base import _check_provider_fits_scope

        _check_provider_fits_scope(embedding_providers.get("bedrock"), organization_id=None)
        with pytest.raises(BadRequestError) as refusal:
            _check_provider_fits_scope(embedding_providers.get("openai"), organization_id=None)
        assert "server-credentialed" in refusal.value.message
