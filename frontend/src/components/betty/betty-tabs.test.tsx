import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { BettyTabs } from "./betty-tabs";

const TABS = [
  { id: "a", label: "Alpha" },
  { id: "b", label: "Beta" },
  { id: "c", label: "Gamma" },
];
function Harness() {
  const [value, setValue] = useState("a");
  return <BettyTabs label="Views" tabs={TABS} value={value} onChange={setValue} />;
}

describe("BettyTabs", () => {
  it("is one tab stop, and arrow keys move focus and selection with wrap-around", () => {
    render(<Harness />);
    const strip = screen.getByRole("tablist", { name: "Views" });
    expect(screen.getAllByRole("tab").map((tab) => tab.tabIndex)).toEqual([0, -1, -1]);
    fireEvent.keyDown(strip, { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: "Gamma" })).toHaveFocus();
    expect(screen.getByRole("tab", { selected: true })).toHaveTextContent("Gamma");
    fireEvent.keyDown(strip, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { selected: true })).toHaveTextContent("Alpha");
    fireEvent.keyDown(strip, { key: "End" });
    fireEvent.keyDown(strip, { key: "Home" });
    expect(screen.getByRole("tab", { selected: true })).toHaveTextContent("Alpha");
    fireEvent.click(screen.getByRole("tab", { name: "Beta" }));
    expect(screen.getByRole("tab", { selected: true })).toHaveTextContent("Beta");
  });
});
