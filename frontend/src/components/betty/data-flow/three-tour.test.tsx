import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../../messages/en.json";
import { SOURCE_FILES } from "./business-catalog";
import { loadDataFlow } from "@/lib/betty/server/data-flow";
import { DataFlowViews } from "./data-flow-views";
import { ThreeTour } from "./three-tour";
import { ASK_STEP, TOUR_STEPS } from "./three-tour-steps";

const tour = messages.betty.dataFlow.tour;

vi.mock("@/lib/locale-navigation", () => ({
  Link: "a",
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => "/betty/data-flow",
}));

// jsdom has no WebGL: the real scene module is replaced by a recorder.
const scene = vi.hoisted(() => ({
  goTo: vi.fn(),
  resetView: vi.fn(),
  dispose: vi.fn(),
  create: vi.fn(),
}));
vi.mock("./three-tour-scene", () => ({
  readPalette: () => ({}),
  createTourScene: (...args: unknown[]) => {
    scene.create(...args);
    return { goTo: scene.goTo, resetView: scene.resetView, dispose: scene.dispose };
  },
}));

function stubMatchMedia(reduced: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: reduced,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

function wrap(ui: React.ReactNode) {
  return (
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  stubMatchMedia(true);
});

describe("3D model view", () => {
  it("holds copy for every step, and the arrive step counts the real source files", () => {
    for (const step of TOUR_STEPS) {
      expect(tour.steps).toHaveProperty(`${step.id}.title`, expect.any(String));
      expect(tour.steps).toHaveProperty(`${step.id}.body`, expect.any(String));
      expect(tour.steps).toHaveProperty(`${step.id}.tip`, expect.any(String));
    }
    render(wrap(<ThreeTour />));
    expect(screen.getByRole("group", { name: tour.explainer })).toHaveTextContent(
      `${SOURCE_FILES.length} source files`,
    );
  });

  it("starts the scene with translated labels and moves it as steps change", async () => {
    render(wrap(<ThreeTour />));
    expect(screen.getByRole("img", { name: tour.canvasLabel })).toBeInTheDocument();
    await waitFor(() => expect(scene.create).toHaveBeenCalledTimes(1));
    const options = scene.create.mock.calls[0]![1] as {
      labelText: (key: string) => string;
      reducedMotion: boolean;
      initialStep: number;
    };
    expect(options.labelText("sourceFiles")).toBe(tour.labels.sourceFiles);
    expect(options.reducedMotion).toBe(true);
    expect(options.initialStep).toBe(0);

    const second = TOUR_STEPS[1]!.id;
    fireEvent.click(
      screen.getByRole("button", {
        name: `Step 2: ${tour.steps[second as keyof typeof tour.steps].title}`,
      }),
    );
    expect(scene.goTo).toHaveBeenLastCalledWith(1);
    expect(screen.getByText(tour.steps.tables.tip)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: tour.ask }));
    expect(scene.goTo).toHaveBeenLastCalledWith(ASK_STEP);
    expect(screen.getByText(tour.steps.ask.body)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: tour.reset }));
    expect(scene.resetView).toHaveBeenCalledTimes(1);
  });

  it("disables previous on the first step and next on the last", () => {
    render(wrap(<ThreeTour />));
    expect(screen.getByRole("button", { name: tour.previous })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: tour.next }));
    expect(screen.getByRole("button", { name: tour.previous })).toBeEnabled();
    fireEvent.click(
      screen.getByRole("button", {
        name: `Step ${TOUR_STEPS.length}: ${tour.steps.answer.title}`,
      }),
    );
    expect(screen.getByRole("button", { name: tour.next })).toBeDisabled();
  });

  it("offers a play button while autoplay is paused by reduced motion", () => {
    render(wrap(<ThreeTour />));
    expect(screen.getByRole("button", { name: tour.play })).toBeInTheDocument();
  });

  it("shows the WebGL fallback when the scene fails to start", async () => {
    scene.create.mockImplementationOnce(() => {
      throw new Error("no webgl");
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(wrap(<ThreeTour />));
    expect(await screen.findByText(tour.fallback)).toBeInTheDocument();
    error.mockRestore();
  });
});

describe("3D tab in the view switcher", () => {
  it("opens the 3D model view with its intro and canvas", () => {
    render(wrap(<DataFlowViews {...loadDataFlow({})} initialView="three" />));
    expect(screen.getByRole("tab", { name: "3D model" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(messages.betty.dataFlow.views.threeIntro)).toBeInTheDocument();
    expect(screen.getByRole("img", { name: tour.canvasLabel })).toBeInTheDocument();
  });

  it("does not start the 3D scene until its tab opens", async () => {
    render(wrap(<DataFlowViews {...loadDataFlow({})} initialView="business" />));
    expect(screen.queryByRole("img", { name: tour.canvasLabel })).not.toBeInTheDocument();
    expect(scene.create).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "3D model" }), { button: 0 });
    expect(await screen.findByRole("img", { name: tour.canvasLabel })).toBeInTheDocument();
    await waitFor(() => expect(scene.create).toHaveBeenCalledTimes(1));
  });
});
