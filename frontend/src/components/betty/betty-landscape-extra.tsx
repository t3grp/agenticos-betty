"use client";

import { useTranslations } from "next-intl";
import { ResponsiveContainer, Treemap } from "recharts";
import type { LandscapeData, LandscapePoint } from "@/lib/betty/landscape";

const CARD = "min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5";
const counts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export function LandscapeHero({
  data,
  tab,
  country,
}: {
  data: LandscapeData;
  tab: string;
  country: string;
}) {
  const t = useTranslations("betty.landscape");
  const career = data.panels.career ?? [];
  const complete =
    career.length > 0 && career.every((row) => row.count !== null && !row.withheld && !row.pooled);
  const total = complete ? career.reduce((sum, row) => sum + row.count!, 0) : 0;
  const managers = career.find((row) => /^manager$/i.test(row.label))?.count;
  const consultants = career.find((row) => /^consultant$/i.test(row.label))?.count;
  const depth = managers != null && consultants != null ? managers + consultants : null;
  const widest = [...career]
    .filter((row) => row.count !== null && !/unknown|unclassified|unmapped/i.test(row.label))
    .sort((a, b) => b.count! - a.count!)[0];
  const leadership =
    complete && career.some((row) => /md|director/i.test(row.label))
      ? career
          .filter((row) => /md|director/i.test(row.label))
          .reduce((sum, row) => sum + row.count!, 0)
      : null;
  const workforce = data.panels.workforce ?? [];
  const split = workforce.length > 1 && workforce.every((row) => row.percent !== null);
  const hasTenure = Boolean(data.panels.tenure?.length);
  const hasSpan = Boolean(data.panels.managerSpan?.length);
  let title = t("hero.shapeUnavailable", { country });
  let copy = t("hero.shapeCopyUnavailable", { country });
  if (tab === "shape" && complete && total > 0 && depth !== null) {
    title =
      depth !== null && depth > 0
        ? t("hero.shape", { country, share: Math.round((depth / total) * 100) })
        : t("hero.shapeNoMiddle", { country });
    if (widest)
      copy = t("hero.shapeCopy", {
        country,
        count: counts.format(total),
        level: widest.label,
        share: Math.round((widest.count! / total) * 100),
      });
  }
  if (tab === "organization") {
    title = t(split ? "hero.mixSplit" : "hero.mix", { country });
    copy = t("hero.mixCopy");
  }
  if (tab === "risk") {
    title = t(
      hasTenure && hasSpan
        ? "hero.riskBoth"
        : hasTenure
          ? "hero.riskTenure"
          : hasSpan
            ? "hero.riskSpan"
            : "hero.riskUnavailable",
      { country },
    );
    copy = t("hero.riskCopy");
  }
  const top = (key: string) =>
    [...(data.panels[key] ?? [])]
      .filter((row) => row.count !== null && !row.withheld)
      .sort((a, b) => (b.percent ?? b.count!) - (a.percent ?? a.count!))[0];
  const shareText = (row: LandscapePoint | undefined) =>
    row?.percent != null && !row.withheld
      ? row.label + " " + percent.format(row.percent) + "%"
      : t("unavailable");
  const early = data.panels.tenure?.find((row) => /<\s*2|under\s*2|0-2/i.test(row.label));
  const span = top("managerSpan");
  const stats =
    tab === "organization"
      ? [
          [
            t("hero.coreCapacity"),
            shareText(data.panels.workforce?.find((row) => /employee|full.time/i.test(row.label))),
          ],
          [t("hero.partner"), shareText(top("partner"))],
          [t("hero.talentShape"), shareText(top("employeeType"))],
        ]
      : tab === "risk"
        ? [
            [t("hero.earlyTenure"), shareText(early)],
            [t("hero.tenureShelf"), shareText(top("tenure"))],
            [
              t("hero.managerSpan"),
              span?.count != null
                ? counts.format(span.count) + " \u00b7 " + span.label
                : t("unavailable"),
            ],
          ]
        : [];
  return (
    <header className={CARD}>
      <p className="mb-2 text-xs font-semibold text-[var(--betty-text-muted)] uppercase">
        {t("title")}
      </p>
      <h1
        id="betty-landscape-title"
        className="max-w-4xl text-2xl font-semibold tracking-tight md:text-3xl"
      >
        {title}
      </h1>
      <p className="mt-3 max-w-4xl text-sm leading-relaxed text-[var(--betty-text-muted)]">
        {copy}
      </p>
      {stats.length > 0 && (
        <dl className="mt-5 grid gap-4 sm:grid-cols-3">
          {stats.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-[var(--betty-text-muted)]">{label}</dt>
              <dd className="mt-1 text-lg font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {tab === "shape" && (
        <dl className="mt-5 grid grid-cols-2 gap-4">
          <div>
            <dt className="text-xs text-[var(--betty-text-muted)]">{t("hero.diamondDepth")}</dt>
            <dd className="mt-1 text-xl font-semibold">
              {depth === null ? t("hidden") : counts.format(depth)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--betty-text-muted)]">{t("hero.leadershipShare")}</dt>
            <dd className="mt-1 text-xl font-semibold">
              {leadership === null || !total
                ? t("hidden")
                : percent.format((leadership / total) * 100) + "%"}
            </dd>
          </div>
        </dl>
      )}
    </header>
  );
}

