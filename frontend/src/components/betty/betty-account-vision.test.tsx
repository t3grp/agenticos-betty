import { cleanup, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "../../../messages/en.json";
import syntheticRowsData from "./fixtures/account-vision-rows.synthetic.json";
import { heldNames, loadHeldCopy, wholeWord } from "@/lib/betty/account-vision-held-copy";
import { loadAccountVisionRows } from "@/lib/betty/account-vision-rows";
import { useBettySingaporeDemand } from "@/hooks/use-betty-singapore-demand";
import { SYNTHETIC_PRIVATE_COPY_ENV } from "./fixtures/private-copy.synthetic";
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
  ["coverage", copy.coverage.heading],
  ["graduates", copy.graduates.title],
];

const rowLabels: Array<[string, string[]]> = [
  ["snapshot", Object.values(copy.snapshot.rows)],
  ["levers", Object.values(copy.levers.names)],
  ["scarcity", [...Object.values(copy.levers.names), ...Object.values(copy.scarcity.skills)]],
  ["coverage", Object.values(copy.coverage.rows)],
  ["graduates", Object.values(copy.graduates.rows)],
];

function renderView(deck?: "asia-oceania" | "singapore", rowsOn = false) {
  const env = rowsOn ? SYNTHETIC_PRIVATE_COPY_ENV : {};
  const rows = loadAccountVisionRows(env);
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <BettyAccountVision
        deck={deck}
        rows={rows}
        heldCopy={loadHeldCopy(env)}
      />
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

  it("shows the gated figures state", () => {
    renderView();
    const gated = screen.getByTestId("betty-account-vision-gated");
    expect(gated.textContent).toContain(copy.figures.gated);
  });

  it.each(["snapshot", "levers", "scarcity", "coverage", "graduates"])(
    "keeps the figures of the %s panel gated",
    (panel) => {
      renderView();
      const section = screen.getByTestId(`betty-account-vision-${panel}`);
      expect(section.textContent).toContain(copy.figures.gated);
    },
  );

  it.each(["asia-oceania", "singapore"] as const)(
    "keeps the global figures gate on the %s deck",
    (deck) => {
      renderView(deck);
      expect(screen.getByTestId("betty-account-vision-gated").textContent).toContain(
        copy.figures.gated,
      );
      if (deck === "singapore")
        expect(screen.getByTestId("betty-account-vision-gated").textContent).toContain(
          copySg.rowsHeld,
        );
    },
  );

  it.each(panelHeadings)("renders the %s panel heading as an h2", (panel, heading) => {
    renderView();
    const section = screen.getByTestId(`betty-account-vision-${panel}`);
    const h2 = within(section).getByRole("heading", { level: 2, name: heading });
    expect(h2.textContent).toBe(heading);
  });

  it.each(rowLabels)("renders the %s row labels", (panel, labels) => {
    renderView();
    const section = screen.getByTestId(`betty-account-vision-${panel}`);
    for (const label of labels) {
      expect(within(section).getByText(label).textContent).toBe(label);
    }
  });

  it("renders the levers column labels", () => {
    renderView();
    const headers = screen.getAllByRole("columnheader");
    expect(headers.map((header) => header.textContent)).toEqual([
      copy.levers.lever,
      copy.levers.plan,
      copy.levers.demand,
      copy.levers.move,
    ]);
  });

  it("renders the coverage band legend", () => {
    renderView();
    const panel = screen.getByTestId("betty-account-vision-coverage");
    expect(panel.textContent).toContain(copy.coverage.bands.label);
    const legend = within(panel).getByText(copy.coverage.bands.from70).closest("ul");
    const items = Array.from(legend?.querySelectorAll("li") ?? [], (item) => item.textContent);
    expect(items).toEqual([
      copy.coverage.bands.from70,
      copy.coverage.bands.from55,
      copy.coverage.bands.from40,
      copy.coverage.bands.from25,
      copy.coverage.bands.below25,
    ]);
  });

  it("keeps the Asia Oceania coverage axes and blank cells aligned", () => {
    renderView();
    const table = within(screen.getByTestId("betty-account-vision-coverage")).getByRole("table", {
      name: copy.coverage.heading,
    });
    expect(within(table).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual([
      copy.coverage.heading,
      ...Object.values(copy.coverage.rows),
    ]);
    const rows = Array.from(table.querySelectorAll("tbody tr"));
    expect(rows.map((row) => row.querySelector("th")?.textContent)).toEqual([
      copy.markets.all,
      ...Object.values(copy.markets.short),
    ]);
    expect(rows.every((row) => row.querySelectorAll("td").length === 7)).toBe(true);
  });

  it("keeps each lever associated with its three labeled market cells", () => {
    renderView();
    const table = screen.getByRole("table", { name: copy.levers.title });
    expect(within(table).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual([
      copy.levers.lever,
      copy.markets.greaterChina,
      copy.markets.southeastAsia,
      copy.markets.anz,
    ]);
    const rows = Array.from(table.querySelectorAll("tbody tr"));
    expect(rows.map((row) => row.querySelector("th")?.textContent)).toEqual(
      Object.values(copy.levers.names),
    );
    expect(
      rows.every(
        (row) =>
          row.querySelectorAll("td").length === 3 &&
          Array.from(row.querySelectorAll("td")).every((cell) =>
            [copy.levers.plan, copy.levers.demand, copy.levers.move].every((label) =>
              cell.textContent?.includes(label),
            ),
          ),
      ),
    ).toBe(true);
  });

  it("keeps each scarcity skill paired with its owning lever", () => {
    renderView();
    const table = screen.getByRole("table", { name: copy.scarcity.title });
    const expected = [
      ...Object.values(copy.scarcity.skills)
        .slice(0, 5)
        .map((skill) => [copy.levers.names.buy, skill]),
      ...Object.values(copy.scarcity.skills)
        .slice(5, 8)
        .map((skill) => [copy.levers.names.build, skill]),
      [copy.levers.names.borrow, Object.values(copy.scarcity.skills)[8]],
      [copy.levers.names.rent, Object.values(copy.scarcity.skills)[9]],
    ];
    expect(
      Array.from(table.querySelectorAll("tbody tr"), (row) => [
        row.querySelector("td")?.textContent,
        row.querySelector("th")?.textContent,
      ]),
    ).toEqual(expected);
  });

  it("keeps slide numbers aligned with the four Asia Oceania sections", () => {
    renderView();
    const ids = [
      "betty-account-vision-snapshot",
      "betty-account-vision-levers",
      "betty-account-vision-scarcity",
      "betty-account-vision-graduates",
    ];
    expect(ids.map((id) => screen.getByTestId(id).querySelector("h2 span")?.textContent)).toEqual([
      "1",
      "2",
      "3",
      "4",
    ]);
  });

  it("shows the neutral scarcity source and no held name while the flag is off", () => {
    renderView();
    const panel = screen.getByTestId("betty-account-vision-scarcity");
    expect(panel.textContent).toContain(copy.scarcity.source);
    for (const name of heldNames(SYNTHETIC_PRIVATE_COPY_ENV))
      expect(panel.textContent).not.toMatch(wholeWord(name));
  });

  it("shows the real scarcity source once the flag is on", () => {
    renderView("asia-oceania", true);
    const panel = screen.getByTestId("betty-account-vision-scarcity");
    const real = loadHeldCopy(SYNTHETIC_PRIVATE_COPY_ENV)?.[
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

  it("renders the Singapore deck under the same h1 without the gated figures", () => {
    renderView("singapore");
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings.map((heading) => heading.textContent)).toEqual([copy.title]);
    expect(screen.getByTestId("betty-account-vision-singapore-snapshot")).toBeTruthy();
    expect(screen.queryByTestId("betty-account-vision-snapshot")).toBeNull();
    expect(screen.queryByTestId("betty-account-vision-gated")).toBeNull();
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
    expect(screen.queryByText(syntheticRowsData.graduates.subtitle)).toBeNull();
    expect(screen.queryByText(syntheticRowsData.graduates.source)).toBeNull();
    cleanup();
    renderView("asia-oceania", true);
    expect(screen.getByText(syntheticRowsData.graduates.subtitle)).toBeTruthy();
    expect(screen.getByText(syntheticRowsData.graduates.source)).toBeTruthy();
  });

  it("links the two decks and marks the current one", () => {
    renderView();
    const nav = screen.getByRole("navigation", { name: copy.deck.label });
    const asiaOceania = within(nav).getByRole("link", { name: copy.deck.asiaOceania });
    const singapore = within(nav).getByRole("link", { name: copy.deck.singapore });
    expect(asiaOceania.getAttribute("href")).toBe("/betty/account-vision");
    expect(asiaOceania.getAttribute("aria-current")).toBe("page");
    expect(singapore.getAttribute("href")).toBe("/betty/account-vision?deck=singapore");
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
