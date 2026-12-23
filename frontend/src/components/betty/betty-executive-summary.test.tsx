import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { emptyMarket, type MarketData } from "@/lib/betty/market";
import { emptyReadiness } from "@/lib/betty/readiness";
import type { BettyScope } from "@/lib/betty/scope";
import { BettyTableError } from "@/lib/betty/tables-source";

import { BettyExecutiveSummary } from "./betty-executive-summary";

const hooks = vi.hoisted(() => ({ landscape: vi.fn(), market: vi.fn(), readiness: vi.fn() }));
vi.mock("@/hooks/use-betty-landscape", () => ({ useBettyLandscape: hooks.landscape }));
vi.mock("@/hooks/use-betty-market", () => ({ useBettyMarket: hooks.market }));
vi.mock("@/hooks/use-betty-readiness", () => ({ useBettyReadiness: hooks.readiness }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}: ${Object.values(values).join(" | ")}` : key,
}));
vi.mock("@/lib/locale-navigation", () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

const ready = (data: unknown) => ({ isPending: false, isError: false, data, refetch: vi.fn() });
const failed = (error: Error) => ({
  isPending: false,
  isError: true,
  data: undefined,
  error,
  refetch: vi.fn(),
});
const level = (label: string, count: number | null) => ({ label, count, percent: null });
const landscape = (career: ReturnType<typeof level>[]) => ({ panels: { career }, metrics: {} });
const marketData = (): MarketData => ({
  ...emptyMarket(),
  slices: {
    talentFlow: [
      {
        key: "a",
        withheld: false,
        values: {
          company_name: "Employer Alpha",
          flow_direction: "winning_from",
          flow_count: 14,
          net_change: 6,
        },
      },
    ],
  },
});
const readinessData = () => {
  const data = emptyReadiness();
  data.slices.dashboard_skills_readiness_rollup = [
    {
      key: "a",
      withheld: false,
      values: {
        capability_key: "a",
        skill_name: "Capability A",
        readiness_score: 44,
        target_readiness_score: 71,
        market_demand: 22,
        mapped_supply: 16,
      },
    },
  ];
  return data;
};
const show = (scope: BettyScope = { country: "SG", sector: "all" }) =>
  render(<BettyExecutiveSummary scope={scope} tabs={<div>Tabs</div>} />);
const section = (id: string) => within(screen.getByRole("region", { name: `categories.${id}` }));

beforeEach(() => {
  hooks.landscape.mockReturnValue(ready(landscape([level("Level A", 30), level("Level B", 12)])));
  hooks.market.mockReturnValue(ready(marketData()));
  hooks.readiness.mockReturnValue(ready(readinessData()));
});

it("counts the categories with evidence and names the ones with none", () => {
  show();
  expect(
    screen.getByRole("heading", { level: 1, name: "title: countries.SG | 3" }),
  ).toBeInTheDocument();
  expect(screen.getByText("people: countries.SG | 42")).toBeInTheDocument();
  expect(section("brand").getByText("Employer Alpha")).toBeInTheDocument();
  expect(section("cost").getByText("Level A: 30")).toBeInTheDocument();
  expect(section("attrition").getByText("notAvailable")).toBeInTheDocument();
  expect(section("skills").getByRole("link", { name: "readiness.open" })).toHaveAttribute(
    "href",
    expect.stringMatching(/readiness\?country=SG$/),
  );
});

it("gives no headcount total while a level is withheld", () => {
  hooks.landscape.mockReturnValue(ready(landscape([level("Level A", 30), level("Level B", null)])));
  show();
  expect(screen.queryByText(/^people/)).not.toBeInTheDocument();
  expect(section("cost").getByText("withheld: Level B: hidden")).toBeInTheDocument();
});

it("reads the country scope for a sector, and says so", () => {
  show({ country: "TH", sector: "hps" });
  for (const hook of [hooks.landscape, hooks.readiness])
    expect(hook).toHaveBeenCalledWith({ country: "TH", sector: "all" });
  expect(hooks.market).toHaveBeenCalledWith("market", { country: "TH", sector: "all" });
  expect(screen.getByText("countryScope")).toBeInTheDocument();
});

it("keeps the rest of the page when one read fails, and retries only that one", () => {
  const market = failed(new Error("synthetic outage"));
  hooks.market.mockReturnValue(market);
  show();
  expect(screen.getByRole("heading", { name: "titlePartial: countries.SG" })).toBeInTheDocument();
  expect(section("brand").getByText("notLoaded")).toBeInTheDocument();
  expect(section("cost").getByText("Level A: 30")).toBeInTheDocument();
  fireEvent.click(within(screen.getByRole("alert")).getByRole("button"));
  expect(market.refetch).toHaveBeenCalledOnce();
});

it("treats a table that is not imported as missing evidence, not as an error", () => {
  hooks.market.mockReturnValue(
    failed(new BettyTableError('"agg_market_native" is not in AgenticOS Tables')),
  );
  show();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(section("brand").getByText("notAvailable")).toBeInTheDocument();
});

it("shows only the error and the tabs when nothing could be read", () => {
  for (const hook of Object.values(hooks)) hook.mockReturnValue(failed(new Error("down")));
  show();
  expect(screen.getByRole("alert")).toHaveTextContent("loadError");
  expect(screen.getByText("Tabs")).toBeInTheDocument();
  expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
});
