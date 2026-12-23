import { useTranslations } from "next-intl";
import { createNavigation } from "next-intl/navigation";
import type { ReactNode } from "react";

import type { HeldCopy } from "@/lib/betty/account-vision-held-copy";
import type { AccountVisionRows } from "@/lib/betty/account-vision-rows";
import { routing } from "@/lib/locale-routing";
import { BettyAccountVisionSingaporeLive } from "./betty-account-vision-singapore-live";
import {
  CoverageBands,
  CoverageRows,
  GraduateRows,
  LeverNames,
  LeversHeader,
  ScarcityGroups,
  SnapshotRows,
} from "./betty-account-vision-parts";

// The same locale-aware `Link` `@/lib/locale-navigation` exports, taken
// straight from next-intl: that module imports `next/navigation`'s `useRouter`
// at top level since the 1.111.0 rewrite, so a component rendered by a server
// page importing anything from it fails `next build`.
const { Link } = createNavigation(routing);

type PanelProps = {
  testId: string;
  heading: string;
  subtitle?: string;
  source?: string;
  children?: ReactNode;
};

function Panel({ testId, heading, subtitle, source, children }: PanelProps) {
  const t = useTranslations("betty.accountVision");
  return (
    <section
      data-testid={testId}
      className="grid min-w-0 gap-3 rounded-lg border border-[var(--betty-border)] bg-[var(--betty-surface)] p-4"
    >
      <h2 className="text-base font-semibold text-[var(--betty-text)]">{heading}</h2>
      {subtitle ? <p className="text-sm text-[var(--betty-text-muted)]">{subtitle}</p> : null}
      {children}
      <p className="text-[var(--betty-text-muted)]">{t("figures.gated")}</p>
      {source ? <p className="text-xs text-[var(--betty-text-muted)]">{source}</p> : null}
    </section>
  );
}

function GatedFigures() {
  const t = useTranslations("betty.accountVision");
  return (
    <section
      data-testid="betty-account-vision-gated"
      className="grid gap-2 rounded-lg border border-[var(--betty-border)] bg-[var(--betty-surface)] p-4"
    >
      <h2 className="text-base font-semibold text-[var(--betty-text)]">{t("figures.title")}</h2>
      <p className="text-[var(--betty-text-muted)]">{t("figures.gated")}</p>
    </section>
  );
}

type Deck = "asia-oceania" | "singapore";

function DeckNav({ deck }: { deck: Deck }) {
  const t = useTranslations("betty.accountVision");
  return (
    <nav
      data-tour="betty-account-vision-deck"
      aria-label={t("deck.label")}
      className="flex flex-wrap gap-4 text-sm"
    >
      <Link
        href="/apps/betty/account-vision"
        aria-current={deck === "asia-oceania" ? "page" : undefined}
        className="underline aria-[current=page]:font-semibold"
      >
        {t("deck.asiaOceania")}
      </Link>
      <Link
        href="/apps/betty/account-vision?deck=singapore"
        aria-current={deck === "singapore" ? "page" : undefined}
        className="underline aria-[current=page]:font-semibold"
      >
        {t("deck.singapore")}
      </Link>
    </nav>
  );
}

export function BettyAccountVision({
  deck = "asia-oceania",
  rows,
  heldCopy,
}: {
  deck?: Deck;
  rows: AccountVisionRows;
  heldCopy: HeldCopy | null;
}) {
  const t = useTranslations("betty.accountVision");
  return (
    <article className="grid min-w-0 gap-4">
      <h1
        data-tour="betty-account-vision"
        className="text-2xl font-semibold text-[var(--betty-text)]"
      >
        {t("title")}
      </h1>
      <DeckNav deck={deck} />
      {deck === "singapore" ? (
        <BettyAccountVisionSingaporeLive view={rows.singapore} />
      ) : (
        <>
          <GatedFigures />
          <Panel
            testId="betty-account-vision-snapshot"
            heading={t("snapshot.title")}
            subtitle={t("snapshot.subtitle")}
            source={t("snapshot.source")}
          >
            <SnapshotRows />
          </Panel>
          <Panel
            testId="betty-account-vision-levers"
            heading={t("levers.title")}
            subtitle={t("levers.subtitle")}
            source={t("levers.source")}
          >
            <LeversHeader />
            <LeverNames />
          </Panel>
          <Panel
            testId="betty-account-vision-scarcity"
            heading={t("scarcity.title")}
            subtitle={t("scarcity.subtitle")}
            source={heldCopy?.["betty.accountVision.scarcity.source"] ?? t("scarcity.source")}
          >
            <ScarcityGroups />
          </Panel>
          <Panel
            testId="betty-account-vision-coverage"
            heading={t("coverage.heading")}
            subtitle={t("coverage.subtitle")}
          >
            <CoverageRows />
            <CoverageBands />
          </Panel>
          <Panel
            testId="betty-account-vision-graduates"
            heading={t("graduates.title")}
            subtitle={rows.graduates?.subtitle}
            source={rows.graduates?.source}
          >
            <GraduateRows />
          </Panel>
        </>
      )}
    </article>
  );
}
