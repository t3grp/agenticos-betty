"use client";

import { ChevronLeft, ChevronRight, Pause, Play, Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { cn } from "@/lib/utils";
import { TOPICS } from "./business-catalog";
import styles from "./data-flow.module.css";
import { ARRIVE_VALUES } from "./three-tour-steps";

type Part =
  | "sourceFiles"
  | "press"
  | "topicDrawers"
  | "pages"
  | "tables"
  | "documents"
  | "vectors"
  | "agent"
  | "webSearch"
  | "askBetty"
  | "person";

const STATIONS: readonly (readonly Part[])[] = [
  ["sourceFiles", "press"],
  ["topicDrawers", "pages"],
  ["tables", "documents", "vectors"],
  ["agent", "webSearch"],
  ["askBetty", "person"],
];

const STEPS = [
  { id: "arrive", seconds: 9.5, lit: ["sourceFiles", "press"] },
  { id: "filed", seconds: 5, lit: ["topicDrawers"] },
  { id: "modules", seconds: 6.7, lit: ["pages"] },
  { id: "tables", seconds: 6.2, lit: ["tables"] },
  { id: "documents", seconds: 5, lit: ["documents"] },
  { id: "vectors", seconds: 9, lit: ["vectors"] },
  { id: "ask", seconds: 4.2, lit: ["person", "askBetty"] },
  { id: "read", seconds: 6.8, lit: ["agent", "webSearch", "tables", "documents", "vectors"] },
  { id: "answer", seconds: 13, lit: ["askBetty", "person"] },
] as const satisfies readonly { id: string; seconds: number; lit: readonly Part[] }[];

const ASK_STEP = STEPS.findIndex((step) => step.id === "ask");

/** The story in nine steps. It plays on its own; the card's progress bar is the clock. */
export function GuidedTour() {
  const t = useTranslations("betty.dataFlow.tour");
  const g = useTranslations("betty.dataFlow.guided");
  const reducedMotion = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const step = STEPS[index]!;
  const lit: readonly Part[] = step.lit;
  const last = STEPS.length - 1;

  const partLabel = (part: Part) =>
    part === "topicDrawers" || part === "pages" ? g(`parts.${part}`) : t(`labels.${part}`);
  const title = (id: (typeof STEPS)[number]["id"]) =>
    id === "filed" || id === "modules" ? g(`steps.${id}.title`) : t(`steps.${id}.title`);
  const body =
    step.id === "filed"
      ? g("steps.filed.body", { topics: TOPICS.length })
      : step.id === "modules"
        ? g("steps.modules.body")
        : t(`steps.${step.id}.body`, step.id === "arrive" ? ARRIVE_VALUES : undefined);
  const tip =
    step.id === "arrive" || step.id === "ask" || step.id === "answer"
      ? t(`steps.${step.id}.tip`)
      : g(`steps.${step.id}.tip`);

  return (
    <section className={styles.guidedTour} aria-label={g("label")}>
      <ol className={styles.tourStage} aria-label={g("stage")}>
        {STATIONS.map((parts) => (
          <li key={parts[0]}>
            <ul className={cn(styles.tourStation, parts.includes("tables") && styles.tourDatabase)}>
              {parts.map((part) => (
                <li
                  key={part}
                  className={styles.tourPart}
                  data-lit={lit.includes(part) || undefined}
                >
                  {partLabel(part)}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>

      <div className={styles.tourDock}>
        <button type="button" className={styles.tourAsk} onClick={() => setIndex(ASK_STEP)}>
          <Sparkles aria-hidden="true" size={14} />
          {t("ask")}
        </button>
        <div
          role="group"
          aria-label={t("explainer")}
          aria-live={playing && !reducedMotion ? "off" : "polite"}
          className={styles.tourCard}
        >
          <div className={styles.tourBar} data-playing={reducedMotion ? undefined : ""}>
            <span
              key={step.id}
              data-testid="guided-tour-clock"
              style={{
                animationDuration: `${step.seconds}s`,
                animationPlayState: playing ? "running" : "paused",
              }}
              onAnimationEnd={() => setIndex((current) => (current === last ? 0 : current + 1))}
            />
          </div>
          <h2 className={styles.tourTitle}>{title(step.id)}</h2>
          <p className={styles.tourBody}>{body}</p>
          <p className={styles.tourTip}>{tip}</p>
          <div className={styles.tourNav}>
            <button
              type="button"
              className={styles.tourArrow}
              aria-label={t("previous")}
              disabled={index === 0}
              onClick={() => setIndex(index - 1)}
            >
              <ChevronLeft aria-hidden="true" size={18} />
            </button>
            <span className={styles.tourDots}>
              {STEPS.map((entry, position) => (
                <button
                  key={entry.id}
                  type="button"
                  className={styles.tourDot}
                  data-done={position < index || undefined}
                  aria-current={position === index ? "step" : undefined}
                  aria-label={t("stepLabel", { number: position + 1, title: title(entry.id) })}
                  onClick={() => setIndex(position)}
                />
              ))}
            </span>
            <button
              type="button"
              className={styles.tourArrow}
              aria-label={t("next")}
              disabled={index === last}
              onClick={() => setIndex(index + 1)}
            >
              <ChevronRight aria-hidden="true" size={18} />
            </button>
            {reducedMotion ? null : (
              <button
                type="button"
                className={cn(styles.tourArrow, styles.tourPause)}
                aria-label={playing ? t("pause") : t("play")}
                onClick={() => setPlaying((on) => !on)}
              >
                {playing ? (
                  <Pause aria-hidden="true" size={16} />
                ) : (
                  <Play aria-hidden="true" size={16} />
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
