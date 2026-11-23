"use client";
import { useTranslations } from "next-intl";
import { BettyMarket } from "./betty-market";

/**
 * DDSS-SEA — in Betty Next this is a separate static page (`/ddss-sea` → m10
 * → `modules/ddss-demand.tsx`), NOT a module. BettyOS serves it as module id
 * `ddss-sea`. This dedicated view keeps the content; the routing identity is
 * a documented deviation — see betty-docs/port-notes-c.md §3. The registry
 * is not silently changed here.
 */
export function BettyDdssSea() {
  const t = useTranslations("betty.market");
  return (
    <BettyMarket moduleId="ddss-sea">
      <p className="text-xs text-[var(--betty-text-muted)]">{t("ddssDeviation")}</p>
    </BettyMarket>
  );
}
