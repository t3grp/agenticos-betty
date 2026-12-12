import { Badge } from "@/components/ui/badge";
import type { HeldCopy } from "@/lib/betty/account-vision-held-copy";
import { getBettyTranslator } from "@/lib/betty/server-translations";
import {
  groupUpdatesByMonth,
  parseUpdateDate,
  type WhatsNewUpdate,
} from "@/lib/betty/whats-new-model";

const MONTH = new Intl.DateTimeFormat("en-SG", { month: "long", year: "numeric", timeZone: "UTC" });
const DAY = new Intl.DateTimeFormat("en-SG", { day: "numeric", month: "short", timeZone: "UTC" });

type Kind = "feature" | "fix" | "update";
/** A kind the feed does not name reads as an update. */
const KIND_VARIANT: Record<Kind, "default" | "success" | "secondary"> = {
  feature: "default",
  fix: "success",
  update: "secondary",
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
        <Badge variant={KIND_VARIANT[kindOf(update.kind)]}>{kindLabel}</Badge>
      </div>
      <h3 className="text-sm font-medium">{title}</h3>
      <p className="text-sm leading-relaxed whitespace-pre-line text-[var(--betty-text-muted)]">
        {body}
      </p>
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
  const t = await getBettyTranslator("betty.whatsNew");
  const months = groupUpdatesByMonth(updates);

  return (
    <section aria-label={t("title")} className="mx-auto grid w-full max-w-3xl min-w-0 gap-8">
      <header className="grid gap-2">
        <h1 className="text-xl font-semibold tracking-tight" data-tour="betty-whats-new">
          {t("title")}
        </h1>
        <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">{t("description")}</p>
        <p className="text-sm leading-relaxed text-[var(--betty-text-muted)]">
          {t("figures.gated")}
        </p>
      </header>
      {months.length === 0 ? (
        <p className="text-sm text-[var(--betty-text-muted)]">{t("empty")}</p>
      ) : null}
      {months.map((month) => {
        const label =
          month.key === null ? t("earlier") : MONTH.format(new Date(`${month.key}-01T00:00:00Z`));
        return (
          <section key={month.key ?? "earlier"} aria-label={label} className="grid gap-3">
            <h2 className="text-sm font-semibold">{label}</h2>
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
