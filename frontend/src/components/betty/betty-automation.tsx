"use client";
import { BettyPlanning } from "./betty-planning";
import { renderBettyAutomationPanel } from "./betty-automation-aggregates";

/** Talent Planning adds its aggregate charts to the shared planning data view. */
export function BettyAutomation() {
  return <BettyPlanning moduleId="automation" panelRenderer={renderBettyAutomationPanel} />;
}
