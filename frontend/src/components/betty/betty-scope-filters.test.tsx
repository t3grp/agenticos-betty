import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BettyScopeFilters } from "./betty-scope-filters";

const nav = vi.hoisted(() => ({ replace: vi.fn() }));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("country=SG&sector=all"),
}));

vi.mock("@/lib/locale-navigation", () => ({
  usePathname: () => "/betty",
  useRouter: () => ({ replace: nav.replace }),
}));

describe("BettyScopeFilters", () => {
  beforeEach(() => {
    nav.replace.mockReset();
  });

  it("shows the country and sector from the URL", () => {
    render(<BettyScopeFilters />);
    expect(screen.getByLabelText(/scope\.country/)).toHaveValue("SG");
    expect(screen.getByLabelText(/scope\.sector/)).toHaveValue("all");
  });

  it("writes a country change to the URL and keeps the sector", () => {
    render(<BettyScopeFilters />);
    fireEvent.change(screen.getByLabelText(/scope\.country/), { target: { value: "TH" } });
    expect(nav.replace).toHaveBeenCalledWith("/betty?country=TH&sector=all", { scroll: false });
  });

  it("writes a sector change to the URL and keeps the country", () => {
    render(<BettyScopeFilters />);
    fireEvent.change(screen.getByLabelText(/scope\.sector/), { target: { value: "hps" } });
    expect(nav.replace).toHaveBeenCalledWith("/betty?country=SG&sector=hps", { scroll: false });
  });
});
