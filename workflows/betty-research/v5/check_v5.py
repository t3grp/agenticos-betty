"""Full-chain fixtures for v5, run offline. Snippets are read from the shipped v5 JSON, so the
code tested is the code drafted. Synthetic data only. Held-name and guard verdicts are
SIMULATED inputs (the real guard is server-side and not wired in this draft)."""
import json, pathlib, re
HERE = pathlib.Path(__file__).resolve().parent

def code_of(name):
    g = json.loads((HERE / f"{name}.v5.workflow.json").read_text())["graph"]
    return [n["config"]["code"] for n in g["nodes"] if n["definition_id"] == "code.python.sandbox"][0]

def run(code, args):
    env = {"args": args, "json": json}  # one dict: runs like a module-level script
    exec(code, env)
    return env["result"]

ANALYST, CROSS, PRIV = code_of("analyst"), code_of("cross-checker"), code_of("privacy-reviewer")
BRIEF = code_of("brief-writer")
NUMERAL = re.compile(r"\d")

def good_obs(rid, n, **kw):
    f = {"row_id": rid, "n": n, "figure": 0.12, "raw_value": 12, "unit": "percent",
         "figure_status": "value", "period_start": "2026-11-01", "period_end": "2026-11-30",
         "source_url": "https://data.example.gov/sg/survey", "binding_key": "SG-2026-11",
         "retrieved_at": "2026-12-01", "exported_at": "2026-12-02",
         "content_sha256": "ab" * 32, "checksum_sha256": "cd" * 32}
    f.update(kw)
    return f

CASES = {
    "A count3 withheld": (good_obs("0a" * 16, 3), {}),
    "B valid n7": (good_obs("1b" * 16, 7), {"guard": {"verdict": "pass"}}),
    "C disputed": (good_obs("2c" * 16, 7, dispute_flag=True), {"guard": {"verdict": "pass"}}),
    "D held name": (good_obs("3d" * 16, 7), {"guard": {"verdict": "pass"}, "held": True}),
    "E missing citation": (good_obs("4e" * 16, 7, source_url=""), {"guard": {"verdict": "pass"}}),
}

def chain(obs, extra):
    rid = "r-" + obs["row_id"][:8]
    a = run(ANALYST, {"record_id": rid, "fields": obs})
    finding = dict(a["values"], external_id=a["external_id"])
    check = run(CROSS, {"record_id": rid, "fields": finding})
    finding.update(check["values"])
    rec = {"record_id": rid, "fields": dict(finding)}
    if extra.get("held"):
        rec["fields"]["held_name_hit"] = True  # simulated guard output
    args = dict(rec, guard=extra.get("guard"))
    p = run(PRIV, args)
    finding.update(p["values"])
    return finding, rid

def brief_select(findings):
    rows = [{"record_id": r, "fields": f} for r, f in findings
            if f["check_status"] == "verified" and f["privacy_status"] == "pass" and f["figure_status"] == "value"]
    return rows

def main():
    ok = True
    briefed_ids = []
    for case, (obs, extra) in CASES.items():
        f, rid = chain(obs, extra)
        briefed = any(r["record_id"] == rid for r in brief_select([(rid, f)]))
        for field in ("claim", "check_note"):
            if NUMERAL.search(str(f.get(field, ""))):
                ok = False; print("NUMERAL IN FREE TEXT", case, field)
        print(f"{case:22} figure={f['figure_status']:8} check={f['check_status']:9} "
              f"privacy={f['privacy_status']:6} briefed={briefed}")
        if briefed: briefed_ids.append(rid)
    # as shipped: no guard verdict wired -> valid case must NOT pass
    f, _ = chain(*CASES["B valid n7"][:1], {})
    print("B valid, guard not wired:", f["privacy_status"])
    if f["privacy_status"] != "block": ok = False
    # brief output on the briefed set
    rows = brief_select([(r, chain(o, e)[0]) for _, (o, e) in CASES.items() for r in [o["row_id"]]])
    out = run(BRIEF, {"records": rows})
    print("brief rows:", len(rows), "summary has numeral:", bool(NUMERAL.search(out["values"]["summary"])))
    expect = {"B valid n7"}
    got = {c for c, (o, e) in CASES.items() if chain(o, e)[0]["check_status"] == "verified"
           and chain(o, e)[0]["privacy_status"] == "pass"}
    print("expected briefed only:", sorted(expect), "| got:", sorted(got))
    print("RESULT:", "PASS" if ok and got == expect else "FAIL")

if __name__ == "__main__":
    main()
