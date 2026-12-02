"""Build v5 Betty research workflow drafts on the REAL research schema (#220 branch).

Real schema: scripts/betty/create_research_tables.py (observations, findings, briefs) and
backend/app/services/betty_research_guard.py (floor n>=5, enums, citation fields, held names
checked server-side by publish_research_rows). Table and column IDs are SYNTHETIC FIXTURES
(uuid5) and are listed as unresolved; values are keyed by column LABEL, so writes need no
column IDs. Filters need column IDs (unresolved). Nothing is published; status is draft.
Pattern: control.foreach + loop.item (scope_id), sandbox result keys, done port to core.output.
"""
import json, pathlib, uuid

OUT = pathlib.Path(__file__).resolve().parent
NS = "betty-research-synthetic-fixture/v5/"

def fx(tag): return str(uuid.uuid5(uuid.NAMESPACE_URL, NS + tag))
def nid(draft, label): return uuid.uuid5(uuid.NAMESPACE_URL, f"v5/{draft}/{label}")
def table(tid): return {"kind": "table", "table_id": tid, "column_ids": None, "schema_version": 1}

class G:
    def __init__(self, draft):
        self.d = draft; self.nodes = []; self.edges = []; self.bindings = []; self.entry = None
    def node(self, label, defn, config=None, scope=None):
        n = {"id": str(nid(self.d, label)), "definition_id": defn, "definition_version": 1,
             "config": config or {}, "policy": None, "layout": {"x": 0, "y": 0}, "label": label,
             "notes": None, "disabled": False, "pinned_output": None, "quick_log": None}
        if scope is not None: n["scope_id"] = str(scope)
        self.nodes.append(n)
        if self.entry is None: self.entry = n["id"]
        return n["id"]
    def edge(self, a, b, port="out"):
        self.edges.append({"id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"v5/{self.d}/e/{a}/{b}/{port}")),
                           "source_node_id": a, "source_port": port, "target_node_id": b, "target_port": "in"})
    def bind(self, target, field, source, *path, port="out"):
        self.bindings.append({"target_node_id": target, "target_field": field,
                              "source": {"kind": "node_output", "node_id": source, "port": port, "field_path": list(path)}})
    def tpl(self, target, field, *parts):
        out = [p if isinstance(p, str) else {"kind": "node_output", "node_id": p[0], "port": "out", "field_path": list(p[1:])} for p in parts]
        self.bindings.append({"target_node_id": target, "target_field": field, "source": {"kind": "template", "parts": out}})
    def graph(self):
        return {"entry_node_id": self.entry, "nodes": self.nodes, "edges": self.edges,
                "bindings": self.bindings, "scopes": [], "notes": []}

def wrap(name, desc, graph, unresolved):
    return {"format": "agenticos.workflow", "format_version": 1, "name": name, "description": desc,
            "tags": ["betty", "research", "draft"], "settings": {"timezone": "Asia/Singapore",
            "keep_succeeded_runs": True, "run_budget_usd": None, "monthly_budget_usd": None},
            "graph": graph, "unresolved": unresolved, "status": "draft"}

OBS, FIND, BRIEF = fx("observations"), fx("findings"), fx("briefs")
COL = {k: fx("col/" + k) for k in ("check_status", "privacy_status", "figure_status")}
UNRESOLVED = [
    "table ids: Betty · research_observations / _findings / _briefs (install-time; synthetic fixture here)",
    "column ids for filters: check_status, privacy_status, figure_status (install-time; synthetic fixture here)",
    "member recipients for notification.send (install-time)",
    "agent pin: none used in v5 (summary is constant text)",
    "GUARD GAP: no workflow node calls publish_research_rows (#220). privacy_status cannot reach 'pass' in the shipped draft.",
    "brief_date: writer-controlled date must be stamped server-side (guard precondition); not set here",
    "held-name list: server-side only (BETTY_HELD_NAMES_FILE); not in workflow",
]
NOTE = "Synthetic fixture IDs. Real schema labels and enums from #220 create_research_tables.py."

