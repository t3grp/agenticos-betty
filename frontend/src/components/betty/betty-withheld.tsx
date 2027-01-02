import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { BettyModuleId } from "@/lib/betty/modules";
import { isWithheldBettyModule } from "@/lib/betty/people-disclosure";

import { BettyState } from "./betty-state";

export function BettyWithheld({ moduleId }: { moduleId: BettyModuleId }) {
  const t = useTranslations("betty");
  return (
    <div className="betty-panel">
      {/* The toolbar shows the page's name, so its heading is for assistive tech only. */}
      <h1 className="sr-only">{t(`modules.${moduleId}.title`)}</h1>
      <BettyState kind="empty" title={t("state.withheld")}>
        {t("state.withheldDetail")}
      </BettyState>
    </div>
  );
}

/**
 * What a Betty page returns: its module, or the withheld panel. The module is dropped on the
 * server, so nothing of a withheld page is sent to the browser and none of its queries start.
 */
export function bettyModuleView(moduleId: BettyModuleId, view: ReactNode): ReactNode {
  return isWithheldBettyModule(moduleId) ? <BettyWithheld moduleId={moduleId} /> : view;
}
