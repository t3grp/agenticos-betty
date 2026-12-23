import { useTranslations } from "next-intl";
import { createNavigation } from "next-intl/navigation";

import { bettyModulePath } from "@/lib/betty/modules";
import { routing } from "@/lib/locale-routing";

import { BuiltSection } from "./betty-architecture-built";
import { Panel } from "./betty-architecture-parts";
import { ChallengesSection, JoinedSection, ProblemSection } from "./betty-architecture-sections";
import styles from "./betty-architecture.module.css";

// The `Link` that `@/lib/locale-navigation` exports, taken straight from
// next-intl: that module needs a client hook, so a Server Component importing it
// fails `next build`.
const { Link } = createNavigation(routing);

export function BettyArchitecture() {
  const t = useTranslations("betty.architecture");
  return (
    <article className={`${styles.architecturePage} ${styles.aboutBetty}`}>
      <section id="hero" aria-label={t("overview")} className={styles.section}>
        <Panel className={styles.hero}>
          <p className={styles.eyebrow}>{t("eyebrow")}</p>
          <h1 data-tour="betty-architecture" className={styles.heroTitle}>
            {t.rich("heroTitle", {
              accent: (chunks) => <span className={styles.accent}>{chunks}</span>,
            })}
          </h1>
          <p className={styles.crystalNote}>{t("heroNote")}</p>
          <p className={styles.lede}>
            {t.rich("lede", {
              b: (chunks) => <strong className={styles.accent}>{chunks}</strong>,
            })}
          </p>
          <p className={styles.sectionSub}>{t("heroDetail")}</p>
          <div className={styles.actions}>
            <Link className={styles.action} href={`${bettyModulePath("data-flow")}?view=guided`}>
              {t("takeTour")}
            </Link>
            <Link
              className={`${styles.action} ${styles.secondary}`}
              href={`${bettyModulePath("data-flow")}?view=three`}
            >
              {t("exploreModel")}
            </Link>
          </div>
        </Panel>
      </section>
      <ChallengesSection />
      <JoinedSection />
      <ProblemSection />
      <BuiltSection />
      <footer className={styles.footer}>
        <span>{t("footer")}</span>
      </footer>
    </article>
  );
}
