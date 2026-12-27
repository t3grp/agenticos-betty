import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PHASE3_SYNTHETIC_FIXTURE } from "@/lib/betty/phase3";

import { BettyPhase3 } from "./betty-phase3";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => "en",
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@/hooks/use-betty-phase3", () => ({
  useBettyPhase3: () => ({ isPending: false, isError: false, data: PHASE3_SYNTHETIC_FIXTURE }),
}));

describe("BettyPhase3", () => {
  it("labels the data synthetic and opens on the talent spine", () => {
    render(<BettyPhase3 />);
    expect(screen.getByRole("note")).toHaveTextContent("synthetic.title");
    expect(screen.getByRole("tab", { name: "tabs.spine" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByText("Account A (synthetic)")).toBeInTheDocument();
  });

  it("switches to the routing board and the sign-off queue", () => {
    render(<BettyPhase3 />);
    fireEvent.click(screen.getByRole("tab", { name: "tabs.routing" }));
    expect(screen.getByText("routing.channel.reskill")).toBeInTheDocument();
    expect(screen.getByText("routing.channel.unrouted")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /tabs\.signOff/ }));
    // Signing is never an action on this page: agents draft, owners sign off.
    for (const button of screen.getAllByRole("button", { name: "signOff.action" })) {
      expect(button).toBeDisabled();
    }
  });
});
