"use client";

import type { ReactNode } from "react";
import { BettyState } from "./betty-state";

/** A whole tab or page without figures. */
export function MarketEmpty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="betty-panel">
      <BettyState kind="empty" title={title}>
        {children}
      </BettyState>
    </div>
  );
}
