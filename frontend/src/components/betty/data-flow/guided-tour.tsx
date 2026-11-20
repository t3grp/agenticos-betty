"use client";

import { useTranslations } from "next-intl";
import styles from "./data-flow.module.css";
import { useAppTheme } from "./use-app-theme";

// The tour is a generated, self-contained page (docs/anatomy/betty-pipeline), served by /api/data-flow/explainer.
// It follows Betty's light/dark class through ?theme=, and runs sandboxed: scripts only, no access to Betty's origin.
export function GuidedTour() {
  const t = useTranslations("betty.dataFlow.tour");
  const theme = useAppTheme();
  if (!theme) return <div className={styles.tour} aria-busy="true" />;
  return (
    <iframe
      className={styles.tour}
      title={t("guidedTitle")}
      src={`/api/data-flow/explainer?embed&theme=${theme}`}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
    />
  );
}
