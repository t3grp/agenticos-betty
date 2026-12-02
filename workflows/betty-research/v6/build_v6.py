"""Build v6 Betty research drafts. Every publication path goes through `betty.research.publish`
(the guard), and writes and notifications sit after it. Graph input never sets a pass flag: the
guard owns figure_status, withheld_reason and privacy_status. Table, column and recipient IDs are
synthetic fixtures, listed as unresolved. Drafts only; nothing is published or installed.
"""
import json, pathlib, uuid

OUT = pathlib.Path(__file__).resolve().parent
NS = "betty-research-synthetic-fixture/v6/"
PUBLISH = "betty.research.publish"

def fx(tag): return str(uuid.uuid5(uuid.NAMESPACE_URL, NS + tag))
def nid(draft, label): return uuid.uuid5(uuid.NAMESPACE_URL, f"v6/{draft}/{label}")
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
        self.edges.append({"id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"v6/{self.d}/e/{a}/{b}/{port}")),
                           "source_node_id": a, "source_port": port, "target_node_id": b, "target_port": "in"})
    def bind(self, target, field, source, *path, port="out"):
        self.bindings.append({"target_node_id": target, "target_field": field,
                              "source": {"kind": "node_output", "node_id": source, "port": port, "field_path": list(path)}})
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
    "held-name list: loaded server-side by the guard only (BETTY_HELD_NAMES_FILE); never in the graph",
    "guard verdict is the adapter's own output; no graph input can pass a row",
    "status='verified' on findings is set by the cross-check step (graph-written); brief citation depends on it",
    "findings need >=5 observation ids to keep the list in storage (guard rule)",
]
NOTE = "Synthetic fixture IDs. Publication only through betty.research.publish (the real guard)."

def fan_out(g, draft_label, source_node, path, publish_node, loop_label, body, done_label):
    """Loop over the adapter's storable rows; each row runs `body` (a list of (defn, label, cfg))."""
    loop = g.node(loop_label, "control.foreach", {"item_error_policy": "stop"})
    item = g.node(draft_label + " item", "loop.item", {}, scope=loop)
    g.edge(publish_node, loop)
    g.bind(loop, "items", publish_node, "rows")
    prev = item
    ids = []
    for defn, label, cfg in body:
        nodeid = g.node(label, defn, cfg, scope=loop)
        g.edge(prev, nodeid); prev = nodeid; ids.append(nodeid)
    yld = g.node(loop_label + " yield", "loop.yield", {}, scope=loop)
    g.edge(prev, yld)
    done = g.node(done_label, "core.output", {})
    g.edge(loop, done, "done")
    g.bind(done, "structured", loop, port="done")
    return loop, item, ids, yld, done

# ---- analyst: observation -> candidate findings -> guard -> upsert
g = G("analyst")
trig = g.node("New observation rows", "trigger.table_record", {"table": table(OBS)})
cand = g.node("Candidate findings", "code.python.sandbox", {"code": (
    "f = args['fields']\n"
    "cites = {'observation_ids': [f.get('row_id')], 'status': 'draft', 'check_status': 'pending', 'check_note': ''}\n"
    "row = {'claim': 'Finding from a collected batch; figures are in structured fields.',\n"
    "       'period_start': f.get('period_start'), 'period_end': f.get('period_end'), 'unit': f.get('unit'),\n"
    "       'figure': f.get('figure'), 'raw_value': f.get('raw_value'), 'n': f.get('n'),\n"
    "       'source_url': f.get('source_url'), 'binding_key': f.get('binding_key'),\n"
    "       'retrieved_at': f.get('retrieved_at'), 'exported_at': f.get('exported_at'),\n"
    "       'content_sha256': f.get('content_sha256'), 'checksum_sha256': f.get('checksum_sha256')}\n"
    "row.update(cites)\n"
    "result = {'rows': [row]}"), "timeout_seconds": 60.0})
pub = g.node("Guard: findings", PUBLISH, {"kind": "finding", "stamp": True})
g.edge(trig, cand); g.edge(cand, pub)
g.bind(cand, "args", trig)
g.bind(pub, "rows", cand, "result", "rows")
loop, item, ids, yld, done = fan_out(g, "finding", pub, None, pub, "Each stored finding",
    [("table.record.upsert", "Write finding", {"table": table(FIND)})], "Analyst done")
g.bind(ids[0], "external_id", item, "item", "row_id")
g.bind(ids[0], "values", item, "item")
analyst = wrap("betty-research-analyst",
    "v6: candidate findings go through the guard before any write. " + NOTE, g.graph(), UNRESOLVED)

# ---- cross-checker: evidence and dispute per stored finding (sets status and check_status)
g = G("cross-checker")
ent = g.node("After analyst", "trigger.workflow_call", {})
q = g.node("Findings to check", "table.record.query", {"table": table(FIND), "limit": 50})
g.edge(ent, q)
loop = g.node("Each finding", "control.foreach", {"item_error_policy": "stop"})
item = g.node("Finding", "loop.item", {}, scope=loop)
g.edge(q, loop); g.bind(loop, "items", q, "records")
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
    "result = {'values': {'check_status': v, 'check_note': note, 'status': 'verified' if v == 'verified' else 'disputed'}}"),
    "timeout_seconds": 60.0}, scope=loop)
