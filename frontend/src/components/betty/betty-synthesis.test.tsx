import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, expect, it, vi } from "vitest";

import type { AggregateRow } from "@/lib/betty/native-aggregate";
import { buildSynthesisData } from "@/lib/betty/synthesis";
import messages from "../../../messages/en.json";

import { BettySynthesis } from "./betty-synthesis";

const state = vi.hoisted(() => ({ scope: "country=SG&sector=all" }));
const hook = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/use-betty-synthesis", () => ({ useBettySynthesis: hook }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(state.scope),
}));
vi.mock("@/lib/locale-navigation", () => ({
  Link: ({ children, ...rest }: React.ComponentProps<"a">) => <a {...rest}>{children}</a>,
}));

const copy = messages.betty.synthesis;
const headcount = (country: string, count: number): AggregateRow => ({
  country,
  slice: "headcount",
  key: "employees",
  withheld: false,
  values: { count },
});
/** Synthetic headcounts for the four countries. */
const rows = [
  headcount("SG", 60),
  headcount("TH", 30),
  headcount("MY", 50),
  headcount("ID", 60),
  {
    country: "SG",
    slice: "marketDemand",
    key: "postings",
    withheld: false,
    values: { count: 80, label: "Job postings" },
  },
];

function show(query: Record<string, unknown> = {}) {
  hook.mockReturnValue({
    isPending: false,
    isError: false,
    data: buildSynthesisData(rows, "SG"),
    refetch: vi.fn(),
    ...query,
  });
  return render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="Asia/Singapore">
      <BettySynthesis />
    </NextIntlClientProvider>,
  );
}
const chapter = (title: string) => screen.getByRole("region", { name: `${title} slide` });

beforeEach(() => {
  state.scope = "country=SG&sector=all";
  hook.mockReset();
});

it("says the report is not available for one sector, since its figures cover all of them", () => {
  state.scope = "country=SG&sector=hps";
  show();
  expect(screen.getByRole("status")).toHaveTextContent(copy.missing.report);
});

it("shows a page skeleton while the report is pending", () => {
  show({ isPending: true, data: undefined });
  expect(screen.getByRole("status", { name: copy.loading })).toBeInTheDocument();
});

it("offers a retry when the report cannot be read", () => {
  const refetch = vi.fn();
  show({ isError: true, data: undefined, refetch });
  expect(screen.getByRole("alert")).toHaveTextContent(copy.loadError);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(refetch).toHaveBeenCalledOnce();
});

