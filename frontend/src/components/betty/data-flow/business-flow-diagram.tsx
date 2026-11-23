"use client";

import "@xyflow/react/dist/style.css";

import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  type Edge,
  type Node,
  type NodeProps,
  type ReactFlowInstance,
} from "@xyflow/react";

import { Button } from "@/components/ui/button";
import { useTranslations } from "next-intl";
import { cn as cx } from "@/lib/utils";
import { Link } from "@/lib/locale-navigation";
import { ARRIVAL_LABEL, type ArrivalRoute } from "./business-catalog";
import {
  hydrateFlow,
  plainModuleName,
  type BusinessSource,
  type BusinessFlow,
  type BusinessModule,
  type BusinessTopic,
  type PublicBusinessFlow,
} from "./business-flow";
import styles from "./data-flow.module.css";

type Entity =
  | { kind: "source"; source: BusinessSource }
  | { kind: "topic"; topic: BusinessTopic }
  | { kind: "module"; module: BusinessModule };

interface BoxContent {
  entity: Entity;
  label: string;
  sublabel: string;
  tone: string | undefined;
}

interface BoxData extends BoxContent {
  state: "idle" | "lit" | "dim" | "selected";
  [key: string]: unknown;
}

const W = 260;
const H = 64;
const GAP = 18;
const COL_GAP = 220;
const COLUMN_TITLES = ["sourceColumn", "topicColumn", "moduleColumn"];
/** Below this the box text drops under reading size, so the diagram opens here, at the top. */
const READABLE_ZOOM = 0.8;

const ARRIVAL_TONE: Record<ArrivalRoute, string | undefined> = {
  batch: styles["tone-batch-loader"],
  upload: styles["tone-intake-agent"],
  notion: styles["tone-sync-job"],
  "built-in": styles["tone-migration"],
};

function Box({ data }: NodeProps<Node<BoxData>>) {
  return (
    <div
      className={cx(styles.box, styles.businessBox, data.tone, styles[data.state])}
      title={data.label}
    >
      <Handle
        type="target"
        position={Position.Left}
        className={styles.handle}
        isConnectable={false}
      />
      <span className={cx("text-sm font-semibold", styles.boxLabel)}>{data.label}</span>
      <span className={cx("text-xs", styles.boxSub)}>{data.sublabel}</span>
      <Handle
        type="source"
        position={Position.Right}
        className={styles.handle}
        isConnectable={false}
      />
    </div>
  );
}

function ColumnTitle({ data }: NodeProps<Node<{ title: string }>>) {
  return (
    <span className={cx("text-base font-semibold", styles.columnTitle, styles.businessColumnTitle)}>
      {data.title}
    </span>
  );
}

const nodeTypes = { box: Box, column: ColumnTitle };

