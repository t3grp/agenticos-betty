"""Bedrock chat models run on the backend's AWS identity, with no stored key.

Everything is mocked: no test here reaches AWS or any other network.
"""

import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from pydantic import BaseModel
from pydantic_ai import Agent
from pydantic_ai.settings import ModelSettings

from app.agents.model_resolver import PROVIDERS, ResolvedCredential, build_model, lacks_key
from app.core.exceptions import BadRequestError, ConfigurationError
from app.core.permissions import AuthContext, OrgRoleName
from app.core.secret_kinds import NoSecret
from app.services.model_profile import ModelProfileService

OPUS = "global.anthropic.claude-opus-5-5"
SONNET = "global.anthropic.claude-sonnet-5-5"


def _ctx() -> AuthContext:
    return AuthContext(
        user_id=uuid.uuid4(),
        organization_id=uuid.uuid4(),
        role=OrgRoleName.ADMIN,
    )


def _db():
    db = MagicMock()
    db.flush = AsyncMock()
    db.execute = AsyncMock(return_value=MagicMock(scalar_one_or_none=MagicMock(return_value=None)))
    return db


class Answer(BaseModel):
    value: int


class _EventStream:
    """The botocore event stream: iterable, and closed when the response is done."""

    def __init__(self, events):
        self._events = iter(events)

    def __iter__(self):
        return self._events

    def close(self):
        pass


def _client():
    """A Bedrock Runtime client that streams one structured answer."""
    client = MagicMock()
    events = [
        {"messageStart": {"role": "assistant"}},
        {
            "contentBlockStart": {
                "contentBlockIndex": 0,
                "start": {"toolUse": {"toolUseId": "t1", "name": "final_result"}},
            }
        },
        {
            "contentBlockDelta": {
                "contentBlockIndex": 0,
                "delta": {"toolUse": {"input": '{"value": 1}'}},
            }
        },
        {"contentBlockStop": {"contentBlockIndex": 0}},
        {"messageStop": {"stopReason": "tool_use"}},
        {
            "metadata": {
                "usage": {"inputTokens": 1, "outputTokens": 1, "totalTokens": 2},
                "metrics": {"latencyMs": 1},
            }
        },
    ]
    client.converse_stream.side_effect = lambda **_: {"stream": _EventStream(events)}
    return client


def _boto_session(client):
    session = MagicMock()
    session.client.return_value = client
    return MagicMock(return_value=session)


class TestCreatingAProfile:
    @pytest.mark.anyio
    async def test_an_admin_creates_a_bedrock_profile_with_no_secret(self):
        with (
            patch(
                "app.services.model_profile.credential_repo.create_profile", new=AsyncMock()
            ) as create,
            patch("app.services.model_profile.record_audit", new=AsyncMock()),
            patch.object(ModelProfileService, "_listed_model", new=AsyncMock(return_value=None)),
        ):
            await ModelProfileService(_db()).create_profile(
                _ctx(), label="Opus", provider="bedrock", model=OPUS, secret_id=None
            )

        assert create.await_args.kwargs["secret_id"] is None
        assert create.await_args.kwargs["model"] == OPUS

    @pytest.mark.anyio
    @pytest.mark.security
    async def test_a_profile_naming_a_vault_secret_is_refused(self):
        with (
            patch(
                "app.services.model_profile.credential_repo.create_profile", new=AsyncMock()
            ) as create,
            pytest.raises(BadRequestError) as exc,
        ):
            await ModelProfileService(_db()).create_profile(
                _ctx(), label="Opus", provider="bedrock", model=OPUS, secret_id=uuid.uuid4()
            )

        assert "no vault key applies" in exc.value.message
        assert exc.value.details["fields"][0]["field"] == "secret_id"
        create.assert_not_awaited()

    def test_the_catalog_says_the_provider_takes_no_key(self):
        assert PROVIDERS["bedrock"].ambient
        assert not any(spec.ambient for pid, spec in PROVIDERS.items() if pid != "bedrock")
        assert not lacks_key("bedrock", secret_id=None, base_url=None, runs_without_key=True)

    def test_a_profile_whose_vault_key_was_deleted_is_still_refused(self):
        assert lacks_key("bedrock", secret_id=None, base_url=None, runs_without_key=False)

    @pytest.mark.anyio
    async def test_a_keyless_bedrock_profile_resolves_to_no_secret(self):
        profile = MagicMock()
        profile.provider = "bedrock"
        profile.secret_id = None
        profile.runs_without_key = True
        profile.base_url = None
        profile.api = None
        profile.region = None
        profile.custom_pricing = None
        profile.member_assertion = None

        credential = await ModelProfileService(_db()).resolve_credential(uuid.uuid4(), profile)

        assert isinstance(credential.secret, NoSecret)


