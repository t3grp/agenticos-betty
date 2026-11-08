import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fixtureBootstrap, fixtureProfile } from "@/lib/betty/fixtures";

import { BettyExecutive } from "./betty-executive";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => "en",
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("country=SG&sector=all"),
}));

const hooks = vi.hoisted(() => ({
  bootstrap: vi.fn(),
  profile: vi.fn(),
}));

vi.mock("@/hooks/use-betty-dashboard", () => ({
  useBettyBootstrap: hooks.bootstrap,
  useBettyExecutiveProfile: hooks.profile,
}));

describe("BettyExecutive", () => {
  beforeEach(() => {
    hooks.bootstrap.mockReturnValue({
      isPending: false,
      isError: false,
      data: fixtureBootstrap("SG", "all"),
    });
    hooks.profile.mockReturnValue({ data: fixtureProfile() });
  });

  it("renders the fixture insights and says the data is synthetic", () => {
    render(<BettyExecutive />);
    expect(screen.getByRole("heading", { level: 1, name: "executive.title" })).toBeInTheDocument();
    expect(screen.getByText(/Fixture insight A/)).toBeInTheDocument();
    expect(screen.getByText("executive.footer")).toBeInTheDocument();
  });

  it("hides the insights block when the saved profile turns its chart off", () => {
    const profile = fixtureProfile();
    profile.profile.layoutItems = profile.profile.layoutItems.map((item) =>
      item.chartId === "m1-strategic-takeaways" ? { ...item, visible: false } : item,
    );
    hooks.profile.mockReturnValue({ data: profile });
    render(<BettyExecutive />);
    expect(screen.queryByText(/Fixture insight A/)).not.toBeInTheDocument();
  });

  it("shows an alert when the bootstrap call fails", () => {
    hooks.bootstrap.mockReturnValue({ isPending: false, isError: true, data: undefined });
    render(<BettyExecutive />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});
