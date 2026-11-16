import React from "react";
import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import messages from "../messages/en.json";
import { BettyShell } from "../src/components/betty/betty-shell";
import { SyntheticModule, seedSyntheticQueries } from "./shell-native-modules";
import { DashboardSidebar } from "../node_modules/.cache/betty-reference/components/betty/shell/dashboard-sidebar";
import { FrozenHeaderFixture } from "./shell-reference-header-fixture";
import precision from "../node_modules/.cache/betty-reference/components/betty/shell/precision-workspace.module.css";
import shell from "../node_modules/.cache/betty-reference/components/betty/shell/dashboard-shell.module.css";
import "./shell-visual-fixture.css";

const params = new URLSearchParams(location.search);
const native = params.get("surface") === "native";
if (native) await import("../src/app/globals.css");
else await import("./shell-reference-style.css");
const moduleId = params.get("module") ?? "exec";
const referenceIds = {
  exec: "m1",
  landscape: "m2",
  readiness: "m3",
  market: "m4",
  "skills-gap": "m3",
  reskilling: "m3",
  pipeline: "m4",
  clients: "m4",
  "ddss-sea": "m10",
  automation: "m5",
  scenario: "m6",
  jtbd: "m7",
};
const noop = () => {};
const title =
  {
    exec: "Executive Summary",
    landscape: "Talent Landscape",
    readiness: "Skills Readiness",
    market: "Market Signals",
    automation: "Talent Planning",
    scenario: "Scenario Planning",
    jtbd: "Jobs to be Done",
  }[moduleId] ?? moduleId;

function FixtureBody() {
  return (
    <section aria-label="Synthetic module fixture" style={{ padding: 24 }}>
      <h2>{title}</h2>
      <p>Singapore · All clusters</p>
      <dl>
        <dt>Synthetic workforce</dt>
        <dd>1,240</dd>
      </dl>
    </section>
  );
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: Infinity } },
});
if (params.get("panels")) seedSyntheticQueries(queryClient);
createRoot(document.getElementById("root")).render(
  <NextIntlClientProvider locale="en" messages={messages}>
    <QueryClientProvider client={queryClient}>
      {native ? (
        <BettyShell>
          {params.get("panels") ? <SyntheticModule moduleId={moduleId} /> : <FixtureBody />}
        </BettyShell>
      ) : (
        <div className={precision.workspace}>
          <main className={shell.shell}>
            <DashboardSidebar
              activeModule={referenceIds[moduleId]}
              selectedCountry="SG"
              selectedSector="all"
              isRefreshing={false}
              onOpenAskBetty={noop}
              onNavigate={(event) => event.preventDefault()}
              onPrefetch={noop}
              navigationPolicy={{}}
              libraryHref="/library"
            />
            <section className={shell.mainPane}>
              <FrozenHeaderFixture
                moduleId={moduleId}
                status={params.get("panels") ? "snapshot" : "pending"}
              />
              <section id="main-dashboard-content" className={shell.content}>
                <FixtureBody />
              </section>
            </section>
          </main>
        </div>
      )}
    </QueryClientProvider>
  </NextIntlClientProvider>,
);
