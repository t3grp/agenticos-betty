"""Write two local browser previews with synthetic App data only."""

import json
import re
import shutil
import subprocess
import sys
from pathlib import Path


BASE_SHA = "2344b15052f77ec66a87c1ca74d443400309072d"
REPO_ROOT = Path(__file__).resolve().parents[3]
OUTPUT_ROOT = Path(sys.argv[1]).resolve()
FIXTURE = json.loads((Path(__file__).parent / "fixtures/synthetic-data.json").read_text())
FIXTURE_SCRIPT = (
    "<script>window.__BETTY_FIXTURE_MODE__=true;window.agenticos={onData:function(cb){"
    "setTimeout(function(){cb(" + json.dumps(FIXTURE["bindings"], separators=(",", ":")) + ")},0)},"
    "setAssistantContext:function(){}};</script>"
)


def with_fixture(html: str) -> str:
    insertion = html.index('<script id="dashboard-logic">')
    html = html[:insertion] + FIXTURE_SCRIPT + "\n" + html[insertion:]
    badge = (
        '<div style="position:fixed;right:12px;bottom:12px;z-index:99999;'
        'border:1px solid #e9d5ff;border-radius:8px;background:#faf5ff;'
        'padding:8px 12px;color:#6b21a8;font:600 12px/1.3 system-ui,sans-serif;'
        'box-shadow:0 1px 4px #0002">Synthetic preview · no live data</div>'
    )
    return re.sub(r"(<body\b[^>]*>)", lambda match: match.group(1) + badge, html, count=1)


baseline = subprocess.check_output(
    ["git", "show", f"{BASE_SHA}:scripts/betty_apps/betty_dashboard_app.html"],
    cwd=REPO_ROOT,
    text=True,
)
restyled = (REPO_ROOT / "scripts/betty_apps/betty_dashboard_app.html").read_text()
library = REPO_ROOT / "backend/app/core/catalog/artifact_lib/agenticos-3.css"

for name, html in (
    ("current", baseline),
    ("restyled", restyled),
):
    destination = OUTPUT_ROOT / name
    destination.mkdir(parents=True, exist_ok=True)
    (destination / "index.html").write_text(with_fixture(html))
    if name == "current":
        (destination / "lib").mkdir(exist_ok=True)
        shutil.copyfile(library, destination / "lib/agenticos-3.css")

print(OUTPUT_ROOT)
