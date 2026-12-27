/** @vitest-environment node */
import { describe, expect, it } from "vitest";

import * as route from "./route";

describe("/api/betty-market/ddss-sea", () => {
  it("forwards a GET only: the DDSS snapshot is read, never written", () => {
    expect(Object.keys(route)).toEqual(["GET"]);
    expect(typeof route.GET).toBe("function");
  });
});
