import { createTranslator } from "next-intl";
import messages from "../../../../messages/en.json";
import { layoutDataFlow, lineageOf, nodeId } from "./data-flow-layout";
import { describe, expect, it } from "vitest";
import graphData from "@/lib/betty/data-flow-graph.json";
import type { DataFlowGraph } from "@/lib/betty/data-flow-types";
import { buildBusinessFlow } from "./business-flow";
import { parseDataFlowView, DATA_FLOW_VIEWS } from "./data-flow-view-ids";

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

  it("offers business and technical and defaults missing or unknown views to business", () => {
    expect(DATA_FLOW_VIEWS).toEqual(["business", "technical"]);
    expect(parseDataFlowView("technical")).toBe("technical");
    for (const value of [undefined, "business", "architecture", "guided", "three", "unknown"]) {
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
  const layout = layoutDataFlow(graph, (key, values) => t(key as Parameters<typeof t>[0], values));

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
