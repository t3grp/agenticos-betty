import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as api from "@/lib/betty/api";
import { executiveAiFixtureData } from "@/lib/betty/executive-ai-fixtures";
import { fixtureProfile } from "@/lib/betty/fixtures";
import type { BettyProfileResponse } from "@/lib/betty/types";
import { qk } from "@/lib/query-keys";

import { BettyExecutive } from "./betty-executive";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => "en",
}));

const search = vi.hoisted(() => ({ query: "country=SG&sector=all" }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search.query),
}));

const executiveAi = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/use-betty-executive-ai", () => ({ useBettyExecutiveAi: executiveAi }));

vi.mock("@/lib/api-client", () => ({ apiClient: { get: vi.fn() } }));

// The real hooks run; only the fetchers are wrapped so a test can make one fail.
const source = vi.hoisted(() => ({ mode: "fixture" as "fixture" | "tables" }));
const organization = vi.hoisted(() => ({
  activeOrg: { is_personal: false } as { is_personal: boolean } | null,
}));

vi.mock("@/hooks/use-organizations", () => ({
  useOrganizations: () => organization,
}));

vi.mock("@/lib/betty/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/betty/api")>();
  const fixtures = await import("@/lib/betty/fixtures");
  return {
    ...actual,
    get BETTY_DATA_SOURCE() {
      return source.mode;
    },
    fetchBettyBootstrap: vi.fn((scope) => fixtures.fixtureBootstrap(scope.country, scope.sector)),
    fetchBettyProfile: vi.fn(actual.fetchBettyProfile),
  };
});

function renderWithCache(
  profile?: BettyProfileResponse,
  props?: { initialTab?: "summary" | "maturity" | "ai-first" },
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (profile) client.setQueryData(qk.betty.profile("m1"), profile);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<BettyExecutive {...props} />, { wrapper });
}

