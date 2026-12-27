"use client";

import "./betty-header.css";

import { Suspense, useId, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Bookmark, ChevronDown } from "lucide-react";
import { NotificationBell } from "@/components/layout/notification-bell";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/hooks/use-auth";
import { Link } from "@/lib/locale-navigation";
import { qk } from "@/lib/query-keys";
import { parseBettyScope } from "@/lib/betty/scope";
import {
  BETTY_BUILT_MODULES,
  bettyNavigationModule,
  type BettyModuleId,
} from "@/lib/betty/modules";
import type { BettyBootstrapResponse } from "@/lib/betty/types";
import type { LandscapeData } from "@/lib/betty/landscape";
import type { ReadinessData } from "@/lib/betty/readiness";
import type { ActionData } from "@/lib/betty/future-action";
import type { MarketData } from "@/lib/betty/market";
import type { Phase3Data } from "@/lib/betty/phase3";
import type { SynthesisData } from "@/lib/betty/synthesis";
import { isWithheldBettyModule } from "@/lib/betty/people-disclosure";
import { useUnsavedChangesStore } from "@/stores/unsaved-changes-store";
import { BettyScopeFilters } from "./betty-scope-filters";

type HeaderData =
  | BettyBootstrapResponse
  | LandscapeData
  | ReadinessData
  | MarketData
  | ActionData
  | Phase3Data
  | SynthesisData;
type HeaderStatus = "withheld" | "syncing" | "unavailable" | "pending" | "empty" | "snapshot";

function containsEvidence(data: HeaderData): boolean {
  if ("spine" in data) return data.spine.length > 0;
  if ("slices" in data) return Object.values(data.slices).some((rows) => rows.length > 0);
  if ("hero" in data)
    return Object.values(data.hero).some((cell) => cell.kind === "value" || cell.kind === "date");
  if ("panels" in data)
    return (
      Object.values(data.panels).some((rows) => rows.length > 0) ||
      Object.values(data.metrics).some((value) => value !== null)
    );
  return (
    data.data.insights.length > 0 ||
    data.data.scope.countries.some((country) => country.scopedHeadcount > 0)
  );
}

/** Reference pages read no scoped figures, so betty-next shows no data status on them. */
const STATIC_MODULES: ReadonlySet<BettyModuleId> = new Set([
  "architecture",
  "data-flow",
  "internal",
  "into-the-future",
  "account-vision",
  "insights-to-be-tested",
  "jobs-research",
]);

/** Observe the module's existing query. This header does not issue another request or invent a live state. */
function BettyDataStatus({ moduleId }: { moduleId: BettyModuleId }) {
  const t = useTranslations("betty.shell.header");
  const client = useQueryClient();
  const scope = parseBettyScope(useSearchParams());
  const queryKey =
    moduleId === "exec"
      ? qk.betty.landscape(scope.country, "all")
      : moduleId === "landscape"
        ? qk.betty.landscape(scope.country, scope.sector)
        : ["readiness", "skills-gap", "reskilling"].includes(moduleId)
          ? qk.betty.readiness(scope.country, scope.sector)
          : ["automation", "scenario", "jtbd"].includes(moduleId)
            ? qk.betty.planning(moduleId, scope.country, scope.sector)
            : moduleId === "action"
              ? qk.betty.futureAction(moduleId, scope.country, scope.sector)
              : moduleId === "phase3"
                ? qk.betty.phase3()
                : moduleId === "synthesis"
                  ? qk.betty.synthesis(scope.country)
                  : qk.betty.market(moduleId, scope.country, scope.sector);
  const query = useSyncExternalStore(
    (notify) => client.getQueryCache().subscribe(notify),
    () => client.getQueryState<HeaderData>(queryKey),
    () => undefined,
  );
  const withheld = isWithheldBettyModule(moduleId) && moduleId !== "internal";
  if (!withheld && (STATIC_MODULES.has(moduleId) || !BETTY_BUILT_MODULES.has(moduleId)))
    return null;
  const status: HeaderStatus = withheld
    ? "withheld"
    : query?.fetchStatus === "fetching"
      ? "syncing"
      : query?.status === "error"
        ? "unavailable"
        : !query?.data
          ? "pending"
          : containsEvidence(query.data)
            ? "snapshot"
            : "empty";
  return (
    <div className="betty-toolbar-status" role="status" aria-live="polite" aria-atomic="true">
      <span
        className="betty-status-chip"
        data-status={status}
        title={t(`statusHelp.${status}`)}
        aria-label={t("dataStatus", { status: t(`status.${status}`) })}
      >
        {t(`status.${status}`)}
      </span>
    </div>
  );
}

