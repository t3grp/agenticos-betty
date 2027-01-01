import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../messages/en.json";
import { buildScopedMarketData, emptyMarket, type MarketData } from "@/lib/betty/market";
import { marketFixtureRows } from "@/lib/betty/market-fixtures";
import type { BettyRow } from "@/lib/betty/tables-source";
import { BettyClients } from "./betty-clients";
import { BettyMarket } from "./betty-market";
import { BettyPipeline } from "./betty-pipeline";

const hook = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
vi.mock("@/hooks/use-betty-market", () => ({ useBettyMarket: hook }));
vi.mock("@/hooks/use-official-statistics", () => ({
  useOfficialStatistics: () => ({ isPending: false, isError: false, data: { state: "empty" } }),
}));
vi.mock("@/lib/betty/people-disclosure", () => import("@/test-utils/people-disclosure-lifted"));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(state.scope) }));

const load = (data: MarketData) => hook.mockReturnValue({ isPending: false, isError: false, data });
const open = (tab: string, page = <BettyMarket moduleId="market" />, country = "SG") => {
  state.scope = `country=${country}&sector=all&tab=${tab}`;
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {page}
    </NextIntlClientProvider>,
  );
};
const card = (name: string) => within(screen.getByRole("region", { name }));

beforeEach(() => {
  load(buildScopedMarketData(marketFixtureRows("market"), "SG", "market"));
});

