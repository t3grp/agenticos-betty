import type { Metadata } from "next";
import { loadDataFlow } from "@/lib/betty/server/data-flow";
import { getBettyTranslator } from "@/lib/betty/server-translations";
import { DataFlowViews } from "@/components/betty/data-flow/data-flow-views";
import { parseDataFlowView } from "@/components/betty/data-flow/data-flow-view-ids";
import styles from "@/components/betty/data-flow/data-flow.module.css";
import { enforceBetty } from "@/lib/betty-enforce";

// The technical view depends on a server flag read per request, so the page is never prerendered.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  if (await enforceBetty()) return {};
  const t = await getBettyTranslator("betty.dataFlow");
  return { title: { absolute: t("page.metaTitle") }, description: t("page.metaDescription") };
}

export default async function DataFlowPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const gate = await enforceBetty();
  if (gate) return gate;
  const t = await getBettyTranslator("betty.dataFlow");
  const { view } = await searchParams;
  const initialView = parseDataFlowView(Array.isArray(view) ? view[0] : view);
  return (
    <section id="main-dashboard-content" className={styles.page} aria-label={t("page.title")}>
      <header className={styles.header}>
        <h1 className="text-foreground text-xl font-medium">{t("page.title")}</h1>
        <p className={`text-xs ${styles.headerMeta}`}>{t("page.intro")}</p>
      </header>
      <DataFlowViews {...loadDataFlow()} initialView={initialView} />
    </section>
  );
}
