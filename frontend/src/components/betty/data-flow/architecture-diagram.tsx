"use client";

import "@xyflow/react/dist/style.css";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { X } from "lucide-react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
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
import {
  DEFAULT_ASSUMPTIONS,
  TIERS,
  ZONES,
  capacityFor,
  edgesForTier,
  nodeDescriptionValues,
  nodesForTier,
  type Assumptions,
  type ChangeTier,
  type Facts,
  type Load,
  type NodeStatus,
  type Tier,
} from "./architecture-model";
import type { FlowTranslate } from "./data-flow-layout";
import styles from "./data-flow.module.css";

const W = 240;
const H = 68;
const ROW_GAP = 22;
const COL_GAP = 120;

const STATUS_TONE: Record<NodeStatus, string | undefined> = {
  today: styles.toneTable,
  changed: styles.toneView,
  new: styles["tone-intake-agent"],
  added: styles.toneLoader,
};

const STATUSES: NodeStatus[] = ["today", "changed", "new", "added"];

interface ArchBoxData {
  label: string;
  tech: string;
  status: NodeStatus;
  selected: boolean;
  [key: string]: unknown;
}

function ArchBox({ data }: NodeProps<Node<ArchBoxData>>) {
  return (
    <div
      className={cx(
        styles.box,
        styles.businessBox,
        STATUS_TONE[data.status],
        data.selected && styles.selected,
      )}
      title={data.label}
    >
      <Handle
        type="target"
        position={Position.Left}
        className={styles.handle}
        isConnectable={false}
      />
      <span className={cx("text-sm font-semibold", styles.boxLabel)}>{data.label}</span>
      <span className={cx("text-xs", styles.boxSub)}>{data.tech}</span>
      <Handle
        type="source"
        position={Position.Right}
        className={styles.handle}
        isConnectable={false}
      />
    </div>
  );
}

function ZoneTitle({ data }: NodeProps<Node<{ title: string }>>) {
  return (
    <span className={cx("text-base font-semibold", styles.columnTitle, styles.archZoneTitle)}>
      {data.title}
    </span>
  );
}

const nodeTypes = { arch: ArchBox, zone: ZoneTitle };

