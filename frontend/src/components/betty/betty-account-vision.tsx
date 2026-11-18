import { useTranslations } from "next-intl";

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

export function BettyAccountVision() {
  const t = useTranslations("betty.accountVision");
  return (
    <article className="grid min-w-0 gap-4">
      <h1
        data-tour="betty-account-vision"
        className="text-2xl font-semibold text-[var(--betty-text)]"
      >
        {t("title")}
      </h1>
      <GatedFigures />
    </article>
  );
}
