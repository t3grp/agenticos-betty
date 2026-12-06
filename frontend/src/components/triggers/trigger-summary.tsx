"use client";

import { useTranslations } from "next-intl";

import { cadenceText } from "@/lib/trigger-format";
import { isFullTrigger, type TriggerListItem } from "@/types/triggers";

/**
 * What makes a trigger fire, in one line - "Every 15 minutes", "Daily at 09:00
 * UTC", "Every Mon, Tue at 09:00 UTC", "On new GitHub issues".
 *
 * The sentence itself is `cadenceText`, because the dashboard's routines card
 * needs the same words as a string rather than as markup - a subtitle beside a
 * cost, where an element cannot go.
 */
export function TriggerSummary({ trigger }: { trigger: TriggerListItem }) {
  const t = useTranslations("triggers");

  return <>{isFullTrigger(trigger) ? cadenceText(trigger, t) : t("detailsHidden")}</>;
}
