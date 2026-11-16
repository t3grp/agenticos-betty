"""`betty:view` gates the Betty section: owner and admin hold it, nobody else does."""

import pytest

from app.core.permissions import ROLE_PERMS, OrgRoleName, Perm, Scope


def test_betty_view_is_a_global_permission_value() -> None:
    assert Perm.BETTY_VIEW.value == "betty:view"


def test_owner_and_admin_hold_betty_view() -> None:
    for role in (OrgRoleName.OWNER, OrgRoleName.ADMIN):
        assert ROLE_PERMS[role][Perm.BETTY_VIEW] is Scope.ALL


@pytest.mark.security
def test_no_other_role_holds_betty_view() -> None:
    others = set(OrgRoleName) - {OrgRoleName.OWNER, OrgRoleName.ADMIN}
    assert others
    assert all(Perm.BETTY_VIEW not in ROLE_PERMS[role] for role in others)
