"use client";

import { Suspense, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import { BettyModuleNav } from "./betty-module-nav";
import { BettyScopeFilters } from "./betty-scope-filters";

/**
 * Betty's frame: the module list on the left (above on a phone), the scope
 * filters over the page. `betty-section` scopes Betty's tokens to this subtree.
 */
export function BettyShell({ children }: { children: ReactNode }) {
  const t = useTranslations("betty");

  return (
    <div className="betty-section min-h-full">
      <div className="mx-auto grid max-w-[1440px] min-w-0 grid-cols-1 gap-6 p-4 md:grid-cols-[220px_minmax(0,1fr)] md:p-8">
        <aside className="grid min-w-0 content-start gap-3">
          <p className="text-xs font-semibold tracking-wide text-[var(--betty-text-muted)] uppercase">
            {t("sectionLabel")}
          </p>
          <Suspense fallback={null}>
            <BettyModuleNav />
          </Suspense>
        </aside>
        <div className="grid min-w-0 content-start gap-6">
          <Suspense fallback={null}>
            <BettyScopeFilters />
          </Suspense>
          <Suspense fallback={null}>{children}</Suspense>
        </div>
      </div>
    </div>
  );
}
