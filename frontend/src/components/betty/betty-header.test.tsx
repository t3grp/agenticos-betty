import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "../../../messages/en.json";
import { emptyAction } from "@/lib/betty/future-action";
import { buildSynthesisData } from "@/lib/betty/synthesis";
import { planningFixtureData } from "@/lib/betty/planning-fixtures";
import { qk } from "@/lib/query-keys";
import type { BettyModuleId } from "@/lib/betty/modules";
import { BettyHeader } from "./betty-header";

const auth = vi.hoisted(() => ({
  user: { email: "synthetic@example.invalid", is_app_admin: false },
  logout: vi.fn(),
}));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => auth }));
vi.mock("@/components/layout/notification-bell", () => ({
  NotificationBell: () => <button aria-label="Native notifications" />,
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("country=SG&sector=all"),
}));
vi.mock("@/lib/locale-navigation", async () => {
  const React = await import("react");
  return {
    usePathname: () => "/betty",
    useRouter: () => ({ replace: vi.fn() }),
    Link: ({ href, ...rest }: { href: string } & Record<string, unknown>) =>
      React.createElement("a", { href, ...rest }),
  };
});

function mount(
  moduleId: BettyModuleId,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <QueryClientProvider client={client}>
        <BettyHeader moduleId={moduleId} />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  return client;
}

const market = (postings: number | null) => ({
  slices: { postingKpis: postings === null ? [] : [{ key: "all", values: {}, withheld: false }] },
  snapshot: null,
});

describe("BettyHeader", () => {
  it("keeps Executive-only export controls focusable and clearly unavailable", () => {
    mount("exec");
    expect(screen.getByRole("button", { name: "Export" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Save to Library" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getByRole("button", { name: "Export" })).toHaveAccessibleDescription(
      "Unavailable under disclosure policy",
    );
    expect(screen.getByRole("button", { name: "Native notifications" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Betty profile menu" })).toHaveTextContent("Account");
  });
  it("links the profile menu to both Settings pages and to What's new", async () => {
    const user = userEvent.setup();
    mount("exec");
    await user.click(screen.getByRole("button", { name: "Betty profile menu" }));
    expect(screen.getByRole("menuitem", { name: "Settings" })).toHaveAttribute(
      "href",
      "/settings/profile",
    );
    expect(screen.getByRole("menuitem", { name: "What's new" })).toHaveAttribute(
      "href",
      "/apps/betty/whats-new",
    );
    expect(screen.getByRole("menuitem", { name: "Betty settings" })).toHaveAttribute(
      "href",
      "/apps/betty/settings",
    );
  });
  it.each([
    ["skills-gap", "Skills Readiness"],
    ["reskilling", "Skills Readiness"],
    ["pipeline", "Market Signals"],
    ["clients", "Market Signals"],
    ["ddss-sea", "Demand (DDSS)"],
    ["automation", "Talent Planning"],
    ["scenario", "Scenario Planning"],
    ["jtbd", "Jobs to be Done"],
  ] as const)("uses the frozen parent title for %s", (id, title) => {
    mount(id);
    expect(screen.getByTestId("betty-toolbar-title")).toHaveTextContent(title);
  });
  it("renders the toolbar label as text, leaving the h1 to the page", () => {
    mount("exec");
    expect(screen.getByTestId("betty-toolbar-title")).toHaveTextContent("Executive Summary");
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
  });
  it.each([
    "landscape",
    "readiness",
    "skills-gap",
    "reskilling",
    "market",
    "ddss-sea",
    "pipeline",
    "clients",
  ] as const)("does not invent export controls for %s", (id) => {
    mount(id);
    expect(screen.queryByRole("button", { name: "Export" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save to Library" })).not.toBeInTheDocument();
  });
  it("observes the existing module query without fetching or claiming a live connection", async () => {
    const client = new QueryClient();
    const queryKey = qk.betty.market("market", "SG", "all");
    const fetch = vi.fn();
    client.setQueryDefaults(queryKey, { queryFn: fetch });
    client.setQueryData(queryKey, market(12));
    mount("market", client);
    expect(screen.getByLabelText("Data status: Snapshot")).toBeInTheDocument();
    expect(screen.queryByText("Live")).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
    act(() =>
      client
        .getQueryCache()
        .find({ queryKey })
        ?.setState({ status: "error", error: new Error("Synthetic outage") }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Data status: Unavailable")).toBeInTheDocument(),
    );
    act(() => client.getQueryCache().find({ queryKey })?.setState({ fetchStatus: "fetching" }));
    await waitFor(() => expect(screen.getByLabelText("Data status: Syncing")).toBeInTheDocument());
  });
  it("keeps an empty successful response distinct from a pending query", () => {
    const client = new QueryClient();
    client.setQueryData(qk.betty.market("market", "SG", "all"), market(null));
    mount("market", client);
    expect(screen.getByLabelText("Data status: Not available")).toBeInTheDocument();
  });
  it("observes the merged scenario query", () => {
    const client = new QueryClient();
    client.setQueryData(qk.betty.planning("scenario", "SG", "all"), planningFixtureData());
    mount("scenario", client);
    expect(screen.getByLabelText("Data status: Snapshot")).toBeInTheDocument();
  });
  it("keeps Talent Planning's source header free of scope and status controls", () => {
    mount("automation");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Change scope/ })).not.toBeInTheDocument();
  });
  it("opens the scope dialog and closes it with Escape", () => {
    mount("landscape");
    const trigger = screen.getByRole("button", {
      name: "Scope: Singapore, All clusters. Change scope",
    });
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "Change scope" })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it.each([
    "exec",
    "landscape",
    "readiness",
    "skills-gap",
    "reskilling",
    "jtbd",
    "action",
    "insights-to-be-tested",
  ] as const)("shows %s as withheld, whatever its query holds", (id) => {
    const client = new QueryClient();
    client.setQueryData(qk.betty.landscape("SG", "all"), {
      panels: {},
      metrics: { headcount: 12 },
    });
    mount(id, client);
    expect(screen.getByLabelText("Data status: Withheld")).toHaveAttribute(
      "title",
      "Unavailable under disclosure policy",
    );
  });
  it("shows no status chip for into-the-future, whose page reads no scoped figures", () => {
    const client = new QueryClient();
    client.setQueryData(qk.betty.futureAction("into-the-future", "SG", "all"), emptyAction());
    mount("into-the-future", client);
    expect(screen.queryByLabelText(/^Data status:/)).not.toBeInTheDocument();
  });
  it("reads the synthesis status from the report's own figures", () => {
    const client = new QueryClient();
    const row = {
      country: "SG",
      slice: "headcount",
      key: "employees",
      withheld: false,
      values: { count: 60 },
    };
    client.setQueryData(qk.betty.synthesis("SG"), buildSynthesisData([row], "SG"));
    mount("synthesis", client);
    expect(screen.getByLabelText("Data status: Snapshot")).toBeInTheDocument();
  });
  it("reports a synthesis with every figure withheld as not available", () => {
    const client = new QueryClient();
    client.setQueryData(qk.betty.synthesis("SG"), buildSynthesisData([], "SG"));
    mount("synthesis", client);
    expect(screen.getByLabelText("Data status: Not available")).toBeInTheDocument();
  });
  it("keeps the pending chip for an existing market module", () => {
    mount("pipeline");
    expect(screen.getByLabelText("Data status: Pending")).toBeInTheDocument();
  });
});
