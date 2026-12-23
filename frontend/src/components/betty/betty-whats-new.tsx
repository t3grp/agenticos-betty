import { getTranslations } from "next-intl/server";

import type { HeldCopy } from "@/lib/betty/account-vision-held-copy";
import {
  groupUpdatesByMonth,
  parseUpdateDate,
  type WhatsNewUpdate,
} from "@/lib/betty/whats-new-model";

const MONTH = new Intl.DateTimeFormat("en-SG", { month: "long", year: "numeric", timeZone: "UTC" });
const DAY = new Intl.DateTimeFormat("en-SG", { day: "numeric", month: "short", timeZone: "UTC" });

type Kind = "feature" | "fix" | "update";
/** A kind the feed does not name reads as an update. */
const KIND_TONE: Record<Kind, "brand" | "good" | undefined> = {
  feature: "brand",
  fix: "good",
  update: undefined,
};

function kindOf(kind: string): Kind {
  return kind === "feature" || kind === "fix" ? kind : "update";
}

function UpdateItem({
  update,
  kindLabel,
  title,
  body,
}: {
  update: WhatsNewUpdate;
  kindLabel: string;
  title: string;
  body: string;
}) {
  const day = parseUpdateDate(update.date);
  return (
    <li className="grid min-w-0 gap-1 border-b border-[var(--betty-border)] py-4 last:border-b-0">
      <div className="flex flex-wrap items-center gap-2">
        {day ? (
          <time
            dateTime={update.date}
            className="text-xs font-medium text-[var(--betty-text-muted)]"
          >
            {DAY.format(day)}
          </time>
        ) : null}
        <span className="betty-chip" data-tone={KIND_TONE[kindOf(update.kind)]}>
          {kindLabel}
        </span>
      </div>
      <h3 className="text-sm font-medium">{title}</h3>
      <p className="text-sm whitespace-pre-line text-[var(--betty-text-muted)]">{body}</p>
    </li>
  );
}

export async function BettyWhatsNew({
  updates,
  heldCopy,
}: {
  updates: readonly WhatsNewUpdate[];
  heldCopy: HeldCopy | null;
}) {
  const t = await getTranslations("betty.whatsNew");
  const months = groupUpdatesByMonth(updates);

  return (
    <section aria-label={t("title")} className="mx-auto grid w-full max-w-3xl min-w-0 gap-8 p-6">
      <header className="grid gap-2">
        <h1 className="text-2xl font-semibold" data-tour="betty-whats-new">
          {t("title")}
        </h1>
        <p className="text-sm text-[var(--betty-text-muted)]">{t("description")}</p>
        <p className="text-sm text-[var(--betty-text-muted)]">{t("figures.gated")}</p>
      </header>
      {months.length === 0 ? (
        <p className="text-sm text-[var(--betty-text-muted)]">{t("empty")}</p>
      ) : null}
      {months.map((month) => {
        const label =
          month.key === null ? t("earlier") : MONTH.format(new Date(`${month.key}-01T00:00:00Z`));
        return (
          <section key={month.key ?? "earlier"} aria-label={label} className="grid min-w-0 gap-2">
            <h2 className="border-b border-[var(--betty-border)] pt-0.5 pb-2 text-xs font-semibold text-[var(--betty-text-muted)]">
              {label}
            </h2>
            <ol className="m-0 grid list-none p-0">
              {month.updates.map((update) => (
                <UpdateItem
                  key={update.id}
                  update={update}
                  kindLabel={t(`kind.${kindOf(update.kind)}`)}
                  title={t(`updates.${update.id}.title`)}
                  body={
                    heldCopy?.[`betty.whatsNew.updates.${update.id}.body`] ??
                    t(`updates.${update.id}.body`)
                  }
                />
              ))}
            </ol>
          </section>
        );
      })}
    </section>
  );
}
