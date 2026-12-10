import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SETTINGS_ADMIN_ROUTES, SETTINGS_ADMIN_TABS } from "@/lib/betty/settings";

import messages from "../../../messages/en.json";

import { BettySettings } from "./betty-settings";

const state = vi.hoisted(() => ({ search: "", isAppAdmin: false }));
const dataSourcesHook = vi.hoisted(() => vi.fn());
const dataQualityHook = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(state.search),
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ user: { is_app_admin: state.isAppAdmin } }),
}));
vi.mock("@/hooks/use-betty-settings", () => ({
  useBettySettingsDataSources: dataSourcesHook,
  useBettySettingsDataQuality: dataQualityHook,
}));

const dataSources = [
  {
    sourceFileId: "f1",
    sourceFamily: "employee_headcount",
    snapshotDate: "2026-01-31",
    ingestedAt: "2026-02-01T00:00:00Z",
    fileSha256: "abcdef0123456789",
    rawRowCount: 42,
  },
];
const dataQuality = [
  {
    sourceFamily: "employee_headcount",
    rawRowCount: 100,
    findingCount: 2,
    qualityStatus: "warn" as const,
  },
];

function queryReturn(data: unknown) {
  return { isPending: false, isError: false, data };
}

beforeEach(() => {
  state.search = "";
  state.isAppAdmin = false;
  dataSourcesHook.mockReset();
  dataQualityHook.mockReset();
  dataSourcesHook.mockReturnValue(queryReturn(dataSources));
  dataQualityHook.mockReturnValue(queryReturn(dataQuality));
});

