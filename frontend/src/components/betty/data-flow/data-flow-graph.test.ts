import { createTranslator } from "next-intl";
import messages from "../../../../messages/en.json";
import { layoutDataFlow, lineageOf, nodeId } from "./data-flow-layout";
import { describe, expect, it } from "vitest";
import graphData from "@/lib/betty/data-flow-graph.json";
import type { DataFlowGraph } from "@/lib/betty/data-flow-types";
import { buildBusinessFlow } from "@/lib/betty/server/data-flow";
import technicalCopy from "@/lib/betty/server/data-flow-technical.json";
import {
  ARCH_EDGES,
  ARCH_NODES,
  DEFAULT_ASSUMPTIONS,
  TIERS,
  ZONES,
  capacityFor,
  edgesForTier,
  nodesForTier,
} from "./architecture-model";
import { parseDataFlowView, DATA_FLOW_VIEWS } from "./data-flow-view-ids";
import { dataFlowModuleHref, dataFlowModulePath, dataFlowViewHref } from "./data-flow-routing";

const graph = graphData as DataFlowGraph;

describe("frozen business data flow graph", () => {
  it("names every table and loader script in the graph", () => {
    const flow = buildBusinessFlow(graph);
    expect(flow.unnamedTables).toEqual([]);
    expect(flow.unclaimedWriters).toEqual([]);
    expect(flow.sources.length).toBeGreaterThan(10);
    expect(flow.topics.length).toBeGreaterThan(10);
  });

  it("derives source-to-topic and topic-to-page connections from the graph", () => {
    const flow = buildBusinessFlow(graph);
    const headcount = flow.sources.find((source) => source.source.id === "headcount")!;
    expect(headcount.topics).toContain("workforce");
    expect(headcount.tables).toContain("people");
    expect(flow.topics.find((topic) => topic.topic.id === "workforce")!.modules).toContain("m1");
    expect(flow.topics.find((topic) => topic.topic.id === "file-history")!.modules).toEqual([]);
  });

  it("keeps Betty scope when switching diagram views", () => {
    expect(
      dataFlowViewHref(
        "/betty/data-flow",
        "country=TH&sector=hps&view=business&from=nav",
        "technical",
      ),
    ).toBe("/betty/data-flow?country=TH&sector=hps&view=technical&from=nav");
  });

  it("routes JTBD graph nodes from both views to the native scoped page", () => {
    const businessModule = buildBusinessFlow(graph).modules.find(
      (module) => module.route === "/jobs-to-be-done",
    )!;
    const technicalModule = graph.modules.find((module) => module.route === "/jobs-to-be-done")!;
    const scope = { country: "TH", sector: "hps" } as const;

    expect(dataFlowModulePath(businessModule.route)).toBe("/apps/betty/jtbd");
    expect(dataFlowModulePath(technicalModule.route)).toBe("/apps/betty/jtbd");
    expect(dataFlowModuleHref(businessModule.route, scope)).toBe(
      "/apps/betty/jtbd?country=TH&sector=hps",
    );
    expect(dataFlowModuleHref(technicalModule.route, scope)).toBe(
      "/apps/betty/jtbd?country=TH&sector=hps",
    );
  });

  it("offers the guided tour alongside the diagram views and defaults missing or unknown views to business", () => {
    expect(DATA_FLOW_VIEWS).toEqual(["business", "guided", "technical", "architecture", "three"]);
    expect(parseDataFlowView("guided")).toBe("guided");
    expect(parseDataFlowView("technical")).toBe("technical");
    expect(parseDataFlowView("architecture")).toBe("architecture");
    expect(parseDataFlowView("three")).toBe("three");
    for (const value of [undefined, "unknown"]) {
      expect(parseDataFlowView(value)).toBe("business");
    }
  });
});