function BusinessCanvas({ shipped }: { shipped: PublicBusinessFlow }) {
  const graphT = useTranslations("betty.dataFlow");
  const sourceT = useTranslations("betty.dataFlow.sources");
  const topicT = useTranslations("betty.dataFlow.topics");
  const arrivalT = useTranslations("betty.dataFlow.arrival");
  const t = useTranslations("betty.dataFlow.business");
  const flow = useMemo(() => hydrateFlow(shipped), [shipped]);
  const [selected, setSelected] = useState<string | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  // Fitting every row shrinks the text to ~7px; when the fit is that small,
  // open at a readable zoom from the top (column titles first) and let people pan.
  const openReadable = useCallback(async (instance: ReactFlowInstance<Node, Edge>) => {
    await instance.fitView({ padding: 0.08 });
    if (instance.getZoom() >= READABLE_ZOOM) return;
    const width = canvasRef.current?.clientWidth ?? 0;
    const contentWidth = 3 * W + 2 * COL_GAP;
    instance.setViewport({
      x: Math.max(16, (width - contentWidth * READABLE_ZOOM) / 2),
      y: 16 + 64 * READABLE_ZOOM,
      zoom: READABLE_ZOOM,
    });
  }, []);

  const { boxes, links } = useMemo(() => {
    const links: Array<{ source: string; target: string }> = [];
    for (const s of flow.sources)
      for (const t of s.topics) links.push({ source: `s:${s.source.id}`, target: `t:${t}` });
    for (const t of flow.topics)
      for (const m of t.modules) links.push({ source: `t:${t.topic.id}`, target: `m:${m}` });

    const modules = flow.modules.filter(
      (m) => flow.topics.some((t) => t.modules.includes(m.id)) || !m.hasData,
    );
    const moduleRank = new Map(modules.map((m, i) => [m.id, i]));
    const topicRank = (t: BusinessTopic) =>
      t.modules.length
        ? t.modules.reduce((sum, m) => sum + moduleRank.get(m)!, 0) / t.modules.length
        : modules.length;
    const topics = [...flow.topics].sort((a, b) => topicRank(a) - topicRank(b));
    const topicIndex = new Map(topics.map((t, i) => [t.topic.id, i]));
    const sourceRank = (s: BusinessSource) =>
      s.topics.length
        ? s.topics.reduce((sum, t) => sum + (topicIndex.get(t) ?? 0), 0) / s.topics.length
        : topics.length;
    const sources = [...flow.sources].sort((a, b) => sourceRank(a) - sourceRank(b));

    const tallest = Math.max(sources.length, topics.length, modules.length);
    const height = tallest * (H + GAP);
    const place = (count: number, i: number) => {
      const step = height / count;
      return i * step + (step - H) / 2;
    };

    const boxes: Array<{ id: string; x: number; y: number; data: BoxContent }> = [
      ...sources.map((s, i) => ({
        id: `s:${s.source.id}`,
        x: 0,
        y: place(sources.length, i),
        data: {
          entity: { kind: "source", source: s } as Entity,
          label: sourceT(s.source.nameKey),
          sublabel: `${sourceT(s.source.formatKey)} · ${arrivalT(ARRIVAL_LABEL[s.source.arrives])}`,
          tone: ARRIVAL_TONE[s.source.arrives],
        },
      })),
      ...topics.map((topic, i) => ({
        id: `t:${topic.topic.id}`,
        x: W + COL_GAP,
        y: place(topics.length, i),
        data: {
          entity: { kind: "topic", topic } as Entity,
          label: topicT(topic.topic.nameKey),
          sublabel: topic.topic.behindTheScenes
            ? t("behindScenes")
            : t("shownPages", { count: topic.modules.length }),
          tone: styles.toneView,
        },
      })),
      ...modules.map((m, i) => ({
        id: `m:${m.id}`,
        x: 2 * (W + COL_GAP),
        y: place(modules.length, i),
        data: {
          entity: { kind: "module", module: m } as Entity,
          label: plainModuleName(graphT(`graph.${m.id}.title`)),
          sublabel: m.question
            ? graphT(`graph.${m.id}.question`)
            : m.move
              ? graphT(`graph.${m.id}.move`)
              : "",
          tone: styles.toneLoader,
        },
      })),
    ];
    return { boxes, links };
  }, [flow, t, graphT, sourceT, topicT, arrivalT]);

  const lit = useMemo(() => {
    if (!selected) return null;
    const out = new Set([selected]);
    // Sources light their topics and pages; pages light their topics and sources.
    const forward = (id: string) => links.filter((l) => l.source === id).map((l) => l.target);
    const backward = (id: string) => links.filter((l) => l.target === id).map((l) => l.source);
    for (const step of [forward, backward]) {
      let frontier = [selected];
      while (frontier.length) {
        const next = frontier.flatMap(step).filter((id) => !out.has(id));
        next.forEach((id) => out.add(id));
        frontier = next;
      }
    }
    return out;
  }, [selected, links]);

  const nodes: Node[] = [
    ...COLUMN_TITLES.map((title, i) => ({
      id: `col:${i}`,
      type: "column",
      position: { x: i * (W + COL_GAP), y: -64 },
      data: { title: t(title) },
      draggable: false,
      selectable: false,
    })),
    ...boxes.map((b) => ({
      id: b.id,
      type: "box",
      position: { x: b.x, y: b.y },
      width: W,
      height: H,
      style: { width: W, height: H },
      draggable: false,
      data: {
        ...b.data,
        state: b.id === selected ? "selected" : lit ? (lit.has(b.id) ? "lit" : "dim") : "idle",
      },
    })),
  ];
  const edges: Edge[] = links.map((l) => {
    const on = lit ? lit.has(l.source) && lit.has(l.target) : false;
    return {
      id: `${l.source}->${l.target}`,
      ...l,
      className: on ? "dfEdgeLit" : lit ? "dfEdgeDim" : "dfEdge",
      animated: on,
      focusable: false,
    };
  });

  const selectedBox = boxes.find((b) => b.id === selected);

  return (
    <div className={styles.frame}>
      <div className={styles.legend} role="group" aria-label={t("filesArrive")}>
        {(Object.keys(ARRIVAL_LABEL) as ArrivalRoute[]).map((route) => (
          <span key={route} className={cx("text-xs", styles.legendItem)}>
            <span className={cx(styles.swatch, ARRIVAL_TONE[route])} aria-hidden="true" />
            {arrivalT(ARRIVAL_LABEL[route])}
          </span>
        ))}
      </div>
      <div ref={canvasRef} className={styles.canvas}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodeClick={(_, node) =>
            node.type !== "column" && setSelected((c) => (c === node.id ? null : node.id))
          }
          onPaneClick={() => setSelected(null)}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          onInit={openReadable}
          minZoom={0.1}
          maxZoom={2.5}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={24} />
          <Controls showInteractive={false} />
        </ReactFlow>
        {selectedBox ? (
          <BusinessDetails
            entity={selectedBox.data.entity}
            title={selectedBox.data.label}
            flow={flow}
            onSelect={setSelected}
            onClose={() => setSelected(null)}
          />
        ) : null}
      </div>
    </div>
  );
}

