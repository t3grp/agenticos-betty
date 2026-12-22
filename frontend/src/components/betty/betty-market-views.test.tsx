import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildMarketData, emptyMarket } from "@/lib/betty/market";
import { marketFixtureRows } from "@/lib/betty/market-fixtures";
import { BettyMarketDepth } from "./betty-market-depth";
import { BettyPipeline } from "./betty-pipeline";
import { BettyClients } from "./betty-clients";
import { BettyDdssSea } from "./betty-ddss-sea";
import { BettyMarket } from "./betty-market";
const hook = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
vi.mock("@/hooks/use-betty-market", () => ({ useBettyMarket: hook }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${Object.values(params).join(",")}` : key,
}));
beforeEach(() => {
  state.scope = "country=SG&sector=all";
  hook.mockReturnValue({
    isPending: false,
    isError: false,
    data: buildMarketData(marketFixtureRows("market"), "SG"),
  });
});
describe("dedicated market views", () => {
  it("renders Pipeline postings-first with the source M4 tabs and depth status", () => {
    render(<BettyPipeline />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("pipelineTitle");
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(6);
    expect(buttons[0]).toHaveTextContent("tabs.postings");
    expect(buttons[0]).toHaveAttribute("aria-pressed", "true");
    expect(
      within(screen.getByRole("table", { name: "panels.postingKpis" })).getByText("360"),
    ).toBeInTheDocument();
    expect(screen.getByText("depth.title")).toBeInTheDocument();
    expect(screen.getByText("depth.sentimentWordCloud")).toBeInTheDocument();
    expect(screen.getAllByText("depth.pending")).toHaveLength(3);
    expect(hook).toHaveBeenCalledWith("pipeline", { country: "SG", sector: "all" });
  });
  it("renders Clients as aggregate coverage only, with the visibility decision pending", () => {
    render(<BettyClients />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("clientsTitle");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("table", { name: "panels.clientSectorCoverage" })).toBeInTheDocument();
    expect(screen.getByText("clientsPending")).toBeInTheDocument();
    expect(screen.getByText("clientsExcluded")).toBeInTheDocument();
    expect(screen.queryByText("Synthetic North")).not.toBeInTheDocument();
    expect(hook).toHaveBeenCalledWith("clients", { country: "SG", sector: "all" });
  });
  it("renders DDSS-SEA as its own view and flags the routing deviation", () => {
    hook.mockReturnValue({
      isPending: false,
      isError: false,
      data: buildMarketData(marketFixtureRows("ddss-sea"), "SG"),
    });
    render(<BettyDdssSea />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("ddssTitle");
    expect(screen.getByRole("button")).toHaveTextContent("tabs.overview");
    expect(
      within(screen.getByRole("table", { name: "panels.totals" })).getByText("240"),
    ).toBeInTheDocument();
    expect(screen.getByText("ddssDeviation")).toBeInTheDocument();
    expect(screen.getByText("ddssExcluded")).toBeInTheDocument();
    expect(hook).toHaveBeenCalledWith("ddss-sea", { country: "SG", sector: "all" });
  });
  it("renders the Market home view with the source 6 tabs and depth status", () => {
    render(<BettyMarket moduleId="market" showDepth />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("marketTitle");
    expect(screen.getAllByRole("button")).toHaveLength(6);
    expect(screen.getByText("depth.title")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "tabs.data-gallery" }));
    expect(screen.getByRole("table", { name: "panels.postingKpis" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "panels.flow" })).toBeInTheDocument();
  });
  it("marks every depth item pending when no aggregate evidence is imported", () => {
    render(<BettyMarketDepth data={emptyMarket()} />);
    expect(screen.getAllByText("depth.pending")).toHaveLength(8);
    expect(screen.getByText("depth.note")).toBeInTheDocument();
  });
});
