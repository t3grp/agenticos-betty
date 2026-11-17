import React from "react";
import { DashboardHeader } from "../node_modules/.cache/betty-reference/components/betty/shell/dashboard-header";
import { moduleFromPath } from "../node_modules/.cache/betty-reference/components/betty/shell/dashboard-shell-routing";
import { GOVERNED_DASHBOARD_NAVIGATION_POLICY } from "../node_modules/.cache/betty-reference/components/betty/data/dashboard-routes";

const noop = () => {};

/** Actual immutable DashboardHeader. Context/network fixtures do not change any rendered source UI. */
export function FrozenHeaderFixture({ moduleId = "exec", status = "snapshot" }) {
  return (
    <DashboardHeader
      isCountryReportPage={false}
      activeModule={moduleFromPath(
        moduleId === "exec" ? "/" : moduleId === "jtbd" ? "/jobs-to-be-done" : `/${moduleId}`,
      )}
      isSettingsPage={false}
      visibleCountry="SG"
      onCountryChange={noop}
      visibleSector="all"
      currentUser={{
        actorIdentifier: "visual@example.test",
        authMode: "session",
        exportPolicy: "enabled",
        industryScopes: ["all"],
        features: [],
      }}
      isSectorLoading={false}
      onSectorChange={noop}
      isActiveModuleLoading={false}
      isSelectedModuleRefreshing={false}
      isActiveModuleLoadFailed={false}
      isActiveModulePending={status === "pending"}
      isActiveModuleSnapshot={status === "snapshot"}
      isActiveModuleEmpty={status === "pending"}
      isAdminUser={false}
      selectedCountry="SG"
      selectedSector="all"
      navigationPolicy={GOVERNED_DASHBOARD_NAVIGATION_POLICY}
      moduleStatuses={{}}
      isWorkspaceRefreshing={false}
    />
  );
}
