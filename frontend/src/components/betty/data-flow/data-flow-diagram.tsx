"use client";

import "@xyflow/react/dist/style.css";

import { useTranslations } from "next-intl";
import { useCallback, useMemo, useState } from "react";
import {
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn as cx } from "@/lib/utils";
import { DataFlowDetails } from "./data-flow-details";
import {
  COLUMN_TITLES,
  WRITER_CATEGORY_LABEL,
  layoutDataFlow,
  lineageOf,
  nodeId,
  type DataFlowGraph,
  type FlowEntity,
  type LaidOutNode,
  type TechnicalLabels,
} from "./data-flow-layout";
import styles from "./data-flow.module.css";

type FlowNodeData = {
  node: LaidOutNode;
  state: "idle" | "lit" | "dim" | "selected";
  match: boolean;
};

function entityTone(entity: FlowEntity) {
  if (entity.kind === "writer") return styles[`tone-${entity.writer.category}`];
  if (entity.kind === "table")
    return entity.table.kind === "view" ? styles.toneView : styles.toneTable;
  if (entity.kind === "loader") return styles.toneLoader;
  return styles.toneComponent;
}

function FlowBox({ data }: NodeProps<Node<FlowNodeData>>) {
  const { node, state, match } = data;
  return (
    <div
      className={cx(styles.box, entityTone(node.entity), styles[state], match && styles.match)}
      title={node.label}
    >
      <Handle
        type="target"
        position={Position.Left}
        className={styles.handle}
        isConnectable={false}
      />
      <span className={cx("text-xs font-semibold", styles.boxLabel)}>{node.label}</span>
      <span className={cx("text-xs", styles.boxSub)}>{node.sublabel}</span>
      <Handle
        type="source"
        position={Position.Right}
        className={styles.handle}
        isConnectable={false}
      />
    </div>
  );
}

function ModuleBox({ data }: NodeProps<Node<FlowNodeData>>) {
  const t = useTranslations("betty.dataFlow.technical");
  const { node, state, match } = data;
  const mod = node.entity.kind === "module" ? node.entity.module : null;
  return (
    <div className={cx(styles.moduleBox, styles[state], match && styles.match)}>
      <Handle
        type="target"
        position={Position.Left}
        className={cx(styles.handle, styles.moduleHandle)}
        isConnectable={false}
      />
      <span className={cx("text-sm font-semibold", styles.boxLabel)}>{node.label}</span>
      <span className={cx("text-xs", styles.boxSub)}>
        {node.sublabel}
        {mod && mod.dataKeys.length === 0 ? t("noLiveLoader") : ""}
      </span>
    </div>
  );
}

function ColumnTitle({ data }: NodeProps<Node<{ title: string }>>) {
  return <span className={cx("text-base font-semibold", styles.columnTitle)}>{data.title}</span>;
}

const nodeTypes = { box: FlowBox, module: ModuleBox, column: ColumnTitle };

