"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

import { stripLocale } from "@/lib/active-route";
import { bettyScopeQuery, parseBettyScope } from "@/lib/betty/scope";
import {
  BETTY_BUILT_MODULES,
  BETTY_MODULE_IDS,
  bettyModulePath,
} from "@/lib/betty/modules";

/** Every Betty module from the route table, in betty-next's order. Unbuilt ones are marked. */
export function BettyModuleNav() {
  const t = useTranslations("betty");
  const pathname = stripLocale(usePathname());
  const query = bettyScopeQuery(parseBettyScope(useSearchParams()));

  return (
    <nav aria-label={t("moduleNavLabel")} className="min-w-0">
      <ul className="flex gap-1 overflow-x-auto pb-1 md:grid md:gap-0.5 md:overflow-visible md:pb-0">
        {BETTY_MODULE_IDS.map((id) => {
          const path = bettyModulePath(id);
          const active = pathname === path;
          const built = BETTY_BUILT_MODULES.has(id);
          return (
            <li key={id} className="shrink-0 md:shrink">
              <Link
                href={`${path}?${query}`}
                aria-current={active ? "page" : undefined}
                className={[
                  "flex min-h-9 items-center justify-between gap-2 rounded-lg px-3 text-sm whitespace-nowrap",
                  active
                    ? "bg-[var(--betty-accent-100)] font-medium text-[var(--betty-accent-900)] dark:bg-[var(--betty-accent-950)] dark:text-[var(--betty-accent-200)]"
                    : "text-[var(--betty-text)] hover:bg-[var(--betty-border)]",
                  built ? "" : "text-[var(--betty-text-muted)]",
                ].join(" ")}
              >
                {t(`modules.${id}.title`)}
                {built ? null : (
                  <span className="rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-[10px] uppercase tracking-wide">
                    {t("soon")}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
