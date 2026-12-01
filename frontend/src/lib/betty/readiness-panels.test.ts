import { describe, expect, it } from "vitest";
import { emptyReadiness, type ReadinessRow } from "./readiness";
import {
  READINESS_PANELS,
  capabilities,
  selectReadinessPanelRows,
  selectReadinessTabPanels,
} from "./readiness-panels";

const row = (key: string, values: Record<string, unknown>): ReadinessRow => ({
  key,
  values,
  withheld: false,
});

describe("readiness panel row selection", () => {
  it("keeps one row per capability and never merges pooled totals", () => {
    const first = row("a", { capability_key: "cap-1", skill_name: "One" });
    const repeat = row("b", { capability_key: "cap-1", skill_name: "One" });
    const byName = row("c", { skill_name: "Named" });
    const pooledA = row("pooled-a", { _pooled: true, capability_key: "cap-1" });
    const pooledB = row("pooled-b", { _pooled: true, capability_key: "cap-1" });
    expect(capabilities([first, repeat, byName, pooledA, pooledB])).toEqual([
      repeat,
      byName,
      pooledA,
      pooledB,
    ]);
  });

  it("reads out-of-scope panels from out-of-scope rows only and capability panels once per capability", () => {
    const data = emptyReadiness();
    const outOfScopePanel = READINESS_PANELS.capability.find((panel) => panel.outOfScope)!;
    const capabilityPanel = READINESS_PANELS.capability.find(
      (panel) => panel.capabilities && !panel.outOfScope,
    )!;
    const metric = outOfScopePanel.metrics[0]!.field;
    const capabilityMetric = capabilityPanel.metrics[0]!.field;
    const inScope = row("in", { capability_key: "cap-1", [capabilityMetric]: 5 });
    const duplicate = row("dup", { capability_key: "cap-1", [capabilityMetric]: 5 });
    const outOfScope = row("out", { readiness_scope: "out_of_scope", [metric]: 3 });
    data.slices.dashboard_skills_readiness_rollup = [inScope, duplicate, outOfScope];
    expect(selectReadinessPanelRows(data, outOfScopePanel)).toEqual([outOfScope]);
    expect(selectReadinessPanelRows(data, capabilityPanel)).toEqual([duplicate]);
    expect(selectReadinessTabPanels(data, "capability").map(({ panel }) => panel.id)).toContain(
      capabilityPanel.id,
    );
    expect(selectReadinessTabPanels(emptyReadiness(), "capability")).toEqual([]);
  });
});
