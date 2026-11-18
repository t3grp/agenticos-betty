import { useTranslations } from "next-intl";

function Head({ children }: { children: string }) {
  return (
    <th scope="col" className="px-3 py-2 font-semibold">
      {children}
    </th>
  );
}

export function LeversHeader() {
  const t = useTranslations("betty.accountVision");
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-[var(--betty-border)] text-left text-[var(--betty-text)]">
          <Head>{t("levers.lever")}</Head>
          <Head>{t("levers.plan")}</Head>
          <Head>{t("levers.demand")}</Head>
          <Head>{t("levers.move")}</Head>
        </tr>
      </thead>
    </table>
  );
}

export function CoverageBands() {
  const t = useTranslations("betty.accountVision");
  return (
    <div className="grid gap-2">
      <p className="text-sm font-semibold text-[var(--betty-text)]">{t("coverage.bands.label")}</p>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--betty-text-muted)]">
        <li>{t("coverage.bands.from70")}</li>
        <li>{t("coverage.bands.from55")}</li>
        <li>{t("coverage.bands.from40")}</li>
        <li>{t("coverage.bands.from25")}</li>
        <li>{t("coverage.bands.below25")}</li>
      </ul>
    </div>
  );
}
