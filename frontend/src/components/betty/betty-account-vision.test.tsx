import { cleanup, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "../../../messages/en.json";
import { heldNames, loadHeldCopy, wholeWord } from "@/lib/betty/account-vision-held-copy";
import { ACCOUNT_VISION_ROWS_ENV, loadAccountVisionRows } from "@/lib/betty/account-vision-rows";
import rowsData from "@/lib/betty/account-vision-singapore.rows.json";
import { useBettySingaporeDemand } from "@/hooks/use-betty-singapore-demand";
import { BettyAccountVision } from "./betty-account-vision";

vi.mock("@/hooks/use-betty-singapore-demand", () => ({
  useBettySingaporeDemand: vi.fn(() => ({ data: undefined, isError: false })),
}));

vi.mock("next-intl/navigation", async () => {
  const React = await import("react");
  return {
    createNavigation: () => ({
      Link: ({ href, ...rest }: { href: string } & Record<string, unknown>) =>
        React.createElement("a", { href, ...rest }),
    }),
  };
});

const copy = messages.betty.accountVision;
const copySg = messages.betty.accountVisionSingapore;

const panelHeadings: Array<[string, string]> = [
  ["snapshot", copy.snapshot.title],
  ["levers", copy.levers.title],
  ["scarcity", copy.scarcity.title],
  ["graduates", copy.graduates.title],
];

const rowLabels: Array<[string, string[]]> = [
  ["snapshot", Object.values(copy.snapshot.rows)],
  ["levers", Object.values(copy.levers.names)],
  ["scarcity", Object.values(copy.scarcity.skills)],
  ["graduates", Object.values(copy.graduates.rows)],
];

function renderView(deck?: "asia-oceania" | "singapore", rowsOn = false) {
  const env = rowsOn ? { [ACCOUNT_VISION_ROWS_ENV]: "true" } : {};
  const rows = loadAccountVisionRows(env);
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <BettyAccountVision deck={deck} rows={rows} heldCopy={loadHeldCopy(env)} />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("BettyAccountVision", () => {
  it("renders exactly one h1 with the module title", () => {
    renderView();
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent).toBe(copy.title);
  });

  it("renders no raw translation keys", () => {
    const { container } = renderView();
    expect(container.textContent).not.toContain("betty.accountVision.");
  });

  it.each(["asia-oceania", "singapore"] as const)(
    "says once, under the deck switch, that the %s figures are withheld",
    (deck) => {
      renderView(deck);
      const notice = screen.getByTestId("betty-account-vision-gated");
      expect(notice).toHaveTextContent(copy.figures.gated);
      expect(document.body.textContent?.split(copy.figures.gated)).toHaveLength(2);
      expect(notice.textContent?.includes(copySg.rowsHeld)).toBe(deck === "singapore");
    },
  );

  it("numbers the four slides and keeps the coverage inside the first", () => {
    renderView();
    const headings = screen.getAllByRole("heading", { level: 2 });
    expect(headings.map((heading) => heading.textContent?.[0])).toEqual(["1", "2", "3", "4"]);
    const snapshot = screen.getByTestId("betty-account-vision-snapshot");
    expect(
      within(snapshot).getByRole("heading", { level: 3, name: copy.coverage.heading }),
    ).toBeInTheDocument();
  });

  it("reads coverage with markets down and capabilities across, a dash in every cell", () => {
    renderView();
    const table = screen.getByRole("table", { name: copy.coverage.heading });
    const heads = within(table).getAllByRole("columnheader").slice(1);
    expect(heads.map((head) => head.textContent)).toEqual(Object.values(copy.coverage.rows));
    expect(
      within(table)
        .getAllByRole("rowheader")
        .map((head) => head.textContent),
    ).toEqual(["AO", "GC", "SEA", "ANZ"]);
    const cells = within(table).getAllByRole("cell");
    expect(cells).toHaveLength(28);
    expect(new Set(cells.map((cell) => cell.textContent))).toEqual(new Set(["—Not available"]));
  });

  it.each(panelHeadings)("renders the %s panel heading as an h2", (panel, heading) => {
    renderView();
    const section = screen.getByTestId(`betty-account-vision-${panel}`);
    const h2 = within(section).getByRole("heading", { level: 2, name: heading });
    expect(h2.textContent).toContain(heading);
  });

  it.each(rowLabels)("renders the %s row labels", (panel, labels) => {
    renderView();
    const section = screen.getByTestId(`betty-account-vision-${panel}`);
    const table = within(section).getAllByRole("table")[0]!;
    const headers = within(table).getAllByRole("rowheader");
    expect(headers.map((header) => header.textContent)).toEqual(labels);
  });

  it("puts the three markets across the levers, each with its plan, demand and move", () => {
    renderView();
    const table = screen.getByRole("table", { name: copy.levers.title });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((head) => head.textContent),
    ).toEqual([
      copy.levers.lever,
      copy.markets.greaterChina,
      copy.markets.southeastAsia,
      copy.markets.anz,
    ]);
    expect(within(table).getAllByText(copy.levers.plan)).toHaveLength(12);
  });

  it("names the lever before each scarce skill", () => {
    renderView();
    const table = screen.getByRole("table", { name: copy.scarcity.title });
    const row = within(table)
      .getByRole("rowheader", { name: copy.scarcity.skills.surge })
      .closest("tr");
    expect(row?.firstElementChild?.textContent).toBe(copy.levers.names.rent);
  });

  it("renders the coverage band legend", () => {
    renderView();
    const panel = screen.getByTestId("betty-account-vision-coverage");
    const legend = within(panel).getByRole("list", { name: copy.coverage.bands.label });
    const items = within(legend)
      .getAllByRole("listitem")
      .map((item) => item.textContent);
    expect(items).toEqual([
      copy.coverage.bands.from70,
      copy.coverage.bands.from55,
      copy.coverage.bands.from40,
      copy.coverage.bands.from25,
      copy.coverage.bands.below25,
    ]);
  });

  it("shows the neutral scarcity source and no held name while the flag is off", () => {
    renderView();
    const panel = screen.getByTestId("betty-account-vision-scarcity");
    expect(panel.textContent).toContain(copy.scarcity.source);
    for (const name of heldNames()) expect(panel.textContent).not.toMatch(wholeWord(name));
  });

  it("shows the real scarcity source once the flag is on", () => {
    renderView("asia-oceania", true);
    const panel = screen.getByTestId("betty-account-vision-scarcity");
    const real = loadHeldCopy({ [ACCOUNT_VISION_ROWS_ENV]: "true" })?.[
      "betty.accountVision.scarcity.source"
    ];
    expect(real).toBeTruthy();
    expect(panel.textContent).toContain(real);
    expect(panel.textContent).not.toContain(copy.scarcity.source);
  });

  it("does not fetch", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    renderView();
    expect(fetchSpy).toHaveBeenCalledTimes(0);
  });

  it("renders the native deck by default", () => {
    renderView();
    expect(screen.getByTestId("betty-account-vision-snapshot")).toBeTruthy();
    expect(screen.queryByTestId("betty-account-vision-singapore-snapshot")).toBeNull();
  });

  it("renders the Singapore deck under the same h1", () => {
    renderView("singapore");
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings.map((heading) => heading.textContent)).toEqual([copy.title]);
    expect(screen.getByTestId("betty-account-vision-singapore-snapshot")).toBeTruthy();
    expect(screen.queryByTestId("betty-account-vision-snapshot")).toBeNull();
  });

  it("hands the live demand read to the Singapore families table", () => {
    vi.mocked(useBettySingaporeDemand).mockReturnValue({
      data: {
        asOf: null,
        families: { sap: { open: 4321, share: null, critical: null, over90: null } },
      },
      isError: false,
    } as never);
    renderView("singapore");
    const demand = screen.getByTestId("betty-account-vision-singapore-demand");
    expect(demand.textContent).toContain("4,321");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says so when the live demand read fails, and keeps the deck", () => {
    vi.mocked(useBettySingaporeDemand).mockReturnValue({ data: undefined, isError: true } as never);
    renderView("singapore");
    expect(screen.getByRole("alert").textContent).toBe(copySg.demand.families.loadError);
    expect(screen.getByTestId("betty-account-vision-singapore-demand")).toBeTruthy();
  });

  it("shows the graduates source and subtitle only when the rows flag is on", () => {
    renderView("asia-oceania", false);
    expect(screen.queryByText(rowsData.graduates.subtitle)).toBeNull();
    expect(screen.queryByText(rowsData.graduates.source)).toBeNull();
    cleanup();
    renderView("asia-oceania", true);
    expect(screen.getByText(rowsData.graduates.subtitle)).toBeTruthy();
    expect(screen.getByText(rowsData.graduates.source)).toBeTruthy();
  });

  it("links the two decks and marks the current one", () => {
    renderView();
    const nav = screen.getByRole("navigation", { name: copy.deck.label });
    const asiaOceania = within(nav).getByRole("link", { name: copy.deck.asiaOceania });
    const singapore = within(nav).getByRole("link", { name: copy.deck.singapore });
    expect(asiaOceania.getAttribute("href")).toBe("/apps/betty/account-vision");
    expect(asiaOceania.getAttribute("aria-current")).toBe("page");
    expect(singapore.getAttribute("href")).toBe("/apps/betty/account-vision?deck=singapore");
    expect(singapore.getAttribute("aria-current")).toBeNull();
  });

  it("marks the Singapore link as current on the Singapore deck", () => {
    renderView("singapore");
    const nav = screen.getByRole("navigation", { name: copy.deck.label });
    const asiaOceania = within(nav).getByRole("link", { name: copy.deck.asiaOceania });
    const singapore = within(nav).getByRole("link", { name: copy.deck.singapore });
    expect(singapore.getAttribute("aria-current")).toBe("page");
    expect(asiaOceania.getAttribute("aria-current")).toBeNull();
  });
});
