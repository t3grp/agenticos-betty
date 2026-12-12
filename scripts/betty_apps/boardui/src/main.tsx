import { createRoot } from "react-dom/client";
import { Badge } from "./components/badge";
import { ButtonLink } from "./components/button";
import { Surface } from "./components/surface";

function ErrorView({ message }) {
  return (
    <Surface variant="subtle" padding="md" role="alert" className="border-border-error-default bg-background-tertiary-error text-text-error-primary">
      <div className="flex items-start gap-3">
        <Badge color="neutral">Unavailable</Badge>
        <p className="m-0 text-body-regular">{message}</p>
      </div>
    </Surface>
  );
}

function PageIntro({ eyebrow, title, description, scope }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <p className="mb-1 text-caption-1-bold uppercase tracking-[0.14em] text-accent-700">{eyebrow}</p>
        <h2 className="m-0 text-title-1-bold text-text-primary">{title}</h2>
        <p className="mb-0 mt-1 text-body-regular text-text-secondary">{description}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {scope ? <Badge color="primary" className="px-2 py-1 text-caption-1-semibold">{scope}</Badge> : null}
        <ButtonLink href="/betty" variant="ghost" size="small" className="text-accent-700">Full dashboard ↗</ButtonLink>
      </div>
    </div>
  );
}

function CountCard({ label, value, hint, badge }) {
  return (
    <Surface padding="md" className="min-w-0">
      <div className="flex items-center justify-between gap-2">
        <dt className="text-caption-1-semibold text-text-secondary">{label}</dt>
        {badge ? <Badge color="neutral">{badge}</Badge> : null}
      </div>
      <dd className="mb-0 mt-3 break-words text-title-1-bold tabular-nums text-text-primary">{value}</dd>
      {hint ? <p className="mb-0 mt-1 text-caption-1-regular text-text-secondary">{hint}</p> : null}
    </Surface>
  );
}

function Overview({ data }) {
  const counts = data.counts;
  return (
    <div className="space-y-5">
      <PageIntro eyebrow="Betty dashboard" title="Overview" description={`Aggregate workforce scope for ${data.country}`} scope={`${data.country} · org-only pilot`} />
      <dl className="m-0 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <CountCard label="Source headcount" value={counts.source} hint="All source records" badge="Aggregate" />
        <CountCard label="In scope" value={counts.scoped} hint="Included in the dashboard" />
        <CountCard label="Excluded" value={counts.excluded} hint="Outside the selected scope" />
      </dl>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)]">
        <Surface padding="md" className="min-w-0">
          <h3 className="m-0 text-headline-semibold text-text-primary">Scope composition</h3>
          <p className="mb-4 mt-1 text-caption-1-regular text-text-secondary">Source, in-scope and excluded headcounts for the selected country.</p>
          <dl className="m-0 divide-y divide-border-table">
            {[
              ["Source headcount", counts.source],
              ["In scope", counts.scoped],
              ["Excluded", counts.excluded],
            ].map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-4 py-3">
                <dt className="text-body-medium text-text-primary">{label}</dt>
                <dd className="m-0 text-body-bold tabular-nums text-text-primary">{value}</dd>
              </div>
            ))}
          </dl>
        </Surface>
        <Surface variant="subtle" padding="md" className="min-w-0">
          <div className="flex items-start gap-3">
            <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-status-lime-background text-status-lime-text">✓</span>
            <div>
              <h3 className="m-0 text-headline-semibold text-text-primary">Privacy protection active</h3>
              <p className="mb-0 mt-2 text-body-regular text-text-secondary">Small counts are withheld across related headcount fields and composition tables. This view uses aggregate summaries.</p>
            </div>
          </div>
        </Surface>
      </div>
      <p className="m-0 text-caption-1-regular text-text-secondary">{data.footer}</p>
    </div>
  );
}

