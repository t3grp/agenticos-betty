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
      {isError ? (
        <p
          role="alert"
          className="rounded-[10px] border border-[var(--betty-border-strong)] bg-[var(--betty-surface)] px-4 py-2 text-[13px] leading-[18px]"
        >
          {t("loadError")}
        </p>
      ) : null}
      <BettyAccountVisionSingapore view={view} demand={data} />
    </>
  );
}
