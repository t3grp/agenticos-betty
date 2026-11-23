"use client";
import { useTranslations } from "next-intl";
import { CLIENT_TABS } from "@/lib/betty/market-panels";
import { BettyMarket } from "./betty-market";

/**
 * Clients — client coverage vs external company hiring citations (source
 * `fetchClientsModule`). There is no client-identity data contract in Tables:
 * this view shows aggregate sector coverage only, never named-client rows.
 * Going further needs an account/country visibility decision.
 */
export function BettyClients() {
  const t = useTranslations("betty.market");
  return (
    <BettyMarket moduleId="clients" tabs={CLIENT_TABS}>
      <p className="text-xs text-[var(--betty-text-muted)]">{t("clientsPending")}</p>
    </BettyMarket>
  );
}
