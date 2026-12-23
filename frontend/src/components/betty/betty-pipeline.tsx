"use client";
import { BettyMarket } from "./betty-market";

/** Betty-next serves Market Signals at /pipeline as well. */
export function BettyPipeline() {
  return <BettyMarket moduleId="pipeline" />;
}
