"""BettyOS Executive dashboard API (`/api/v1/betty/dashboard`). Logic: `app/betty/dashboard`."""

from app.api.deps import ActiveOrg, CurrentUser, DBSession
from app.betty.dashboard.router import build_router

router = build_router(CurrentUser, ActiveOrg, DBSession)
