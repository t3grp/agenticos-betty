"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { usePathname, useRouter } from "@/lib/locale-navigation";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import type { DataFlowGraph } from "@/lib/betty/data-flow-types";
import { DataFlowDiagram } from "./data-flow-diagram";
import { BusinessFlowDiagram } from "./business-flow-diagram";
import { ArchitectureDiagram } from "./architecture-diagram";
import { GuidedTour } from "./guided-tour";
import { ThreeTour } from "./three-tour";
import { DATA_FLOW_VIEWS, parseDataFlowView, type DataFlowView } from "./data-flow-view-ids";
import styles from "./data-flow.module.css";

const VIEW_LABEL = {
  business: "businessLabel",
  technical: "technicalLabel",
  architecture: "architectureLabel",
  guided: "guidedLabel",
  three: "threeLabel",
} satisfies Record<DataFlowView, string>;
const VIEW_INTRO = {
  business: "businessIntro",
  technical: "technicalIntro",
  architecture: "architectureIntro",
  guided: "guidedIntro",
  three: "threeIntro",
} satisfies Record<DataFlowView, string>;

export function DataFlowViews({
  graph,
  initialView,
}: {
  graph: DataFlowGraph;
  initialView: DataFlowView;
}) {
  const t = useTranslations("betty.dataFlow.views");
  const [view, setView] = useState(initialView);
  const router = useRouter();
  const pathname = usePathname();
  return (
    <Tabs
      value={view}
      className={styles.frame}
      onValueChange={(value) => {
        const next = parseDataFlowView(value);
        setView(next);
        router.replace(`${pathname}?view=${next}`, { scroll: false });
      }}
    >
      <div className={styles.viewTabsScroll} role="region" aria-label={t("region")}>
        <TabsList className={styles.viewTabs} aria-label={t("diagram")}>
          {DATA_FLOW_VIEWS.map((v) => (
            <TabsTrigger key={v} value={v}>
              {t(VIEW_LABEL[v])}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      <p className="text-muted-foreground text-sm">{t(VIEW_INTRO[view])}</p>
      <TabsContent value="business" className={styles.frame}>
        <BusinessFlowDiagram graph={graph} />
      </TabsContent>
      <TabsContent value="technical" className={styles.frame}>
        <DataFlowDiagram graph={graph} />
      </TabsContent>
      <TabsContent value="architecture" className={styles.frame}>
        <ArchitectureDiagram facts={graph.architecture} />
      </TabsContent>
      <TabsContent value="guided" className={styles.frame}>
        <GuidedTour />
      </TabsContent>
      <TabsContent value="three" className={styles.frame}>
        <ThreeTour />
      </TabsContent>
    </Tabs>
  );
}