# ---------------- analyst: observation -> finding (copies collector fields, no invented n)
g = G("analyst")
trig = g.node("New observation rows", "trigger.table_record", {"table": table(OBS)})
code = g.node("Finding from one observation", "code.python.sandbox", {"code": (
    "f = args['fields']\n"
    "n = f.get('n')\n"
    "withheld = not (isinstance(n, int) and n >= 5)\n"
    "result = {\n"
    "  'external_id': 'f-' + str(f.get('row_id')),\n"
    "  'values': {\n"
    "    'claim': 'Finding from one collected observation; figures are in structured fields.',\n"
    "    'period_start': f.get('period_start'), 'period_end': f.get('period_end'),\n"
    "    'figure': None if withheld else f.get('figure'), 'raw_value': f.get('raw_value'),\n"
    "    'n': n, 'unit': f.get('unit'),\n"
    "    'figure_status': 'withheld' if withheld else f.get('figure_status', 'value'),\n"
    "    'withheld_reason': 'small_count' if withheld else None,\n"
    "    'observation_ids': json.dumps([f.get('row_id')]) if f.get('row_id') else None,\n"
    "    'status': 'disputed' if f.get('dispute_flag') else 'draft',\n"
    "    'check_status': 'pending', 'check_note': '', 'privacy_status': 'block',\n"
    "    'source_url': f.get('source_url'), 'binding_key': f.get('binding_key'),\n"
    "    'retrieved_at': f.get('retrieved_at'), 'exported_at': f.get('exported_at'),\n"
    "    'content_sha256': f.get('content_sha256'), 'checksum_sha256': f.get('checksum_sha256'),\n"
    "  }}"), "timeout_seconds": 60.0})
up = g.node("Write finding", "table.record.upsert", {"table": table(FIND)})
g.edge(trig, code); g.edge(code, up)
g.bind(code, "args", trig)
g.bind(up, "external_id", code, "result", "external_id")
g.bind(up, "values", code, "result", "values")
analyst = wrap("betty-research-analyst",
    "v5: copies the collector's n and figure fields from one observation; withholds n<5 or missing n (small_count). No invented n. " + NOTE,
    g.graph(), UNRESOLVED)

# ---------------- cross-checker: evidence presence and upstream dispute, per finding
def loop_chain(g, ent, q_label, q_defn, q_cfg, body, label_loop):
    q = g.node(q_label, q_defn, q_cfg)
    loop = g.node(label_loop, "control.foreach", {"item_error_policy": "stop"})
    item = g.node("Finding", "loop.item", {}, scope=loop)
    g.edge(ent, q); g.edge(q, loop)
    g.bind(loop, "items", q, "records")
    return q, loop, item

g = G("cross-checker")
ent = g.node("After analyst", "trigger.workflow_call", {})
q, loop, item = loop_chain(g, ent, "Findings to check", "table.record.query",
                           {"table": table(FIND), "limit": 50}, None, "Each finding")
chk = g.node("Evidence and dispute check", "code.python.sandbox", {"code": (
    "f = args['fields']\n"
    "ids = f.get('observation_ids')\n"
    "cites = all(f.get(k) for k in ('source_url', 'binding_key', 'content_sha256'))\n"
    "if f.get('status') == 'disputed':\n"
    "    v, note = 'disputed', 'upstream disputed'\n"
    "elif not (ids and cites and str(f.get('source_url', '')).startswith('https://')):\n"
    "    v, note = 'disputed', 'missing citation'\n"
    "else:\n"
    "    v, note = 'verified', 'citations present'\n"
    "result = {'values': {'check_status': v, 'check_note': note}}"),
    "timeout_seconds": 60.0}, scope=loop)
upd = g.node("Set check_status", "table.record.update", {"table": table(FIND)}, scope=loop)
yld = g.node("Yield", "loop.yield", {}, scope=loop)
done = g.node("Chain result", "core.output", {})
g.edge(item, chk); g.edge(chk, upd); g.edge(upd, yld); g.edge(loop, done, "done")
g.bind(chk, "args", item, "item")
g.bind(upd, "record_id", item, "item", "record_id")
g.bind(upd, "values", chk, "result", "values")
g.bind(yld, "value", upd)
g.bind(done, "structured", loop, port="done")
cross = wrap("betty-research-cross-checker",
    "v5: per finding, verified if citations and observation ids are present and not upstream-disputed; else disputed. " + NOTE,
    g.graph(), UNRESOLVED)

