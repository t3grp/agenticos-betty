"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { usePathname, useRouter } from "@/lib/locale-navigation";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { DataFlowDiagram } from "./data-flow-diagram";
import { BusinessFlowDiagram } from "./business-flow-diagram";
import { ArchitectureDiagram } from "./architecture-diagram";
import { GuidedTour } from "./guided-tour";
import type { DataFlowProps } from "./data-flow-props";
import { ThreeTour } from "./three-tour";
import { DATA_FLOW_VIEWS, parseDataFlowView, type DataFlowView } from "./data-flow-view-ids";
import { dataFlowViewHref } from "./data-flow-routing";
import styles from "./data-flow.module.css";

const VIEW_LABEL = {
  business: "businessLabel",
  guided: "guidedTourLabel",
  technical: "technicalLabel",
  architecture: "architectureLabel",
  three: "threeLabel",
} satisfies Record<DataFlowView, string>;
const VIEW_INTRO = {
  business: "businessIntro",
  guided: "guidedTourIntro",
  technical: "technicalIntro",
  architecture: "architectureIntro",
  three: "threeIntro",
} satisfies Record<DataFlowView, string>;

export function DataFlowViews({
  flow,
  facts,
  technical,
  initialView,
}: DataFlowProps & { initialView: DataFlowView }) {
  const t = useTranslations("betty.dataFlow.views");
  const views = DATA_FLOW_VIEWS.filter((v) => v !== "technical" || technical);
  const [view, setView] = useState(views.includes(initialView) ? initialView : "business");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  return (
    <Tabs
      value={view}
      className={styles.frame}
      onValueChange={(value) => {
        const next = parseDataFlowView(value);
        setView(next);
        router.replace(dataFlowViewHref(pathname, searchParams.toString(), next), {
          scroll: false,
        });
      }}
    >
      <div className={styles.viewTabsScroll} role="region" aria-label={t("region")}>
        <TabsList className={styles.viewTabs} aria-label={t("diagram")}>
          {views.map((v) => (
            <TabsTrigger key={v} value={v}>
              {t(VIEW_LABEL[v])}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      <p className="text-muted-foreground text-sm">{t(VIEW_INTRO[view])}</p>
      <TabsContent value="business" className={styles.frame}>
        <BusinessFlowDiagram flow={flow} />
      </TabsContent>
      <TabsContent value="guided" className={styles.frame}>
        <GuidedTour />
      </TabsContent>
      {technical ? (
        <TabsContent value="technical" className={styles.frame}>
          <DataFlowDiagram graph={technical.graph} labels={technical.labels} />
        </TabsContent>
      ) : null}
      <TabsContent value="architecture" className={styles.frame}>
        <ArchitectureDiagram facts={facts} />
      </TabsContent>
      <TabsContent value="three" className={styles.frame}>
        <ThreeTour />
      </TabsContent>
    </Tabs>
  );
}
