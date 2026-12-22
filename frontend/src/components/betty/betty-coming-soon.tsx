"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

import { Link } from "@/lib/locale-navigation";

import { bettyScopeQuery, parseBettyScope } from "@/lib/betty/scope";
import type { BettyModuleId } from "@/lib/betty/modules";

/** Placeholder for a Betty module that is not ported yet. */
export function BettyComingSoon({ moduleId }: { moduleId: BettyModuleId }) {
  const t = useTranslations("betty");
  const query = bettyScopeQuery(parseBettyScope(useSearchParams()));
  const title = t(`modules.${moduleId}.title`);

  return (
    <section
      aria-labelledby="betty-coming-soon-title"
      className="grid max-w-2xl gap-3 rounded-2xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-6"
    >
      <h1 id="betty-coming-soon-title" className="text-xl font-semibold tracking-tight">
        {t("comingSoon.title", { module: title })}
      </h1>
      <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">
        {t(`modules.${moduleId}.description`)}
      </p>
      <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">
        {t("comingSoon.body")}
      </p>
      <div>
        <Link
          href={`/apps/betty?${query}`}
          className="inline-flex min-h-9 items-center rounded-lg bg-[var(--betty-accent-500)] px-4 text-sm font-medium text-white"
        >
          {t("comingSoon.back")}
        </Link>
      </div>
    </section>
  );
}
