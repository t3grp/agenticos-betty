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
import { buildBusinessFlow, loadDataFlow } from "@/lib/betty/server/data-flow";
import technicalCopy from "@/lib/betty/server/data-flow-technical.json";
import { ARRIVAL_LABEL } from "./business-catalog";
import { INFRASTRUCTURE_PRODUCTS, INFRASTRUCTURE_WORDS } from "@/lib/betty/copy-orgs";
import { locales } from "@/lib/locales";
import { withEnglishUnderneath, type Messages } from "@/lib/merge-messages";
import { leakyMessagePaths } from "@/lib/betty/server/data-flow-guards";
import { ARCH_NODES, TIERS, ZONES, nodeDescriptionValues } from "./architecture-model";

const graph = graphData as DataFlowGraph;
const technical = loadDataFlow({ BETTY_DATA_FLOW_TECHNICAL: "true" });
const labels = technicalCopy.labels;
const others = { en: {} };
const syntheticMessages = {
  ...messages,
  betty: {
    ...messages.betty,
    dataFlow: {
      ...messages.betty.dataFlow,
      views: {
        ...messages.betty.dataFlow.views,
        architectureLabel: "Synthetic architecture",
        architectureIntro: "Illustrative synthetic design, not a live status.",
        technicalLabel: "Synthetic technical data flow",
        technicalIntro: "Synthetic technical graph description.",
      },
      technical: {
        ...messages.betty.dataFlow.technical,
        search: "Synthetic graph search",
        searchPlaceholder: "Search synthetic graph nodes",
      },
      architecture: {
        ...messages.betty.dataFlow.architecture,
        status: {
          ...messages.betty.dataFlow.architecture.status,
          today: "Synthetic baseline status.",
        },
        tierToday: "today",
        tierUsers: "{tier} synthetic users",
        willItCope: "Synthetic capacity check: {tier}",
        ifNothing: "Synthetic no-change baseline",
        whyWeAddIt: "Synthetic rationale",
        nodes: {
          ...messages.betty.dataFlow.architecture.nodes,
          askbetty: {
            ...messages.betty.dataFlow.architecture.nodes.askbetty,
            description: "Synthetic assistant handles {turns} questions per {windowMinutes} minutes.",
          },
          rag: {
            ...messages.betty.dataFlow.architecture.nodes.rag,
            description: "Synthetic retrieval uses k={rrfK}.",
          },
          app: {
            ...messages.betty.dataFlow.architecture.nodes.app,
            description: "Synthetic application description.",
          },
          proxy: {
            ...messages.betty.dataFlow.architecture.nodes.proxy,
            label: "Synthetic reverse proxy",
          },
          managedDatabase: {
            ...messages.betty.dataFlow.architecture.nodes.managedDatabase,
            label: "Synthetic managed database",
          },
        },
      },
    },
  },
};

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
  MarkerType: { ArrowClosed: "arrowclosed" },
}));