describe("BettySettings", () => {
  it("shows the five non-admin tabs and no admin tabs to a non-admin", () => {
    render(<BettySettings />);
    for (const tab of ["general", "data-sources", "knowledge-base", "missing-data"]) {
      expect(screen.getByRole("button", { name: `tabs.${tab}` })).toBeEnabled();
    }
    expect(screen.queryByRole("button", { name: "tabs.backups" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "tabs.invitations" })).not.toBeInTheDocument();
  });

  it("shows all eleven tabs to an app admin, with admin tabs as stubs", async () => {
    state.isAppAdmin = true;
    const user = userEvent.setup();
    render(<BettySettings />);
    for (const tab of ["invitations", "backups", "bee-runs", "ai-usage"]) {
      expect(screen.getByRole("button", { name: `tabs.${tab}` })).toBeEnabled();
    }
    await user.click(screen.getByRole("button", { name: "tabs.backups" }));
    expect(screen.getByText("admin.pendingTitle")).toBeInTheDocument();
    expect(screen.getByText("admin.pendingBody")).toBeInTheDocument();
  });

  it("falls back to General for a tab the viewer cannot see", () => {
    state.search = "tab=backups";
    render(<BettySettings />);
    expect(screen.getByText("title")).toBeInTheDocument();
  });

  it("renders the data-sources catalogue from the imported source_files table", () => {
    state.search = "tab=data-sources";
    render(<BettySettings />);
    expect(screen.getByText("employee_headcount")).toBeInTheDocument();
    expect(screen.getByText("f1")).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getByText("abcdef012345")).toBeInTheDocument();
  });

  it("renders the per-family data-quality rollup, not a per-finding list", () => {
    state.search = "tab=data-discrepancies";
    render(<BettySettings />);
    expect(screen.getByText("employee_headcount")).toBeInTheDocument();
    expect(screen.getByText("discrepancies.status.warn")).toBeInTheDocument();
  });

  it("shows the knowledge-base and missing-data panels as pending, not as data", () => {
    state.search = "tab=knowledge-base";
    const { rerender } = render(<BettySettings />);
    expect(screen.getByText("knowledgeBase.pendingTitle")).toBeInTheDocument();
    state.search = "tab=missing-data";
    rerender(<BettySettings />);
    expect(screen.getByText("missingData.pendingTitle")).toBeInTheDocument();
  });

  it("lets files be picked and removed, with the upload button disabled", async () => {
    const user = userEvent.setup();
    render(<BettySettings />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, [new File(["a"], "report.csv", { type: "text/csv" })]);
    expect(screen.getByText("report.csv")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "upload" })).toBeDisabled();
    expect(screen.getByText("uploadPendingTitle")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "remove" }));
    expect(screen.queryByText("report.csv")).not.toBeInTheDocument();
  });

  it("reports loading and load errors instead of inventing rows", () => {
    dataSourcesHook.mockReturnValue({ isPending: true, isError: false, data: undefined });
    state.search = "tab=data-sources";
    const { rerender } = render(<BettySettings />);
    expect(screen.getByRole("status")).toHaveTextContent("loading");
    dataSourcesHook.mockReturnValue({ isPending: false, isError: true, data: undefined });
    rerender(<BettySettings />);
    expect(screen.getByRole("alert")).toHaveTextContent("loadError");
  });

  it("shows the data-sources empty state instead of an empty table", () => {
    dataSourcesHook.mockReturnValue(queryReturn([]));
    state.search = "tab=data-sources";
    render(<BettySettings />);
    expect(screen.getByRole("status")).toHaveTextContent("dataSources.empty");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("shows the data-quality empty state instead of an empty table", () => {
    dataQualityHook.mockReturnValue(queryReturn([]));
    state.search = "tab=data-discrepancies";
    render(<BettySettings />);
    expect(screen.getByRole("status")).toHaveTextContent("discrepancies.empty");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("shows an unknown quality status as unknown, never as pass", () => {
    dataQualityHook.mockReturnValue(
      queryReturn([
        { sourceFamily: "payroll", rawRowCount: 5, findingCount: null, qualityStatus: "unknown" },
      ]),
    );
    state.search = "tab=data-discrepancies";
    render(<BettySettings />);
    expect(screen.getByText("discrepancies.status.unknown")).toBeInTheDocument();
    expect(screen.queryByText("discrepancies.status.pass")).not.toBeInTheDocument();
  });
});

describe("BettySettings tab list", () => {
  it("keeps the source's tab order for the visible tabs", () => {
    const { container } = render(<BettySettings />);
    const tablist = within(container).getByLabelText("sections");
    expect(Array.from(tablist.querySelectorAll("button"), (b) => b.textContent)).toEqual([
      "tabs.general",
      "tabs.data-sources",
      "tabs.knowledge-base",
      "tabs.missing-data",
      "tabs.data-discrepancies",
    ]);
  });

  it("keeps the source's tab order for all eleven tabs for an app admin", () => {
    state.isAppAdmin = true;
    const { container } = render(<BettySettings />);
    const tablist = within(container).getByLabelText("sections");
    expect(Array.from(tablist.querySelectorAll("button"), (b) => b.textContent)).toEqual([
      "tabs.general",
      "tabs.data-sources",
      "tabs.knowledge-base",
      "tabs.invitations",
      "tabs.missing-data",
      "tabs.data-discrepancies",
      "tabs.backups",
      "tabs.bee-runs",
      "tabs.ai-usage",
      "tabs.ask-betty-feedback",
      "tabs.component-comments",
    ]);
  });
});

describe("BettySettings admin stubs", () => {
  it("gives every admin tab a plain label and a real /api route", () => {
    const labels = messages.betty.settings.admin.endpoints;
    for (const tab of SETTINGS_ADMIN_TABS) {
      expect(labels[tab]).toMatch(/^[A-Za-z][A-Za-z ]*$/);
      for (const route of SETTINGS_ADMIN_ROUTES[tab]) expect(route).toMatch(/^\/api\//);
    }
  });
});

describe("BettySettings data-quality copy", () => {
  it("has a label for every status the rollup can show", () => {
    const labels = messages.betty.settings.discrepancies.status;
    for (const status of ["pass", "warn", "fail", "unknown"] as const) {
      expect(labels[status]).toBeTruthy();
    }
  });
});
