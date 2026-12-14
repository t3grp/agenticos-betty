import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const location = vi.hoisted(() => ({ search: "country=TH&sector=hps&view=business" }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(location.search),
}));

vi.mock("@/lib/locale-navigation", async () => {
  const React = await import("react");
  return {
    Link: ({ href, children, ...props }: { href: string; children?: ReactNode }) =>
      React.createElement("a", { href, ...props }, children),
  };
});

import { DataFlowModuleLink } from "./data-flow-module-link";

describe("DataFlowModuleLink", () => {
  it("uses the native JTBD path and carries country and sector scope", () => {
    render(<DataFlowModuleLink route="/jobs-to-be-done" />);

    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/apps/betty/jtbd?country=TH&sector=hps",
    );
    expect(screen.getByRole("link")).toHaveTextContent("/apps/betty/jtbd");
  });
});
