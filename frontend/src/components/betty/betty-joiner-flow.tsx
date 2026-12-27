"use client";
import { useTranslations } from "next-intl";
import { LEVERS, type PlanningData } from "@/lib/betty/planning";
import { exitShares, leverJoiners } from "@/lib/betty/planning-views";
import { BettyBarList } from "./betty-charts";
import { formatCount, formatShare, PlanningNote } from "./betty-planning-charts";
import { BettyFlow, type FlowNode } from "./betty-planning-parts";

/** Joiners by lever into the country, and the exits they replace. A phone gets the two lists. */
export function BettyJoinerFlow({
  data,
  joiners,
  country,
}: {
  data: PlanningData;
  joiners: number;
  country: string;
}) {
  const t = useTranslations("betty.planning");
  const levers = leverJoiners(data);
  const exits = exitShares(data);
  if (!levers) return <PlanningNote>{t("flow.withheld")}</PlanningNote>;
  const out = exits
    ? ([
        ["voluntary", t("flow.voluntary"), exits.voluntary],
        ["other", t("flow.other"), exits.other],
      ] as const)
    : [];
  const nodes: FlowNode[] = [
    ...LEVERS.map((lever) => ({
      id: lever,
      label: t(`labels.${lever}`),
      detail: t("flow.lever", {
        count: formatCount(levers[lever]),
        share: Math.round((levers[lever] / joiners) * 100),
      }),
      column: 0,
    })),
    {
      id: "country",
      label: country,
      detail: t("flow.joining", { count: formatCount(joiners) }),
      column: 1,
      accent: true,
    },
    ...out.map(([id, label, share]) => ({
      id,
      label,
      detail: t("flow.ofExits", { share: formatShare(share) }),
      column: 2,
    })),
  ];
  return (
    <>
      <div className="hidden min-w-0 md:block">
        <BettyFlow
          label={t("panels.joinerFlow")}
          nodes={nodes}
          edges={[
            ...LEVERS.map((lever) => ({ from: lever, to: "country" })),
            ...out.map(([id]) => ({ from: "country", to: id })),
          ]}
        />
      </div>
      <div className="grid gap-4 md:hidden">
        <div className="grid gap-2">
          <h3 className="text-[13px] font-semibold">{t("panels.inflow")}</h3>
          <BettyBarList
            label={t("panels.inflow")}
            format={formatCount}
            items={LEVERS.map((lever) => ({
              key: lever,
              label: t(`labels.${lever}`),
              value: levers[lever],
              accent: false,
            }))}
          />
        </div>
        {out.length > 0 && (
          <div className="grid gap-2">
            <h3 className="text-[13px] font-semibold">{t("panels.outflow")}</h3>
            <BettyBarList
              label={t("panels.outflow")}
              max={100}
              format={formatShare}
              items={out.map(([key, label, value]) => ({ key, label, value, accent: false }))}
            />
          </div>
        )}
      </div>
      <PlanningNote>{t("flow.roles")}</PlanningNote>
    </>
  );
}
