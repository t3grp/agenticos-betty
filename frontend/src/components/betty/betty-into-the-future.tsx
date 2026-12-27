"use client";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/lib/locale-navigation";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useBettyFutureAction } from "@/hooks/use-betty-future-action";
import {
  FUTURE_ACTION_PANELS,
  FUTURE_ACTION_TABS,
  FUTURE_SKILLS_LENSES,
  type FutureActionPanel,
} from "@/lib/betty/future-action";
import { parseBettyScope } from "@/lib/betty/scope";

import { BettyPageSkeleton, BettyState } from "./betty-state";
import { BettyTabs } from "./betty-tabs";

const MODULE = "into-the-future";
type Lens = (typeof FUTURE_SKILLS_LENSES)[number] | "all";

/** The skill-lens picker the matrix panels carry in their heading, as betty-next's table filter. */
function LensFilter({ lens, onChange }: { lens: Lens; onChange: (lens: Lens) => void }) {
  const t = useTranslations("betty.futureAction");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="rounded-[10px] px-3 py-2 text-[13px] leading-[18px] font-medium hover:bg-[var(--betty-page)] pointer-coarse:min-h-11"
        >
          {lens === "all" ? t("skills.filter") : t(`lenses.${lens}`)}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="betty-section">
        <DropdownMenuLabel>{t("lenses.label")}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={lens} onValueChange={(next) => onChange(next as Lens)}>
          {(["all", ...FUTURE_SKILLS_LENSES] as const).map((option) => (
            <DropdownMenuRadioItem key={option} value={option}>
              {t(`lenses.${option}`)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SkillsPanel({
  panel,
  lens,
  onLensChange,
}: {
  panel: FutureActionPanel;
  lens: Lens;
  onLensChange: (lens: Lens) => void;
}) {
  const t = useTranslations("betty.futureAction");
  const held = panel.status === "gated";
  return (
    <article className="betty-panel">
      <header>
        <div className="min-w-0 flex-[1_1_192px]">
          <h2>{t(`panels.${panel.id}.title`)}</h2>
          <p className="betty-panel-description">{t(`panels.${panel.id}.description`)}</p>
        </div>
        {held ? null : <LensFilter lens={lens} onChange={onLensChange} />}
      </header>
      {held ? (
        <BettyState kind="planned" title={t("skills.planned")}>
          {t("skills.held")}
        </BettyState>
      ) : (
        <BettyState kind="empty" title={t("skills.notAvailable")}>
          {lens === "all"
            ? t("skills.empty")
            : t("skills.emptyLens", { lens: t(`lenses.${lens}`) })}
        </BettyState>
      )}
    </article>
  );
}

/**
 * Into the Future: the regional future-skills document, in five tabs. It has no import yet, so
 * the matrices read "Not available" and the two named-account tabs stay withheld. The document
 * covers the region, so the country and cluster filters do not change it.
 */
export function BettyIntoTheFuture() {
  const t = useTranslations("betty.futureAction");
  const search = useSearchParams();
  const query = useBettyFutureAction(MODULE, parseBettyScope(search));
  const tabs = FUTURE_ACTION_TABS[MODULE];
  const urlTab = search.get("tab");
  const [chosen, setChosen] = useState<string | null>(null);
  const [lastUrl, setLastUrl] = useState(urlTab);
  const [lens, setLens] = useState<Lens>("all");
  if (lastUrl !== urlTab) {
    setLastUrl(urlTab);
    setChosen(null);
  }
  const candidate = chosen ?? urlTab;
  const active = candidate && tabs.includes(candidate) ? candidate : tabs[0]!;
  function select(tab: string) {
    setChosen(tab);
    const params = new URLSearchParams(search.toString());
    params.set("tab", tab);
    window.history.replaceState(window.history.state, "", "?" + params.toString());
  }
  if (query.isPending) return <BettyPageSkeleton label={t(`loading.${MODULE}`)} panels={1} />;
  if (query.isError)
    return (
      <div className="betty-panel">
        <BettyState
          kind="error"
          title={t(`loadError.${MODULE}`)}
          onRetry={() => void query.refetch()}
        >
          {t("skills.retryNote")}
        </BettyState>
      </div>
    );
  return (
    <section className="grid min-w-0 gap-4">
      <ForesightDemoEntry />
      <header>
        <h1 className="text-2xl font-semibold">{t(`titles.${MODULE}`)}</h1>
        <p className="mt-2 max-w-2xl text-sm text-[var(--betty-text-muted)]">
          {t(`descriptions.${MODULE}`)}
        </p>
      </header>
      <BettyTabs
        label={t(`tabsLabel.${MODULE}`)}
        tabs={tabs.map((id) => ({ id, label: t(`tabs.${id}`) }))}
        value={active}
        onChange={select}
      />
      <div role="tabpanel" aria-label={t(`tabs.${active}`)} className="grid min-w-0 gap-4">
        {FUTURE_ACTION_PANELS[MODULE].filter((panel) => panel.tab === active).map((panel) => (
          <SkillsPanel key={panel.id} panel={panel} lens={lens} onLensChange={setLens} />
        ))}
      </div>
    </section>
  );
}

function ForesightDemoEntry() {
  const t = useTranslations("betty.foresightDemo");
  return (
    <section
      aria-labelledby="foresight-demo-entry-title"
      className="min-w-0 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id="foresight-demo-entry-title" className="font-semibold">
            {t("title")}
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-[var(--betty-text-muted)]">
            {t("description")}
          </p>
        </div>
        <Link
          href="/betty/foresight-demo"
          className="inline-flex min-h-9 items-center rounded-lg border border-[var(--betty-border)] px-4 text-sm font-medium"
        >
          {t("open")}
        </Link>
      </div>
    </section>
  );
}
