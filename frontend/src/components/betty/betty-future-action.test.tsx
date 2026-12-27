import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildInterventions, buildWatchlist, emptyAction } from "@/lib/betty/future-action";
import { BettyFutureAction } from "./betty-future-action";

const hook = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
vi.mock("@/hooks/use-betty-future-action", () => ({ useBettyFutureAction: hook }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) =>
    values ? `${key}:${Object.values(values).join(",")}` : key,
}));

function actionData() {
  const data = emptyAction(true);
  data.slices.watchlist = buildWatchlist([
    { priority: "High", roles: 10, mean_aging_days: 31 },
    { priority: "Medium", roles: null, mean_aging_days: null },
    { priority: "Other (<5 each)", roles: 6, mean_aging_days: 9 },
  ]);
  data.slices.interventions = buildInterventions([
    { management_level: "Analyst", learners: 40, hours: 1200 },
  ]);
  return data;
}

beforeEach(() => {
  state.scope = "country=SG&sector=all";
  hook.mockReturnValue({ isPending: false, isError: false, data: actionData() });
});

describe("BettyFutureAction", () => {
  it("refuses a sector scope before reading", () => {
    state.scope = "country=SG&sector=hps";
    render(<BettyFutureAction moduleId="action" />);
    expect(screen.getByRole("status")).toHaveTextContent("scopeUnavailable");
  });

  it("shows loading and error states per module", () => {
    hook.mockReturnValue({ isPending: true, isError: false });
    const view = render(<BettyFutureAction moduleId="into-the-future" />);
    expect(screen.getByRole("status")).toHaveTextContent("loading.into-the-future");
    hook.mockReturnValue({ isPending: false, isError: true });
    view.rerender(<BettyFutureAction moduleId="action" />);
    expect(screen.getByRole("alert")).toHaveTextContent("loadError.action");
  });

  it("shows missing-producer and gated states for into-the-future", () => {
    hook.mockReturnValue({ isPending: false, isError: false, data: emptyAction() });
    const view = render(<BettyFutureAction moduleId="into-the-future" />);
    expect(screen.getByText("producerUnavailable")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "tabs.account" }));
    expect(screen.getByRole("tabpanel", { name: "tabs.account" })).toBeInTheDocument();
    expect(screen.getByText("gatedPanel")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(window.location.search).toContain("tab=account");
    state.scope = "country=SG&sector=all&tab=rp";
    view.rerender(<BettyFutureAction moduleId="into-the-future" />);
    expect(screen.getByRole("tab", { name: "tabs.rp" })).toHaveAttribute("aria-selected", "true");
  });

  it("renders the pooled watchlist aggregate beside the gated role rows", () => {
    state.scope = "country=SG&sector=all&tab=watchlist";
    render(<BettyFutureAction moduleId="action" />);
    const table = screen.getByRole("table", { name: "panels.watchlist.title" });
    expect(table).toHaveTextContent("High");
    expect(table).toHaveTextContent("days:31");
    expect(table).toHaveTextContent("hidden");
    expect(table).toHaveTextContent("pooled");
    expect(table).not.toHaveTextContent("Other (<5 each)");
    expect(screen.getByText("gatedPanel")).toBeInTheDocument();
  });

  it("shows learning by level with joiners as not available", () => {
    state.scope = "country=SG&sector=all&tab=interventions";
    render(<BettyFutureAction moduleId="action" />);
    const table = screen.getByRole("table", { name: "panels.interventions.title" });
    expect(table).toHaveTextContent("1,200");
    expect(table).toHaveTextContent("unavailable");
    expect(screen.getByText("leverNote")).toBeInTheDocument();
  });

  it("shows the empty state and the missing producer for a country without aggregates", () => {
    state.scope = "country=SG&sector=all&tab=future";
    const view = render(<BettyFutureAction moduleId="action" />);
    expect(screen.getByText("panels.futurePyramid.empty")).toBeInTheDocument();
    state.scope = "country=TH&sector=all&tab=future";
    hook.mockReturnValue({ isPending: false, isError: false, data: emptyAction() });
    view.rerender(<BettyFutureAction moduleId="action" />);
    expect(screen.getByText("producerUnavailable")).toBeInTheDocument();
  });

  it("draws the workforce shape and lists a withheld level by name", () => {
    state.scope = "country=TH&sector=all&tab=future";
    const data = emptyAction();
    data.slices.pyramid = [
      { key: "MD", withheld: false, values: { label: "MD", count: 1200 } },
      { key: "Manager", withheld: true, values: { label: "Manager", count: null } },
    ];
    hook.mockReturnValue({ isPending: false, isError: false, data });
    render(<BettyFutureAction moduleId="action" />);
    const table = screen.getByRole("table", { name: "panels.futurePyramid.title" });
    expect(table).toHaveTextContent("MD1,200Managerhidden");
    expect(screen.getByText("withheldList:Manager")).toBeInTheDocument();
  });
});
