"""Offline runner for the acceptance tests: real guard and adapter, stubbed app package. Usage: python3 -I check_acceptance.py <backend dir>."""
import importlib.util, os, sys, tempfile, types, traceback
from pathlib import Path
REPO = Path(sys.argv[1]).resolve()
for name in ("app", "app.core", "app.services"):
    m = types.ModuleType(name); m.__path__ = []; sys.modules[name] = m
exc = types.ModuleType("app.core.exceptions")
class AppException(Exception):
    message = "error"; code = "APP"; status_code = 500
    def __init__(self, *args, **kwargs):
        super().__init__(*args); self.details = kwargs
exc.AppException = AppException; sys.modules["app.core.exceptions"] = exc
def load(modname, path):
    spec = importlib.util.spec_from_file_location(modname, path); mod = importlib.util.module_from_spec(spec)
    sys.modules[modname] = mod; spec.loader.exec_module(mod); return mod
load("app.services.betty_research_guard", REPO / "app/services/betty_research_guard.py")
load("app.services.betty_research_publish", REPO / "app/services/betty_research_publish.py")
spec = importlib.util.spec_from_file_location("acceptance", REPO / "tests/betty/test_research_publish_acceptance.py")
acc = importlib.util.module_from_spec(spec); spec.loader.exec_module(acc)
class MonkeyPatch:
    def __init__(self): self.saved = {}
    def setenv(self, k, v):
        self.saved.setdefault(k, os.environ.get(k)); os.environ[k] = v
    def undo(self):
        for k, v in self.saved.items():
            if v is None: os.environ.pop(k, None)
            else: os.environ[k] = v
failed = 0; total = 0
for name in sorted(n for n in dir(acc) if n.startswith("test_")):
    total += 1
    mp = MonkeyPatch(); tmp = Path(tempfile.mkdtemp(prefix="acc-"))
    try:
        getattr(acc, name)(tmp, mp); print("PASS", name)
    except Exception as e:
        failed += 1; print("FAIL", name, type(e).__name__, str(e)[:200]); traceback.print_exc(limit=2)
    finally:
        mp.undo()
print(f"RESULT: {'PASS' if not failed else 'FAIL'} {total - failed}/{total}")
sys.exit(1 if failed else 0)