# ---------------- privacy-reviewer: block unless checked, not withheld, not held, and guard passed
g = G("privacy-reviewer")
ent = g.node("After cross-checker", "trigger.workflow_call", {})
q, loop, item = loop_chain(g, ent, "Checked findings", "table.record.query",
                           {"table": table(FIND), "limit": 50,
                            "filters": [{"column_id": COL["check_status"], "op": "eq", "value": "verified"}]},
                           None, "Each finding")
priv = g.node("Privacy decision (fails closed)", "code.python.sandbox", {"code": (
    "f = args['fields']\n"
    "guard = args.get('guard')  # server-side publish_research_rows verdict: not wired yet\n"
    "ok = (f.get('check_status') == 'verified' and f.get('figure_status') == 'value'\n"
    "      and not f.get('held_name_hit') and isinstance(guard, dict) and guard.get('verdict') == 'pass')\n"
    "result = {'values': {'privacy_status': 'pass' if ok else 'block'}}"),
    "timeout_seconds": 60.0}, scope=loop)
upd = g.node("Set privacy_status", "table.record.update", {"table": table(FIND)}, scope=loop)
yld = g.node("Yield", "loop.yield", {}, scope=loop)
done = g.node("Chain result", "core.output", {})
g.edge(item, priv); g.edge(priv, upd); g.edge(upd, yld); g.edge(loop, done, "done")
g.bind(priv, "args", item, "item")
g.bind(upd, "record_id", item, "item", "record_id")
g.bind(upd, "values", priv, "result", "values")
g.bind(yld, "value", upd)
g.bind(done, "structured", loop, port="done")
privacy = wrap("betty-research-privacy-reviewer",
    "v5: privacy_status is pass only when check verified, figure value, not held, and a server guard verdict of pass is present. Guard node not wired: shipped draft blocks all. " + NOTE,
    g.graph(), UNRESOLVED)

# ---------------- brief-writer: cites only verified, passing, valued findings
g = G("brief-writer")
sched = g.node("Daily clock", "trigger.schedule", {})
q = g.node("Verified, pass, valued findings", "table.record.query", {"table": table(FIND), "limit": 50,
    "filters": [{"column_id": COL["check_status"], "op": "eq", "value": "verified"},
                {"column_id": COL["privacy_status"], "op": "eq", "value": "pass"},
                {"column_id": COL["figure_status"], "op": "eq", "value": "value"}]})
sb = g.node("Brief row", "code.python.sandbox", {"code": (
    "rows = args['records']\n"
    "ids = [r['fields'].get('observation_ids') for r in rows]\n"
    "result = {'values': {'summary': 'Daily research brief. Figures are in the structured finding fields.',\n"
    "                     'finding_ids': json.dumps([r['record_id'] for r in rows]),\n"
    "                     'status': 'draft', 'privacy_status': 'block'}}"),
    "timeout_seconds": 60.0})
up = g.node("Write brief row", "table.record.upsert", {"table": table(BRIEF)})
nt = g.node("Notify members", "notification.send", {"recipients": ["00000000-0000-0000-0000-000000000000"], "subject": "Daily research brief"})
g.edge(sched, q); g.edge(q, sb); g.edge(sb, up); g.edge(up, nt)
g.bind(sb, "args", q)
g.tpl(up, "external_id", "brief-", (sched, "fired_at"))
g.bind(up, "values", sb, "result", "values")
g.bind(nt, "message", sb, "result", "values", "summary")
brief = wrap("betty-research-brief-writer",
    "v5: brief from findings with check verified, privacy pass and figure value. Summary is constant text (no numerals). " + NOTE,
    g.graph(), UNRESOLVED)

for w in (analyst, cross, privacy, brief):
    name = w["name"].replace("betty-research-", "")
    (OUT / f"{name}.v5.workflow.json").write_text(json.dumps(w, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print("wrote", name, "nodes", len(w["graph"]["nodes"]), "bindings", len(w["graph"]["bindings"]))
