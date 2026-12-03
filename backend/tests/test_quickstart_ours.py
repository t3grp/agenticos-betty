"""quickstart.sh adopts a clone only when its compose file is AgenticOS's (#218)."""

import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
QUICKSTART = ROOT / "scripts/quickstart.sh"


def _ours(tmp_path: Path, compose: str) -> bool:
    (tmp_path / "docker-compose.yml").write_text(compose)
    function = next(
        line for line in QUICKSTART.read_text().splitlines() if line.startswith("ours() {")
    )
    result = subprocess.run(
        [shutil.which("bash") or "/bin/bash", "-c", f'{function}\nours "{tmp_path}"'],
        capture_output=True,
        text=True,
    )
    return result.returncode == 0


@pytest.mark.parametrize(
    "image",
    [
        "ghcr.io/t3grp/agenticos-betty-backend:${AGENTICOS_VERSION:-latest}",
        "ghcr.io/vstorm-co/agenticos-backend:${AGENTICOS_VERSION:-latest}",
    ],
)
def test_a_compose_file_of_ours_is_adopted(tmp_path: Path, image: str) -> None:
    assert _ours(tmp_path, f"services:\n  app:\n    image: {image}\n")


@pytest.mark.parametrize(
    "image",
    [
        "ghcr.io/vstorm-co/sandboxd:0.2.39",
        "docker.io/library/postgres:16",
        "ghcr.io/someone-else/agenticos-tools:1",
    ],
)
def test_a_stranger_compose_file_is_not_adopted(tmp_path: Path, image: str) -> None:
    assert not _ours(tmp_path, f"services:\n  db:\n    image: {image}\n")
