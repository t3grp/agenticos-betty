import { describe, expect, it } from "vitest";
import { directionKey, isRemainder, regionName, sectorKey, sentenceCase } from "./market-labels";

describe("market labels", () => {
  it.each([
    ["software engineering", "Software engineering"],
    ["DATA_ANALYTICS", "Data analytics"],
    ["INTERNSHIP", "Internship"],
    ["job_board", "Job board"],
    ["Work-Life Balance", "Work-life balance"],
    ["AI and SQL", "AI and SQL"],
    ["SQL", "SQL"],
    ["DevOps", "DevOps"],
  ])("reads %s as %s", (raw, label) => expect(sentenceCase(raw)).toBe(label));

  it("names stored sectors, directions and region codes, and leaves other text alone", () => {
    expect(sectorKey(" MNC Clients ")).toBe("mnc");
    expect(sectorKey("Synthetic sector")).toBeNull();
    expect(directionKey("winning_from")).toBe("gained");
    expect(directionKey("outflow")).toBe("lost");
    expect(directionKey(null)).toBeNull();
    expect(regionName("en", "AU")).toBe("Australia");
    expect(regionName("en", "Synthetic place")).toBe("Synthetic place");
  });

  it("treats missing and catch-all buckets as remainders, not as names that start like one", () => {
    expect(["Other", "unknown", "", "Not-Mapped", "N/A"].every(isRemainder)).toBe(true);
    expect(isRemainder("Other synthetic group")).toBe(false);
  });
});
