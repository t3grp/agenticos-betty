"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";

import { useOrganizations } from "@/hooks/use-organizations";
import { usePermissions } from "@/hooks/use-permissions";
import { Perm } from "@/types/permissions";

/**
 * Fail-closed gate for the whole Betty section. Children (and so the Betty
 * queries) do not mount until the caller's permissions have loaded and include
 * tables:view, the permission the Betty data is read with. The server re-checks
 * every Tables read; this only keeps the section from being shown to people who
 * lack the permission.
 *
 * If the active workspace is personal, Betty data is unavailable; prompt the
 * user to switch to the Betty workspace.
 */
export function BettyAccessGate({ children }: { children: ReactNode }) {
  const t = useTranslations("betty");
  const { can, isLoaded, error } = usePermissions();
  const { activeOrg } = useOrganizations();

  // A failed read is "not known", so it denies rather than waiting forever.
  if (!isLoaded && !error) {
    return (
      <p role="status" className="p-6 text-sm text-[var(--betty-text-muted)]">
        {t("access.loading")}
      </p>
    );
  }
  if (error || !can(Perm.tablesView)) {
    return (
      <p role="alert" className="p-6 text-sm text-[var(--betty-text-muted)]">
        {t("access.denied")}
      </p>
    );
  }
  if (activeOrg?.is_personal) {
    return (
      <p role="alert" className="p-6 text-sm text-[var(--betty-text-muted)]">
        {t("access.personalWorkspace")}
      </p>
    );
  }
  return <>{children}</>;
}