function ArchitectureCanvas({ facts }: { facts: Facts }) {
  const locale = useLocale();
  const t = useTranslations("betty.dataFlow.architecture");
  const tr: FlowTranslate = (key, values) => t(key, values);
  const [tier, setTier] = useState<Tier>(1);
  const [assumptions, setAssumptions] = useState<Assumptions>(DEFAULT_ASSUMPTIONS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const flow = useReactFlow();

  const tierLabel = (value: Tier) =>
    value === 1 ? tr("tierToday") : tr("tierUsers", { tier: value });
  const visible = useMemo(() => nodesForTier(tier), [tier]);
  const links = useMemo(() => edgesForTier(tier), [tier]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() =>
      flow.fitView({ padding: 0.08, duration: 300 }),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [tier, flow]);

  const nodes: Node[] = useMemo(() => {
    const out: Node[] = ZONES.map((zone, i) => ({
      id: `zone:${zone.id}`,
      type: "zone",
      position: { x: i * (W + COL_GAP), y: -56 },
      data: { title: t(`zones.${zone.id}`) },
      draggable: false,
      selectable: false,
    }));
    for (const [i, zone] of ZONES.entries()) {
      visible
        .filter((v) => v.node.zone === zone.id)
        .forEach((v, row) => {
          out.push({
            id: v.node.id,
            type: "arch",
            position: { x: i * (W + COL_GAP), y: row * (H + ROW_GAP) },
            width: W,
            height: H,
            style: { width: W, height: H },
            draggable: false,
            data: {
              label: t(`nodes.${v.node.id}.label` as Parameters<typeof t>[0]),
              tech: t(`nodes.${v.node.id}.tech` as Parameters<typeof t>[0]),
              status: v.status,
              selected: v.node.id === selectedId,
            } satisfies ArchBoxData,
          });
        });
    }
    return out;
  }, [visible, selectedId, t]);

  const edges: Edge[] = links.map(([source, target]) => {
    const lit = selectedId !== null && (source === selectedId || target === selectedId);
    return {
      id: `${source}->${target}`,
      source,
      target,
      className: lit ? "dfEdgeLit" : selectedId ? "dfEdgeDim" : "dfEdge",
      markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14 },
      animated: lit,
      focusable: false,
    };
  });

  const database = (planned: Tier) =>
    planned === 1
      ? t("capacity.page.database.1")
      : planned === 5
        ? t("capacity.page.database.5")
        : planned === 10
          ? t("capacity.page.database.10")
          : t("capacity.page.database.20");
  const withPlan = capacityFor(tier, assumptions, facts, tr, database);
  const unchanged = tier === 1 ? null : capacityFor(tier, assumptions, facts, tr, database, 1);
  const newHere = visible.filter((v) => v.status === "new" || v.changeTier === tier);
  const selected = visible.find((v) => v.node.id === selectedId) ?? null;
  const changeNote = (id: string, at: ChangeTier) =>
    at === 5
      ? t(`nodes.${id}.changes.at5`, nodeDescriptionValues(facts, tr))
      : at === 10
        ? t(`nodes.${id}.changes.at10`, nodeDescriptionValues(facts, tr))
        : t(`nodes.${id}.changes.at20`, nodeDescriptionValues(facts, tr));
  const nodeCopy = (id: string, field: string) =>
    tr(`nodes.${id}.${field}`, nodeDescriptionValues(facts, tr));

  const setNumber = (key: keyof Assumptions) => (value: string) => {
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) setAssumptions((a) => ({ ...a, [key]: n }));
  };

  return (
    <div className={styles.frame}>
      <div className={styles.toolbar}>
        <div className={styles.filters} role="group" aria-label={t("usersGroup")}>
          {TIERS.map((value) => (
            <Button
              key={value}
              size="sm"
              variant={tier === value ? "default" : "secondary"}
              onClick={() => {
                setTier(value);
                setSelectedId(null);
              }}
            >
              {tierLabel(value)}
            </Button>
          ))}
        </div>
        <label className={cx("text-xs font-medium", styles.inlineField)}>
          {t("baseUsers")}
          <Input
            className={styles.numberInput}
            type="number"
            min={1}
            value={assumptions.baseUsers}
            onChange={(e) => setNumber("baseUsers")(e.target.value)}
          />
        </label>
        <label className={cx("text-xs font-medium", styles.inlineField)}>
          {t("askTurns")}
          <Input
            className={styles.numberInput}
            type="number"
            min={0}
            step={1}
            value={assumptions.askTurnsPerUserDay}
            onChange={(e) => setNumber("askTurnsPerUserDay")(e.target.value)}
          />
        </label>
        <label className={cx("text-xs font-medium", styles.inlineField)}>
          {t("costPerQuestion")}
          <Input
            className={styles.numberInput}
            type="number"
            min={0}
            step={0.05}
            value={assumptions.costPerTurnSgd}
            onChange={(e) => setNumber("costPerTurnSgd")(e.target.value)}
          />
        </label>
      </div>

      <div className={styles.legend} role="group" aria-label={t("legend")}>
        {STATUSES.map((s) => (
          <span key={s} className={cx("text-xs", styles.legendItem)}>
            <span className={cx(styles.swatch, STATUS_TONE[s])} aria-hidden="true" />
            {t(`status.${s}`)}
          </span>
        ))}
      </div>

      <div className={styles.archLayout}>
        <div className={styles.canvas}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodeClick={(_, node) =>
              node.type === "arch" && setSelectedId((c) => (c === node.id ? null : node.id))
            }
            onPaneClick={() => setSelectedId(null)}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            fitView
            fitViewOptions={{ padding: 0.08 }}
            minZoom={0.15}
            maxZoom={2.5}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={24} />
            <Controls showInteractive={false} />
          </ReactFlow>
          {selected ? (
            <aside className={styles.details} aria-label={nodeCopy(selected.node.id, "label")}>
              <header className={styles.detailsHeader}>
                <div>
                  <p className={cx("text-xs font-medium", styles.detailsKind)}>
                    {t(`status.${selected.status}`)}
                  </p>
                  <h2 className={cx("text-base font-semibold", styles.detailsTitle)}>
                    {nodeCopy(selected.node.id, "label")}
                  </h2>
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("closeDetails")}
                  onClick={() => setSelectedId(null)}
                >
                  <X />
                </Button>
              </header>
              <div className={styles.detailsBody}>
                <Field label={t("technology")}>{nodeCopy(selected.node.id, "tech")}</Field>
                <Field label={t("whatItDoes")}>{nodeCopy(selected.node.id, "description")}</Field>
                {selected.node.why ? (
                  <Field label={t("whyWeAddIt")}>{nodeCopy(selected.node.id, "why")}</Field>
                ) : null}
                {selected.changeTier ? (
                  <Field label={t("atTier", { tier: tierLabel(tier).toLocaleLowerCase(locale) })}>
                    {changeNote(selected.node.id, selected.changeTier)}
                  </Field>
                ) : null}
                {selected.node.from > 1 ? (
                  <Field label={t("neededFrom")}>{tierLabel(selected.node.from)}</Field>
                ) : null}
                <Field label={t("connectsTo")}>
                  <div className={styles.chips}>
                    {links
                      .filter(([a, b]) => a === selected.node.id || b === selected.node.id)
                      .map(([a, b]) => (a === selected.node.id ? b : a))
                      .map((id) => (
                        <Button
                          key={id}
                          size="sm"
                          variant="secondary"
                          onClick={() => setSelectedId(id)}
                        >
                          {nodeCopy(id, "label")}
                        </Button>
                      ))}
                  </div>
                </Field>
              </div>
            </aside>
          ) : null}
        </div>

        <aside className={styles.capacity} aria-label={t("capacityLabel")}>
          <h2 className="text-base font-semibold">{t("willItCope", { tier: tierLabel(tier) })}</h2>
          <p className={cx("text-xs", styles.muted)}>
            {t("estimateNote", {
              peakShare: assumptions.peakShare,
              pageViews: assumptions.pageViewsPerActiveHour,
              cacheHit: assumptions.cacheHitRate,
              reads: assumptions.readsPerUncachedView,
              readMs: assumptions.avgReadMs,
            })}
          </p>
          <CapacityTable
            title={tier === 1 ? t("currentSetup") : t("withChanges")}
            rows={withPlan}
            loadLabel={(load) => t(`load.${load}`)}
          />
          {unchanged ? (
            <CapacityTable
              title={t("ifNothing")}
              rows={unchanged}
              loadLabel={(load) => t(`load.${load}`)}
            />
          ) : null}
          {newHere.length ? (
            <section className={styles.field}>
              <h3 className={cx("text-xs font-medium", styles.fieldLabel)}>{t("whatChanges")}</h3>
              <ul className={styles.changeList}>
                {newHere.map((v) => (
                  <li key={v.node.id} className="text-sm">
                    <Button size="sm" variant="ghost" onClick={() => setSelectedId(v.node.id)}>
                      {nodeCopy(v.node.id, "label")}
                    </Button>
                    <span className={styles.muted}>
                      {v.status === "new" || !v.changeTier
                        ? nodeCopy(v.node.id, "why")
                        : changeNote(v.node.id, v.changeTier)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function CapacityTable({
  title,
  rows,
  loadLabel,
}: {
  title: string;
  rows: ReturnType<typeof capacityFor>;
  /** The load state in words, so the coloured bar and dot are never the only carrier of it. */
  loadLabel: (load: Load) => string;
}) {
  return (
    <section className={styles.field}>
      <h3 className={cx("text-xs font-medium", styles.fieldLabel)}>{title}</h3>
      <ul className={styles.capacityList}>
        {rows.map((row) => (
          <li key={row.id} className={styles.capacityRow} data-load={row.load}>
            <span className={cx("text-xs font-medium", styles.capacityLabel)}>
              <span className={styles.loadDot} data-load={row.load} aria-hidden="true" />
              {row.label}
              <span className={cx("text-xs font-semibold", styles.loadState)}>
                {loadLabel(row.load)}
              </span>
            </span>
            <span className="text-sm font-semibold">{row.value}</span>
            <span className={cx("text-xs", styles.muted)}>{row.detail}</span>
          </li>
        ))}
      </ul>
    </section>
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

export function ArchitectureDiagram({ facts }: { facts: Facts }) {
  return (
    <ReactFlowProvider>
      <ArchitectureCanvas facts={facts} />
    </ReactFlowProvider>
  );
}
