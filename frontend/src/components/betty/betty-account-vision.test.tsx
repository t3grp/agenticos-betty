import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildAccountVision } from "@/lib/betty/account-vision";
import { buildMarketData } from "@/lib/betty/market";
import { marketFixtureRows } from "@/lib/betty/market-fixtures";
import { emptyAction } from "@/lib/betty/future-action";
import { planningFixtureData } from "@/lib/betty/planning-fixtures";
import { BettyAccountVision } from "./betty-account-vision";
const hook = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
vi.mock("@/hooks/use-betty-account-vision", () => ({ useBettyAccountVision: hook }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
beforeEach(() => {
  state.scope = "country=SG&sector=all";
  hook.mockReturnValue({
    isPending: false,
    isError: false,
    data: buildAccountVision({
      market: buildMarketData(marketFixtureRows("market"), "SG"),
      planning: planningFixtureData(),
      action: emptyAction(),
    }),
  });
});
describe("account vision skeleton", () => {
  it("renders all seven sections with honest statuses and no invented figures", () => {
    render(<BettyAccountVision />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("title");
    expect(screen.getByText("sourceNote")).toBeInTheDocument();
    for (const id of [
      "snapshot",
      "whereWeWin",
      "levers",
      "scarcity",
      "graduates",
      "positioning",
      "singapore",
    ])
      expect(screen.getByText(`sections.${id}`)).toBeInTheDocument();
    expect(screen.getAllByText(/status\.partial/)).toHaveLength(3);
    expect(screen.getAllByText(/status\.pending/)).toHaveLength(4);
    expect(screen.queryByText(/status\.present/)).not.toBeInTheDocument();
    expect(screen.getAllByText("pendingNote")).toHaveLength(4);
    const levers = within(screen.getByText("sections.levers").closest("article")!);
    expect(levers.getByText("status.partial · M5")).toBeInTheDocument();
    expect(hook).toHaveBeenCalledWith({ country: "SG", sector: "all" });
  });
  it.each([
    { isPending: true, isError: false, label: "loading", role: "status" },
    { isPending: false, isError: true, label: "loadError", role: "alert" },
  ])("distinguishes $label", ({ isPending, isError, label, role }) => {
    hook.mockReturnValue({ isPending, isError, data: null });
    render(<BettyAccountVision />);
    expect(screen.getByRole(role)).toHaveTextContent(label);
  });
});
