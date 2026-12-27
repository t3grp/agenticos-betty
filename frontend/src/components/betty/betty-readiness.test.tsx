import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildReadinessExploration,
  buildReadinessPillars,
  buildScopedReadinessData,
  emptyReadiness,
  type ReadinessData,
} from "@/lib/betty/readiness";
import {
  READINESS_EXPLORATION_PAYLOAD,
  READINESS_PILLAR_OUTCOME_ROWS,
  READINESS_PILLAR_ROWS,
  READINESS_TABLE_FIXTURES,
} from "@/lib/betty/readiness-fixtures";
import messages from "../../../messages/en.json";
import { BettyReadiness } from "./betty-readiness";

const mocks = vi.hoisted(() => ({
  data: vi.fn(),
  pillars: vi.fn(),
  exploration: vi.fn(),
  bootstrap: vi.fn(),
  search: "country=SG&sector=all",
}));
vi.mock("@/hooks/use-betty-readiness", () => ({ useBettyReadiness: mocks.data }));
vi.mock("@/hooks/use-betty-readiness-pillars", () => ({
  useBettyReadinessPillars: mocks.pillars,
}));
vi.mock("@/hooks/use-betty-readiness-exploration", () => ({
  useBettyReadinessExploration: mocks.exploration,
}));
vi.mock("@/hooks/use-betty-bootstrap", () => ({ useBettyBootstrap: mocks.bootstrap }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(mocks.search) }));
vi.mock("./terrain/terrain-engine", () => ({
  createTerrainEngine: () => null,
  TERRAIN_ZOOM_STEP: 1.16,
}));

const page = () => (
  <NextIntlClientProvider locale="en" messages={messages}>
    <BettyReadiness />
  </NextIntlClientProvider>
);
const loaded = (data: ReadinessData) => ({ data, isPending: false, isError: false });
const fixture = () => buildScopedReadinessData(READINESS_TABLE_FIXTURES, "SG");
const rollup = (data: ReadinessData) => data.slices.dashboard_skills_readiness_rollup;

beforeEach(() => {
  mocks.search = "country=SG&sector=all";
  mocks.data.mockReturnValue(loaded(fixture()));
  mocks.pillars.mockReturnValue({ data: null, isError: false });
  mocks.exploration.mockReturnValue({ data: [], isError: false });
  mocks.bootstrap.mockReturnValue({ data: undefined, isError: false });
});