function mount() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <BusinessFlowDiagram flow={technical.flow} />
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
      for (const key of [topic.topic.nameKey, topic.topic.descriptionKey])
        expect(topics).toHaveProperty(key, expect.any(String));
      // Every table of a topic has its sentence on the server, for the technical details.
      for (const table of topic.tables)
        expect(
          technicalCopy.tableNotes[topic.topic.id as keyof typeof technicalCopy.tableNotes],
        ).toHaveProperty(table, expect.stringMatching(/\S/));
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
    expect(screen.getByRole("link", { name: "/betty" })).toHaveAttribute(
      "href",
      "/betty?country=SG&sector=all",
    );
    expect(messages.betty.dataFlow.page.intro).toBe(
      "Private Betty copy 2206",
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
  const layout = layoutDataFlow(
    graph,
    (key, values) => t(key as Parameters<typeof t>[0], values),
    labels,
  );

  it("resolves every technical node, column and legend label from English keys", () => {
    const keys = layout.nodes.map((node) => technicalLabelKey(node.id));
    expect(new Set(keys).size).toBe(keys.length);
    for (const node of layout.nodes) {
      // Modules are titled from the English graph copy; every other node has a server label.
      if (node.entity.kind === "module")
        expect(node.label).toBe(t(`graph.${node.entity.module.id}.title` as never));
      else expect(labels).toHaveProperty(technicalLabelKey(node.id), node.label);
      expect(node.label).not.toBe("");
      expect(node.sublabel).not.toMatch(/technical\./);
    }
    for (const key of [...COLUMN_TITLES, ...Object.values(WRITER_CATEGORY_LABEL)]) {
      expect(messages.betty.dataFlow.technical).toHaveProperty(key, expect.any(String));
    }
  });

  it("shows the technical tab and its diagram through the existing view list", () => {
    render(
      <NextIntlClientProvider locale="en" messages={syntheticMessages}>
        <DataFlowViews {...technical} initialView="technical" />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("tab", { name: "Synthetic technical data flow" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("searchbox", { name: "Synthetic graph search" })).toBeInTheDocument();
    expect(
      screen.getByText(syntheticMessages.betty.dataFlow.views.technicalIntro),
    ).toBeInTheDocument();
  });

  it("shows the guided tour without exposing the held technical view", () => {
    const businessOnly = loadDataFlow({ BETTY_DATA_FLOW_TECHNICAL: "false" });
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DataFlowViews {...businessOnly} initialView="guided" />
      </NextIntlClientProvider>,
    );

    expect(
      screen.getByRole("tab", { name: messages.betty.dataFlow.views.guidedTourLabel }),
    ).toHaveAttribute("aria-selected", "true");
    expect(
      screen.queryByRole("tab", { name: messages.betty.dataFlow.views.technicalLabel }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: messages.betty.dataFlow.explainer.heading }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: messages.betty.dataFlow.explainer.steps.source.title }),
    ).toBeInTheDocument();
  });

  it("renders localized details for every technical entity kind and search counts", () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DataFlowDiagram graph={graph} labels={labels} />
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

describe("architecture data flow copy", () => {
  const copy = syntheticMessages.betty.dataFlow.architecture;
  const t = createTranslator({
    locale: "en",
    messages: syntheticMessages,
    namespace: "betty.dataFlow.architecture",
  });
  const tr = (key: string, values?: Record<string, string | number>) =>
    t(key as Parameters<typeof t>[0], values);

  it("holds label, technology and description for every node, plus why and tier notes", () => {
    for (const node of ARCH_NODES) {
      for (const field of ["label", "tech", "description"])
        expect(copy.nodes).toHaveProperty(`${node.id}.${field}`, expect.any(String));
      if (node.why) expect(copy.nodes).toHaveProperty(`${node.id}.why`, expect.any(String));
      for (const tier of node.changes ?? [])
        expect(copy.nodes).toHaveProperty(`${node.id}.changes.at${tier}`, expect.any(String));
    }
    for (const zone of ZONES) expect(copy.zones).toHaveProperty(zone.id, expect.any(String));
    for (const tier of TIERS) expect(copy.capacity.page.database).toHaveProperty(`${tier}`);
    expect(syntheticMessages.betty.dataFlow.views.architectureLabel).toBe("Synthetic architecture");
  });

  it("fills facts into descriptions", () => {
    const values = nodeDescriptionValues(graph.architecture, tr);
    expect(tr("nodes.askbetty.description", values)).toContain(
      `${graph.architecture.askBettyTurnsPerWindow} questions per`,
    );
    expect(tr("nodes.rag.description", values)).toContain(`k=${graph.architecture.kbRrfK}`);
    expect(tr("nodes.app.description", values)).not.toMatch(/[{}]/);
  });

  it("shows the architecture tab and lets a person pick a size and a box", () => {
    render(
      <NextIntlClientProvider locale="en" messages={syntheticMessages}>
        <DataFlowViews {...technical} initialView="architecture" />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("tab", { name: "Synthetic architecture" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(
      screen.getByText(syntheticMessages.betty.dataFlow.views.architectureIntro),
    ).toBeInTheDocument();
    expect(screen.getByText("Synthetic capacity check: today")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Synthetic reverse proxy" }));
    expect(
      screen.getByRole("complementary", { name: "Synthetic reverse proxy" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "10 synthetic users" }));
    expect(screen.getByText("Synthetic capacity check: 10 synthetic users")).toBeInTheDocument();
    expect(screen.getByText("Synthetic no-change baseline")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Synthetic managed database" })[0]!);
    expect(screen.getByText("Synthetic rationale")).toBeInTheDocument();
  });
});

describe("what the page may show", () => {
  const strings = (value: unknown): string[] =>
    typeof value === "string"
      ? [value]
      : value && typeof value === "object"
        ? Object.values(value).flatMap(strings)
        : [];

  it("names no held organisation, cloud vendor or deployment hostname in its copy", () => {
    const copy = strings(messages.betty.dataFlow);
    for (const name of ["Synthetic Client", "Synthetic Vendor"])
      for (const text of copy)
        expect(text, `"${name}" in: ${text}`).not.toMatch(new RegExp(`\\b${name}\\b`));
    for (const text of copy) expect(text).not.toMatch(/[a-z0-9-]+\.accenture\.com/i);
    for (const text of copy) expect(text).not.toMatch(/\b(Amazon|Bedrock|CloudFront|Entra)\b/);
  });

  it("names no infrastructure product in any key or value of the data-flow copy, in any locale", () => {
    for (const locale of locales) {
      const catalog = withEnglishUnderneath(messages as Messages, others[locale] as Messages);
      expect(
        leakyMessagePaths(catalog, {
          under: ["betty", "dataFlow"],
          value: INFRASTRUCTURE_PRODUCTS,
          keyWord: INFRASTRUCTURE_WORDS,
        }),
        locale,
      ).toEqual([]);
    }
  });

  it("calls the hand-written architecture illustrative, not a live status", () => {
    const { architecture, views } = syntheticMessages.betty.dataFlow;
    expect(architecture.status.today).not.toMatch(/running/i);
    expect(views.architectureIntro).toMatch(/illustrative/i);
    expect(views.architectureIntro).toMatch(/not a live status/i);
  });

  it("renders an empty flow without a box, a details panel or an error", () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <BusinessFlowDiagram flow={{ technical: false, sources: [], topics: [], modules: [] }} />
      </NextIntlClientProvider>,
    );
    expect(container.firstChild).not.toBeNull();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("offers no technical tab, and opens on the business tab, when the server withheld the graph", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DataFlowViews {...loadDataFlow({})} initialView="technical" />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByRole("tab", { name: "Technical data flow" })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Where data comes from" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("shows no writer script path or table name in the business details without the flag", () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <BusinessFlowDiagram flow={loadDataFlow({}).flow} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Headcount workbook" }));
    fireEvent.click(screen.getByRole("button", { name: "Close details" }));
    fireEvent.click(screen.getByRole("button", { name: "Who works for us" }));
    expect(container.querySelector("code")).toBeNull();
    expect(container.querySelector("details")).toBeNull();
    expect(container.innerHTML).not.toMatch(/scripts\/|lib\/betty|\.tsx?\b|\.mjs|\.sql/);
  });
});
