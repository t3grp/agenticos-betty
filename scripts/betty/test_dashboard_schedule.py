"""Offline contract tests for the twice-daily dashboard ingestion schedule."""

import os
import subprocess
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent


class DashboardScheduleTests(unittest.TestCase):
    def test_timer_fires_0645_and_1845_singapore_time(self) -> None:
        timer = (HERE / "systemd" / "betty-dashboard-import.timer").read_text()
        self.assertIn("OnCalendar=*-*-* 06:45:00 Asia/Singapore", timer)
        self.assertIn("OnCalendar=*-*-* 18:45:00 Asia/Singapore", timer)
        self.assertIn("Persistent=false", timer)

    def test_service_carries_no_credentials(self) -> None:
        service = (HERE / "systemd" / "betty-dashboard-import.service").read_text()
        self.assertIn("EnvironmentFile=/etc/betty/dashboard-import.env", service)
        self.assertNotIn("SOURCE_DATABASE_URL=", service)
        self.assertNotIn("BETTYOS_TOKEN=", service)

    def test_wrapper_fails_closed_without_environment(self) -> None:
        env = {
            k: v
            for k, v in os.environ.items()
            if k
            not in {
                "SOURCE_DATABASE_URL",
                "BETTYOS_API_URL",
                "BETTYOS_TOKEN",
            }
        }
        result = subprocess.run(
            [sys.executable, str(HERE / "run_dashboard_import.py")],
            capture_output=True,
            text=True,
            env=env,
            check=False,
        )
        self.assertEqual(result.returncode, 2)
        self.assertIn("missing SOURCE_DATABASE_URL, BETTYOS_API_URL, BETTYOS_TOKEN", result.stdout)


if __name__ == "__main__":
    unittest.main()
