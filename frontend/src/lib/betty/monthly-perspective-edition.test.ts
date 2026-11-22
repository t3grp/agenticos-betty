import { describe, expect, it } from "vitest";
import messages from "../../../messages/en.json";
import {
  MONTHLY_PERSPECTIVE_EDITION,
  type MonthlyPerspectiveNode,
} from "./monthly-perspective-edition";

const SECTION_COUNT = 8;

function collectKeys(node: MonthlyPerspectiveNode, keys: string[] = []): string[] {
  if (node.ariaLabelKey) {
    keys.push(node.ariaLabelKey);
  }
  for (const child of node.children ?? []) {
    if ("key" in child) {
      keys.push(child.key);
    } else {
      collectKeys(child, keys);
    }
  }
  return keys;
}

function countSections(node: MonthlyPerspectiveNode): number {
  let count = node.tag === "section" ? 1 : 0;
  for (const child of node.children ?? []) {
    if (!("key" in child)) {
      count += countSections(child);
    }
  }
  return count;
}

function lookup(source: unknown, key: string): unknown {
  return key.split(".").reduce<unknown>((node, segment) => {
    if (node === null || typeof node !== "object") {
      return undefined;
    }
    return (node as Record<string, unknown>)[segment];
  }, source);
}

describe("monthly perspective edition", () => {
  it("resolves every key to a non-empty en.json string", () => {
    const missing = collectKeys(MONTHLY_PERSPECTIVE_EDITION).filter((key) => {
      const value = lookup(messages, key);
      return typeof value !== "string" || value.trim() === "";
    });
    expect(missing).toEqual([]);
  });

  it("keeps the section count of the source", () => {
    expect(countSections(MONTHLY_PERSPECTIVE_EDITION)).toBe(SECTION_COUNT);
  });
});
