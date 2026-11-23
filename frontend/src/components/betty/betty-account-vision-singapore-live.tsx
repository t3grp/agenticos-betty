"use client";
import { useTranslations } from "next-intl";

import { useBettySingaporeDemand } from "@/hooks/use-betty-singapore-demand";
import type { AccountVisionRows } from "@/lib/betty/account-vision-rows";
import { BettyAccountVisionSingapore } from "./betty-account-vision-singapore";

/** The Singapore deck with the live families counts. A failed read leaves them blank. */
export function BettyAccountVisionSingaporeLive({
  view,
}: {
  view: AccountVisionRows["singapore"];
}) {
  const t = useTranslations("betty.accountVisionSingapore.demand.families");
  const { data, isError } = useBettySingaporeDemand();
  return (
    <>
      {isError ? <p role="alert">{t("loadError")}</p> : null}
      <BettyAccountVisionSingapore view={view} demand={data} />
    </>
  );
}
