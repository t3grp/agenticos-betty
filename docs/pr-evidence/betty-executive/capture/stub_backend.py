"""Local stand-in for the BettyOS API, for screenshots only. Serves a signed-in fake user; everything else is an empty 200."""
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

USER = {
    "id": "00000000-0000-0000-0000-000000000001",
    "email": "fixture@example.com",
    "name": "Fixture User",
    "role": "admin",
    "is_active": True,
    "is_superuser": True,
    "access_token": "fixture-token",
    "full_name": "Fixture User",
    "created_at": "2026-01-01T00:00:00Z",
    "is_app_admin": False,
    "onboarding_completed_at": "2026-01-01T00:00:00Z",
    "locale": "en",
    "time_zone": "Asia/Singapore",
    "permissions": [],
    "roles": [],
    "organizations": [],
    "orgs": [],
    "memberships": [],
    "features": [],
}


class Handler(BaseHTTPRequestHandler):
    def _send(self, body, status=200):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path.endswith("/me/permissions"):
            return self._send({"organization_id": "stub", "user_id": "stub", "role": "admin", "is_app_admin": False, "permissions": [{"permission": "betty:view", "scope": "all"}]})
        if path.endswith("/auth/me"):
            return self._send(USER)
        if path.endswith("/betty/dashboard/bootstrap") or path.endswith("/betty/dashboard/profiles"):
            return self._send({"detail": "not served by stub"}, 404)
        return self._send({})

    def do_POST(self):
        self._send({})

    def log_message(self, *args):
        pass


ThreadingHTTPServer(("127.0.0.1", 8000), Handler).serve_forever()
