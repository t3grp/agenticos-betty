import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../../messages/en.json";
import { GuidedTour } from "./guided-tour";

const { tour, guided } = messages.betty.dataFlow;
const motion = vi.hoisted(() => ({ reduced: false }));
vi.mock("@/hooks/use-reduced-motion", () => ({ useReducedMotion: () => motion.reduced }));

function mount() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <GuidedTour />
    </NextIntlClientProvider>,
  );
}
const heading = () => screen.getByRole("heading", { level: 2 }).textContent;
/** jsdom has no AnimationEvent, so React listens for the prefixed name there. */
const endStep = () => {
  for (const name of ["animationend", "webkitAnimationEnd"])
    fireEvent(screen.getByTestId("guided-tour-clock"), new Event(name, { bubbles: true }));
};

beforeEach(() => {
  motion.reduced = false;
});
afterEach(cleanup);

describe("GuidedTour", () => {
  it("plays the nine steps in order and starts again", () => {
    const { container } = mount();
    const titles = [tour.steps.arrive.title];
    expect(heading()).toBe(tour.steps.arrive.title);
    for (let step = 0; step < 8; step += 1) {
      endStep();
      titles.push(heading()!);
      expect(container.querySelectorAll("[data-lit]").length).toBeGreaterThan(0);
    }
    expect(new Set(titles).size).toBe(9);
    expect(titles.slice(1, 3)).toEqual([guided.steps.filed.title, guided.steps.modules.title]);
    endStep();
    expect(heading()).toBe(tour.steps.arrive.title);
    expect(container.textContent).not.toMatch(/betty\.dataFlow\.|[{}]/);
  });

  it("moves by dot, arrow and the question button", () => {
    mount();
    expect(screen.getByRole("button", { name: tour.previous })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: tour.next }));
    expect(heading()).toBe(guided.steps.filed.title);
    fireEvent.click(screen.getByRole("button", { name: tour.ask }));
    expect(heading()).toBe(tour.steps.ask.title);
    fireEvent.click(screen.getByRole("button", { name: `Step 9: ${tour.steps.answer.title}` }));
    expect(screen.getByRole("button", { name: tour.next })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: tour.previous }));
    expect(heading()).toBe(tour.steps.read.title);
  });

  it("pauses and plays again", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: tour.pause }));
    expect(screen.getByTestId("guided-tour-clock").style.animationPlayState).toBe("paused");
    fireEvent.click(screen.getByRole("button", { name: tour.play }));
    expect(screen.getByTestId("guided-tour-clock").style.animationPlayState).toBe("running");
  });

  it("does not play for a person who asked for less motion", () => {
    motion.reduced = true;
    const { container } = mount();
    expect(container.querySelector("[data-playing]")).toBeNull();
    expect(screen.queryByRole("button", { name: tour.pause })).not.toBeInTheDocument();
  });
});