describe("technical data flow graph", () => {
  const t = createTranslator({
    locale: "en",
    messages,
    namespace: "betty.dataFlow",
  });
  const layout = layoutDataFlow(
    graph,
    (key, values) => t(key as Parameters<typeof t>[0], values),
    technicalCopy.labels,
  );

  it("positions every frozen entity and component with valid connections", () => {
    expect(layout.nodes).toHaveLength(
      graph.modules.length +
        graph.modules.reduce((sum, graphModule) => sum + graphModule.components.length, 0) +
        graph.loaders.length +
        graph.tables.length +
        graph.writers.length,
    );
    const ids = new Set(layout.nodes.map((node) => node.id));
    expect(ids.size).toBe(layout.nodes.length);
    for (const node of layout.nodes) {
      expect(Number.isFinite(node.x) && Number.isFinite(node.y)).toBe(true);
      expect(node.width).toBeGreaterThan(0);
      expect(node.height).toBeGreaterThan(0);
      if (node.parentId) expect(ids.has(node.parentId)).toBe(true);
    }
    for (const edge of layout.edges) {
      expect(ids.has(edge.source), edge.source).toBe(true);
      expect(ids.has(edge.target), edge.target).toBe(true);
    }
    for (const writer of graph.writers)
      for (const table of writer.tables) {
        expect(layout.edges).toContainEqual(
          expect.objectContaining({
            source: nodeId.writer(writer.file),
            target: nodeId.table(table),
          }),
        );
      }
  });

  it("traces modules and their components to upstream loaders and tables", () => {
    const graphModule = graph.modules.find(
      (item) => item.dataKeys.length && item.components.length,
    )!;
    const lineage = lineageOf(nodeId.module(graphModule.id), layout.edges, layout.nodes);
    for (const key of graphModule.dataKeys) expect(lineage.has(nodeId.loader(key))).toBe(true);
    for (const component of graphModule.components)
      expect(lineage.has(nodeId.component(graphModule.id, component.file))).toBe(true);
    const componentId = nodeId.component(graphModule.id, graphModule.components[0]!.file);
    const componentLineage = lineageOf(componentId, layout.edges, layout.nodes);
    expect(componentLineage.has(nodeId.module(graphModule.id))).toBe(true);
    expect(componentLineage.has(componentId)).toBe(true);
    expect([...componentLineage].some((id) => id.startsWith("t:"))).toBe(true);
  });
});

describe("architecture data flow model", () => {
  const t = createTranslator({ locale: "en", messages, namespace: "betty.dataFlow.architecture" });
  const tr = (key: string, values?: Record<string, string | number>) =>
    t(key as Parameters<typeof t>[0], values);

  it("has unique nodes in known zones and edges that join known nodes", () => {
    const ids = ARCH_NODES.map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
    const zones = ZONES.map((zone) => zone.id);
    for (const node of ARCH_NODES) expect(zones).toContain(node.zone);
    for (const [from, to] of ARCH_EDGES) {
      expect(ids).toContain(from);
      expect(ids).toContain(to);
    }
  });

  it("grows the diagram with the tier and shows each replaced node only until its successor", () => {
    const at = (tier: (typeof TIERS)[number]) => nodesForTier(tier).map((n) => n.node.id);
    expect(at(1)).toContain("proxy");
    expect(at(1)).not.toContain("loadBalancer");
    expect(at(5)).toContain("loadBalancer");
    expect(at(5)).not.toContain("proxy");
    expect(at(5)).toContain("database");
    expect(at(10)).toContain("managedDatabase");
    expect(at(10)).not.toContain("database");
    expect(at(10)).not.toContain("sync");
    expect(at(20)).toContain("dr");
    for (const tier of TIERS) {
      const visible = new Set(at(tier));
      for (const [from, to] of edgesForTier(tier)) {
        expect(visible.has(from) && visible.has(to)).toBe(true);
      }
    }
  });

  it("routes app parts through the pooler once it exists", () => {
    const direct = edgesForTier(1).map(([a, b]) => `${a}>${b}`);
    expect(direct).toContain("dashboard>database");
    const pooled = edgesForTier(5).map(([a, b]) => `${a}>${b}`);
    expect(pooled).not.toContain("dashboard>database");
    expect(pooled).toContain("dashboard>pooler");
    expect(pooled).toContain("loaders>database");
  });

  it("marks status per node and tier", () => {
    const status = (tier: (typeof TIERS)[number], id: string) =>
      nodesForTier(tier).find((n) => n.node.id === id)!.status;
    expect(status(1, "dns")).toBe("today");
    expect(status(5, "app")).toBe("changed");
    expect(status(5, "loadBalancer")).toBe("new");
    expect(status(10, "loadBalancer")).toBe("added");
    expect(nodesForTier(20).find((n) => n.node.id === "app")!.changeTier).toBe(20);
  });

  it("covers the capacity maths: more users need the planned changes", () => {
    const facts = graph.architecture;
    const database = (tier: (typeof TIERS)[number]) => tr(`capacity.page.database.${tier}`);
    const rows = (tier: (typeof TIERS)[number], planned = tier) =>
      capacityFor(tier, DEFAULT_ASSUMPTIONS, facts, tr, database, planned);
    expect(rows(1).map((row) => row.id)).toEqual(["users", "page", "db", "ai", "uptime", "backup"]);
    const unchanged = rows(20, 1);
    expect(unchanged.find((row) => row.id === "uptime")!.load).toBe("over");
    expect(unchanged.find((row) => row.id === "backup")!.load).toBe("over");
    const page = unchanged.find((row) => row.id === "page")!;
    expect(page.load).toBe("tight");
    expect(page.value).toBe("about 3.4 s (uncached)");
    const planned = rows(20);
    expect(planned.find((row) => row.id === "uptime")!.load).toBe("ok");
    expect(planned.find((row) => row.id === "backup")!.value).toBe("Minutes");
    expect(planned.find((row) => row.id === "db")!.detail).toMatch(/connection pooler/);
  });
});
