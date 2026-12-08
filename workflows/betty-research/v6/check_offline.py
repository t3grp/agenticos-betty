"""Offline checks for the #222 publication adapter and v6 chain.

Runs the REAL guard (backend/app/services/betty_research_guard.py) and the adapter service
(backend/app/services/betty_research_publish.py) with a stubbed `app` package, so no dependency
install is needed. Synthetic data only; held names here are synthetic files written to a temp dir.
Not a substitute for the repo's pytest suite (not run here).
"""
import importlib.util, json, os, re, sys, tempfile, types
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO_BACKEND = HERE.parents[2] / "backend"
TMP = Path(tempfile.mkdtemp(prefix="betty-offline-"))
(TMP / "held-copy.json").write_text(json.dumps({"names": ["Held Example Co"]}))
(TMP / "held-singapore.json").write_text(json.dumps(
    {"singapore": {"demand": {"accounts": [{"name": "Demo Account"}]}, "positioning": {"rivals": []}}}))
os.environ["BETTY_HELD_NAMES_FILE"] = str(TMP / "held-copy.json")
os.environ["BETTY_HELD_SINGAPORE_ROWS_FILE"] = str(TMP / "held-singapore.json")
os.environ["BETTY_RESEARCH_SOURCE_HOSTS"] = "data.example.gov"

for name in ("app", "app.core", "app.services"):
    m = types.ModuleType(name); m.__path__ = []; sys.modules[name] = m
exc = types.ModuleType("app.core.exceptions")
class AppException(Exception):
    message = "error"; code = "APP"; status_code = 500
exc.AppException = AppException; sys.modules["app.core.exceptions"] = exc

def load(modname, path):
    spec = importlib.util.spec_from_file_location(modname, path)
    mod = importlib.util.module_from_spec(spec); sys.modules[modname] = mod
    spec.loader.exec_module(mod); return mod

guard = load("app.services.betty_research_guard", REPO_BACKEND / "app/services/betty_research_guard.py")
publish = load("app.services.betty_research_publish", REPO_BACKEND / "app/services/betty_research_publish.py")

BASE_ROW = {"claim": "Collected observation summary", "period_start": "2026-11-01", "period_end": "2026-11-30",
            "unit": "count", "status": "draft", "check_status": "verified", "check_note": "citations present",
            "source_url": "https://data.example.gov/statistics/household-survey", "binding_key": "SG:household_income",
            "retrieved_at": "2026-12-01T00:00:00Z", "exported_at": "2026-12-02T00:00:00Z",
            "content_sha256": "ab" * 32, "checksum_sha256": "cd" * 32}
OBS_IDS = ["%02x" % i * 16 for i in range(1, 8)]
HEX32 = re.compile(r"[0-9a-f]{32}")
def finding(n=7, **kw):
    r = dict(BASE_ROW, n=n, figure=n, raw_value=n, observation_ids=OBS_IDS); r.update(kw); return r

results = []
def check(name, ok, detail=""):
    ok = bool(ok); results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail else ""))

out = publish.publish([finding(7, row_id="ff" * 16)], kind="finding", today="2026-12-03")
check("valid count stored", len(out) == 1 and out[0]["figure_status"] == "value" and out[0]["privacy_status"] == "pass")
check("row_id server-stamped", len(out) == 1 and HEX32.fullmatch(out[0]["row_id"]) and out[0]["row_id"] != "ff" * 16)
out3 = publish.publish([finding(3)], kind="finding", today="2026-12-03")
check("count 3 withheld", len(out3) == 1 and out3[0]["figure_status"] == "withheld" and "claim" not in out3[0])
check("held name blocked", publish.publish([finding(7, claim="Held Example Co grew")], kind="finding", today="2026-12-03") == [])
check("graph pass flag ignored on held row", publish.publish(
    [finding(7, claim="Held Example Co grew", privacy_status="pass", figure_status="value")], kind="finding", today="2026-12-03") == [])
check("guard decides, not graph", [o["privacy_status"] for o in publish.publish(
    [finding(7, privacy_status="block")], kind="finding", today="2026-12-03")] == ["pass"])
batch = publish.publish([finding(6, row_id="11" * 16), finding(8, row_id="22" * 16)], kind="finding", today="2026-12-03")
check("batch close counts withheld", len(batch) == 2 and all(o["figure_status"] == "withheld" for o in batch))
eq = publish.publish([finding(7), finding(7)], kind="finding", today="2026-12-03")
check("batch equal counts kept", len(eq) == 2 and all(o["figure_status"] == "value" for o in eq))
brief_row = {"source_group": "daily", "summary": "Daily research brief. Figures are in the structured finding fields.",
             "finding_ids": ["00" * 16], "status": "draft", "privacy_status": "pass"}
try:
    publish.publish([brief_row], kind="brief", today="2026-12-03"); check("brief without findings fails closed", False)
except guard.ResearchGuardError:
    check("brief without findings fails closed", True)
stored = publish.publish([finding(7)], kind="finding", today="2026-12-03")[0]
stored["status"] = "verified"  # as the cross-check step leaves it
brief_row["finding_ids"] = [stored["row_id"]]
outbr = publish.publish([brief_row], kind="brief", findings=[stored], today="2026-12-03")
check("brief citing a passing finding stored", len(outbr) == 1 and HEX32.fullmatch(outbr[0]["row_id"]), str(len(outbr)))
w = publish.publish([finding(3)], kind="finding", today="2026-12-03")[0]
brief_row["finding_ids"] = [w["row_id"]]
try:
    refused = publish.publish([brief_row], kind="brief", findings=[w], today="2026-12-03"); check("brief citing withheld refused", refused == [])
except guard.ResearchGuardError:
    check("brief citing withheld refused", True)
outd = publish.publish([dict(brief_row, brief_date="1999-01-01", finding_ids=[stored["row_id"]])],
                       kind="brief", findings=[stored], today="2026-12-03")
check("brief date server-stamped", len(outd) == 1 and outd[0]["brief_date"] == "2026-12-03")
outr = publish.publish([dict(stored, privacy_status="block")], kind="finding", stamp=False, today="2026-12-03")
check("re-review keeps stored row_id", len(outr) == 1 and outr[0]["row_id"] == stored["row_id"])
print("RESULT:", "PASS" if all(results) else "FAIL", f"{sum(results)}/{len(results)}")
sys.exit(0 if all(results) else 1)