describe("skills readiness", () => {
  it("leads with the verdict and the four decision cards", () => {
    render(page());
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Singapore: 2 of 3 measured capabilities are below target",
    );
    expect(screen.getByText("Synthetic cloud needs an owner call")).toBeInTheDocument();
    expect(screen.getByText("Training can steer the gap")).toBeInTheDocument();
  });

  it("says why a decision card has nothing behind it", () => {
    const data = fixture();
    rollup(data).forEach((row) => (row.values.readiness_score = null));
    data.slices.dashboard_learning_capability_rollup = [];
    mocks.data.mockReturnValue(loaded(data));
    render(page());
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("no readiness verdict");
    expect(screen.getAllByText("Not available")).toHaveLength(4);
    expect(screen.queryByRole("tab", { name: "Learning Signals" })).toBeNull();
  });

  it("keeps the source tab slugs and the scope when the tab changes", () => {
    mocks.search = "country=TH&sector=all&tab=demand-supply";
    render(page());
    expect(screen.getByRole("tab", { name: "Demand-Supply" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    fireEvent.click(screen.getByRole("tab", { name: "Learning Signals" }));
    expect(window.location.search).toContain("country=TH");
    expect(window.location.search).toContain("tab=learning");
  });

  it("orders the capability panels as the source does and keeps excluded skills apart", () => {
    const data = fixture();
    const excluded = { ...rollup(data)[0]!, key: "excluded" };
    excluded.values = {
      ...excluded.values,
      skill_name: "Synthetic excluded",
      capability_key: "excluded",
      readiness_scope: "out_of_scope",
    };
    rollup(data).push(excluded);
    mocks.data.mockReturnValue(loaded(data));
    render(page());
    const titles = screen.getAllByRole("heading", { level: 2 }).map((node) => node.textContent);
    expect(titles).toEqual([
      "Capability readiness by pillar",
      "Capability depth by proficiency level",
      "Capability review",
      "Role family comparison",
      "Capability x supported scope",
      "Capability depth and risk",
      "Specialist bench depth",
      "Peer market benchmark",
      "Evidence confidence and freshness",
      "Readiness by career band",
      "Skill breadth distribution",
      "Capability adjacency",
      "Skills at risk",
      "Evidence source mix",
      "Out-of-scope skill signals",
      "Skill to capability flow",
      "Capability evidence and availability",
    ]);
    const table = screen.getByRole("table", { name: "Capability evidence and availability" });
    expect(within(table).queryByText("Synthetic excluded")).toBeNull();
  });

  it("holds every chart figure in text where no visible table does", () => {
    render(page());
    const cells = (name: string) =>
      within(screen.getByRole("table", { name }))
        .getAllByRole("row")
        .slice(1)
        .map((row) => row.textContent);
    const table = [
      "Capability depth and risk",
      "Specialist share of mapped supply",
      "People holding each capability",
      "Mapped people by market and capability",
      "Evidence confidence by freshness",
      "Skill to capability flow",
    ].map((name) => [name, cells(name)] as const);
    for (const [name, rows] of table) {
      expect(rows, name).not.toHaveLength(0);
      rows.forEach((row) => expect(row, name).toMatch(/\d/));
    }
  });

  it("states each radar target beside its current score", () => {
    mocks.search = "country=SG&tab=readiness";
    render(page());
    expect(screen.getAllByText(/\(Target: \d+/)).toHaveLength(3);
  });

  it("clears the selected depth cell when the country changes", () => {
    const view = render(page());
    const stage = () => screen.getByRole("group", { name: /Capability depth chart/ });
    fireEvent.keyDown(stage(), { key: "ArrowDown" });
    expect(stage()).toHaveAttribute("data-selected-cell", "0:0");
    mocks.search = "country=TH&sector=all";
    view.rerender(page());
    expect(stage()).toHaveAttribute("data-selected-cell", "");
  });

  it("lists the evidence mix without a ring when a part is withheld", () => {
    const data = fixture();
    data.slices.agg_evidence_source_mix[0]!.values.people = 3;
    mocks.data.mockReturnValue(loaded(data));
    render(page());
    expect(screen.queryByRole("img", { name: "Evidence source mix" })).toBeNull();
    expect(screen.getByRole("list", { name: "Evidence source mix" })).toBeInTheDocument();
    expect(screen.getByText(/Shares are not shown/)).toBeInTheDocument();
  });

  it("puts demand across and supply up, and names every dot with its decision", () => {
    mocks.search = "country=SG&tab=demand-supply";
    render(page());
    expect(screen.getByText("Market demand (%) →")).toBeInTheDocument();
    expect(screen.getByText("Internal supply (%) ↑")).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Demand-supply decision field" });
    expect(within(table).getByRole("row", { name: /Synthetic data/ })).toHaveTextContent(
      /56\.0%75\.0% \(Internal headcount: \d+\)Monitor/,
    );
  });

  it("withholds a capability with a count under five from the field and its decision", () => {
    const data = fixture();
    const cloud = rollup(data).find((row) => row.values.skill_name === "Synthetic cloud")!;
    cloud.values.mapped_supply = 4;
    mocks.data.mockReturnValue(loaded(data));
    mocks.search = "country=SG&tab=demand-supply";
    const view = render(page());
    const field = screen.getByRole("table", { name: "Demand-supply decision field" });
    expect(within(field).queryByText("Synthetic cloud")).toBeNull();
    expect(screen.getByText(/1 capability has a count under five/)).toBeInTheDocument();
    view.unmount();
    mocks.search = "country=SG&tab=readiness";
    render(page());
    const pressure = screen.getByRole("table", { name: "Supply vs demand pressure" });
    expect(within(pressure).getByRole("row", { name: /Synthetic cloud/ })).toHaveTextContent(
      "180WithheldNot measured",
    );
    const gap = screen.getByRole("table", { name: "Capability gap to target" });
    expect(within(gap).getByRole("row", { name: /Synthetic cloud/ })).toHaveTextContent(
      "—Withheld",
    );
  });

  it("lists the widest gap first with its status", () => {
    mocks.search = "country=SG&tab=readiness";
    render(page());
    const rows = within(screen.getByRole("table", { name: "Capability gap to target" }))
      .getAllByRole("row")
      .slice(1)
      .map((row) => row.textContent);
    expect(rows).toEqual([
      "Synthetic cloud18.3Below",
      "Synthetic security10Below",
      "Synthetic data0Met",
    ]);
  });

  it("opens a scope cell and clears it when the metric changes", () => {
    render(page());
    fireEvent.click(screen.getByRole("button", { name: "Synthetic cloud, Included: 66.7" }));
    expect(screen.getByText("Synthetic cloud · Included")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Capability matrix metric"), {
      target: { value: "evidence_confidence_score" },
    });
    expect(screen.queryByText("Synthetic cloud · Included")).toBeNull();
  });

  it("lists the first four insights as review checkpoints", () => {
    mocks.search = "country=SG&tab=learning";
    const insights = [
      { headline: "Synthetic one", reviewState: "approved" },
      { headline: "Synthetic two", reviewState: "queued" },
    ];
    mocks.bootstrap.mockReturnValue({ data: { data: { insights } }, isError: false });
    const view = render(page());
    const table = screen.getByRole("table", { name: "Validation checkpoints" });
    expect(within(table).getByRole("row", { name: /one/ })).toHaveTextContent("Validated");
    expect(within(table).getByRole("row", { name: /two/ })).toHaveTextContent("Review");
    mocks.bootstrap.mockReturnValue({ data: undefined, isError: true });
    view.rerender(page());
    expect(screen.getByRole("alert")).toHaveTextContent("could not be loaded");
  });

  it("offers the exploration gallery only when it has charts or failed to load", () => {
    const view = render(page());
    expect(screen.queryByRole("tab", { name: "Exploration Gallery" })).toBeNull();
    mocks.exploration.mockReturnValue({
      data: buildReadinessExploration(READINESS_EXPLORATION_PAYLOAD),
      isError: false,
    });
    view.rerender(page());
    fireEvent.click(screen.getByRole("tab", { name: "Exploration Gallery" }));
    expect(screen.getByRole("heading", { name: "Top skills" })).toBeInTheDocument();
    const refetch = vi.fn();
    mocks.exploration.mockReturnValue({ data: undefined, isError: true, refetch });
    view.rerender(page());
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it("shows FDE as planned, with no figures", () => {
    mocks.search = "country=SG&tab=fde";
    render(page());
    expect(screen.getByText(/awaiting an FDE capability planning source/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows the pillars once their read answers", () => {
    mocks.pillars.mockReturnValue({ data: undefined, isError: false });
    const view = render(page());
    expect(screen.queryByText("Capability readiness by pillar")).toBeNull();
    mocks.pillars.mockReturnValue({
      data: buildReadinessPillars({
        outcomeRows: READINESS_PILLAR_OUTCOME_ROWS,
        pillarRows: READINESS_PILLAR_ROWS,
        settingRows: [],
        draftRowCount: 1,
        skillRows: [],
      }),
      isError: false,
    });
    view.rerender(page());
    expect(screen.getByText("Draft rules - pending review")).toBeInTheDocument();
  });

  it("opens a learning-only country on its learning rows", () => {
    const data = fixture();
    data.slices.dashboard_skills_readiness_rollup = [];
    mocks.data.mockReturnValue(loaded(data));
    render(page());
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Singapore learning: enrolments recorded in 2 capability categories",
    );
    expect(screen.getByRole("tab", { name: "Learning Signals" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("tells loading, a failed read, a sector scope and an empty country apart", () => {
    const refetch = vi.fn();
    mocks.data.mockReturnValue({ isPending: true });
    const view = render(page());
    expect(screen.getByRole("status")).toHaveTextContent("Loading skills readiness…");
    mocks.data.mockReturnValue({ isError: true, refetch });
    view.rerender(page());
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button"));
    expect(refetch).toHaveBeenCalledOnce();
    mocks.data.mockReturnValue(loaded(emptyReadiness()));
    view.rerender(page());
    expect(screen.getByRole("status")).toHaveTextContent("No capability or learning rows");
    mocks.search = "country=SG&sector=hps";
    view.rerender(page());
    expect(screen.getByRole("status")).toHaveTextContent("not available for this scope");
  });
});
