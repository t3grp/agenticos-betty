"""v7 drafts (#222). The publication adapter loads its own rows in the current org; the graph passes
it no rows, and every write and notification follows it. Cross-check and privacy steps are inside the
adapter now, so they are gone from the graph. Drafts only: unpublished, not installed."""
import json, pathlib, uuid  # uuid: deterministic node IDs only

OUT = pathlib.Path(__file__).resolve().parent
PUBLISH = "betty.research.publish"
def nid(d, l): return uuid.uuid5(uuid.NAMESPACE_URL, f"v7/{d}/{l}")
# Runtime slots, not UUIDs: preflight.py resolves each to a live table ID by exact name and schema.
# The graph does not validate until those tokens are substituted at install.
def table(slot): return {"kind": "table", "table_id": "{{slot:%s_table_id}}" % slot, "column_ids": None, "schema_version": 1}
OBS, FIND, BRIEF = "observations", "findings", "briefs"
UNRESOLVED = [
    "table slots {{slot:observations_table_id}}, {{slot:findings_table_id}}, {{slot:briefs_table_id}}: resolved by preflight.py against the live tables",
    "recipient slot {{slot:recipient_member_ids}}: member UUIDs, at least one, resolved by preflight.py",
    "held-name files (BETTY_HELD_NAMES_FILE, BETTY_HELD_SINGAPORE_ROWS_FILE): deployment supplies them; never in the graph",
    "source hosts (BETTY_RESEARCH_SOURCE_HOSTS): deployment value; empty fails closed",
    "page limit 100: a batch over one page fails closed (RESEARCH_BATCH_TOO_LARGE); no paging yet",
    "analyst corroboration rule is implemented server-side; thresholds (5 distinct, exact agreement) are a design decision to confirm",
    "brief summary is fixed text; brief content review is a design decision",
]

class G:
    def __init__(self, d): self.d = d; self.nodes = []; self.edges = []; self.bindings = []; self.entry = None
    def node(self, label, defn, config=None, scope=None):
        n = {"id": str(nid(self.d, label)), "definition_id": defn, "definition_version": 1, "config": config or {},
             "policy": None, "layout": {"x": 0, "y": 0}, "label": label, "notes": None, "disabled": False,
             "pinned_output": None, "quick_log": None}
        if scope is not None: n["scope_id"] = str(scope)
        self.nodes.append(n)
        if self.entry is None: self.entry = n["id"]
        return n["id"]
    def edge(self, a, b, port="out"):
        self.edges.append({"id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"v7/{self.d}/e/{a}/{b}/{port}")),
                           "source_node_id": a, "source_port": port, "target_node_id": b, "target_port": "in"})
    def bind(self, t, f, s, *path, port="out"):
        self.bindings.append({"target_node_id": t, "target_field": f,
                              "source": {"kind": "node_output", "node_id": s, "port": port, "field_path": list(path)}})
    def graph(self):
        return {"entry_node_id": self.entry, "nodes": self.nodes, "edges": self.edges, "bindings": self.bindings,
                "scopes": [], "notes": []}

def wrap(name, desc, graph):
    return {"format": "agenticos.workflow", "format_version": 1, "name": name, "description": desc,
            "tags": ["betty", "research", "draft"], "settings": {"timezone": "Asia/Singapore",
            "keep_succeeded_runs": True, "run_budget_usd": None, "monthly_budget_usd": None},
            "graph": graph, "unresolved": UNRESOLVED, "status": "draft"}

def publish_body(d, publish_label, mode, read_table, write_table, writer_label, writer_cfg, after_write=None):
    g = G(d)
    sched = g.node("Daily clock", "trigger.schedule", {})
    # Both modes recompute from observations and check the stored findings; neither trusts stored flags.
    pub = g.node(publish_label, PUBLISH, {"mode": mode, "table": table(OBS), "findings_table": table(FIND)})
    g.edge(sched, pub)
    loop = g.node("Each storable row", "control.foreach", {"item_error_policy": "stop"})
    item = g.node("Row", "loop.item", {}, scope=loop)
    g.edge(pub, loop); g.bind(loop, "items", pub, "rows")
    write = g.node(writer_label, "table.record.upsert", {"table": table(write_table)}, scope=loop)
    g.edge(item, write)
    g.bind(write, "external_id", item, "item", "row_id"); g.bind(write, "values", item, "item")
    prev = write
    if after_write:
        defn, label, cfg = after_write
        nxt = g.node(label, defn, cfg, scope=loop); g.edge(prev, nxt); prev = nxt
        if defn == "notification.send":
            g.bind(nxt, "message", item, "item", "summary")
    yld = g.node("Yield", "loop.yield", {}, scope=loop); g.edge(prev, yld)
    done = g.node("Done", "core.output", {}); g.edge(loop, done, "done")
    g.bind(done, "structured", loop, port="done")
    return g.graph()

analyst = wrap("betty-research-analyst",
    "v7: the adapter loads validated observations, corroborates (>=5 distinct, exact agreement, source n kept), verifies server-side, and returns storable findings. Graph writes them. " + "Synthetic fixture IDs.",
    publish_body("analyst", "Corroborated findings (guard)", "findings", OBS, FIND, "Write finding",
                 {"table": table(FIND)}))
brief = wrap("betty-research-brief-writer",
    "v7: the adapter loads stored findings, cites only verified, passing, valued ones, and returns the storable brief. Graph writes it, then notifies. " + "Synthetic fixture IDs.",
    publish_body("brief-writer", "Brief (guard)", "briefs", OBS, BRIEF, "Write brief row",
                 {"table": table(BRIEF)},
                 after_write=("notification.send", "Notify members",
                              {"recipients": ["{{slot:recipient_member_ids}}"], "subject": "Daily research brief"})))
for w in (analyst, brief):
    name = w["name"].replace("betty-research-", "")
    (OUT / f"{name}.v7.workflow.json").write_text(json.dumps(w, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print("wrote", name, "nodes", len(w["graph"]["nodes"]), "bindings", len(w["graph"]["bindings"]))
