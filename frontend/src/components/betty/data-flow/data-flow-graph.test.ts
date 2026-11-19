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

  it("offers only business and defaults missing or unknown views to business", () => {
    expect(DATA_FLOW_VIEWS).toEqual(["business"]);
    for (const value of [
      undefined,
      "business",
      "technical",
      "architecture",
      "guided",
      "three",
      "unknown",
    ]) {
      expect(parseDataFlowView(value)).toBe("business");
    }
  });
});
