"use client";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useBettyAccountVision } from "@/hooks/use-betty-account-vision";
import { parseBettyScope } from "@/lib/betty/scope";

/**
 * Account Vision — structured skeleton. Every section carries its
 * present/partial/pending status and its source loaders; pending sections are
 * marked, not filled, because their M1/M2/M3/M7 inputs are not imported yet.
 */
export function BettyAccountVision() {
  const t = useTranslations("betty.accountVision");
  const search = useSearchParams();
  const scope = parseBettyScope(search);
  const query = useBettyAccountVision(scope);
  if (query.isPending) return <p role="status">{t("loading")}</p>;
  if (query.isError || !query.data) return <p role="alert">{t("loadError")}</p>;
  return (
    <section className="min-w-0 space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="mt-1 text-sm text-[var(--betty-text-muted)]">{t("description")}</p>
      </header>
      <p className="text-xs text-[var(--betty-text-muted)]">{t("sourceNote")}</p>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        {query.data.sections.map((section) => (
          <article
            key={section.id}
            className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5"
          >
            <h2 className="mb-4 font-semibold">{t(`sections.${section.id}`)}</h2>
            <p className="text-sm">
              {t(`status.${section.status}`)}
              {" · "}
              {section.sources.join(" · ")}
            </p>
            {section.status === "pending" && (
              <p className="mt-2 text-sm text-[var(--betty-text-muted)]">{t("pendingNote")}</p>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
