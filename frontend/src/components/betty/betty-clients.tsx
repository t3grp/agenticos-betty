"use client";
import { BettyMarket } from "./betty-market";

/**
 * Betty-next serves Market Signals at /clients as well. Its named-client comparison has no page,
 * and no client identity is imported here.
 */
export function BettyClients() {
  return <BettyMarket moduleId="clients" />;
}