function BettyProfileMenu() {
  const t = useTranslations("betty.shell.header");
  const whatsNew = useTranslations("betty.whatsNew");
  const { user, logout } = useAuth();
  if (!user) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="betty-profile-trigger" aria-label={t("profileMenu")}>
          <span className="betty-profile-avatar" aria-hidden="true">
            {user.email[0]?.toUpperCase()}
          </span>
          <span>{t(user.is_app_admin ? "admin" : "account")}</span>
          <ChevronDown aria-hidden="true" size={14} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        side="bottom"
        sideOffset={4}
        className="betty-section betty-profile-menu"
      >
        <DropdownMenuItem asChild>
          <Link href="/settings/profile">{t("settings")}</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/apps/betty/settings">{t("bettySettings")}</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/apps/betty/whats-new">{whatsNew("title")}</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => useUnsavedChangesStore.getState().leave(() => void logout())}
        >
          {t("signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Toolbar titles that follow the rail label rather than the module's own title, as in betty-next. */
const TITLE_KEYS: Partial<Record<BettyModuleId, string>> = {
  exec: "exec",
  landscape: "landscape",
  readiness: "readiness",
  market: "market",
  automation: "planning",
  scenario: "scenario",
  jtbd: "jobs",
  "ddss-sea": "demand",
  "into-the-future": "future",
};

/** Frozen control order with the existing native account and notification actions. */
export function BettyHeader({ moduleId }: { moduleId: BettyModuleId }) {
  const t = useTranslations("betty");
  const reasonId = useId();
  const navigationModule = bettyNavigationModule(moduleId);
  const titleKey = TITLE_KEYS[navigationModule];
  const deck = useSearchParams().get("deck");
  const withheld = isWithheldBettyModule(moduleId) ? t("state.withheld") : null;
  const accountDeck =
    moduleId === "account-vision" ? (deck === "singapore" ? "singapore" : "asiaOceania") : null;
  return (
    <header className="betty-toolbar" data-boardui-workspace-toolbar>
      <div className="betty-toolbar-heading">
        <p className="betty-toolbar-title" data-testid="betty-toolbar-title">
          {accountDeck
            ? t(`shell.header.${accountDeck}`)
            : titleKey
              ? t(`shell.nav.${titleKey}`)
              : t(`modules.${moduleId}.title`)}
        </p>
        {accountDeck ? (
          <p className="text-xs text-[var(--betty-text-muted)]">
            {t(`shell.header.${accountDeck}Scope`)}
          </p>
        ) : null}
      </div>
      <div
        className="betty-toolbar-controls"
        role="group"
        aria-label={t("shell.header.viewControls")}
      >
        {moduleId === "exec" && (
          <>
            <button
              type="button"
              className="betty-header-control"
              aria-disabled="true"
              aria-describedby={`${reasonId}-export`}
              title={withheld ?? t("shell.header.exportUnavailable")}
            >
              <span className="betty-control-label">{t("shell.header.export")}</span>
              <ChevronDown aria-hidden="true" size={18} />
            </button>
            <span id={`${reasonId}-export`} className="sr-only">
              {withheld ?? t("shell.header.exportUnavailable")}
            </span>
            <button
              type="button"
              className="betty-header-control"
              aria-disabled="true"
              aria-describedby={`${reasonId}-save`}
              title={withheld ?? t("shell.header.saveUnavailable")}
            >
              <Bookmark aria-hidden="true" size={18} />
              <span className="betty-control-label">{t("shell.header.save")}</span>
            </button>
            <span id={`${reasonId}-save`} className="sr-only">
              {withheld ?? t("shell.header.saveUnavailable")}
            </span>
          </>
        )}
        {moduleId !== "settings" &&
          moduleId !== "automation" &&
          moduleId !== "jobs-research" &&
          moduleId !== "phase3" && (
            <Suspense fallback={null}>
              <BettyScopeFilters />
            </Suspense>
          )}
      </div>
      <div className="betty-toolbar-trailing">
        {moduleId !== "automation" && moduleId !== "jobs-research" && (
          <Suspense fallback={null}>
            <BettyDataStatus moduleId={moduleId} />
          </Suspense>
        )}
        <div className="betty-native-notifications">
          <NotificationBell
            variant="icon"
            icon={
              <svg
                aria-hidden="true"
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                {/* Remix Icon notification-line, Apache-2.0; matches the frozen source. */}
                {/* i18n-exempt: SVG path geometry is not visible text. */}
                <path d="M5 18H19V11.0314C19 7.14806 15.866 4 12 4C8.13401 4 5 7.14806 5 11.0314V18ZM12 2C16.9706 2 21 6.04348 21 11.0314V20H3V11.0314C3 6.04348 7.02944 2 12 2ZM9.5 21H14.5C14.5 22.3807 13.3807 23.5 12 23.5C10.6193 23.5 9.5 22.3807 9.5 21Z" />
              </svg>
            }
          />
        </div>
        <BettyProfileMenu />
      </div>
    </header>
  );
}
