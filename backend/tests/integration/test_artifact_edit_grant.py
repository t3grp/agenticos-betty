"""What an `edit` grant permits on a data-bound page, and what it leaves to its owner."""

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AuthorizationError
from app.db.models.artifact_share_request import ShareRequestKind
from app.db.models.resource_grant import GrantLevel, Visibility
from app.services.access import ARTIFACT
from app.services.artifact_consent import EDIT_DATA_PERSON_WORDING
from app.services.sharing import Deferred, SharingService
from tests.integration.test_artifact_consent import _world, storage
from tests.integration.test_artifact_edit_data import _level, _page
from tests.integration.test_artifact_requests import _bound_and_shared, _pending

pytestmark = pytest.mark.anyio

__all__ = ["storage"]


class TestEditGrantOnBoundPage:
    async def test_edit_grantee_republish_with_new_layout_and_text_keeps_data(
        self, db: AsyncSession, storage
    ) -> None:
        world = await _world(db)
        bea = await _bound_and_shared(world)
        audience = await world.member(role="viewer")
        before = await world.version(1)

        await world.publish(
            "<main><header><h1>Order pulse</h1><p>Latest fulfilment view</p></header>"
            "<section class='cards'><h2>Customers</h2><p>Orders at a glance</p></section></main>",
            by=bea,
        )

        version = await world.version(2)
        assert version.consent_state == "consented"
        assert version.consent_automatic is True
        assert version.query_fingerprint == before.query_fingerprint
        assert version.sha256 != before.sha256
        assert await world.served(world.olga) == (2, "ok")
        assert await world.served(audience) == (2, "ok")

    async def test_edit_grantee_republish_changing_binding_goes_pending(
        self, db: AsyncSession, storage
    ) -> None:
        world = await _world(db)
        bea = await _bound_and_shared(world)
        audience = await world.member(role="viewer")

        await world.publish(
            "<main><h1>More order detail</h1></main>",
            fields={
                "customer": "Customer",
                "quantity": "Quantity",
            },
            by=bea,
        )

        version = await world.version(2)
        [request] = await _pending(world, ShareRequestKind.VERSION)
        assert version.consent_state == "pending"
        assert request.requester_user_id == bea.user_id
        assert request.version_id == version.id
        assert await world.served(audience) == (1, "ok")

        await world.confirm(world.olga, 2)

        assert (await world.version(2)).consent_state == "consented"
        assert await world.served(audience) == (2, "ok")

    async def test_edit_grantee_cannot_widen_sharing_or_grant_data_edit(
        self, db: AsyncSession, storage
    ) -> None:
        world = await _world(db)
        await world.publish("<main><h1>Orders</h1></main>")
        await world.confirm(world.olga, 1)
        bea = await world.member(page=GrantLevel.EDIT, reads_table=True)
        ann = await world.member()
        page = await _page(world)
        sharing = SharingService(db)

        visibility_change = await sharing.set_visibility(
            bea, page, resource_type=ARTIFACT, visibility=Visibility.ORG
        )
        assert isinstance(visibility_change, Deferred)
        assert page.visibility == Visibility.PRIVATE.value
        [request] = await _pending(world, ShareRequestKind.AUDIENCE)
        assert request.requested_visibility == Visibility.ORG.value

        grant_change = await sharing.share(
            bea,
            page,
            resource_type=ARTIFACT,
            subject_user_id=ann.user_id,  # type: ignore[arg-type]
            level=GrantLevel.READ,
        )
        assert isinstance(grant_change, Deferred)
        [request] = await _pending(world, ShareRequestKind.AUDIENCE)
        assert request.requested_visibility == Visibility.ORG.value
        assert request.requested_subjects == {
            "people": [{"user_id": str(ann.user_id), "level": "read"}],
            "groups": [],
        }
        assert page.visibility == Visibility.PRIVATE.value
        assert await _level(world, ann) is None

        for subject in (bea, ann):
            assert subject.user_id is not None
            with pytest.raises(AuthorizationError):
                await sharing.share(
                    bea,
                    page,
                    resource_type=ARTIFACT,
                    subject_user_id=subject.user_id,
                    level=GrantLevel.EDIT_DATA,
                    confirmed=EDIT_DATA_PERSON_WORDING,
                )
        assert await _level(world, bea) == GrantLevel.EDIT.value
        assert await _level(world, ann) is None

        await world.publish(
            "<main><h1>Expanded order detail</h1></main>",
            fields={
                "customer": "Customer",
                "quantity": "Quantity",
            },
            by=bea,
        )
        assert (await world.version(2)).consent_state == "pending"
        with pytest.raises(AuthorizationError):
            await world.confirm(bea, 2)
