"""Bedrock (Cohere Embed v4) embeddings: input_type, width, batching, catalog and wiring."""

import io
import json
from unittest.mock import MagicMock

import pytest

from app.core.exceptions import ConfigurationError
from app.services.embedding_resolution import EmbeddingKeySource
from app.services.rag import embedding_providers
from app.services.rag.bedrock_embeddings import (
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
