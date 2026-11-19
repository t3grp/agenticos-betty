import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "../../../../messages/en.json";
import graphData from "@/lib/betty/data-flow-graph.json";
import type { DataFlowGraph } from "@/lib/betty/data-flow-types";
import { BusinessFlowDiagram } from "./business-flow-diagram";
import { buildBusinessFlow } from "./business-flow";
import { ARRIVAL_LABEL } from "./business-catalog";

const graph = graphData as DataFlowGraph;

vi.mock("@/lib/locale-navigation", () => ({ Link: "a" }));
vi.mock("@xyflow/react", () => ({
  ReactFlowProvider: ({ children }: { children: React.ReactNode }) => children,
  ReactFlow: ({
    nodes,
    onNodeClick,
    children,
  }: {
    nodes: Array<{ id: string; type: string; data: { label?: string; title?: string } }>;
    onNodeClick: (event: unknown, node: { id: string; type: string }) => void;
    children: React.ReactNode;
  }) => (
    <div>
      {nodes.map((node) => (
        <button key={node.id} onClick={() => onNodeClick(null, node)}>
          {node.data.label ?? node.data.title}
        </button>
      ))}
      {children}
    </div>
  ),
  Background: () => null,
  Controls: () => null,
  Handle: () => null,
  Position: { Left: "left", Right: "right" },
}));

function mount() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <BusinessFlowDiagram graph={graph} />
    </NextIntlClientProvider>,
  );
}

describe("business data flow copy", () => {
  it("resolves all rendered catalog and module fields from the English namespace", () => {
    const flow = buildBusinessFlow(graph);
    const sources = messages.betty.dataFlow.sources;
    const topics = messages.betty.dataFlow.topics;
    const arrivals = messages.betty.dataFlow.arrival;
    const graphCopy = messages.betty.dataFlow.graph;
    for (const source of flow.sources) {
      for (const key of [
        source.source.nameKey,
        source.source.descriptionKey,
        source.source.formatKey,
      ])
        expect(sources).toHaveProperty(key, expect.any(String));
      expect(arrivals).toHaveProperty(ARRIVAL_LABEL[source.source.arrives], expect.any(String));
    }
    for (const topic of flow.topics) {
      for (const key of [
        topic.topic.nameKey,
        topic.topic.descriptionKey,
        ...Object.values(topic.topic.tables),
      ])
        expect(topics).toHaveProperty(key, expect.any(String));
    }
    for (const graphModule of flow.modules) {
      expect(graphCopy).toHaveProperty(`${graphModule.id}.title`, expect.any(String));
      if (graphModule.question)
        expect(graphCopy).toHaveProperty(`${graphModule.id}.question`, expect.any(String));
      if (graphModule.move)
        expect(graphCopy).toHaveProperty(`${graphModule.id}.move`, expect.any(String));
    }
  });

  it("renders source and topic detail copy without repository links or qualified schema names", () => {
    const { container } = mount();
    fireEvent.click(screen.getByRole("button", { name: "Headcount workbook" }));
    expect(
      screen.getByRole("complementary", { name: "Source file: Headcount workbook" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.betty.dataFlow.sources.headcount.description),
    ).toBeInTheDocument();
    expect(screen.getByText("Loaded by:")).toBeInTheDocument();
    expect(container.querySelector("code")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close details" }));
    fireEvent.click(screen.getByRole("button", { name: "Who works for us" }));
    expect(
      screen.getByRole("complementary", { name: "What Betty learns: Who works for us" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.betty.dataFlow.topics.workforce.description),
    ).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(
      /betty_workforce\.|github\.com|target="_blank"|in code|this repo|renders from code/i,
    );
  });

  it("links module details to Betty pages and keeps the frozen page introduction", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Executive Summary" }));
    expect(screen.getByRole("link", { name: "/" })).toHaveAttribute("href", "/betty");
    expect(messages.betty.dataFlow.page.intro).toBe(
      "Where Betty's data comes from and which pages it feeds. Drag to move; scroll or pinch to zoom.",
    );
    expect(messages.betty.dataFlow.page.intro).not.toMatch(/Generated from the code/);
  });
});
