"""Embeddings through Amazon Bedrock (Cohere Embed v4), so documents stay in the AWS account.

Authentication is the backend's own: boto3's default chain, which reads
`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and `AWS_SESSION_TOKEN` or an
instance role. The region is `AWS_REGION` (or `AWS_DEFAULT_REGION`). A collection on
this provider names no vault key and no local service.

Model ids (AWS model card for Embed v4): `cohere.embed-v4:0` is in-region only where
Bedrock lists it, which does not include ap-southeast-1. There the only route is the
inference profile `global.cohere.embed-v4:0`, which may be served from another
region. Both ids produce the same vectors, so both are catalogued at one width.

Width is fixed at 1536, Cohere's default and what Betty indexed with; it is also
under pgvector's 2000-dimension HNSW limit. A collection records its own width.
"""

import json
import logging
import os
from typing import Any
from uuid import UUID

from botocore.exceptions import BotoCoreError, ClientError

from app.core.exceptions import ConfigurationError
from app.core.field_errors import refused_field
from app.services.rag.embeddings import BaseEmbeddingProvider, _chunk_texts
from app.services.rag.models import Document

logger = logging.getLogger(__name__)

# Cohere's documented cap on `texts` per invoke_model call.
MAX_TEXTS_PER_CALL = 96
# Cohere also caps tokens per call (128k). Dense spreadsheet chunks tokenise at one
# to two characters a token, so 96 full 2,500-character chunks can exceed it: a
# call is closed early once its characters would pass this budget.
MAX_CHARS_PER_CALL = 100_000
OUTPUT_DIMENSION = 1536


def _call_batches(texts: list[str]) -> list[list[str]]:
    """Group `texts` so each call stays within both the text and character caps."""
    batches: list[list[str]] = []
    current: list[str] = []
    size = 0
    for text in texts:
        if current and (
            len(current) >= MAX_TEXTS_PER_CALL or size + len(text) > MAX_CHARS_PER_CALL
        ):
            batches.append(current)
            current, size = [], 0
        current.append(text)
        size += len(text)
    if current:
        batches.append(current)
    return batches


def refuse_vault_choices(
    provider: Any, *, secret_id: UUID | None, endpoint_id: UUID | None
) -> None:
    """A provider that authenticates from the environment takes no key and no service."""
    if secret_id is not None:
        raise refused_field(
            "embedding_secret_id",
            f"{provider.name} authenticates with the backend's AWS credentials; no vault key applies.",
        )
    if endpoint_id is not None:
        raise refused_field(
            "embedding_endpoint_id",
            f"{provider.name} is reached at its AWS regional endpoint; no local service applies.",
        )


def _vectors(body: dict[str, Any]) -> list[list[float]]:
    """Float vectors from either response shape Bedrock documents."""
    embeddings = body["embeddings"]
    return embeddings["float"] if isinstance(embeddings, dict) else embeddings


class BedrockEmbeddingProvider(BaseEmbeddingProvider):
    def __init__(self, model: str, client: Any | None = None) -> None:
        self.model = model
        self._client = client

    @property
    def client(self) -> Any:
        if self._client is None:
            region = os.environ.get("AWS_REGION") or os.environ.get("AWS_DEFAULT_REGION")
            if not region:
                raise ConfigurationError(
                    message="Set AWS_REGION on the backend to embed through Amazon Bedrock.",
                    details={"model": self.model},
                )
            import boto3

            self._client = boto3.client("bedrock-runtime", region_name=region)
        return self._client

    def _embed(self, texts: list[str], input_type: str) -> list[list[float]]:
        vectors: list[list[float]] = []
        for batch in _call_batches(texts):
            body = {
                "input_type": input_type,
                "texts": batch,
                "embedding_types": ["float"],
                "output_dimension": OUTPUT_DIMENSION,
            }
            try:
                response = self.client.invoke_model(
                    modelId=self.model,
                    body=json.dumps(body),
                    contentType="application/json",
                    accept="application/json",
                )
                got = _vectors(json.loads(response["body"].read()))
            except (ClientError, BotoCoreError) as error:
                logger.exception("bedrock_embed_failed", extra={"model": self.model})
                raise ConfigurationError(
                    message=(
                        f"Amazon Bedrock refused the embedding request for '{self.model}'. "
                        "Check the backend's AWS credentials, region and that the model is enabled."
                    ),
                    details={"model": self.model},
                ) from error
            if len(got) != len(batch):
                raise ConfigurationError(
                    message="Amazon Bedrock returned the wrong number of embeddings.",
                    details={"model": self.model, "sent": len(batch), "received": len(got)},
                )
            vectors.extend(got)
        return vectors

    def embed_queries(self, texts: list[str]) -> list[list[float]]:
        return self._embed(texts, "search_query")

    def embed_document(self, document: Document) -> list[list[float]]:
        return self._embed(_chunk_texts(document), "search_document")

    def warmup(self) -> None:
        pass