function DataTable({ columns, rows, emptyMessage }) {
  return (
    <div className="max-w-full overflow-x-auto rounded-lg border border-border-button-default">
      <table className="w-full min-w-[520px] border-collapse text-left">
        <thead className="bg-background-secondary-default">
          <tr>{columns.map((column) => <th key={column.key || column.label} scope="col" className="whitespace-nowrap border-b border-border-table px-3 py-2 text-caption-1-semibold text-text-secondary">{column.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.length ? rows.map((row, rowIndex) => (
            <tr key={row.key || rowIndex} className="border-b border-border-table last:border-0 hover:bg-background-primary-hover">
              {row.cells.map((cell, index) => (
                <td key={`${rowIndex}-${index}`} className={`px-3 py-2 text-body-regular text-text-primary ${columns[index].numeric ? "text-right tabular-nums" : ""}`}>
                  {columns[index].badge ? <Badge color="neutral">{cell}</Badge> : cell}
                </td>
              ))}
            </tr>
          )) : (
            <tr><td colSpan={columns.length} className="px-3 py-4 text-body-regular text-text-secondary">{emptyMessage}</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function LinkPanel({ title, rows, total, otherLabel, otherValue }) {
  const columns = [
    { label: title.startsWith("Group") ? "Group" : "Job family" },
    { label: title.startsWith("Group") ? "Job family" : "Job profile" },
    { label: "People", numeric: true },
  ];
  const tableRows = rows.map((row, index) => ({ key: `${row.source}-${row.target}-${index}`, cells: [row.source, row.target, row.count] }));
  return (
    <Surface padding="md" className="min-w-0">
      <h3 className="mb-3 mt-0 text-headline-semibold text-text-primary">{title}</h3>
      <DataTable columns={columns} rows={tableRows} emptyMessage="No links in this zero-count slice." />
      <div className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-1 text-caption-1-regular text-text-secondary">
        <span>{otherLabel}: <strong className="font-semibold text-text-primary">{otherValue}</strong></span>
        <span>Slice total: <strong className="font-semibold text-text-primary">{total}</strong></span>
      </div>
    </Surface>
  );
}

function Landscape({ data }) {
  return (
    <div className="space-y-5">
      <PageIntro eyebrow="Workforce picture" title="Talent Landscape" description="Country workforce and job-family structure" scope={`${data.countryName} · ${data.sectorName}`} />
      <p className="m-0 text-caption-1-regular text-text-secondary">Scope: {data.countryName} · {data.sectorName}. Counts are read within this exact source slice.</p>
      <section aria-labelledby="metric-heading">
        <h3 id="metric-heading" className="mb-3 mt-0 text-headline-semibold text-text-primary">Source metrics</h3>
        <dl className="m-0 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
          {data.metrics.map((metric) => <CountCard key={metric.label} label={metric.label} value={metric.count} />)}
        </dl>
      </section>
      <section aria-labelledby="family-heading" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div><h3 id="family-heading" className="m-0 text-headline-semibold text-text-primary">Job-family structure</h3><p className="mb-0 mt-1 text-caption-1-regular text-text-secondary">{data.partial ? "Partial source slice" : "Complete source slice"}</p></div>
          <Badge color="neutral">{data.total} people in this slice</Badge>
        </div>
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          <LinkPanel title="Group → job family" rows={data.groupLinks} total={data.total} otherLabel="People in Other groups" otherValue={data.otherGroup} />
          <LinkPanel title="Job family → profile" rows={data.profileLinks} total={data.total} otherLabel="People in Other profiles" otherValue={data.otherProfile} />
        </div>
        <p className="m-0 text-caption-1-regular text-text-secondary">People in Other families: <strong className="font-semibold text-text-primary">{data.otherFamily}</strong></p>
      </section>
      <section aria-labelledby="composition-heading">
        <h3 id="composition-heading" className="mb-3 mt-0 text-headline-semibold text-text-primary">Workforce composition</h3>
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {data.composition.map((section) => (
            <Surface key={section.key} padding="md" className="min-w-0">
              <h4 className="mb-1 mt-0 text-body-bold text-text-primary">{section.title}</h4>
              {section.note ? <p className="mb-3 mt-0 text-caption-1-regular text-text-secondary">{section.note}</p> : <div className="mb-3" />}
              <DataTable columns={section.columns.map((column) => ({ label: column.label, numeric: column.format === "count" || column.format === "share" }))} rows={section.rows.map((cells, index) => ({ key: `${section.key}-${index}`, cells }))} emptyMessage="No rows in this source section." />
            </Surface>
          ))}
        </div>
      </section>
    </div>
  );
}

function SourceTable({ title, note, columns, rows }) {
  return (
    <section className="space-y-3" aria-label={title}>
      <div>
        <h3 className="m-0 text-headline-semibold text-text-primary">{title}</h3>
        {note ? <p className="mb-0 mt-1 text-caption-1-regular text-text-secondary">{note}</p> : null}
      </div>
      <DataTable columns={columns} rows={rows} emptyMessage="No source-family rows are available." />
    </section>
  );
}

function DataSources({ data }) {
  return (
    <div className="space-y-5">
      <PageIntro eyebrow="Organization-wide" title="Data Sources & Freshness" description="All countries and sectors · aggregate source-family summaries only" scope="Aggregate only" />
      <Surface padding="md" className="space-y-6">
        <SourceTable title="Data quality by source family" columns={data.quality.columns} rows={data.quality.rows} />
        <SourceTable title="Source freshness" note="Only recorded dates are shown. Missing dates are not filled with the current time." columns={data.freshness.columns} rows={data.freshness.rows} />
      </Surface>
    </div>
  );
}

function AppView({ viewId, data }) {
  if (data.state === "loading") return <Surface padding="md" role="status" className="text-body-regular text-text-secondary">Loading aggregate data…</Surface>;
  if (data.state === "error") return <ErrorView message={data.message} />;
  if (viewId === "m1") return <Overview data={data} />;
  if (viewId === "landscape") return <Landscape data={data} />;
  return <DataSources data={data} />;
}

const roots = new WeakMap();
window.BettyBoardUI = {
  render(host, viewId, data) {
    let root = roots.get(host);
    if (!root) {
      root = createRoot(host);
      roots.set(host, root);
    }
    root.render(<AppView viewId={viewId} data={data} />);
  },
  unmount(host) {
    const root = roots.get(host);
    if (root) {
      root.unmount();
      roots.delete(host);
    }
  },
};
