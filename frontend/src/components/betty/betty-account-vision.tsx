import { useTranslations } from "next-intl";
import { createNavigation } from "next-intl/navigation";

import type { HeldCopy } from "@/lib/betty/account-vision-held-copy";
import type { AccountVisionRows } from "@/lib/betty/account-vision-rows";
import { routing } from "@/lib/locale-routing";
import { BettyAccountVisionSingaporeLive } from "./betty-account-vision-singapore-live";
import {
  AsiaOceaniaCoverage,
  GraduatesTable,
  LeversTable,
  ScarcityTable,
  Slide,
  SnapshotTable,
} from "./betty-account-vision-parts";

// The same locale-aware `Link` `@/lib/locale-navigation` exports, taken
// straight from next-intl: that module imports `next/navigation`'s `useRouter`
// at top level since the 1.111.0 rewrite, so a component rendered by a server
// page importing anything from it fails `next build`.
const { Link } = createNavigation(routing);

type Deck = "asia-oceania" | "singapore";

const DECK_LINK =
  "inline-flex items-center rounded-[6px] px-2.5 py-1 text-sm text-[var(--betty-text-muted)] pointer-coarse:min-h-11 " +
  "aria-[current=page]:bg-[var(--betty-surface)] aria-[current=page]:font-medium aria-[current=page]:text-[var(--betty-text)] aria-[current=page]:shadow-[var(--betty-shadow-card)]";

function DeckNav({ deck }: { deck: Deck }) {
  const t = useTranslations("betty.accountVision");
  return (
    <nav
      data-tour="betty-account-vision-deck"
      aria-label={t("deck.label")}
      className="flex w-fit gap-0.5 rounded-[10px] bg-[color-mix(in_srgb,var(--betty-text)_1%,transparent)] p-1"
    >
      <Link
        href="/apps/betty/account-vision"
        aria-current={deck === "asia-oceania" ? "page" : undefined}
        className={DECK_LINK}
      >
        {t("deck.asiaOceania")}
      </Link>
      <Link
        href="/apps/betty/account-vision?deck=singapore"
        aria-current={deck === "singapore" ? "page" : undefined}
        className={DECK_LINK}
      >
        {t("deck.singapore")}
      </Link>
    </nav>
  );
}

function AsiaOceaniaDeck({
  graduates,
  heldCopy,
}: {
  graduates: AccountVisionRows["graduates"];
  heldCopy: HeldCopy | null;
}) {
  const t = useTranslations("betty.accountVision");
  return (
    <>
      <Slide
        number={1}
        testId="betty-account-vision-snapshot"
        heading={t("snapshot.title")}
        subtitle={t("snapshot.subtitle")}
        source={t("snapshot.source")}
      >
        <SnapshotTable />
        <AsiaOceaniaCoverage />
      </Slide>
      <Slide
        number={2}
        testId="betty-account-vision-levers"
        heading={t("levers.title")}
        subtitle={t("levers.subtitle")}
        source={t("levers.source")}
      >
        <LeversTable />
      </Slide>
      <Slide
        number={3}
        testId="betty-account-vision-scarcity"
        heading={t("scarcity.title")}
        subtitle={t("scarcity.subtitle")}
        source={heldCopy?.["betty.accountVision.scarcity.source"] ?? t("scarcity.source")}
      >
        <ScarcityTable />
      </Slide>
      <Slide
        number={4}
        testId="betty-account-vision-graduates"
        heading={t("graduates.title")}
        subtitle={graduates?.subtitle}
        source={graduates?.source}
      >
        <GraduatesTable />
      </Slide>
    </>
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
  const tSingapore = useTranslations("betty.accountVisionSingapore");
  const namesHeld = deck === "singapore" && rows.singapore.mode === "aggregate";
  return (
    <article className="grid min-w-0 gap-4">
      {/* The toolbar shows the deck's name, so the page's own heading is for assistive tech only. */}
      <h1 className="sr-only">{t("title")}</h1>
      <div data-tour="betty-account-vision" className="grid gap-3">
        <DeckNav deck={deck} />
        <p
          data-testid="betty-account-vision-gated"
          className="text-[13px] leading-[18px] text-[var(--betty-text-muted)]"
        >
          {t("figures.gated")}
          {namesHeld ? <> {tSingapore("rowsHeld")}</> : null}
        </p>
      </div>
      {deck === "singapore" ? (
        <BettyAccountVisionSingaporeLive view={rows.singapore} />
      ) : (
        <AsiaOceaniaDeck graduates={rows.graduates} heldCopy={heldCopy} />
      )}
    </article>
  );
}