function BusinessDetails({
  entity,
  title,
  flow,
  onSelect,
  onClose,
}: {
  entity: Entity;
  title: string;
  flow: BusinessFlow;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const graphT = useTranslations("betty.dataFlow");
  const sourceT = useTranslations("betty.dataFlow.sources");
  const topicT = useTranslations("betty.dataFlow.topics");
  const arrivalT = useTranslations("betty.dataFlow.arrival");
  const t = useTranslations("betty.dataFlow.business");
  const topicName = (id: string) => {
    const topic = flow.topics.find((topic) => topic.topic.id === id);
    return topic ? topicT(topic.topic.nameKey) : id;
  };
  const moduleName = (id: string) => {
    const m = flow.modules.find((x) => x.id === id);
    return m ? plainModuleName(graphT(`graph.${m.id}.title`)) : id;
  };
  const kind = t({ source: "sourceKind", topic: "topicKind", module: "moduleKind" }[entity.kind]);

  return (
    <aside className={styles.details} aria-label={t("detailsLabel", { kind, title })}>
      <header className={styles.detailsHeader}>
        <div>
          <p className={cx("text-xs font-medium", styles.detailsKind)}>{kind}</p>
          <h2 className={cx("text-base font-semibold", styles.detailsTitle)}>{title}</h2>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label={t("closeDetails")} onClick={onClose}>
          <X />
        </Button>
      </header>
      <div className={styles.detailsBody}>
        {entity.kind === "source" ? (
          <>
            <Field label={t("whatItIs")}>{sourceT(entity.source.source.descriptionKey)}</Field>
            <Field label={t("format")}>{sourceT(entity.source.source.formatKey)}</Field>
            <Field label={t("howItGetsIn")}>
              {arrivalT(ARRIVAL_LABEL[entity.source.source.arrives])}
            </Field>
            <Field label={t("learnsFromIt")}>
              <Picks
                items={entity.source.topics}
                format={topicName}
                onPick={(t) => onSelect(`t:${t}`)}
              />
            </Field>
            <Technical show={flow.technical}>
              <p>{t("loadedBy")}</p>
              <ul className={styles.fileList}>
                {entity.source.writers.map((w) => (
                  <li key={w}>
                    <code className={styles.code}>{w}</code>
                  </li>
                ))}
              </ul>
              <p>{t("fillsTables", { tables: entity.source.tables.join(", ") })}</p>
            </Technical>
          </>
        ) : null}
        {entity.kind === "topic" ? (
          <>
            <Field label={t("whatItMeans")}>{topicT(entity.topic.topic.descriptionKey)}</Field>
            <Field label={t("comesFrom")}>
              <Picks
                items={flow.sources
                  .filter((s) => s.topics.includes(entity.topic.topic.id))
                  .map((s) => s.source.id)}
                format={(id) =>
                  sourceT(flow.sources.find((s) => s.source.id === id)!.source.nameKey)
                }
                onPick={(id) => onSelect(`s:${id}`)}
              />
            </Field>
            <Field label={t("shownOn")}>
              {entity.topic.topic.behindTheScenes ? (
                <p className={cx("text-sm", styles.muted)}>{t("everyPage")}</p>
              ) : (
                <Picks
                  items={entity.topic.modules}
                  format={moduleName}
                  onPick={(m) => onSelect(`m:${m}`)}
                />
              )}
            </Field>
            <Technical show={flow.technical}>
              <ul className={styles.fileList}>
                {entity.topic.tables.map((t) => (
                  <li key={t}>
                    <code className={styles.code}>{t}</code>:{" "}
                    {topicT(`${entity.topic.topic.id}.tables.${t}`)}
                  </li>
                ))}
              </ul>
            </Technical>
          </>
        ) : null}
        {entity.kind === "module" ? (
          <>
            {entity.module.question ? (
              <Field label={t("question")}>{graphT(`graph.${entity.module.id}.question`)}</Field>
            ) : null}
            {entity.module.move ? (
              <Field label={t("storyStep")}>{graphT(`graph.${entity.module.id}.move`)}</Field>
            ) : null}
            <Field label={t("uses")}>
              {!entity.module.hasData ? (
                <p className={cx("text-sm", styles.muted)}>{t("preparedContent")}</p>
              ) : (
                <Picks
                  items={flow.topics
                    .filter((t) => t.modules.includes(entity.module.id))
                    .map((t) => t.topic.id)}
                  format={topicName}
                  onPick={(t) => onSelect(`t:${t}`)}
                />
              )}
            </Field>
            <Field label={t("openPage")}>
              <Link
                className={styles.link}
                href={entity.module.route === "/" ? "/betty" : `/betty${entity.module.route}`}
              >
                {entity.module.route}
              </Link>
            </Field>
          </>
        ) : null}
      </div>
    </aside>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className={styles.field}>
      <h3 className={cx("text-xs font-medium", styles.fieldLabel)}>{label}</h3>
      <div className="text-sm">{children}</div>
    </section>
  );
}

function Picks({
  items,
  format,
  onPick,
}: {
  items: string[];
  format: (id: string) => string;
  onPick: (id: string) => void;
}) {
  const t = useTranslations("betty.dataFlow.business");
  if (!items.length) return <p className={cx("text-sm", styles.muted)}>{t("none")}</p>;
  return (
    <div className={styles.chips}>
      {items.map((item) => (
        <Button key={item} size="sm" variant="secondary" onClick={() => onPick(item)}>
          {format(item)}
        </Button>
      ))}
    </div>
  );
}

function Technical({ show, children }: { show: boolean; children: ReactNode }) {
  const t = useTranslations("betty.dataFlow.business");
  if (!show) return null;
  return (
    <details className={styles.technical}>
      <summary className="text-xs font-medium">{t("technical")}</summary>
      <div className={cx("text-xs", styles.technicalBody)}>{children}</div>
    </details>
  );
}

export function BusinessFlowDiagram({ flow }: { flow: PublicBusinessFlow }) {
  return (
    <ReactFlowProvider>
      <BusinessCanvas shipped={flow} />
    </ReactFlowProvider>
  );
}