class TestBuildingTheClient:
    def test_the_client_comes_from_the_default_chain_and_aws_region(self, monkeypatch):
        monkeypatch.setenv("AWS_REGION", "ap-southeast-1")
        monkeypatch.delenv("AWS_BEARER_TOKEN_BEDROCK", raising=False)
        session_class = _boto_session(_client())

        with patch("pydantic_ai.providers.bedrock.boto3.Session", session_class):
            build_model(ResolvedCredential(provider="bedrock", secret=NoSecret()), OPUS)

        kwargs = session_class.call_args.kwargs
        assert kwargs["region_name"] == "ap-southeast-1"
        assert not {k for k in kwargs if k.startswith("aws_") and kwargs[k] is not None}

    def test_without_a_region_the_error_names_the_setting(self, monkeypatch):
        monkeypatch.delenv("AWS_REGION", raising=False)
        monkeypatch.delenv("AWS_DEFAULT_REGION", raising=False)

        with pytest.raises(ConfigurationError, match="AWS_REGION"):
            build_model(ResolvedCredential(provider="bedrock", secret=NoSecret()), OPUS)


class TestWhatTheModelIsSent:
    @pytest.mark.anyio
    @pytest.mark.parametrize("model_id", [OPUS, SONNET])
    async def test_no_temperature_and_no_forced_tool_choice(self, monkeypatch, model_id):
        """Betty's model-gateway.ts notes Opus/Sonnet 5.5 reject both on Bedrock."""
        monkeypatch.setenv("AWS_REGION", "ap-southeast-1")
        client = _client()
        with patch("pydantic_ai.providers.bedrock.boto3.Session", _boto_session(client)):
            model = build_model(ResolvedCredential(provider="bedrock", secret=NoSecret()), model_id)
        agent = Agent(
            model, output_type=Answer, model_settings=ModelSettings(temperature=0.3, top_p=0.9)
        )

        @agent.tool_plain
        def lookup(x: int) -> int:
            return x

        with pytest.warns(UserWarning, match="not supported"):
            await agent.run("hi")

        sent = client.converse_stream.call_args.kwargs
        assert "temperature" not in sent.get("inferenceConfig", {})
        assert "topP" not in sent.get("inferenceConfig", {})
        tool_choice = sent["toolConfig"].get("toolChoice", {})
        assert "any" not in tool_choice
        assert "tool" not in tool_choice

    @pytest.mark.anyio
    async def test_resolving_a_deleted_key_profile_refuses_the_run(self):
        profile = MagicMock()
        profile.provider = "bedrock"
        profile.secret_id = None
        profile.runs_without_key = False
        profile.base_url = None
        profile.custom_pricing = None
        profile.member_assertion = None

        with pytest.raises(BadRequestError, match="no key configured"):
            await ModelProfileService(_db()).resolve_credential(uuid.uuid4(), profile)


class TestEditingABedrockProfile:
    @pytest.mark.anyio
    @pytest.mark.parametrize("stored_key", [None, uuid.uuid4()])
    async def test_a_rename_never_changes_how_the_profile_authenticates(self, stored_key):
        """A deleted-key profile stays refused; a legacy keyed one can still be renamed."""
        from app.schemas.model_profile import ModelProfileUpdate

        profile = MagicMock()
        profile.provider = "bedrock"
        profile.secret_id = stored_key
        profile.runs_without_key = False
        profile.base_url = None
        profile.api = None
        profile.region = None
        profile.label = "old"
        profile.member_assertion = None
        service = ModelProfileService(_db())

        with (
            patch.object(service, "_get_profile", new=AsyncMock(return_value=profile)),
            patch.object(service, "_check_label_free", new=AsyncMock()),
            patch.object(service, "_check_key", new=AsyncMock()),
            patch(
                "app.services.model_profile.credential_repo.update_profile", new=AsyncMock()
            ) as update,
            patch("app.services.model_profile.record_audit", new=AsyncMock()),
        ):
            await service.update_profile(
                _ctx(), profile.id, ModelProfileUpdate(label="renamed", secret_id=stored_key)
            )

        written = update.await_args.kwargs["update_data"]
        assert written.get("runs_without_key") is not True