it("reads not available, not an error, before the report's table is imported", () => {
  show({ data: null });
  expect(screen.getByRole("status")).toHaveTextContent(copy.unavailable);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("shows seven chapters and a bar that marks the one in view", () => {
  show();
  const bar = screen.getByRole("group", { name: "Report chapters" });
  const links = within(bar).getAllByRole("link");
  expect(links.map((link) => link.textContent)).toEqual(
    Object.values(copy.chapters).map((item) => item.label),
  );
  for (const { title } of Object.values(copy.chapters)) expect(chapter(title)).toBeInTheDocument();
  expect(links[0]).toHaveAttribute("aria-current", "true");
  fireEvent.click(links[2]!);
  expect(links[2]).toHaveAttribute("aria-current", "true");
  expect(links[0]).not.toHaveAttribute("aria-current");
});

it("follows the scroll position in the chapter bar", () => {
  const observers: IntersectionObserverCallback[] = [];
  const Original = globalThis.IntersectionObserver;
  vi.stubGlobal(
    "IntersectionObserver",
    class extends Original {
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        super(callback, options);
        observers.push(callback);
      }
    },
  );
  show();
  const market = chapter("M4 Market Intelligence");
  const seen = (target: Element, intersectionRatio: number, isIntersecting = true) =>
    ({ target, intersectionRatio, isIntersecting }) as IntersectionObserverEntry;
  act(() => {
    observers[0]!(
      [seen(chapter("M3 Skills Readiness"), 0.1), seen(market, 0.4)],
      {} as IntersectionObserver,
    );
  });
  const bar = screen.getByRole("group", { name: "Report chapters" });
  expect(within(bar).getByRole("link", { name: "Market Intelligence" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  act(() => observers[0]!([seen(market, 0, false)], {} as IntersectionObserver));
  expect(within(bar).getByRole("link", { name: "Market Intelligence" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  vi.unstubAllGlobals();
});

it("shows peer cards without the selected country, and the same figures as a table", () => {
  show();
  const landscape = chapter("M2 Talent Landscape");
  expect(within(landscape).getByText("Indonesia is the closest benchmark")).toBeInTheDocument();
  fireEvent.click(within(landscape).getByRole("tab", { name: "Visuals" }));
  const cards = within(landscape).getAllByRole("listitem");
  expect(cards).toHaveLength(3);
  expect(cards[0]).toHaveTextContent("Thailand · TH / Monitored");
  expect(cards[0]).toHaveTextContent("15%");
  expect(cards[0]).toHaveTextContent("Workforce 30");
  fireEvent.click(within(landscape).getByRole("tab", { name: "Planning basis" }));
  const table = within(landscape).getByRole("table", { name: "Talent Landscape evidence" });
  expect(
    within(table)
      .getAllByRole("rowheader")
      .map((cell) => cell.textContent),
  ).toEqual(["Thailand", "Malaysia", "Indonesia"]);
});

it("shows the fundamentals and the market demand in their chapters", () => {
  show();
  const skills = chapter("M3 Skills Readiness");
  fireEvent.click(within(skills).getByRole("tab", { name: "Visuals" }));
  expect(within(skills).getByText("Headcount mix")).toBeInTheDocument();
  expect(within(skills).getAllByText("Coverage review")).toHaveLength(2);
  fireEvent.click(within(skills).getByRole("tab", { name: "Planning basis" }));
  expect(within(skills).getAllByRole("rowheader")).toHaveLength(5);
  const market = chapter("M4 Market Intelligence");
  expect(within(market).getByText("80")).toBeInTheDocument();
  fireEvent.click(within(market).getByRole("tab", { name: "Visuals" }));
  expect(within(market).getByText(copy.market.missing)).toBeInTheDocument();
});

it("reads not available on every tab of a chapter without figures", () => {
  show();
  const planning = chapter("M5 Talent Planning");
  for (const tab of ["Cockpit", "Visuals", "Planning basis"]) {
    fireEvent.click(within(planning).getByRole("tab", { name: tab }));
    expect(within(planning).getByRole("status")).toHaveTextContent(
      "Talent Planning data: Not available",
    );
  }
});

it("links each chapter to its page in the current scope and to the next chapter", () => {
  show();
  const landscape = chapter("M2 Talent Landscape");
  expect(
    within(landscape).getByRole("link", { name: "Explore more in Talent Landscape" }),
  ).toHaveAttribute("href", "/apps/betty/executive-landscape?country=SG&sector=all");
  expect(within(landscape).getByRole("link", { name: "Next section" })).toHaveAttribute(
    "href",
    "#m3-skills-readiness",
  );
  expect(
    within(chapter("M7 Jobs to be Done")).queryByRole("link", { name: "Next section" }),
  ).toBeNull();
});

it("holds the nearest peer back when a peer's headcount is withheld", () => {
  show({ data: buildSynthesisData([headcount("SG", 60), headcount("TH", 3)], "SG") });
  const landscape = chapter("M2 Talent Landscape");
  expect(within(landscape).getByText("Peer country benchmark is under review")).toBeInTheDocument();
});

it("shows no porting status, issue link or written conclusion", () => {
  const { container } = show();
  expect(container.textContent).not.toMatch(/Ported|Partial|Gated|#100|producer|conclusion/i);
  expect(container.querySelector('a[href*="github.com"]')).toBeNull();
});
