"use client";

import {
  Background,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useReactFlow,
  useStore,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useEffect } from "react";

type Party = { id: string; label: string; detail: string };
type Hub = { label: string; detail: string; net: string };
type FlowNode = Node<{ label: string; detail: string; net?: string }, "party">;

const COLUMN = 272;
const ROW = 96;
const HUB = "hub";
const FIT = { padding: 0.12, maxZoom: 1 };

function PartyNode({ data }: NodeProps<FlowNode>) {
  return (
    <div
      title={`${data.label} · ${data.detail}`}
      className={`flex min-h-14 w-44 flex-col gap-1 rounded-xl border bg-[var(--betty-surface)] px-3 py-2 text-left text-xs text-[var(--betty-text)] ${data.net ? "border-[var(--betty-accent-500)]" : "border-[var(--betty-border-strong)]"}`}
    >
      <Handle type="target" position={Position.Left} isConnectable={false} className="opacity-0" />
      <span className="line-clamp-2 font-semibold">{data.label}</span>
      <span className="truncate text-[var(--betty-text-muted)] tabular-nums">{data.detail}</span>
      {data.net ? <span className="betty-chip self-start">{data.net}</span> : null}
      <Handle type="source" position={Position.Right} isConnectable={false} className="opacity-0" />
    </div>
  );
}
const NODE_TYPES = { party: PartyNode };

/** React Flow fits the view once; the card can change width afterwards. */
function FitOnResize() {
  const { fitView } = useReactFlow();
  const ready = useNodesInitialized();
  const width = useStore((state) => state.width);
  useEffect(() => {
    if (ready) void fitView({ ...FIT, duration: 0 });
  }, [ready, width, fitView]);
  return null;
}

function edge(source: string, target: string): Edge {
  return {
    id: `${source}>${target}`,
    source,
    target,
    type: "smoothstep",
    focusable: false,
    markerEnd: {
      type: MarkerType.ArrowClosed,
      width: 16,
      height: 16,
      color: "var(--betty-chart-2)",
    },
  };
}

/** A fixed picture of employers left and right of the company. Its figures are also a hidden list. */
export default function MarketFlowDiagram({
  label,
  hub,
  sources,
  targets,
}: {
  label: string;
  hub: Hub;
  sources: readonly Party[];
  targets: readonly Party[];
}) {
  const place = (parties: readonly Party[], column: number): FlowNode[] =>
    parties.map(({ id, label: name, detail }, row) => ({
      id,
      type: "party",
      position: { x: column * COLUMN, y: row * ROW },
      data: { label: name, detail },
    }));
  const nodes: FlowNode[] = [
    ...place(sources, 0),
    {
      id: HUB,
      type: "party",
      position: { x: COLUMN, y: ((Math.max(sources.length, targets.length) - 1) / 2) * ROW },
      data: hub,
    },
    ...place(targets, 2),
  ];
  const edges = [
    ...sources.map(({ id }) => edge(id, HUB)),
    ...targets.map(({ id }) => edge(HUB, id)),
  ];
  return (
    <section aria-label={label}>
      <div
        aria-hidden="true"
        className="h-128 overflow-hidden rounded-[10px] bg-[var(--betty-page)]"
      >
        <ReactFlowProvider>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            fitView
            fitViewOptions={FIT}
            minZoom={0.2}
            nodesDraggable={false}
            nodesConnectable={false}
            nodesFocusable={false}
            elementsSelectable={false}
            panOnDrag={false}
            zoomOnScroll={false}
            zoomOnPinch={false}
            zoomOnDoubleClick={false}
            preventScrolling={false}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={24} size={1} color="var(--betty-border)" />
            <FitOnResize />
          </ReactFlow>
        </ReactFlowProvider>
      </div>
      <ul className="sr-only">
        {[...sources, hub, ...targets].map((party) => (
          <li key={"id" in party ? party.id : HUB}>
            {party.label} · {party.detail}
          </li>
        ))}
      </ul>
    </section>
  );
}
