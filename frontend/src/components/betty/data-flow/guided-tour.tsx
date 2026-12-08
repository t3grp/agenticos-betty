"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import styles from "./data-flow.module.css";

export function GuidedTour() {
  const t = useTranslations("betty.dataFlow.explainer");
  const [currentIndex, setCurrentIndex] = useState(0);
  const steps = [
    {
      stage: t("steps.source.stage"),
      title: t("steps.source.title"),
      body: t("steps.source.body"),
    },
    {
      stage: t("steps.prepare.stage"),
      title: t("steps.prepare.title"),
      body: t("steps.prepare.body"),
    },
    {
      stage: t("steps.explore.stage"),
      title: t("steps.explore.title"),
      body: t("steps.explore.body"),
    },
  ];
  const currentStep = steps[currentIndex]!;

  return (
    <section className={styles.guidedTour} aria-label={t("frameTitle")}>
      <header className={styles.guidedTourHeader}>
        <p className={styles.guidedTourEyebrow}>{t("eyebrow")}</p>
        <h2 className={styles.guidedTourHeading}>{t("heading")}</h2>
        <p className={styles.guidedTourSummary}>{t("summary")}</p>
      </header>

      <p className={styles.guidedTourDisclaimer}>{t("disclaimer")}</p>

      <ol className={styles.guidedTourFlow} aria-label={t("flowLabel")}>
        {steps.map((step, index) => (
          <li
            key={step.stage}
            className={styles.guidedTourStage}
            aria-current={index === currentIndex ? "step" : undefined}
          >
            <span className={styles.guidedTourStageNumber}>{index + 1}</span>
            <span>{step.stage}</span>
          </li>
        ))}
      </ol>

      <section className={styles.guidedTourPanel} aria-live="polite" aria-atomic="true">
        <p className={styles.guidedTourPosition}>
          {t("stepPosition", { current: currentIndex + 1, total: steps.length })}
        </p>
        <h3 className={styles.guidedTourStepTitle}>{currentStep.title}</h3>
        <p className={styles.guidedTourStepBody}>{currentStep.body}</p>
      </section>

      <nav className={styles.guidedTourNav} aria-label={t("stepsLabel")}>
        <button
          className={styles.guidedTourButton}
          type="button"
          disabled={currentIndex === 0}
          onClick={() => setCurrentIndex((index) => Math.max(0, index - 1))}
        >
          {t("previous")}
        </button>
        <div className={styles.guidedTourSteps}>
          {steps.map((step, index) => (
            <button
              key={step.title}
              className={styles.guidedTourStepButton}
              type="button"
              aria-label={step.title}
              aria-current={index === currentIndex ? "step" : undefined}
              onClick={() => setCurrentIndex(index)}
            >
              {index + 1}
            </button>
          ))}
        </div>
        <button
          className={`${styles.guidedTourButton} ${styles.guidedTourNext}`}
          type="button"
          disabled={currentIndex === steps.length - 1}
          onClick={() => setCurrentIndex((index) => Math.min(steps.length - 1, index + 1))}
        >
          {t("next")}
        </button>
        <button
          className={styles.guidedTourButton}
          type="button"
          onClick={() => setCurrentIndex(0)}
        >
          {t("restart")}
        </button>
      </nav>
    </section>
  );
}
