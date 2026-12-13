import { describe, expect, it } from "vitest";

import { GATED_NAMESPACES, ROOT_NAMESPACES } from "../src/lib/message-namespaces";

describe("Betty message delivery", () => {
  it("keeps Betty messages out of the public root namespace list", () => {
    expect(ROOT_NAMESPACES).not.toContain("betty");
    expect(GATED_NAMESPACES).toContain("betty");
  });
});
