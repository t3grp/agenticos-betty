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

function RowList({ labels }: { labels: string[] }) {
  return (
    <ul className="grid gap-1 text-sm text-[var(--betty-text)]">
      {labels.map((label) => (
        <li key={label}>{label}</li>
      ))}
    </ul>
  );
}

export function SnapshotRows() {
  const t = useTranslations("betty.accountVision");
  return (
    <RowList
      labels={[
        t("snapshot.rows.plan"),
        t("snapshot.rows.clientAsks"),
        t("snapshot.rows.skillsWin"),
        t("snapshot.rows.gaps"),
      ]}
    />
  );
}

export function LeverNames() {
  const t = useTranslations("betty.accountVision");
  return (
    <RowList
      labels={[
        t("levers.names.buy"),
        t("levers.names.build"),
        t("levers.names.borrow"),
        t("levers.names.rent"),
      ]}
    />
  );
}

function ScarcityGroup({ lever, skills }: { lever: string; skills: string[] }) {
  return (
    <div className="grid gap-1">
      <h3 className="text-sm font-semibold text-[var(--betty-text)]">{lever}</h3>
      <RowList labels={skills} />
    </div>
  );
}

export function ScarcityGroups() {
  const t = useTranslations("betty.accountVision");
  return (
    <div className="grid gap-3">
      <ScarcityGroup
        lever={t("levers.names.buy")}
        skills={[
          t("scarcity.skills.cyber"),
          t("scarcity.skills.coreBanking"),
          t("scarcity.skills.s4hana"),
          t("scarcity.skills.cloudAi"),
          t("scarcity.skills.industry"),
        ]}
      />
      <ScarcityGroup
        lever={t("levers.names.build")}
        skills={[
          t("scarcity.skills.agenticAi"),
          t("scarcity.skills.dataPlatforms"),
          t("scarcity.skills.commercial"),
        ]}
      />
      <ScarcityGroup
        lever={t("levers.names.borrow")}
        skills={[t("scarcity.skills.seniorLeaders")]}
      />
      <ScarcityGroup lever={t("levers.names.rent")} skills={[t("scarcity.skills.surge")]} />
    </div>
  );
}

export function CoverageRows() {
  const t = useTranslations("betty.accountVision");
  return (
    <RowList
      labels={[
        t("coverage.rows.digitalCore"),
        t("coverage.rows.industry"),
        t("coverage.rows.song"),
        t("coverage.rows.supplyChain"),
        t("coverage.rows.finance"),
        t("coverage.rows.talent"),
        t("coverage.rows.cyber"),
      ]}
    />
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

export function GraduateRows() {
  const t = useTranslations("betty.accountVision");
  return (
    <RowList
      labels={[
        t("graduates.rows.agentic"),
        t("graduates.rows.dataEngineering"),
        t("graduates.rows.digitalCore"),
        t("graduates.rows.cyber"),
        t("graduates.rows.industryDepth"),
        t("graduates.rows.seniorLeadership"),
        t("graduates.rows.analystPipeline"),
      ]}
    />
  );
}
