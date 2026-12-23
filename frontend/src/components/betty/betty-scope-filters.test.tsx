import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BettyScopeFilters } from "./betty-scope-filters";

const nav = vi.hoisted(() => ({
  replace: vi.fn(),
  pathname: "/betty",
  search: "country=SG&sector=all",
}));

const source = vi.hoisted(() => ({ mode: "fixture" as "fixture" | "tables" }));

vi.mock("@/lib/betty/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/betty/api")>();
  return {
    ...actual,
    get BETTY_DATA_SOURCE() {
      return source.mode;
    },
  };
});

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
}));

vi.mock("@/lib/locale-navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ replace: nav.replace }),
}));

function mountScope() {
  const view = render(<BettyScopeFilters />);
  fireEvent.click(screen.getByRole("button", { name: "scope.triggerLabel" }));
  return view;
}

describe("BettyScopeFilters", () => {
  beforeEach(() => {
    nav.replace.mockReset();
    nav.pathname = "/betty";
    nav.search = "country=SG&sector=all";
    source.mode = "fixture";
  });

  it("shows the country and sector from the URL", () => {
    mountScope();
    expect(screen.getByLabelText(/scope\.country/)).toHaveValue("SG");
    expect(screen.getByLabelText(/scope\.sector/)).toHaveValue("all");
  });

  it("writes a country change to the URL and keeps the sector", () => {
    mountScope();
    fireEvent.change(screen.getByLabelText(/scope\.country/), { target: { value: "TH" } });
    expect(nav.replace).toHaveBeenCalledWith("/betty?country=TH&sector=all", { scroll: false });
  });

  it("writes a sector change to the URL and keeps the country", () => {
    mountScope();
    fireEvent.change(screen.getByLabelText(/scope\.sector/), { target: { value: "hps" } });
    expect(nav.replace).toHaveBeenCalledWith("/betty?country=SG&sector=hps", { scroll: false });
  });

  it("hides the sector picker in tables mode", () => {
    source.mode = "tables";
    try {
      mountScope();
      expect(screen.queryByLabelText(/scope\.sector/)).toBeNull();
      expect(screen.getByLabelText(/scope\.country/)).toBeInTheDocument();
    } finally {
      source.mode = "fixture";
    }
  });

  it.each(["/betty/landscape", "/betty/executive-landscape"])(
    "uses the live sector aggregate on %s",
    (pathname) => {
      nav.pathname = pathname;
      source.mode = "tables";
      mountScope();
      fireEvent.change(screen.getByLabelText(/scope\.sector/), { target: { value: "big" } });
      expect(nav.replace).toHaveBeenCalledWith(`${pathname}?country=SG&sector=big`, {
        scroll: false,
      });
    },
  );
  it("keeps the open tab when the country changes on any page", () => {
    nav.search = "country=SG&sector=all&tab=maturity";
    mountScope();
    fireEvent.change(screen.getByLabelText(/scope\.country/), { target: { value: "TH" } });
    expect(nav.replace).toHaveBeenCalledWith("/betty?country=TH&sector=all&tab=maturity", {
      scroll: false,
    });
  });

  it("keeps the Landscape tab when changing sector", () => {
    nav.pathname = "/betty/landscape";
    nav.search = "country=SG&sector=all&tab=risk";
    source.mode = "tables";
    mountScope();
    fireEvent.change(screen.getByLabelText(/scope\.sector/), { target: { value: "hps" } });
    expect(nav.replace).toHaveBeenCalledWith("/betty/landscape?country=SG&sector=hps&tab=risk", {
      scroll: false,
    });
  });
});
