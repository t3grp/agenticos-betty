"use client";
import { PIPELINE_TABS } from "@/lib/betty/market-panels";
import { BettyMarket } from "./betty-market";

/**
 * Demand Pipeline — the source M4 Market Signals module on its alias path
 * (`/pipeline` → m4), split out of the shared market view. Same M4 panels,
 * postings-first tab order, plus the market-depth status.
 */
export function BettyPipeline() {
  return <BettyMarket moduleId="pipeline" tabs={PIPELINE_TABS} defaultTab="postings" showDepth />;
}
