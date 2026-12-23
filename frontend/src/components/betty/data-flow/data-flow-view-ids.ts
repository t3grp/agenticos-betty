// Shared by the server page and client view switcher.
export const DATA_FLOW_VIEWS = [
  "business",
  "technical",
  "architecture",
  "guided",
  "three",
] as const;
export type DataFlowView = (typeof DATA_FLOW_VIEWS)[number];

export function parseDataFlowView(value: string | undefined): DataFlowView {
  return DATA_FLOW_VIEWS.find((view) => view === value) ?? "business";
}