function DataFlowCanvas({ graph, labels }: { graph: DataFlowGraph; labels: TechnicalLabels }) {
  const t = useTranslations("betty.dataFlow.technical");
  const graphT = useTranslations("betty.dataFlow");
  const layout = useMemo(() => layoutDataFlow(graph, graphT, labels), [graph, graphT, labels]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusModule, setFocusModule] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const flow = useReactFlow();

  const byId = useMemo(() => new Map(layout.nodes.map((n) => [n.id, n])), [layout]);
  const focusSet = useMemo(
    () => (focusModule ? lineageOf(nodeId.module(focusModule), layout.edges, layout.nodes) : null),
    [focusModule, layout],
  );
  const litSet = useMemo(
    () => (selectedId ? lineageOf(selectedId, layout.edges, layout.nodes) : null),
    [selectedId, layout],
  );
  const needle = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (needle.length < 2) return new Set<string>();
    return new Set(
      layout.nodes
        .filter((n) => `${n.label} ${n.id}`.toLowerCase().includes(needle))
        .map((n) => n.id),
    );
  }, [needle, layout]);

  const nodes = useMemo<Node[]>(() => {
    const columns: Node[] = COLUMN_TITLES.map((title, i) => ({
      id: `col:${i}`,
      type: "column",
      position: { x: layout.columnX[i]!, y: -72 },
      data: { title: t(title) },
      selectable: false,
      draggable: false,
    }));
    const boxes: Node[] = layout.nodes.map((n) => {
      const state: FlowNodeData["state"] =
        n.id === selectedId ? "selected" : litSet ? (litSet.has(n.id) ? "lit" : "dim") : "idle";
      return {
        id: n.id,
        type: n.entity.kind === "module" ? "module" : "box",
        position: { x: n.x, y: n.y },
        parentId: n.parentId,
        extent: n.parentId ? ("parent" as const) : undefined,
        width: n.width,
        height: n.height,
        style: { width: n.width, height: n.height },
        hidden: focusSet ? !focusSet.has(n.id) : false,
        draggable: false,
        data: { node: n, state, match: matches.has(n.id) } satisfies FlowNodeData,
      };
    });
    return [...columns, ...boxes];
  }, [layout, selectedId, litSet, focusSet, matches, t]);

  const edges = useMemo<Edge[]>(
    () =>
      layout.edges.map((e) => {
        const lit = litSet ? litSet.has(e.source) && litSet.has(e.target) : false;
        return {
          id: e.id,
          source: e.source,
          target: e.target,
          hidden: focusSet ? !(focusSet.has(e.source) && focusSet.has(e.target)) : false,
          className: lit ? "dfEdgeLit" : litSet ? "dfEdgeDim" : "dfEdge",
          animated: lit,
          focusable: false,
        };
      }),
    [layout, litSet, focusSet],
  );

  const focusOn = useCallback(
    (moduleId: string | null) => {
      setFocusModule(moduleId);
      setSelectedId(moduleId ? nodeId.module(moduleId) : null);
      window.requestAnimationFrame(() => flow.fitView({ padding: 0.12, duration: 400 }));
    },
    [flow],
  );

  const jumpToFirstMatch = useCallback(() => {
    const first = layout.nodes.find((n) => matches.has(n.id) && (!focusSet || focusSet.has(n.id)));
    if (!first) return;
    setSelectedId(first.id);
    const parent = first.parentId ? byId.get(first.parentId) : undefined;
    const x = first.x + (parent?.x ?? 0) + first.width / 2;
    const y = first.y + (parent?.y ?? 0) + first.height / 2;
    flow.setCenter(x, y, { zoom: 1.1, duration: 400 });
  }, [layout, matches, focusSet, byId, flow]);

  const selected = selectedId ? (byId.get(selectedId) ?? null) : null;

  return (
    <div className={styles.frame}>
      <div className={styles.toolbar}>
        <div className={styles.filters} role="group" aria-label={t("focus")}>
          <Button
            size="sm"
            variant={focusModule === null ? "default" : "ghost"}
            onClick={() => focusOn(null)}
          >
            {t("allModules")}
          </Button>
          {graph.modules.map((m) => (
            <Button
              key={m.id}
              size="sm"
              variant={focusModule === m.id ? "default" : "ghost"}
              className="pointer-coarse:min-w-11"
              onClick={() => focusOn(focusModule === m.id ? null : m.id)}
              title={graphT(`graph.${m.id}.title`)}
            >
              {m.id.toUpperCase()}
            </Button>
          ))}
        </div>
        <label className={styles.search}>
          <span className="text-sm">{t("search")}</span>
          <Input
            className={styles.search}
            type="search"
            value={query}
            placeholder={t("searchPlaceholder")}
            aria-label={t("search")}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") jumpToFirstMatch();
              if (event.key === "Escape") setQuery("");
            }}
          />
        </label>
        {needle.length >= 2 ? (
          <span className={cx("text-xs", styles.matchCount)} role="status">
            {t("matches", { count: matches.size })}
          </span>
        ) : null}
      </div>

      <div className={styles.legend} role="group" aria-label={t("legend")}>
        {(Object.keys(WRITER_CATEGORY_LABEL) as Array<keyof typeof WRITER_CATEGORY_LABEL>).map(
          (category) => (
            <span key={category} className={cx("text-xs", styles.legendItem)}>
              <span className={cx(styles.swatch, styles[`tone-${category}`])} aria-hidden="true" />
              {t(WRITER_CATEGORY_LABEL[category])}
            </span>
          ),
        )}
        <span className={cx("text-xs", styles.legendItem)}>
          <span className={cx(styles.swatch, styles.toneTable)} aria-hidden="true" />
          {t("table")}
        </span>
        <span className={cx("text-xs", styles.legendItem)}>
          <span className={cx(styles.swatch, styles.toneView)} aria-hidden="true" />
          {t("view")}
        </span>
        <span className={cx("text-xs", styles.legendItem)}>
          <span className={cx(styles.swatch, styles.toneLoader)} aria-hidden="true" />
          {t("loader")}
        </span>
        <span className={cx("text-xs", styles.legendItem)}>
          <span className={cx(styles.swatch, styles.toneComponent)} aria-hidden="true" />
          {t("component")}
        </span>
      </div>

      <div className={styles.canvas}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodeClick={(_, node) => {
            if (node.type === "column") return;
            setSelectedId((current) => (current === node.id ? null : node.id));
          }}
          onPaneClick={() => setSelectedId(null)}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          fitView
          fitViewOptions={{ padding: 0.08 }}
          minZoom={0.05}
          maxZoom={2.5}
          ariaLabelConfig={{
            "controls.zoomIn.ariaLabel": t("zoomIn"),
            "controls.zoomOut.ariaLabel": t("zoomOut"),
            "controls.fitView.ariaLabel": t("fitView"),
            "minimap.ariaLabel": t("minimap"),
            "controls.ariaLabel": t("controls"),
            "handle.ariaLabel": t("handle"),
            "node.a11yDescription.default": t("nodeDescription"),
            "node.a11yDescription.keyboardDisabled": t("nodeDescription"),
          }}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={24} />
          <Controls showInteractive={false} />
          <MiniMap
            pannable
            zoomable
            className={styles.minimap}
            nodeClassName={(n) => (n.type === "module" ? "dfMiniModule" : "dfMiniBox")}
          />
        </ReactFlow>
        {selected ? (
          <DataFlowDetails
            graph={graph}
            node={selected}
            onClose={() => setSelectedId(null)}
            onSelect={(id) => setSelectedId(id)}
          />
        ) : null}
      </div>
    </div>
  );
}

export function DataFlowDiagram({
  graph,
  labels,
}: {
  graph: DataFlowGraph;
  labels: TechnicalLabels;
}) {
  return (
    <ReactFlowProvider>
      <DataFlowCanvas graph={graph} labels={labels} />
    </ReactFlowProvider>
  );
}
