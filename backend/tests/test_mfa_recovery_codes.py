"""MFA recovery-code compatibility and one-time consumption."""

from datetime import UTC, datetime, timedelta
from hashlib import sha256
from typing import Any
from uuid import uuid4

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.clients.redis import RedisClient
from app.core.exceptions import AuthenticationError
from app.db.models.user import User
from app.repositories import user as user_repo
from app.services import mfa
from app.services.session import SessionService


@pytest.mark.anyio
@pytest.mark.security
@pytest.mark.parametrize("legacy_code", ["ABCD-2EFG", "abcd2efg", "abcd 2efg"])
async def test_recovery_codes_accept_legacy_hashes_and_remain_single_use(
    legacy_code: str, monkeypatch: pytest.MonkeyPatch, mock_db_session: AsyncSession
) -> None:
    current_code = "c0ffee1234567890" * 2
    legacy_hash = sha256(b"ABCD2EFG").hexdigest()
    current_hash = mfa._recovery_hash(current_code)
    user = User(id=uuid4(), email="mfa@example.com", hashed_password=None)
    user.totp_recovery_hashes = [legacy_hash, current_hash]

    async def update_user(_db: AsyncSession, *, db_user: User, update_data: dict[str, Any]) -> User:
        for field, value in update_data.items():
            setattr(db_user, field, value)
        return db_user

    monkeypatch.setattr(user_repo, "update", update_user)
    service = mfa.MfaService(mock_db_session, RedisClient(), SessionService(mock_db_session))

    await service._consume_unlocked_factor(user, legacy_code, "recovery", secret="")
    assert user.totp_recovery_hashes == [current_hash]
    with pytest.raises(AuthenticationError):
        await service._consume_unlocked_factor(user, legacy_code, "recovery", secret="")
    assert user.totp_recovery_hashes == [current_hash]

    await service._consume_unlocked_factor(user, current_code, "recovery", secret="")
    assert user.totp_recovery_hashes == []
    with pytest.raises(AuthenticationError):
        await service._consume_unlocked_factor(user, current_code, "recovery", secret="")
    assert user.totp_recovery_hashes == []


@pytest.mark.anyio
@pytest.mark.security
async def test_migrated_codes_sunset_without_disabling_current_codes(
    monkeypatch: pytest.MonkeyPatch, mock_db_session: AsyncSession
) -> None:
    legacy_code = "ABCD-2EFG"
    current_code = "c0ffee1234567890" * 2
    legacy_hash = sha256(b"ABCD2EFG").hexdigest()
    current_hash = mfa._recovery_hash(current_code)
    user = User(id=uuid4(), email="mfa@example.com", hashed_password=None)
    user.totp_recovery_hashes = [legacy_hash, current_hash]

    async def update_user(_db: AsyncSession, *, db_user: User, update_data: dict[str, Any]) -> User:
        for field, value in update_data.items():
            setattr(db_user, field, value)
        return db_user

    monkeypatch.setattr(user_repo, "update", update_user)
    monkeypatch.setattr(
        mfa, "_LEGACY_RECOVERY_CODES_SUNSET", datetime.now(UTC) - timedelta(seconds=1)
    )
    service = mfa.MfaService(mock_db_session, RedisClient(), SessionService(mock_db_session))

    with pytest.raises(AuthenticationError):
        await service._consume_unlocked_factor(user, legacy_code, "recovery", secret="")
    assert user.totp_recovery_hashes == [legacy_hash, current_hash]

    await service._consume_unlocked_factor(user, current_code, "recovery", secret="")
    assert user.totp_recovery_hashes == [legacy_hash]


@pytest.mark.anyio
@pytest.mark.security
@pytest.mark.parametrize("versioned", [False, True])
async def test_status_marks_only_unprefixed_recovery_hashes_for_rotation(
    versioned: bool, monkeypatch: pytest.MonkeyPatch, mock_db_session: AsyncSession
) -> None:
    monkeypatch.setattr(
        mfa, "_LEGACY_RECOVERY_CODES_SUNSET", datetime.now(UTC) + timedelta(days=1)
    )
    code = "c0ffee1234567890" * 2
    current_hash = mfa._recovery_hash(code)
    stored_hash = (
        current_hash
        if versioned
        else current_hash.removeprefix(mfa._RECOVERY_HASH_V2_PREFIX)
    )
    user = User(
        id=uuid4(),
        email="mfa@example.com",
        hashed_password=None,
        totp_secret="sealed",
        totp_recovery_hashes=[stored_hash],
    )
    service = mfa.MfaService(mock_db_session, RedisClient(), SessionService(mock_db_session))

    assert service.status(user).legacy_recovery_codes == (not versioned)


@pytest.mark.anyio
@pytest.mark.security
async def test_unprefixed_current_recovery_hash_remains_accepted_after_sunset(
    monkeypatch: pytest.MonkeyPatch, mock_db_session: AsyncSession
) -> None:
    current_code = "c0ffee1234567890" * 2
    current_hash = mfa._recovery_hash(current_code).removeprefix(
        mfa._RECOVERY_HASH_V2_PREFIX
    )
    user = User(id=uuid4(), email="mfa@example.com", hashed_password=None)
    user.totp_recovery_hashes = [current_hash]
    monkeypatch.setattr(
        mfa, "_LEGACY_RECOVERY_CODES_SUNSET", datetime.now(UTC) - timedelta(seconds=1)
    )

    async def update_user(_db: AsyncSession, *, db_user: User, update_data: dict[str, Any]) -> User:
        for field, value in update_data.items():
            setattr(db_user, field, value)
        return db_user

    monkeypatch.setattr(user_repo, "update", update_user)
    service = mfa.MfaService(mock_db_session, RedisClient(), SessionService(mock_db_session))

    await service._consume_unlocked_factor(user, current_code, "recovery", secret="")
    assert user.totp_recovery_hashes == []


@pytest.mark.anyio
@pytest.mark.security
async def test_short_unprefixed_recovery_hash_is_rejected_after_sunset(
    monkeypatch: pytest.MonkeyPatch, mock_db_session: AsyncSession
) -> None:
    short_code = "12345678"
    unprefixed_hash = mfa._recovery_hash(short_code).removeprefix(
        mfa._RECOVERY_HASH_V2_PREFIX
    )
    user = User(id=uuid4(), email="mfa@example.com", hashed_password=None)
    user.totp_recovery_hashes = [unprefixed_hash]
    monkeypatch.setattr(
        mfa, "_LEGACY_RECOVERY_CODES_SUNSET", datetime.now(UTC) - timedelta(seconds=1)
    )

    async def update_user(_db: AsyncSession, *, db_user: User, update_data: dict[str, Any]) -> User:
        for field, value in update_data.items():
            setattr(db_user, field, value)
        return db_user

    monkeypatch.setattr(user_repo, "update", update_user)
    service = mfa.MfaService(mock_db_session, RedisClient(), SessionService(mock_db_session))

    with pytest.raises(AuthenticationError):
        await service._consume_unlocked_factor(user, short_code, "recovery", secret="")
    assert user.totp_recovery_hashes == [unprefixed_hash]
