import { fireEvent, render, screen } from "@testing-library/react";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "../../../../messages/en.json";
import graphData from "@/lib/betty/data-flow-graph.json";
import type { DataFlowGraph } from "@/lib/betty/data-flow-types";
import { DataFlowDiagram } from "./data-flow-diagram";
import { DataFlowViews } from "./data-flow-views";
import {
  COLUMN_TITLES,
  WRITER_CATEGORY_LABEL,
  layoutDataFlow,
  technicalLabelKey,
} from "./data-flow-layout";
import { BusinessFlowDiagram } from "./business-flow-diagram";
import { buildBusinessFlow } from "./business-flow";
import { ARRIVAL_LABEL } from "./business-catalog";

const graph = graphData as DataFlowGraph;

vi.mock("@/lib/locale-navigation", () => ({
  Link: "a",
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => "/betty/data-flow",
}));
vi.mock("@xyflow/react", () => ({
  ReactFlowProvider: ({ children }: { children: React.ReactNode }) => children,
  ReactFlow: ({
    nodes,
    onNodeClick,
    children,
  }: {
    nodes: Array<{
      id: string;
      type: string;
      data: { label?: string; title?: string; node?: { label: string } };
    }>;
    onNodeClick: (event: unknown, node: { id: string; type: string }) => void;
    children: React.ReactNode;
  }) => (
    <div>
      {nodes.map((node) => (
        <button key={node.id} onClick={() => onNodeClick(null, node)}>
          {node.data.label ?? node.data.title ?? node.data.node?.label}
        </button>
      ))}
      {children}
    </div>
  ),
  useReactFlow: () => ({ fitView: vi.fn(), setCenter: vi.fn() }),
  MiniMap: () => null,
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

describe("technical data flow copy", () => {
  const t = createTranslator({
    locale: "en",
    messages,
    namespace: "betty.dataFlow",
  });
  const layout = layoutDataFlow(graph, (key, values) => t(key as Parameters<typeof t>[0], values));

  it("resolves every technical node, column and legend label from English keys", () => {
    const keys = layout.nodes.map((node) => technicalLabelKey(node.id));
    expect(new Set(keys).size).toBe(keys.length);
    for (const node of layout.nodes) {
      expect(messages.betty.dataFlow.technicalNodes).toHaveProperty(
        `${technicalLabelKey(node.id)}.label`,
        node.label,
      );
      expect(node.sublabel).not.toMatch(/technical\./);
    }
    for (const key of [...COLUMN_TITLES, ...Object.values(WRITER_CATEGORY_LABEL)]) {
      expect(messages.betty.dataFlow.technical).toHaveProperty(key, expect.any(String));
    }
  });

  it("shows the technical tab and its diagram through the existing view list", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DataFlowViews graph={graph} initialView="technical" />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("tab", { name: "Technical data flow" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(
      screen.getByRole("searchbox", { name: "Find a table, file or loader" }),
    ).toBeInTheDocument();
    expect(screen.getByText(messages.betty.dataFlow.views.technicalIntro)).toBeInTheDocument();
  });

  it("renders localized details for every technical entity kind and search counts", () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DataFlowDiagram graph={graph} />
      </NextIntlClientProvider>,
    );
    for (const kind of ["writer", "table", "loader", "module", "component"] as const) {
      const node = layout.nodes.find((item) => item.entity.kind === kind)!;
      fireEvent.click(screen.getAllByRole("button", { name: node.label })[0]!);
      expect(screen.getByRole("complementary")).toHaveAccessibleName(
        new RegExp(node.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
      );
      fireEvent.click(screen.getByRole("button", { name: "Close details" }));
    }
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "headcount" } });
    expect(screen.getByRole("status")).toHaveTextContent(/\d+ matches?/);
    expect(container.innerHTML).not.toMatch(/github\.com|betty\.dataFlow\./);
  });
});