upd = g.node("Set check fields", "table.record.update", {"table": table(FIND)}, scope=loop)
yld = g.node("Yield", "loop.yield", {}, scope=loop)
done = g.node("Cross done", "core.output", {})
g.edge(item, chk); g.edge(chk, upd); g.edge(upd, yld); g.edge(loop, done, "done")
g.bind(chk, "args", item, "item"); g.bind(upd, "record_id", item, "item", "record_id")
g.bind(upd, "values", chk, "result", "values"); g.bind(yld, "value", upd)
g.bind(done, "structured", loop, port="done")
cross = wrap("betty-research-cross-checker",
    "v6: per finding, verified only with citations and observation ids and no upstream dispute. Sets status and check_status; no privacy decision here. " + NOTE,
    g.graph(), UNRESOLVED)

# ---- privacy-reviewer: re-review checked findings through the guard, then upsert the storable rows
g = G("privacy-reviewer")
ent = g.node("After cross-checker", "trigger.workflow_call", {})
q = g.node("Checked findings", "table.record.query", {"table": table(FIND), "limit": 50,
    "filters": [{"column_id": COL["check_status"], "op": "eq", "value": "verified"}]})
flat = g.node("Flatten stored rows", "code.python.sandbox", {"code": (
    "result = {'rows': [dict(r['fields']) for r in args['records']]}"), "timeout_seconds": 60.0})
pub = g.node("Guard: privacy review", PUBLISH, {"kind": "finding", "stamp": False})
g.edge(ent, q); g.edge(q, flat); g.edge(flat, pub)
g.bind(flat, "args", q)
g.bind(pub, "rows", flat, "result", "rows")
loop, item, ids, yld, done = fan_out(g, "privacy", pub, None, pub, "Each reviewed finding",
    [("table.record.upsert", "Write reviewed finding", {"table": table(FIND)})], "Privacy done")
g.bind(ids[0], "external_id", item, "item", "row_id")
g.bind(ids[0], "values", item, "item")
privacy = wrap("betty-research-privacy-reviewer",
    "v6: privacy is decided only by the guard (re-review of checked findings). Upsert writes the guard's storable rows only. " + NOTE,
    g.graph(), UNRESOLVED)

# ---- brief-writer: brief candidate from verified, passing, valued findings -> guard -> upsert -> notify
g = G("brief-writer")
sched = g.node("Daily clock", "trigger.schedule", {})
q = g.node("Verified, pass, valued findings", "table.record.query", {"table": table(FIND), "limit": 50,
    "filters": [{"column_id": COL["check_status"], "op": "eq", "value": "verified"},
                {"column_id": COL["privacy_status"], "op": "eq", "value": "pass"},
                {"column_id": COL["figure_status"], "op": "eq", "value": "value"}]})
cand = g.node("Brief candidate", "code.python.sandbox", {"code": (
    "recs = args['records']\n"
    "ids = [r['fields'].get('row_id') for r in recs]\n"
    "result = {'rows': [{'source_group': 'daily', 'status': 'draft',\n"
    "                    'summary': 'Daily research brief. Figures are in the structured finding fields.',\n"
    "                    'finding_ids': ids}],\n"
    "          'findings': [dict(r['fields']) for r in recs]}"), "timeout_seconds": 60.0})
pub = g.node("Guard: briefs", PUBLISH, {"kind": "brief", "stamp": True})
g.edge(sched, q); g.edge(q, cand); g.edge(cand, pub)
g.bind(cand, "args", q)
g.bind(pub, "rows", cand, "result", "rows")
g.bind(pub, "findings", cand, "result", "findings")
loop = g.node("Each brief", "control.foreach", {"item_error_policy": "stop"})
item = g.node("Brief row", "loop.item", {}, scope=loop)
up = g.node("Write brief row", "table.record.upsert", {"table": table(BRIEF)}, scope=loop)
nt = g.node("Notify members", "notification.send", {"recipients": ["00000000-0000-0000-0000-000000000000"],
                                                     "subject": "Daily research brief"}, scope=loop)
yld = g.node("Yield", "loop.yield", {}, scope=loop)
done = g.node("Brief done", "core.output", {})
g.edge(pub, loop); g.bind(loop, "items", pub, "rows")
g.edge(item, up); g.edge(up, nt); g.edge(nt, yld); g.edge(loop, done, "done")
g.bind(up, "external_id", item, "item", "row_id")
g.bind(up, "values", item, "item")
g.bind(nt, "message", item, "item", "summary")
g.bind(done, "structured", loop, port="done")
brief = wrap("betty-research-brief-writer",
    "v6: a brief is written and notified only after the guard returns it. Brief date and row ID are server-stamped. " + NOTE,
    g.graph(), UNRESOLVED)

for w in (analyst, cross, privacy, brief):
    name = w["name"].replace("betty-research-", "")
    (OUT / f"{name}.v6.workflow.json").write_text(json.dumps(w, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print("wrote", name, "nodes", len(w["graph"]["nodes"]), "bindings", len(w["graph"]["bindings"]))
