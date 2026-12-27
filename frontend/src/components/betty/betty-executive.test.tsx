import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { executiveAiFixtureData } from "@/lib/betty/executive-ai-fixtures";

import { BettyExecutive } from "./betty-executive";

const search = vi.hoisted(() => ({ query: "country=SG&sector=all" }));
const executiveAi = vi.hoisted(() => vi.fn());
const landscape = vi.hoisted(() => vi.fn());
const organization = vi.hoisted(() => ({ activeOrg: { is_personal: false } }));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => "en",
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search.query),
}));
vi.mock("@/hooks/use-betty-executive-ai", () => ({ useBettyExecutiveAi: executiveAi }));
vi.mock("@/hooks/use-betty-landscape", () => ({ useBettyLandscape: landscape }));
vi.mock("@/hooks/use-organizations", () => ({ useOrganizations: () => organization }));
vi.mock("./betty-executive-summary", () => ({
  BettySummaryHero: () => <h1>Summary view</h1>,
  BettyExecutiveSummary: () => <p>Summary body</p>,
}));

const heading = (name: string) => screen.queryByRole("heading", { name });
const MATURITY = "executive.ai.maturity.title";
const AI_FIRST = "executive.ai.first.title";

describe("BettyExecutive", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    organization.activeOrg = { is_personal: false };
    search.query = "country=SG&sector=all";
    window.history.replaceState(null, "", "/betty?country=SG&sector=all");
    executiveAi.mockReturnValue({
      isPending: false,
      isError: false,
      data: executiveAiFixtureData(),
    });
  });

  it("prompts the user to switch when the active workspace is personal", () => {
    organization.activeOrg = { is_personal: true };
    render(<BettyExecutive />);
    expect(screen.getByRole("alert")).toHaveTextContent("access.personalWorkspace");
    expect(heading("Summary view")).toBeNull();
  });

  it("opens on the summary with the three views as tabs", () => {
    render(<BettyExecutive />);
    expect(heading("Summary view")).toBeInTheDocument();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "shell.nav.exec",
      "executive.tabs.maturity",
      "executive.tabs.aiFirst",
    ]);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
  });

  it("changes the view and writes it to the address, keeping the other parameters", () => {
    render(<BettyExecutive />);
    fireEvent.click(screen.getByRole("tab", { name: "executive.tabs.maturity" }));
    expect(heading(MATURITY)).toBeInTheDocument();
    expect(window.location.search).toBe("?country=SG&sector=all&tab=maturity");
  });

  it("keeps the focus on the picked tab while the views and their loading states change", () => {
    executiveAi.mockReturnValue({ isPending: true, isError: false, data: undefined });
    const { rerender } = render(<BettyExecutive />);
    const selected = () => screen.getByRole("tab", { selected: true });
    selected().focus();
    for (const name of ["executive.tabs.maturity", "executive.tabs.aiFirst", "shell.nav.exec"]) {
      fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
      expect(selected()).toHaveAccessibleName(name);
      expect(selected()).toHaveFocus();
      expect(screen.getByRole("tabpanel", { name })).toBeInTheDocument();
    }
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    executiveAi.mockReturnValue({
      isPending: false,
      isError: false,
      data: executiveAiFixtureData(),
    });
    rerender(<BettyExecutive />);
    expect(heading(AI_FIRST)).toBeInTheDocument();
    expect(selected()).toHaveFocus();
  });

  it("follows a later change of the address over the tab picked before", () => {
    const { rerender } = render(<BettyExecutive />);
    fireEvent.click(screen.getByRole("tab", { name: "executive.tabs.maturity" }));
    search.query = "country=SG&sector=all&tab=ai-first";
    rerender(<BettyExecutive />);
    expect(heading(AI_FIRST)).toBeInTheDocument();
  });

  it("takes the view from the route, lets ?tab= override it, and ignores an unknown value", () => {
    const first = render(<BettyExecutive initialTab="maturity" />);
    expect(heading(MATURITY)).toBeInTheDocument();
    first.unmount();
    search.query = "country=SG&sector=all&tab=ai-first";
    const second = render(<BettyExecutive initialTab="maturity" />);
    expect(heading(AI_FIRST)).toBeInTheDocument();
    second.unmount();
    search.query = "country=SG&sector=all&tab=bogus";
    render(<BettyExecutive />);
    expect(heading("Summary view")).toBeInTheDocument();
  });

  it.each(["maturity", "ai-first"])(
    "withholds the %s view for a sector scope, without reading the aggregate",
    (tab) => {
      search.query = `country=SG&sector=hps&tab=${tab}`;
      render(<BettyExecutive />);
      expect(screen.getByRole("status")).toHaveTextContent("executive.scopeUnavailable");
      expect(screen.getAllByRole("tab")).toHaveLength(3);
      expect(executiveAi).not.toHaveBeenCalled();
    },
  );
});