describe("BettyExecutive", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    organization.activeOrg = { is_personal: false };
    search.query = "country=SG&sector=all";
    executiveAi.mockReturnValue({
      isPending: false,
      isError: false,
      data: executiveAiFixtureData(),
    });
  });

  it("prompts the user to switch when the active workspace is personal", async () => {
    organization.activeOrg = { is_personal: true };
    renderWithCache(fixtureProfile());

    expect(await screen.findByRole("alert")).toHaveTextContent("access.personalWorkspace");
    expect(screen.queryByRole("heading", { level: 1, name: "executive.title" })).toBeNull();
  });

  it("renders the fixture insights and says the data is synthetic", async () => {
    renderWithCache(fixtureProfile());
    expect(await screen.findByText(/Fixture insight A/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "executive.title" })).toBeInTheDocument();
    expect(screen.getByText("executive.footer")).toBeInTheDocument();
    expect(api.fetchBettyBootstrap).toHaveBeenCalledWith({ country: "SG", sector: "all" });
  });

  it("names only the country in the subtitle in tables mode", async () => {
    source.mode = "tables";
    try {
      renderWithCache(fixtureProfile());
      expect(await screen.findByText(/Fixture insight A/)).toBeInTheDocument();
      expect(screen.queryByText("executive.subtitle")).toBeNull();
    } finally {
      source.mode = "fixture";
    }
  });

  it("hides the insights block when the saved profile turns its chart off", async () => {
    const profile = fixtureProfile();
    profile.profile.layoutItems = profile.profile.layoutItems.map((item) =>
      item.chartId === "m1-strategic-takeaways" ? { ...item, visible: false } : item,
    );
    renderWithCache(profile);
    expect(await screen.findByText("executive.footer")).toBeInTheDocument();
    expect(screen.queryByText(/Fixture insight A/)).not.toBeInTheDocument();
  });

  it("hides the scope card when the saved profile turns its chart off", async () => {
    const profile = fixtureProfile();
    profile.profile.layoutItems = profile.profile.layoutItems.map((item) =>
      item.chartId === "m1-business-strategy" ? { ...item, visible: false } : item,
    );
    renderWithCache(profile);
    expect(await screen.findByText("executive.footer")).toBeInTheDocument();
    expect(screen.queryByText("executive.scopeChart.title")).not.toBeInTheDocument();
  });

  it("shows the scope card when the profile has it visible", async () => {
    renderWithCache(fixtureProfile());
    expect(await screen.findByText("executive.scopeChart.title")).toBeInTheDocument();
  });

  it("shows an alert when the bootstrap call fails", async () => {
    vi.mocked(api.fetchBettyBootstrap).mockRejectedValueOnce(new Error("backend down"));
    renderWithCache(fixtureProfile());
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("shows a loading line while bootstrap is pending", () => {
    vi.mocked(api.fetchBettyBootstrap).mockReturnValueOnce(new Promise(() => {}));
    renderWithCache(fixtureProfile());
    expect(screen.getByRole("status")).toHaveTextContent("loading");
  });

  it("renders the three Executive tabs, with Summary active by default", async () => {
    renderWithCache(fixtureProfile());
    expect(await screen.findByText(/Fixture insight A/)).toBeInTheDocument();
    const tabs = screen.getByRole("navigation", { name: "Executive summary views" });
    const links = tabs.querySelectorAll("a");
    expect([...links].map((link) => link.textContent)).toEqual([
      "Executive Summary",
      "AI Maturity",
      "AI First",
    ]);
    expect(links[0]?.getAttribute("aria-current")).toBe("page");
    expect(links[1]?.getAttribute("href")).toBe("?country=SG&sector=all&tab=maturity");
  });

  it("renders the maturity view for ?tab=maturity, not the summary", async () => {
    search.query = "country=SG&sector=all&tab=maturity";
    renderWithCache(fixtureProfile());
    expect(
      await screen.findByRole("heading", { name: /AI maturity: talent and culture/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Fixture insight A/)).not.toBeInTheDocument();
  });

  it("renders the AI-first view for ?tab=ai-first, not the summary", async () => {
    search.query = "country=SG&sector=all&tab=ai-first";
    renderWithCache(fixtureProfile());
    expect(
      await screen.findByRole("heading", { name: /AI-first workforce questions/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Fixture insight A/)).not.toBeInTheDocument();
  });

  it("falls back to the summary for an unknown ?tab= value", async () => {
    search.query = "country=SG&sector=all&tab=bogus";
    renderWithCache(fixtureProfile());
    expect(await screen.findByText(/Fixture insight A/)).toBeInTheDocument();
  });

  it("takes the maturity view from the route default when no ?tab= is set", async () => {
    renderWithCache(fixtureProfile(), { initialTab: "maturity" });
    expect(
      await screen.findByRole("heading", { name: /AI maturity: talent and culture/ }),
    ).toBeInTheDocument();
  });

  it("lets ?tab= override the route default", async () => {
    search.query = "country=SG&sector=all&tab=ai-first";
    renderWithCache(fixtureProfile(), { initialTab: "maturity" });
    expect(
      await screen.findByRole("heading", { name: /AI-first workforce questions/ }),
    ).toBeInTheDocument();
  });

  it("withholds the AI maturity view for a sector scope, without reading the aggregate", async () => {
    search.query = "country=SG&sector=hps&tab=maturity";
    renderWithCache(fixtureProfile());
    expect(await screen.findByRole("status")).toHaveTextContent("executive.scopeUnavailable");
    expect(screen.queryByRole("heading", { name: /AI maturity: talent and culture/ })).toBeNull();
    expect(executiveAi).not.toHaveBeenCalled();
  });

  it("withholds the AI-first view for a sector scope, without reading the aggregate", async () => {
    search.query = "country=SG&sector=hps&tab=ai-first";
    renderWithCache(fixtureProfile());
    expect(await screen.findByRole("status")).toHaveTextContent("executive.scopeUnavailable");
    expect(screen.queryByRole("heading", { name: /AI-first workforce questions/ })).toBeNull();
    expect(executiveAi).not.toHaveBeenCalled();
  });
});
