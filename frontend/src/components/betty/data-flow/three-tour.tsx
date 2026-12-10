"use client";

import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import styles from "./data-flow.module.css";
import { ARRIVE_VALUES, ASK_STEP, TOUR_STEPS } from "./three-tour-steps";
import { useAppTheme } from "./use-app-theme";
import type { TourScene } from "./three-tour-scene";

const AUTOPLAY_MS = 9000;

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const subscribeReducedMotion = (onChange: () => void) => {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const readReducedMotion = () => window.matchMedia(REDUCED_MOTION).matches;
const serverReducedMotion = () => false;

// Interactive 3D version of the Guided tour. three.js loads only when this tab opens.
// Drag to orbit, scroll to zoom, right-drag to pan, click a part to jump to its step.
export function ThreeTour() {
  const t = useTranslations("betty.dataFlow.tour");
  const theme = useAppTheme();
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    readReducedMotion,
    serverReducedMotion,
  );
  const hostRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<TourScene | null>(null);
  const stepRef = useRef(0);
  const tRef = useRef(t);
  const [step, setStep] = useState(0);
  const [autoplayOn, setAutoplay] = useState(true);
  const autoplay = autoplayOn && !reducedMotion;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const choose = useCallback((next: number) => {
    stepRef.current = next;
    setStep(next);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    const labelLayer = labelRef.current;
    if (!theme || !host || !labelLayer) return;
    let cancelled = false;
    let created: TourScene | null = null;

    void import("./three-tour-scene")
      .then(({ createTourScene, readPalette }) => {
        if (cancelled) return;
        created = createTourScene(host, {
          palette: readPalette(host),
          labelLayer,
          labelClasses: {
            label: cn(styles.label3d, "text-xs font-medium"),
            labelActive: styles.label3dActive!,
          },
          labelText: (key) => tRef.current(`labels.${key}`),
          reducedMotion,
          initialStep: stepRef.current,
          onPick: (picked) => {
            setAutoplay(false);
            choose(picked);
          },
          onUserMove: () => setAutoplay(false),
        });
        sceneRef.current = created;
      })
      .catch((error: unknown) => {
        console.error("3D tour failed to start", error);
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
      created?.dispose();
      sceneRef.current = null;
    };
  }, [theme, reducedMotion, choose]);

  useEffect(() => {
    sceneRef.current?.goTo(step);
  }, [step]);

  useEffect(() => {
    if (!autoplay) return;
    const id = window.setInterval(
      () => choose((stepRef.current + 1) % TOUR_STEPS.length),
      AUTOPLAY_MS,
    );
    return () => window.clearInterval(id);
  }, [autoplay, choose]);

  const resetView = () => {
    setAutoplay(false);
    sceneRef.current?.resetView();
  };
  const current = TOUR_STEPS[step]!;
  const stepTitle = (id: string) => t(`steps.${id}.title`);
  const go = (next: number) => {
    setAutoplay(false);
    choose(Math.min(TOUR_STEPS.length - 1, Math.max(0, next)));
  };

  return (
    <div className={styles.tour3d}>
      <div ref={hostRef} className={styles.tour3dCanvas} role="img" aria-label={t("canvasLabel")}>
        <div ref={labelRef} className={styles.tour3dLabels} aria-hidden="true" />
      </div>
      {failed ? (
        <p className={cn(styles.tour3dFallback, "text-muted-foreground text-sm")}>
          {t("fallback")}
        </p>
      ) : null}
      <div className={styles.tour3dDock}>
        <div className={styles.tour3dTools}>
          <Button size="sm" variant="secondary" onClick={() => go(ASK_STEP)}>
            <Sparkles />
            {t("ask")}
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label={t("reset")} onClick={resetView}>
            <RotateCcw />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={autoplay ? t("pause") : t("play")}
            onClick={() => setAutoplay((on) => !on)}
          >
            {autoplay ? <Pause /> : <Play />}
          </Button>
        </div>
        <div role="group" aria-label={t("explainer")} aria-live="polite">
          <Card>
            <CardHeader>
              <CardTitle>{stepTitle(current.id)}</CardTitle>
              <CardDescription>
                {t(`steps.${current.id}.body`, current.id === "arrive" ? ARRIVE_VALUES : undefined)}
              </CardDescription>
            </CardHeader>
            <CardContent className={styles.tour3dCardBody}>
              <p className={cn(styles.tour3dTip, "text-muted-foreground text-xs")}>
                {t(`steps.${current.id}.tip`)}
              </p>
              <div className={styles.tour3dNav}>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t("previous")}
                  disabled={step === 0}
                  onClick={() => go(step - 1)}
                >
                  <ChevronLeft />
                </Button>
                <span className={styles.tour3dSteps}>
                  {TOUR_STEPS.map((s, i) => (
                    <Button
                      key={s.id}
                      size="icon-sm"
                      variant={i === step ? "default" : "ghost"}
                      aria-label={t("stepLabel", { number: i + 1, title: stepTitle(s.id) })}
                      aria-current={i === step ? "step" : undefined}
                      className="pointer-coarse:min-w-11"
                      onClick={() => go(i)}
                    >
                      {i + 1}
                    </Button>
                  ))}
                </span>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t("next")}
                  disabled={step === TOUR_STEPS.length - 1}
                  onClick={() => go(step + 1)}
                >
                  <ChevronRight />
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
