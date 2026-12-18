import { platformProxy } from "@/lib/platform-proxy";

/**
 * Betty Phase 3 synthetic API mount: forwards `/api/betty/phase3/*` to
 * the backend's `/api/v1/betty/phase3/*` with the session cookie token
 * and active-organization header, like every other platform surface.
 * Without this mount the browser cannot reach the Phase 3 routes at all
 * (the backend URL and token never enter client code). The backend stays
 * the gate: betty:view plus default-off
 * `BETTY_PHASE3_SYNTHETIC_ENABLED=1`.
 */
export const { GET, POST, PUT, PATCH, DELETE } = platformProxy();