describe("Market Signals page", () => {
  it.each([
    ["market", <BettyMarket key="market" moduleId="market" />],
    ["pipeline", <BettyPipeline key="pipeline" />],
    ["clients", <BettyClients key="clients" />],
  ])("shows the same seven tabs at /%s and opens on Overview", (moduleId, page) => {
    open("", page);
    expect(hook).toHaveBeenCalledWith(moduleId, { country: "SG", sector: "all" });
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Overview",
      "Employer Reviews120",
      "Talent Flow & Sentiment",
      "Job Postings",
      "Official Statistics",
      "Signal Quality",
      "All charts",
    ]);
    expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Snapshot: Nov 16, 2026")).toBeInTheDocument();
  });

  it("shows the weekly job ad counts by role and level", () => {
    const group = (name: string, count: number | null) => ({
      name,
      count,
      pay_from: count && 4000,
      pay_to: count && 6500,
    });
    load({
      ...buildScopedMarketData(marketFixtureRows("market"), "SG", "market"),
      jobAds: {
        sites: [
          {
            site: "mycareersfuture",
            ads: {
              collected_at: "2026-12-31T23:00:00Z",
              open_ads: 72000,
              levels: [group("Manager", 7000), group("Executive", null)],
              roles: [group("Design", 300), group("Engineering", 9000)],
            },
          },
        ],
      },
    });
    open("postings");
    const roles = card("MyCareersFuture: open job ads by role");
    expect(roles.getByText(/About 72,000 ads were open on Jan 1, 2027/)).toBeVisible();
    const top = within(roles.getByRole("table", { name: /by role/ }));
    expect(top.getAllByRole("row")[1]).toHaveTextContent("Engineering9,000S$4,000 to S$6,500");
    const levels = card("MyCareersFuture: open job ads by level");
    expect(levels.getAllByRole("row")[2]).toHaveTextContent("ExecutiveWithheld (<5)Not available");
  });

  it("shows each Thai job site apart, in baht, and says which has no recent count", () => {
    load({
      ...emptyMarket(),
      jobAds: {
        sites: [
          {
            site: "jobthai",
            ads: {
              collected_at: "2026-12-31T23:00:00Z",
              open_ads: 46000,
              levels: [],
              roles: [{ name: "Sales", count: 7000, pay_from: 18000, pay_to: 30000 }],
            },
          },
          { site: "jobtopgun", ads: null },
        ],
      },
    });
    open("postings", undefined, "TH");
    const rows = card("JobThai: open job ads by role").getAllByRole("row");
    expect(rows[1]).toHaveTextContent("Sales7,000฿18,000 to ฿30,000");
    expect(screen.queryByText(/open job ads by level/)).toBeNull();
    expect(screen.getByText(/No recent count from JobTopGun/)).toBeVisible();
  });

  it("keeps the country in the address when the tab changes", () => {
    open("overview");
    fireEvent.click(screen.getByRole("tab", { name: "Job Postings" }));
    expect(window.location.search).toContain("country=SG");
    expect(window.location.search).toContain("tab=postings");
    expect(screen.getByText("360")).toBeInTheDocument();
  });

  it("prints survey answers as shares of respondents, not a hundredth of them", () => {
    open("overview");
    expect(card("Job-seeker sentiment").getAllByRole("listitem")[0]).toHaveTextContent(
      "Staying57.5%",
    );
  });

  it("draws ratings, not review counts, in the country comparison", () => {
    open("overview");
    const bars = card("Singapore overall rating against other countries").getAllByRole("listitem");
    expect(bars.map((bar) => bar.textContent)).toEqual([
      "Australia4.0",
      "United Kingdom4.0",
      "Singapore (latest import, this page)3.5",
    ]);
  });

  it("puts unstated postings in the description and leaves one-category splits out", () => {
    const rows = (slice: string, values: Record<string, unknown>[]): BettyRow[] =>
      values.map((payload, index) => ({
        ...marketFixtureRows("market")[1]!,
        slice_key: slice,
        row_key: `${slice}-${index}`,
        payload: JSON.stringify(payload),
      }));
    load(
      buildScopedMarketData(
        [
          ...rows("workArrangementSplit", [
            { work_arrangement: "unknown", posting_count: 50 },
            { work_arrangement: "on_site", posting_count: 30 },
            { work_arrangement: "hybrid", posting_count: 20 },
          ]),
          ...rows("jobStatusSplit", [{ job_status: "active", posting_count: 100 }]),
        ],
        "SG",
        "market",
      ),
    );
    open("postings");
    const arrangement = card("Work arrangement");
    expect(arrangement.getByText(/50 of 100 postings \(50.0%\) don’t state one/)).toBeVisible();
    expect(arrangement.getAllByRole("listitem").map((bar) => bar.textContent)).toEqual([
      "On site30",
      "Hybrid20",
    ]);
    expect(screen.queryByRole("region", { name: "Job status" })).not.toBeInTheDocument();
  });

  it("says withheld, and never the small number", () => {
    const thin = marketFixtureRows("market").map((row) =>
      row.slice_key === "postingKpis"
        ? {
            ...row,
            payload: JSON.stringify({
              posting_count: 40,
              company_count: 3,
              source_count: null,
              skill_count: 12,
              _withheld_fields: ["source_count"],
            }),
          }
        : row,
    );
    load(buildScopedMarketData(thin, "SG", "market"));
    open("postings");
    expect(screen.getAllByText("Withheld (<5)")).toHaveLength(2);
    expect(screen.queryByText("3")).not.toBeInTheDocument();
  });

  it("separates the review rating from the survey, and explains each suggested action", () => {
    open("quality");
    const sentiment = card("Talent sentiment");
    expect(sentiment.getByText("3.5 of 5")).toBeInTheDocument();
    expect(sentiment.getByText("42.5%")).toBeInTheDocument();
    expect(card("Market signal confidence").getByText("73.0%")).toBeInTheDocument();
    expect(card("Market intelligence digest").getByText(/240 postings/)).toBeInTheDocument();
  });

  it("filters and sorts review segments in the gallery, which lists all 23 charts", () => {
    open("data-gallery");
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(23);
    const segments = card("Brand perception segments");
    const names = () => segments.getAllByRole("rowheader").map((cell) => cell.textContent);
    expect(names()).toEqual(["Synthetic engineer", "Synthetic consultant"]);
    fireEvent.click(segments.getAllByRole("button", { name: "Reviews" })[0]!);
    expect(names()).toEqual(["Synthetic consultant", "Synthetic engineer"]);
    fireEvent.change(segments.getByRole("searchbox"), { target: { value: "engin" } });
    expect(names()).toEqual(["Synthetic engineer"]);
  });

  const add = (slice: string, values: Record<string, unknown>[]) =>
    load(
      buildScopedMarketData(
        [
          ...marketFixtureRows("market").filter((row) => row.slice_key !== slice),
          ...values.map((payload, index) => ({
            ...marketFixtureRows("market")[1]!,
            slice_key: slice,
            row_key: `${slice}-synthetic-${index}`,
            payload: JSON.stringify(payload),
          })),
        ],
        "SG",
        "market",
      ),
    );

  it("withholds both review sides of a job title when one is small, also from the sort order", () => {
    const title = (job_title: string, current: number, former: number, ratings: number) => ({
      job_title,
      review_count: current + former,
      current_review_count: current,
      former_review_count: former,
      average_overall_rating: 3.5,
      average_work_life_balance_rating: 3.2,
      work_life_balance_count: ratings,
    });
    add("glassdoorEmployeeViews", [
      title("Synthetic tester", 60, 3, 9),
      title("Synthetic builder", 30, 20, 12),
    ]);
    open("data-gallery");
    const table = screen.getByRole("table", { name: "Employee review segments" });
    const sort = screen.getByRole("group", { name: "Sort employee review segments" });
    fireEvent.click(within(sort).getByRole("button", { name: "Current" }));
    expect(
      within(table)
        .getAllByRole("row")
        .slice(1)
        .map((row) => row.textContent),
    ).toEqual([
      "Synthetic builder503.5 of 530203.2 of 5",
      "Synthetic tester633.5 of 5Withheld (<5)Withheld (<5)Not measured",
    ]);
  });

  it("draws no evidence ring over the visible rest", () => {
    add("notionSentimentSourceCoverage", [
      { platform: "Synthetic forum", records: 40 },
      { platform: "Synthetic board", records: 3 },
    ]);
    open("quality");
    const evidence = card("Sentiment evidence coverage");
    expect(evidence.queryByRole("img")).toBeNull();
    expect(evidence.getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      "Synthetic forum40",
      "Synthetic boardWithheld (<5)",
    ]);
    expect(evidence.getByText(/Shares are not shown/)).toBeInTheDocument();
  });

  it("names the country without figures, even when other countries have reviews", () => {
    load(buildScopedMarketData(marketFixtureRows("market", "TH"), "SG", "market"));
    open("overview");
    expect(screen.getAllByRole("status")[0]).toHaveTextContent("Singapore data: Not available");
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });

  it("offers a retry when the read fails", () => {
    const refetch = vi.fn();
    hook.mockReturnValue({ isPending: false, isError: true, refetch });
    open("overview");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledOnce();
  });
});
