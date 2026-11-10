import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BettyAccessGate } from "./betty-access-gate";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

const perms = vi.hoisted(() => ({ can: vi.fn(), isLoaded: true, error: null as unknown }));
vi.mock("@/hooks/use-permissions", () => ({
  usePermissions: () => ({ can: perms.can, isLoaded: perms.isLoaded, error: perms.error }),
}));

const orgState = vi.hoisted(() => ({ activeOrg: null as { is_personal?: boolean } | null }));
vi.mock("@/hooks/use-organizations", () => ({
  useOrganizations: () => ({ activeOrg: orgState.activeOrg }),
}));

describe("BettyAccessGate", () => {
  beforeEach(() => {
    perms.can.mockReset();
    perms.isLoaded = true;
    perms.error = null;
    orgState.activeOrg = { is_personal: false };
  });

  it("shows children when the caller has tables:view", () => {
    perms.can.mockImplementation((p: string) => p === "tables:view");
    render(
      <BettyAccessGate>
        <p>section</p>
      </BettyAccessGate>,
    );
    expect(screen.getByText("section")).toBeInTheDocument();
    expect(perms.can).toHaveBeenCalledWith("tables:view");
  });

  it("tells the user to switch workspace when in personal workspace", () => {
    perms.can.mockImplementation((p: string) => p === "tables:view");
    orgState.activeOrg = { is_personal: true };
    render(
      <BettyAccessGate>
        <p>section</p>
      </BettyAccessGate>,
    );
    expect(screen.queryByText("section")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("access.personalWorkspace");
  });

  it("hides children and says why when the permission is missing", () => {
    perms.can.mockReturnValue(false);
    render(
      <BettyAccessGate>
        <p>section</p>
      </BettyAccessGate>,
    );
    expect(screen.queryByText("section")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("access.denied");
  });

  it("shows a loading line and hides children until permissions load", () => {
    perms.isLoaded = false;
    perms.can.mockReturnValue(true);
    render(
      <BettyAccessGate>
        <p>section</p>
      </BettyAccessGate>,
    );
    expect(screen.queryByText("section")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("access.loading");
  });

  it("denies when the permissions read fails instead of loading forever", () => {
    perms.isLoaded = false;
    perms.error = new Error("network");
    perms.can.mockReturnValue(true);
    render(
      <BettyAccessGate>
        <p>section</p>
      </BettyAccessGate>,
    );
    expect(screen.queryByText("section")).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("access.denied");
  });
});
