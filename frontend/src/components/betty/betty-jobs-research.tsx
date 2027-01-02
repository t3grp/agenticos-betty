import { getTranslations } from "next-intl/server";

import type { BettyJobsResearchData } from "@/lib/betty/jobs-research";

import { BettyState } from "./betty-state";

async function BettyJobsResearchFindings({
  findings,
}: {
  findings: BettyJobsResearchData["findings"];
}) {
  const t = await getTranslations("betty.jobsResearch");
  if (findings.length === 0) {
    return (
      <p role="status" className="rounded-xl border border-[var(--betty-border)] p-5">
        {t("noVerifiedFindings")}
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-[var(--betty-border)]">
      <table className="min-w-full divide-y divide-[var(--betty-border)] text-left text-sm">
        <thead>
          <tr>
            <th scope="col" className="px-4 py-3 font-semibold">
              {t("columns.finding")}
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              {t("columns.period")}
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              {t("columns.figure")}
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              {t("columns.evidence")}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--betty-border)]">
          {findings.map((finding, index) => (
            <tr key={`${finding.period ?? "undated"}-${index}`}>
              <td className="max-w-xl px-4 py-3 align-top">
                {finding.claim ?? t("withheldClaim")}
              </td>
              <td className="px-4 py-3 align-top whitespace-nowrap">
                {finding.period ?? t("notRecorded")}
              </td>
              <td className="px-4 py-3 align-top">
                {finding.figure === null
                  ? finding.withheldReason === "small_count"
                    ? t("withheldReasons.small_count")
                    : finding.withheldReason === "missing_count"
                      ? t("withheldReasons.missing_count")
                      : t("withheldReasons.other")
                  : t("figureValue", {
                      figure: new Intl.NumberFormat("en-SG", {
                        maximumFractionDigits: 2,
                      }).format(finding.figure),
                      unit: finding.unit ? t(`units.${finding.unit}`) : "",
                    })}
              </td>
              <td className="px-4 py-3 align-top">
                {finding.evidenceUrl ? (
                  <a
                    href={finding.evidenceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[var(--betty-accent-700)] underline"
                  >
                    {t("openEvidence")}
                  </a>
                ) : (
                  t("noEvidence")
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export async function BettyJobsResearch({ data }: { data: BettyJobsResearchData | null }) {
  const t = await getTranslations("betty.jobsResearch");
  if (!data)
    return (
      <div className="betty-panel">
        <BettyState kind="error" title={t("loadError")} />
      </div>
    );

  return (
    <section className="space-y-6">
      <header data-tour="betty-jobs-research">
        {/* The toolbar shows the page's name, so its heading is for assistive tech only. */}
        <h1 className="sr-only">{t("title")}</h1>
        <p className="text-[var(--betty-text-muted)]">{t("description")}</p>
      </header>

      <section className="betty-panel">
        <h2 className="text-lg font-semibold">{t("todayBrief")}</h2>
        {data.brief ? (
          <>
            <p className="mt-1 text-sm text-[var(--betty-text-muted)]">{data.brief.date}</p>
            <p className="mt-3 whitespace-pre-wrap">{data.brief.summary}</p>
          </>
        ) : (
          <p className="mt-3 text-[var(--betty-text-muted)]">{t("noBrief")}</p>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t("findings")}</h2>
        <BettyJobsResearchFindings findings={data.findings} />
      </section>
    </section>
  );
}
