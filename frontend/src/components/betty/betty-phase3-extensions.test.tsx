import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Phase3UnavailableError } from "@/lib/betty/phase3-extensions";

import { BettyPhase3Extension } from "./betty-phase3-extensions";

const status = vi.fn();
const extension = vi.fn();

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock("@/hooks/use-betty-phase3-extensions", () => ({
  useBettyPhase3Status: () => status(),
  useBettyPhase3Extension: () => extension(),
}));

const ENABLED_STATUS = {
  isPending: false,
  isError: false,
  data: { data: { enabled: true, enable_env: "BETTY_PHASE3_SYNTHETIC_ENABLED", modules: {} } },
};

describe("BettyPhase3Extension", () => {
  it("renders the backend envelope with synthetic provenance and disabled sign-off", () => {
    status.mockReturnValue(ENABLED_STATUS);
    extension.mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        synthetic: true,
        data_classification: "synthetic only - no client data",
        state: "draft",
        persisted: false,
        commits_nothing: true,
        source_modules: ["security_review"],
        data: {
          summary: { gate: "blocked" },
          checks: [{ id: "SEC-01", state: "pass" }],
          provenance: { owner_role: "security_lead_role" },
        },
      },
    });
    render(<BettyPhase3Extension featureId="securityReview" />);
    expect(screen.getByText("extensions.features.securityReview.title")).toBeInTheDocument();
    expect(screen.getByText("synthetic only - no client data")).toBeInTheDocument();
    expect(screen.getByText("blocked")).toBeInTheDocument();
    expect(screen.getByText("SEC-01")).toBeInTheDocument();
    // Signing is never an action on this page: agents draft, owners sign off.
    expect(
      screen.getByRole("button", { name: "extensions.signOffPreview.action" }),
    ).toBeDisabled();
  });

  it("shows the default-off state with no figures when the backend is disabled", () => {
    status.mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        data: { enabled: false, enable_env: "BETTY_PHASE3_SYNTHETIC_ENABLED", modules: {} },
      },
    });
    extension.mockReturnValue({ isPending: true, isError: false, data: undefined });
    render(<BettyPhase3Extension featureId="deploymentAws" />);
    expect(screen.getByText("extensions.unavailable.title")).toBeInTheDocument();
    expect(screen.getByText("extensions.unavailable.disabled")).toBeInTheDocument();
    expect(screen.getByText("BETTY_PHASE3_SYNTHETIC_ENABLED")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "extensions.signOffPreview.action" }),
    ).toBeDisabled();
  });

  it("shows not-wired when the feature route refuses with 404", () => {
    status.mockReturnValue(ENABLED_STATUS);
    extension.mockReturnValue({
      isPending: false,
      isError: true,
      error: new Phase3UnavailableError("notWired", 404),
      data: undefined,
    });
    render(<BettyPhase3Extension featureId="learningLoop" />);
    expect(screen.getByText("extensions.unavailable.notWired")).toBeInTheDocument();
  });
});
