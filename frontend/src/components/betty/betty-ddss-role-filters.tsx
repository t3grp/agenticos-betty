"use client";

import { useTranslations } from "next-intl";
import { marketNumber, type MarketData } from "@/lib/betty/market";

type Props = {
  data: MarketData;
  roleStatus: string;
  rolePriority: string;
  onRoleStatusChange: (value: string) => void;
  onRolePriorityChange: (value: string) => void;
};

function roleOptions(data: MarketData, slices: string[], field: string): string[] {
  const values = slices.flatMap((slice) =>
    (data.slices[slice] ?? [])
      .filter((row) => {
        const count = marketNumber(row, "role_count", true);
        return count !== null && count > 0;
      })
      .map((row) => row.values[field])
      .filter((value): value is string => typeof value === "string" && value.length > 0),
  );
  return [...new Set(values)].sort((left, right) => left.localeCompare(right));
}

export function BettyDdssRoleFilters({
  data,
  roleStatus,
  rolePriority,
  onRoleStatusChange,
  onRolePriorityChange,
}: Props) {
  const t = useTranslations("betty.market");
  const statuses = roleOptions(data, ["recruitingStatus", "urgentStatus"], "role_status");
  const priorities = roleOptions(data, ["recruitingPriority", "urgentPriority"], "priority");

  return (
    <section
      aria-label={t("roleFilters.title")}
      className="flex min-w-0 flex-wrap items-end gap-3 rounded-xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-4"
    >
      <h2 className="mr-1 text-sm font-semibold">{t("roleFilters.title")}</h2>
      <label className="grid min-w-40 gap-1 text-xs">
        {t("roleFilters.status")}
        <select
          className="rounded-md border border-[var(--betty-border)] bg-[var(--betty-surface)] px-3 py-2 text-sm"
          value={roleStatus}
          onChange={(event) => onRoleStatusChange(event.target.value)}
        >
          <option value="all">{t("roleFilters.allStatuses")}</option>
          {statuses.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </label>
      <label className="grid min-w-40 gap-1 text-xs">
        {t("roleFilters.priority")}
        <select
          className="rounded-md border border-[var(--betty-border)] bg-[var(--betty-surface)] px-3 py-2 text-sm"
          value={rolePriority}
          onChange={(event) => onRolePriorityChange(event.target.value)}
        >
          <option value="all">{t("roleFilters.allPriorities")}</option>
          {priorities.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </label>
      <p className="basis-full text-xs text-[var(--betty-text-muted)]">
        {t("roleFilters.note")}
      </p>
    </section>
  );
}