type Tile = {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  depth?: number;
  name?: string;
  change?: unknown;
};
function DemandTile({ x = 0, y = 0, width = 0, height = 0, depth, name = "", change }: Tile) {
  if (depth !== 1) return <g />;
  const fill =
    typeof change !== "number" ? "var(--betty-series-1)" : change < 0 ? "#be3455" : "#168777";
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        fill={fill}
        stroke="var(--betty-surface)"
        strokeWidth={3}
      />
      <title>{name}</title>
      {width > 85 && height > 35 && (
        <text x={x + 10} y={y + 22} fill="white" fontSize={12}>
          {name.slice(0, Math.max(8, Math.floor(width / 7) - 2))}
        </text>
      )}
    </g>
  );
}

export function LandscapeRoleDemand({ rows }: { rows: LandscapeData["roleDemand"] }) {
  const t = useTranslations("betty.landscape");
  const visible = rows.filter((row) => row.count !== null && !row.withheld);
  const trend = visible.some((row) => row.change !== null);
  return (
    <article className={CARD + " md:col-span-2"}>
      <h2 className="font-semibold">{t("panels.roleDemand")}</h2>
      <p className="mt-2 text-xs text-[var(--betty-text-muted)]">
        {t(trend ? "roleTrendNote" : "roleSnapshotNote")}
      </p>
      {visible.length > 0 && (
        <div className="mt-4 hidden h-96 md:block" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <Treemap
              data={visible.map((row) => ({
                name: row.label,
                value: row.count,
                change: row.change,
              }))}
              dataKey="value"
              nameKey="name"
              isAnimationActive={false}
              content={<DemandTile />}
            />
          </ResponsiveContainer>
        </div>
      )}
      <table className="mt-4 w-full text-sm">
        <caption className="sr-only">{t("panels.roleDemand")}</caption>
        <thead>
          <tr>
            <th scope="col" className="py-2 text-left">
              {t("role")}
            </th>
            <th scope="col" className="text-right">
              {t("postings")}
            </th>
            <th scope="col" className="text-right">
              {t("change")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={row.label + index}
              className={
                "border-t border-[var(--betty-border)]" +
                (index >= 10 ? " hidden md:table-row" : "")
              }
            >
              <th scope="row" className="py-3 pr-3 text-left font-normal">
                {row.label}
              </th>
              <td className="text-right tabular-nums">
                {row.count === null
                  ? t(row.withheld ? "hidden" : "suppressed")
                  : counts.format(row.count)}
              </td>
              <td className="text-right tabular-nums">
                {row.change === null
                  ? t(row.status === "snapshot" ? "unavailable" : "hidden")
                  : (row.change > 0 ? "+" : "") + percent.format(row.change) + "%"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows[0] && (
        <p className="mt-3 text-xs text-[var(--betty-text-muted)]">
          {t("roleWindow", { start: rows[0].start, end: rows[0].end })}
        </p>
      )}
    </article>
  );
}

function CountList({ title, rows }: { title: string; rows: LandscapePoint[] }) {
  const t = useTranslations("betty.landscape");
  return (
    <div className="min-w-0">
      <h3 className="mb-3 text-sm font-semibold">{title}</h3>
      <dl className="grid gap-3">
        {rows.map((row, index) => (
          <div
            key={row.label + index}
            className="flex justify-between gap-4 border-t border-[var(--betty-border)] pt-3 text-sm"
          >
            <dt>{row.label}</dt>
            <dd className="tabular-nums">
              {row.count === null
                ? t(row.withheld ? "hidden" : "suppressed")
                : counts.format(row.count)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function LandscapeContractorPanel({
  data,
  country,
}: {
  data: NonNullable<LandscapeData["contractor"]>;
  country: string;
}) {
  const t = useTranslations("betty.landscape");
  const share =
    data.total !== null &&
    data.ending90 !== null &&
    data.total >= data.ending90 &&
    data.total - data.ending90 >= 5
      ? (data.ending90 / data.total) * 100
      : null;
  return (
    <article className={CARD + " md:col-span-2"}>
      <h2 className="font-semibold">{t("contractor.title")}</h2>
      <p className="mt-2 text-xs text-[var(--betty-text-muted)]">
        {t("contractor.note", { country, date: data.asOf })}
      </p>
      <dl className="my-5 grid grid-cols-2 gap-4">
        <div>
          <dt className="text-xs">{t("contractor.active")}</dt>
          <dd className="mt-1 text-2xl font-semibold">
            {data.total === null ? t("hidden") : counts.format(data.total)}
          </dd>
        </div>
        <div>
          <dt className="text-xs">{t("contractor.ending90")}</dt>
          <dd className="mt-1 text-2xl font-semibold">
            {data.ending90 === null ? t("hidden") : counts.format(data.ending90)}
          </dd>
          {share !== null && (
            <p className="mt-1 text-xs">
              {t("contractor.share", { share: percent.format(share) })}
            </p>
          )}
        </div>
      </dl>
      <div className="grid gap-6 md:grid-cols-2">
        <CountList title={t("contractor.services")} rows={data.serviceGroups} />
        <CountList title={t("contractor.timing")} rows={data.endBands} />
      </div>
    </article>
  );
}

export function LandscapeContent({
  rows,
  country,
}: {
  rows: LandscapeData["content"];
  country: string;
}) {
  const t = useTranslations("betty.landscape");
  return (
    <article className={CARD + " md:col-span-2"}>
      <h2 className="mb-4 font-semibold">{t("content.title")}</h2>
      <table className="w-full text-sm">
        <caption className="sr-only">{t("content.note", { country })}</caption>
        <thead>
          <tr>
            <th scope="col" className="py-2 text-left">
              {t("content.metric")}
            </th>
            <th scope="col" className="px-2 text-right">
              {t("content.rows")}
            </th>
            <th scope="col" className="px-2 text-right">
              {t("content.people")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.metric} className="border-t border-[var(--betty-border)]">
              <th scope="row" className="py-3 text-left font-normal">
                {row.metric === "person_skills" || row.metric === "learning_enrolments"
                  ? t("metrics." + row.metric)
                  : row.metric}
              </th>
              <td className="px-2 text-right tabular-nums">
                {row.count === null
                  ? t(row.withheld ? "hidden" : "suppressed")
                  : counts.format(row.count)}
              </td>
              <td className="px-2 text-right tabular-nums">
                {row.people === null ? t("hidden") : counts.format(row.people)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-[var(--betty-text-muted)]">
        {t("content.note", { country })}
      </p>
    </article>
  );
}

export function LandscapeSupplement({ data }: { data: LandscapeData }) {
  const t = useTranslations("betty.landscape");
  const fte = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
  return (
    <>
      {data.atp.length > 0 && (
        <article className={CARD + " md:col-span-2"}>
          <h2 className="font-semibold">{t("atp.title")}</h2>
          <p className="mt-2 text-xs text-[var(--betty-text-muted)]">{t("atp.note")}</p>
          <table className="mt-4 w-full text-sm">
            <thead>
              <tr>
                <th scope="col" className="py-2 text-left">
                  {t("category")}
                </th>
                {["FY25", "FY26", "FY27"].map((fy) => (
                  <th key={fy} scope="col" className="text-right">
                    {fy}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.atp.map((row) => (
                <tr key={row.label} className="border-t border-[var(--betty-border)]">
                  <th scope="row" className="py-3 text-left font-normal">
                    {row.label}
                  </th>
                  {[row.fy25, row.fy26, row.fy27].map((value, index) => (
                    <td key={index} className="text-right tabular-nums">
                      {value === null ? t("hidden") : fte.format(value)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </article>
      )}
      {data.comparison.length > 0 && (
        <article className={CARD + " md:col-span-2"}>
          <h2 className="font-semibold">{t("comparison.title")}</h2>
          <table className="mt-4 w-full text-sm">
            <thead>
              <tr>
                <th scope="col" className="py-2 text-left">
                  {t("category")}
                </th>
                <th scope="col" className="text-right">
                  {t("comparison.supply")}
                </th>
                <th scope="col" className="text-right">
                  {t("comparison.demand")}
                </th>
              </tr>
            </thead>
            <tbody>
              {data.comparison.map((row) => (
                <tr key={row.label} className="border-t border-[var(--betty-border)]">
                  <th scope="row" className="py-3 text-left font-normal">
                    {row.label}
                  </th>
                  <td className="text-right tabular-nums">
                    {row.supply === null ? t("hidden") : counts.format(row.supply)}
                  </td>
                  <td className="text-right tabular-nums">
                    {row.demand === null ? t("hidden") : counts.format(row.demand)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </article>
      )}
    </>
  );
}

export function LandscapeMdRatio({ rows }: { rows: LandscapePoint[] }) {
  const t = useTranslations("betty.landscape");
  const complete =
    rows.length > 0 &&
    rows.every(
      (row) =>
        row.count !== null &&
        row.mdCount != null &&
        row.nonMdCount != null &&
        !row.withheld &&
        !row.pooled,
    );
  const md = complete ? rows.reduce((sum, row) => sum + row.mdCount!, 0) : null;
  const total = complete ? rows.reduce((sum, row) => sum + row.count!, 0) : null;
  const ratio = md && complete ? rows.reduce((sum, row) => sum + row.nonMdCount!, 0) / md : null;
  const sorted = [...rows].sort((a, b) => (a.value ?? Infinity) - (b.value ?? Infinity));
  const maximum = Math.max(
    1,
    ratio ?? 0,
    ...rows.map((row) => (row.withheld || row.count === null ? 0 : (row.value ?? 0))),
  );
  const display = (value: number | null | undefined) =>
    value == null
      ? t("hidden")
      : "1 : " + new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value);
  return (
    <article className={CARD}>
      <h2 className="mb-4 font-semibold">{t("panels.mdRatio")}</h2>
      <p className="mb-3 text-xs text-[var(--betty-text-muted)]">{t("countryDiagnostics")}</p>
      <dl className="mb-5 grid grid-cols-3 gap-3">
        <div>
          <dt className="text-xs">{t("md.directors")}</dt>
          <dd className="mt-1 text-lg font-semibold">
            {md === null ? t("hidden") : counts.format(md)}
          </dd>
        </div>
        <div>
          <dt className="text-xs">{t("count")}</dt>
          <dd className="mt-1 text-lg font-semibold">
            {total === null ? t("hidden") : counts.format(total)}
          </dd>
        </div>
        <div>
          <dt className="text-xs">{t("md.average")}</dt>
          <dd className="mt-1 text-lg font-semibold">{display(ratio)}</dd>
        </div>
      </dl>
      <table className="w-full text-sm">
        <caption className="sr-only">{t("panels.mdRatio")}</caption>
        <thead>
          <tr>
            <th scope="col" className="pb-3 text-left">
              {t("category")}
            </th>
            <th scope="col" className="pb-3 text-right">
              {t("ratio")}
            </th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((row, index) => (
            <tr key={row.label + index} className="border-t border-[var(--betty-border)]">
              <th scope="row" className="py-3 pr-4 text-left font-normal">
                {row.label}
                {row.value != null && row.count !== null && !row.withheld && (
                  <span
                    aria-hidden="true"
                    className="mt-2 block h-1 rounded bg-[var(--betty-border)]"
                  >
                    <span
                      className="block h-full rounded bg-[var(--betty-series-1)]"
                      style={{ width: (row.value / maximum) * 100 + "%" }}
                    />
                  </span>
                )}
              </th>
              <td className="py-3 text-right align-top tabular-nums">
                {display(row.count === null || row.withheld ? null : row.value)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {ratio !== null && (
        <p className="mt-3 text-xs text-[var(--betty-text-muted)]">
          {t("md.benchmark", { ratio: display(ratio) })}
        </p>
      )}
      {ratio !== null && (
        <ul className="mt-3 grid gap-2 text-xs">
          {sorted
            .filter(
              (row) =>
                row.value != null && row.count !== null && !row.withheld && row.mdCount != null,
            )
            .map((row) => (
              <li key={row.label}>
                {t(
                  row.value! <= ratio
                    ? "md.low"
                    : row.value! <= ratio * 1.3
                      ? "md.medium"
                      : "md.high",
                )}
                {": " +
                  row.label +
                  " (" +
                  counts.format(row.mdCount!) +
                  " / " +
                  counts.format(row.count!) +
                  ")"}
              </li>
            ))}
        </ul>
      )}
    </article>
  );
}
