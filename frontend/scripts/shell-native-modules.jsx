import React, { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { BettyExecutive } from "../src/components/betty/betty-executive";
import { BettyLandscape } from "../src/components/betty/betty-landscape";
import { BettyReadiness } from "../src/components/betty/betty-readiness";
import { BettyMarket } from "../src/components/betty/betty-market";
import { BettyPlanning } from "../src/components/betty/betty-planning";
import { fixtureBootstrap, fixtureProfile } from "../src/lib/betty/fixtures";
import { LANDSCAPE_TABLE_FIXTURES } from "../src/lib/betty/landscape-fixtures";
import { READINESS_TABLE_FIXTURES } from "../src/lib/betty/readiness-fixtures";
import { marketFixtureRows } from "../src/lib/betty/market-fixtures";
import { planningFixtureData } from "../src/lib/betty/planning-fixtures";
import {
  buildLandscapeData,
  attachLandscapeNative,
  LANDSCAPE_NATIVE_TABLES,
} from "../src/lib/betty/landscape";
import { buildReadinessData } from "../src/lib/betty/readiness";
import { buildMarketData } from "../src/lib/betty/market";
import { qk } from "../src/lib/query-keys";

/** Existing invented aggregate fixtures enter the real query layer. Rendered module UI is never mocked. */
export function seedSyntheticQueries(client) {
  const rows = (name) =>
    (LANDSCAPE_TABLE_FIXTURES[name] ?? []).filter(
      (row) =>
        (!row.country_code || row.country_code === "SG") &&
        (!row.sector || row.sector === "all") &&
        (!row.sector_scope || row.sector_scope === "all"),
    );
  const landscape = buildLandscapeData({
    composition: rows("agg_landscape_composition")[0] ?? {},
    metrics: rows("agg_dashboard_metrics_by_sector"),
    structure: rows("agg_job_family_structure")[0] ?? {},
    diagnostics: JSON.parse(rows("headcount_workbook_diagnostics")[0]?.payload ?? "null"),
    demographics: rows("dashboard_demographic_mix_rollup"),
    matrix: rows("dashboard_industry_heatmap_count_rollup"),
  });
  attachLandscapeNative(
    landscape,
    Object.fromEntries(
      Object.entries(LANDSCAPE_NATIVE_TABLES).map(([key, table]) => [key, rows(table.name)]),
    ),
  );
  client.setQueryData(qk.betty.bootstrap("SG", "all"), fixtureBootstrap("SG", "all"));
  client.setQueryData(qk.betty.profile("m1"), fixtureProfile());
  client.setQueryData(qk.betty.landscape("SG", "all"), landscape);
  client.setQueryData(
    qk.betty.readiness("SG", "all"),
    buildReadinessData(READINESS_TABLE_FIXTURES),
  );
  for (const id of ["market", "ddss-sea", "pipeline", "clients"]) {
    client.setQueryData(
      qk.betty.market(id, "SG", "all"),
      buildMarketData(marketFixtureRows(id), "SG"),
    );
  }
  for (const id of ["automation", "scenario", "jtbd"]) {
    client.setQueryData(qk.betty.planning(id, "SG", "all"), planningFixtureData("SG"));
  }
}

export function SyntheticModule({ moduleId }) {
  const client = useQueryClient();
  useState(() => {
    seedSyntheticQueries(client);
    return true;
  });
  if (moduleId === "exec") return <BettyExecutive />;
  if (moduleId === "landscape") return <BettyLandscape />;
  if (["readiness", "skills-gap", "reskilling"].includes(moduleId))
    return <BettyReadiness moduleId={moduleId} />;
  if (["market", "ddss-sea", "pipeline", "clients"].includes(moduleId))
    return <BettyMarket moduleId={moduleId} />;
  if (["automation", "scenario", "jtbd"].includes(moduleId))
    return <BettyPlanning moduleId={moduleId} />;
  throw new Error(`Unknown synthetic module: ${moduleId}`);
}
