"""Storage for dashboard profiles: `betty_workforce.dashboard_profiles`.

betty-next also falls back to a local JSON file and writes an auth audit event on each call;
both are dropped here (no local disk state in a container, and BettyOS audits at its own layer).
"""

import json
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.betty.dashboard.profiles import SCHEMA_VERSION


async def read_profile(
    session: AsyncSession, actor: str, profile_name: str, module_id: str
) -> dict[str, Any] | None:
    row = (
        await session.execute(
            text(
                """
                select actor_identifier, profile_name, module_id, layout_payload
                from betty_workforce.dashboard_profiles
                where actor_identifier = :actor and profile_name = :name
                  and module_id = :module and schema_version = :version
                limit 1
                """
            ),
            {"actor": actor, "name": profile_name, "module": module_id, "version": SCHEMA_VERSION},
        )
    ).mappings().first()
    if row is None:
        return None
    payload = row["layout_payload"]
    if isinstance(payload, str):
        payload = json.loads(payload)
    return {
        **payload,
        "actorIdentifier": row["actor_identifier"],
        "profileName": row["profile_name"],
        "moduleId": row["module_id"],
        "schemaVersion": SCHEMA_VERSION,
    }


async def save_profile(session: AsyncSession, profile: dict[str, Any]) -> dict[str, Any]:
    await session.execute(
        text(
            """
            insert into betty_workforce.dashboard_profiles
              (actor_identifier, profile_name, module_id, schema_version, layout_payload, updated_at)
            values (:actor, :name, :module, :version, cast(:payload as jsonb), now())
            on conflict (actor_identifier, profile_name, module_id, schema_version)
            do update set layout_payload = excluded.layout_payload, updated_at = now()
            """
        ),
        {
            "actor": profile["actorIdentifier"],
            "name": profile["profileName"],
            "module": profile["moduleId"],
            "version": profile["schemaVersion"],
            "payload": json.dumps(profile),
        },
    )
    return profile


async def delete_profile(session: AsyncSession, actor: str, profile_name: str, module_id: str) -> None:
    await session.execute(
        text(
            """
            delete from betty_workforce.dashboard_profiles
            where actor_identifier = :actor and profile_name = :name
              and module_id = :module and schema_version = :version
            """
        ),
        {"actor": actor, "name": profile_name, "module": module_id, "version": SCHEMA_VERSION},
    )
