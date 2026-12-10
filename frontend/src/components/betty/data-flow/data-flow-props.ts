import type { DataFlowGraph } from "@/lib/betty/data-flow-types";
import type { PublicBusinessFlow } from "./business-flow";

/** The scanned graph without model identifiers: the only shape the browser may receive. */
export type FlowGraph = Omit<DataFlowGraph, "architecture"> & {
  architecture: Omit<DataFlowGraph["architecture"], "models">;
};

/** What the server page hands the client: types only, so importing this adds nothing to a bundle. */
export interface DataFlowProps {
  flow: PublicBusinessFlow;
  /** Planning figures only; the scanned model identifiers are internal configuration. */
  facts: Omit<DataFlowGraph["architecture"], "models">;
  /** The scanned graph and its node labels, only when the server flag is on. */
  technical: { graph: FlowGraph; labels: Record<string, string> } | null;
}
