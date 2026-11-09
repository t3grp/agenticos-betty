/**
 * Response types for Betty's dashboard bootstrap and profile endpoints.
 *
 * Mirrors betty-next (t3grp/Betty, read-only):
 *   app/api/dashboard/bootstrap/route.ts  -> lib/betty/dashboard-modules.ts fetchBootstrap
 *   lib/betty/dashboard-builders.ts       -> buildInsights, buildScopeContract
 *   lib/betty/dashboard-runtime.ts        -> ModuleEnvelope, moduleEnvelope
 *   app/api/dashboard/profiles/route.ts   -> profileResponse
 *   lib/betty/dashboard-profile.ts        -> DashboardProfile, DashboardLayoutItem
 *
 * Keep these in step with betty-next; a field added there is added here.
 * Only the fields the Executive module reads are typed as strict; the rest is
 * carried as the upstream shape says.
 */

export type BettyCountryCode = "SG" | "TH" | "MY" | "ID";

export type BettySectorScope = "all" | "hps" | "mnc" | "big";

export type BettyInsight = {
  headline: string;
  evidence: string;
  evidenceSummary: string;
  recommendation: string;
  recommendedAction: string;
  confidence: string;
  reviewState: string;
  rbacScope: string;
  provenance: string;
};

export type BettyScopeCountry = {
  countryCode: string;
  country: string;
  mode: string;
  defaultScope: string;
  sourceHeadcount: number;
  scopedHeadcount: number;
  excludedHeadcount: number;
  explanation: string;
};

export type BettyBootstrapData = {
  dataSource: { type: "live" | "fixture"; label: string };
  scope: {
    countries: BettyScopeCountry[];
    defaultCountry: string | null;
    filterModel: Record<"country" | "industryCluster" | "workerType", string>;
  };
  filters: {
    country: string[];
    industryCluster: string[];
    workerType: string[];
  };
  insights: BettyInsight[];
  /** null when no Tables column gives the count (the Executive shows "–"). */
  pendingReviewCount: number | null;
};

export type BettyModuleEnvelope<T> = {
  module: "bootstrap" | "profile";
  data: T;
  meta: {
    country: BettyCountryCode | null;
    generatedAt: string;
    source: "live" | "mocked" | "fixture" | "pending";
  };
};

export type BettyBootstrapResponse = BettyModuleEnvelope<BettyBootstrapData>;

export type BettyLayoutItem = {
  chartId: string;
  title: string;
  description: string;
  visible: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
};

export type BettyDashboardProfile = {
  schemaVersion: "dashboard-layout-v1";
  actorIdentifier: string;
  profileName: string;
  moduleId: "m1";
  layoutItems: BettyLayoutItem[];
};

export type BettyProfileStorageStatus = "saved" | "default" | "default-only";

export type BettyProfileResponse = {
  profile: BettyDashboardProfile;
  storageStatus: BettyProfileStorageStatus;
  chartDefinitions: unknown[];
  warning?: string;
};
