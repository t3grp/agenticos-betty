import graph from "@/lib/betty/data-flow-graph.json";
import type { DataFlowGraph } from "@/lib/betty/data-flow-types";
import { buildBusinessFlow, toPublicFlow, type PublicBusinessFlow } from "./business-flow";

/**
 * Server flag that sends the technical view: source file paths, database table names and API
 * endpoints. Read on every request. Anything but exactly `true` keeps all of it on the server,
 * because the client-side access gates hide the screen but not the props a server page sends.
 */
export const DATA_FLOW_TECHNICAL_ENV = "BETTY_DATA_FLOW_TECHNICAL";

export interface DataFlowProps {
  flow: PublicBusinessFlow;
  /** Planning figures only; the scanned model identifiers are internal configuration. */
  facts: Omit<DataFlowGraph["architecture"], "models">;
  /** The full graph, only when the technical view is on. */
  technicalGraph: DataFlowGraph | null;
}

export function loadDataFlow(
  env: Record<string, string | undefined> = process.env,
): DataFlowProps {
  const full = graph as DataFlowGraph;
  const { models: _models, ...facts } = full.architecture;
  const technical = env[DATA_FLOW_TECHNICAL_ENV] === "true";
  return {
    flow: toPublicFlow(buildBusinessFlow(full), technical),
    facts,
    technicalGraph: technical ? full : null,
  };
}
