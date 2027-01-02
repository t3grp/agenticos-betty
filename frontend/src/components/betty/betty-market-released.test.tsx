import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../messages/en.json";
import { buildScopedMarketData, type MarketModule } from "@/lib/betty/market";
import { marketFixtureRows } from "@/lib/betty/market-fixtures";
import { MARKET_TABS } from "@/lib/betty/market-panels";
import { releasedSlices } from "@/lib/betty/people-disclosure";
import { BettyMarket } from "./betty-market";

const POLICY = "Unavailable under disclosure policy";
const hook = vi.hoisted(() => vi.fn());
const official = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
vi.mock("@/hooks/use-betty-market", () => ({ useBettyMarket: hook }));
vi.mock("@/hooks/use-official-statistics", () => ({ useOfficialStatistics: official }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));

/** The rows the table reader returns: the released slices and nothing else. */
const released = (moduleId: "market" | "ddss-sea", table: string) => {
  const slices = releasedSlices(table, [])!;
  return marketFixtureRows(moduleId).filter((row) => slices.includes(String(row.slice_key)));
};
const open = (moduleId: MarketModule, tab?: string) => {
  state.scope = `country=SG&sector=all${tab ? `&tab=${tab}` : ""}`;
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <BettyMarket moduleId={moduleId} />
    </NextIntlClientProvider>,
  );
};
const load = (rows: ReturnType<typeof marketFixtureRows>) =>
  hook.mockReturnValue({
    isPending: false,
    isError: false,
    data: buildScopedMarketData(rows, "SG", "market"),
  });

beforeEach(() => {
  load(released("market", "agg_market_native"));
  official.mockReturnValue({ isPending: false, isError: false, data: { state: "empty" } });
});

describe("Market with the released slices only", () => {
  it.each(["market", "pipeline", "clients"] as const)("opens /%s on Job Postings", (moduleId) => {
    open(moduleId);
    expect(screen.getByRole("tab", { name: "Job Postings" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Singapore snapshot · 360 job postings",
    );
    expect(screen.getByText("Snapshot: Nov 16, 2026")).toBeInTheDocument();
  });

  it.each(MARKET_TABS)("never calls a withheld figure missing on %s", (tab) => {
    const { container } = open("market", tab);
    expect(container).not.toHaveTextContent(
      /No (LinkedIn|Glassdoor|talent moves|market figures|employee|skill tension|job-seeker)/,
    );
  });

  it("shows one source even when it is the only posting evidence", () => {
    const source = marketFixtureRows("market").find((row) => row.slice_key === "sourceConfidence")!;
    load([source]);
    open("market");
    const table = within(screen.getByRole("table", { name: "Job postings by source" }));
    expect(table.getByText("Synthetic job board")).toBeInTheDocument();
    expect(table.getByText("240")).toBeInTheDocument();
    expect(table.getByText("Not available")).toBeInTheDocument();
  });

  it("keeps a true zero distinct from a suppressed count and hides the sensitive date", () => {
    const source = marketFixtureRows("market").find((row) => row.slice_key === "sourceConfidence")!;
    load(
      [0, 3].map((count) => ({
        ...source,
        row_key: String(count),
        payload: JSON.stringify({
          source_name: count ? "Small site" : "Empty site",
          posting_count: count,
          last_posted: "2026-11-15",
        }),
      })),
    );
    open("market");
    const table = screen.getByRole("table", { name: "Job postings by source" });
    expect(table).toHaveTextContent("Empty site");
    expect(within(table).getByText("0")).toBeInTheDocument();
    expect(table).not.toHaveTextContent(/Small site|Nov 15/);
  });

  it("shows BEE alone without mixing it into snapshot totals", () => {
    const exported = Date.now() - 60_000;
    hook.mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        slices: {},
        snapshot: null,
        jobSources: {
          state: "ready",
          exported_at: new Date(exported).toISOString(),
          expires_at: new Date(exported + 86_400_000).toISOString(),
          websites: [{ site: "Synthetic board", month: "2026-10", count: 17 }],
        },
      },
    });
    open("market");
    const table = screen.getByRole("table", { name: "Monthly website results" });
    expect(table).toHaveTextContent("Synthetic board");
    expect(table).toHaveTextContent("Oct 2026");
    expect(table).toHaveTextContent("17");
    expect(screen.queryByText("360")).not.toBeInTheDocument();
  });

  it("says each people panel is withheld", () => {
    const view = open("market", "overview");
    expect(screen.getAllByText("Withheld")).toHaveLength(4);
    view.unmount();
    open("market", "reviews");
    expect(screen.getByRole("status")).toHaveTextContent(POLICY);
  });

  it("keeps plain gaps for charts that no withheld table feeds", () => {
    open("market", "data-gallery");
    const card = within(screen.getByRole("region", { name: "AI skill dependency wheel" }));
    expect(card.getByText("Not available")).toBeInTheDocument();
  });

  it("explains a country with neither postings nor released figures", () => {
    load([]);
    open("market");
    const [reason, official] = screen.getAllByRole("status");
    expect(reason).toHaveTextContent("No job postings are loaded for Singapore");
    expect(reason).toHaveTextContent("withheld");
    expect(official).toHaveTextContent("No official statistics have been imported yet");
  });

  it("keeps that explanation when BEE website reporting is off", () => {
    hook.mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        slices: {},
        snapshot: null,
        jobSources: { state: "off", exported_at: null, expires_at: null, websites: [] },
      },
    });
    open("market");
    expect(screen.getAllByRole("status")[0]).toHaveTextContent("withheld");
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });

  it("marks sector totals partial when small role groups were pooled", () => {
    const pulse = (payload: object, key: string) => ({
      ...marketFixtureRows("market")[1]!,
      slice_key: "sectorPulse",
      row_key: key,
      payload: JSON.stringify(payload),
    });
    const named = pulse({ priority_sector: "hps", role_family: "data", posting_count: 40 }, "a");
    load([named]);
    const view = open("market", "data-gallery");
    expect(screen.queryByText(/^Partial totals/)).not.toBeInTheDocument();
    view.unmount();
    load([named, pulse({ _pooled: true, posting_count: 9 }, "b")]);
    open("market", "data-gallery");
    expect(screen.getByText(/^Partial totals/)).toBeInTheDocument();
  });

  it("defers DDSS breakdowns under privacy review and shows only the demand total", () => {
    load(released("ddss-sea", "agg_ddss_native"));
    open("ddss-sea");
    expect(
      screen.getByText(/Role breakdowns, filters and competitor panels are under privacy review/),
    ).toBeInTheDocument();
    expect(screen.getByText("240")).toBeInTheDocument();
    expect(screen.queryByText(POLICY)).not.toBeInTheDocument();
    expect(screen.queryByText("66.7%")).not.toBeInTheDocument();
  });
});
