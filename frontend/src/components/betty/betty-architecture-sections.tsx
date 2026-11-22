import { useTranslations } from "next-intl";

import { Card, SectionHead } from "./betty-architecture-parts";
import styles from "./betty-architecture.module.css";

export function ChallengesSection() {
  const t = useTranslations("betty.architecture");
  const cards = [
    { title: t("challenges.one.title"), description: t("challenges.one.description") },
    { title: t("challenges.two.title"), description: t("challenges.two.description") },
    { title: t("challenges.three.title"), description: t("challenges.three.description") },
  ];
  return (
    <section id="challenges" className={styles.section}>
      <SectionHead title={t("challenges.heading")} pill={t("challenges.pill")} />
      <p className={styles.sectionSub}>{t("challenges.summary")}</p>
      <ol className="m-0 grid list-none gap-3 p-0 md:grid-cols-3">
        {cards.map((card, index) => (
          <li key={card.title} className="min-w-0">
            <Card
              kicker={t("challenges.step", { n: index + 1 })}
              title={card.title}
              description={card.description}
            />
          </li>
        ))}
      </ol>
      <p className={styles.crystalNote}>{t("challenges.note")}</p>
    </section>
  );
}

export function JoinedSection() {
  const t = useTranslations("betty.architecture");
  return (
    <section id="joined" className={styles.section}>
      <SectionHead title={t("joined.heading")} />
      <p className={styles.sectionSub}>{t("joined.summary")}</p>
      <div className="grid gap-3 md:grid-cols-3">
        <Card
          kicker={t("joined.kickerOutside")}
          title={t("joined.external.title")}
          description={t("joined.external.description")}
        />
        <Card
          kicker={t("joined.kickerInside")}
          title={t("joined.internal.title")}
          description={t("joined.internal.description")}
        />
        <Card
          kicker={t("joined.kickerBetty")}
          title={t("joined.connects.title")}
          description={t("joined.connects.description")}
        />
      </div>
      <p className={styles.crystalNote}>{t("joined.note")}</p>
    </section>
  );
}

export function ProblemSection() {
  const t = useTranslations("betty.architecture");
  return (
    <section id="problem" className={styles.section}>
      <SectionHead title={t("problem.heading")} pill={t("problem.pill")} />
      <p className={styles.sectionSub}>{t("problem.summary")}</p>
      <div className="grid gap-3 md:grid-cols-2">
        <Card title={t("problem.today.title")} description={t("problem.today.description")} />
        <Card
          title={t("problem.withBetty.title")}
          description={t("problem.withBetty.description")}
        />
      </div>
    </section>
  );
}
