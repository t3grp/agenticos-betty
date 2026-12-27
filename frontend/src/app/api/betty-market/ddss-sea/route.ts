import { platformProxy } from "@/lib/platform-proxy";

/**
 * DDSS market read mount: forwards to the backend
 * `/api/v1/betty-market/ddss-sea` route with the session cookie token and
 * active-organization header. Without this mount the browser call in
 * `readBettyDdssMarket` has no BFF route behind it and 404s. GET only,
 * matching the single backend route; the backend stays the gate
 * (authenticated, org-scoped table read, private/no-store response).
 */
export const { GET } = platformProxy();
