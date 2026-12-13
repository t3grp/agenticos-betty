import { createNavigation } from "next-intl/navigation";

import { Badge } from "@/components/ui/badge";
import { getBettyTranslator } from "@/lib/betty/server-translations";
import { routing } from "@/lib/locale-routing";

// The same locale-aware `Link` `@/lib/locale-navigation` exports, taken
// straight from next-intl: that module imports `next/navigation`'s `useRouter`
// at top level since the 1.111.0 rewrite, so a Server Component importing
// anything from it fails `next build`.
const { Link } = createNavigation(routing);

/** The source fields a workforce view draws on. Each id names one card under `betty.help.fields`. */
const FIELD_IDS = [
  "managementLevel",
  "country",
  "supervisoryOrg",
  "reinventionPartner",
  "industry",
  "cluster",
  "tenure",
  "progression",
  "masterClient",
  "nationality",
  "workerType",
] as const;

function EvidenceRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[120px_minmax(0,1fr)]">
      <dt className="text-xs font-medium text-[var(--betty-text-muted)]">{label}</dt>
      <dd className="min-w-0 break-words">{value}</dd>
    </div>
  );
}

export async function BettyHelp() {
  const t = await getBettyTranslator("betty.help");

  return (
    <section aria-labelledby="betty-help-title" className="grid min-w-0 gap-6">
      <header className="grid gap-2">
        <h1
          id="betty-help-title"
          className="text-xl font-semibold tracking-tight"
          data-tour="betty-help"
        >
          {t("title")}
        </h1>
        <p className="max-w-3xl text-sm leading-relaxed text-[var(--betty-text-muted)]">
          {t("description")}
        </p>
      </header>
      <div className="flex justify-end">
        <Link
          href="/betty/landscape"
          className="inline-flex min-h-9 items-center rounded-lg border border-[var(--betty-border)] px-4 text-sm font-medium"
        >
          {t("backToLandscape")}
        </Link>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {FIELD_IDS.map((id) => (
          <article
            key={id}
            className="grid min-w-0 content-start gap-4 rounded-2xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="grid min-w-0 gap-1">
                <h2 className="text-base font-semibold">{t(`fields.${id}.label`)}</h2>
                <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">
                  {t(`fields.${id}.output`)}
                </p>
              </div>
              <Badge variant="secondary" className="shrink-0">
                {t("coverageTracked")}
              </Badge>
            </div>
            <dl className="grid gap-3 text-sm">
              <EvidenceRow label={t("businessSource")} value={t(`fields.${id}.source`)} />
              <EvidenceRow label={t("whereItAppears")} value={t(`fields.${id}.output`)} />
              <EvidenceRow label={t("coverageCheck")} value={t("coverageTracked")} />
            </dl>
          </article>
        ))}
      </div>
    </section>
  );
}
