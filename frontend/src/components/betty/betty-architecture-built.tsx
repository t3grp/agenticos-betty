import { useTranslations } from "next-intl";

import { Panel, SectionHead } from "./betty-architecture-parts";
import styles from "./betty-architecture.module.css";

export function BuiltSection() {
  const t = useTranslations("betty.architecture");
  const columns = [
    t("built.columns.step"),
    t("built.columns.question"),
    t("built.columns.component"),
    t("built.columns.what"),
  ];
  const rows = [
    {
      beat: t("built.rows.one.beat"),
      title: t("built.rows.one.title"),
      description: t("built.rows.one.description"),
    },
    {
      beat: t("built.rows.two.beat"),
      title: t("built.rows.two.title"),
      description: t("built.rows.two.description"),
    },
    {
      beat: t("built.rows.three.beat"),
      title: t("built.rows.three.title"),
      description: t("built.rows.three.description"),
    },
    {
      beat: t("built.rows.four.beat"),
      title: t("built.rows.four.title"),
      description: t("built.rows.four.description"),
    },
    {
      beat: t("built.rows.five.beat"),
      title: t("built.rows.five.title"),
      description: t("built.rows.five.description"),
    },
  ];
  return (
    <section id="built" className={styles.section}>
      <SectionHead title={t("built.heading")} pill={t("built.pill")} />
      <p className={styles.sectionSub}>{t("built.summary")}</p>
      <Panel>
        <div className="overflow-x-auto">
          <table aria-label={t("built.tableLabel")} className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--betty-border)] text-left text-[var(--betty-text)]">
                {columns.map((column) => (
                  <th key={column} scope="col" className="px-3 py-2 font-semibold">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={row.beat} className="border-b border-[var(--betty-border)] align-top">
                  <td className="px-3 py-2">{index + 1}</td>
                  <th scope="row" className="px-3 py-2 text-left font-semibold">
                    {row.beat}
                  </th>
                  <td className="px-3 py-2">{row.title}</td>
                  <td className="px-3 py-2">{row.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <p className={styles.crystalNote}>{t("built.note")}</p>
    </section>
  );
}
