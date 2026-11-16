"use client";

import { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { ChevronDown } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

import { usePathname, useRouter } from "@/lib/locale-navigation";
import { BETTY_DATA_SOURCE } from "@/lib/betty/api";
import {
  BETTY_COUNTRIES,
  BETTY_SECTORS,
  bettyScopeQuery,
  normalizeCountry,
  normalizeSector,
  parseBettyScope,
  type BettyScope,
} from "@/lib/betty/scope";

const SELECT_CLASS =
  "h-9 min-w-40 rounded-lg border border-[var(--betty-border)] bg-[var(--betty-surface)] px-3 text-sm text-[var(--betty-text)]";

/** Country and sector pickers. The choice lives in the URL, so every Betty page keeps it. */
export function BettyScopeFilters() {
  const t = useTranslations("betty");
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const scope = parseBettyScope(search);
  const [open, setOpen] = useState(false);
  const landscape = pathname.endsWith("/landscape") || pathname.endsWith("/executive-landscape");

  function update(next: BettyScope) {
    const params = new URLSearchParams(landscape ? search.toString() : "");
    new URLSearchParams(bettyScopeQuery(next)).forEach((value, key) => params.set(key, value));
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    setOpen(false);
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <span className="betty-scope-anchor">
        <Popover.Trigger asChild>
          <button
            type="button"
            className="betty-header-control betty-scope-trigger"
            aria-label={t("scope.triggerLabel", {
              country: t(`countries.${scope.country}`),
              sector: t(`sectors.${scope.sector}`),
            })}
          >
            <span className="betty-control-label">
              <span className="betty-scope-trigger-text">
                <span>{t(`countries.${scope.country}`)}</span>
                <span aria-hidden="true" className="betty-scope-sector">
                  {"\u00b7"}
                </span>
                <span className="betty-scope-sector">{t(`sectors.${scope.sector}`)}</span>
              </span>
              <ChevronDown
                className="betty-scope-chevron"
                aria-hidden="true"
                size={16}
                data-open={open || undefined}
              />
            </span>
          </button>
        </Popover.Trigger>
      </span>
      <Popover.Content
        className="betty-scope-popover"
        align="start"
        sideOffset={8}
        aria-label={t("scope.change")}
      >
        <div className="betty-scope-dialog">
          <p className="betty-scope-heading">{t("scope.title")}</p>
          <div role="group" aria-label={t("scope.groupLabel")} className="betty-scope-fields">
            <label className="grid gap-1 text-xs font-medium text-[var(--betty-text-muted)]">
              {t("scope.country")}
              <select
                className={SELECT_CLASS}
                value={scope.country}
                onChange={(event) =>
                  update({ ...scope, country: normalizeCountry(event.target.value) })
                }
              >
                {BETTY_COUNTRIES.map((country) => (
                  <option key={country.code} value={country.code}>
                    {t(country.labelKey)}
                  </option>
                ))}
              </select>
            </label>
            {/* Landscape aggregates carry a sector column. Other live modules keep their existing scope. */}
            {(BETTY_DATA_SOURCE === "fixture" || landscape) && (
              <label className="grid gap-1 text-xs font-medium text-[var(--betty-text-muted)]">
                {t("scope.sector")}
                <select
                  className={SELECT_CLASS}
                  value={scope.sector}
                  onChange={(event) =>
                    update({ ...scope, sector: normalizeSector(event.target.value) })
                  }
                >
                  {BETTY_SECTORS.map((sector) => (
                    <option key={sector.value} value={sector.value}>
                      {t(sector.labelKey)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>
      </Popover.Content>
    </Popover.Root>
  );
}
