"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/lib/locale-navigation";
import type { ReactNode } from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn as cx } from "@/lib/utils";
import {
  WRITER_CATEGORY_LABEL,
  baseName,
  nodeId,
  type DataFlowGraph,
  type LaidOutNode,
} from "./data-flow-layout";
import styles from "./data-flow.module.css";

interface DetailsProps {
  graph: DataFlowGraph;
  node: LaidOutNode;
  onClose: () => void;
  onSelect: (id: string) => void;
}

export function DataFlowDetails({ graph, node, onClose, onSelect }: DetailsProps) {
  const t = useTranslations("betty.dataFlow.technical");
  const graphT = useTranslations("betty.dataFlow.graph");
  const { entity } = node;
  const kindLabel = {
    writer: t("ingestion"),
    table:
      entity.kind === "table" && entity.table.kind === "view"
        ? t("databaseView")
        : t("databaseTable"),
    loader: t("loader"),
    module: t("module"),
    component: t("component"),
  }[entity.kind];

  return (
    <aside
      className={styles.details}
      aria-label={t("detailLabel", { kind: kindLabel, label: node.label })}
    >
      <header className={styles.detailsHeader}>
        <div>
          <p className={cx("text-xs font-medium", styles.detailsKind)}>{kindLabel}</p>
          <h2 className={cx("text-base font-semibold", styles.detailsTitle)}>{node.label}</h2>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label={t("close")} onClick={onClose}>
          <X />
        </Button>
      </header>

      <div className={styles.detailsBody}>
        {entity.kind === "writer" ? (
          <>
            <Field label={t("type")}>{t(WRITER_CATEGORY_LABEL[entity.writer.category])}</Field>
            <Field label={t("sourceFile")}>
              <FileName file={entity.writer.file} />
            </Field>
            <Field label={t("writes", { count: entity.writer.tables.length })}>
              <Chips items={entity.writer.tables} onPick={(t) => onSelect(nodeId.table(t))} />
            </Field>
          </>
        ) : null}

        {entity.kind === "table" ? (
          <>
            {entity.table.kind === "view" ? (
              <Field label={t("builtFrom")}>
                <Chips items={entity.table.derivedFrom} onPick={(t) => onSelect(nodeId.table(t))} />
              </Field>
            ) : (
              <Field label={t("writtenBy")}>
                {entity.table.writtenBy.length ? (
                  <Chips
                    items={entity.table.writtenBy}
                    format={baseName}
                    onPick={(f) => onSelect(nodeId.writer(f))}
                  />
                ) : (
                  <Muted>{t("notLoaded")}</Muted>
                )}
              </Field>
            )}
            <Field label={t("readBy")}>
              {entity.table.readBy.length ? (
                <Chips items={entity.table.readBy} onPick={(k) => onSelect(nodeId.loader(k))} />
              ) : (
                <Muted>{t("onlyViews")}</Muted>
              )}
            </Field>
            <Field label={t("usedByViews")}>
              <Chips
                items={graph.tables
                  .filter((t) => t.derivedFrom.includes(entity.table.name))
                  .map((t) => t.name)}
                onPick={(t) => onSelect(nodeId.table(t))}
                empty={t("none")}
              />
            </Field>
          </>
        ) : null}

        {entity.kind === "loader" ? (
          <>
            <Field label={t("endpoint")}>
              <code className={styles.code}>
                {t("endpointValue", { endpoint: entity.loader.endpoint })}
              </code>
            </Field>
            <Field label={t("loaderField")}>
              <FileName file={entity.loader.file} text={`${entity.loader.fn}()`} />
            </Field>
            {entity.loader.route ? (
              <Field label={t("route")}>
                <FileName file={entity.loader.route} />
              </Field>
            ) : null}
            <Field label={t("feedsModules")}>
              <Chips
                items={graph.modules
                  .filter((m) => m.dataKeys.includes(entity.loader.key))
                  .map((m) => m.id)}
                format={(id) => graphT(`${id}.title`)}
                onPick={(id) => onSelect(nodeId.module(id))}
                empty={t("onlyLoaders")}
              />
            </Field>
            {entity.loader.uses.length ? (
              <Field label={t("callsLoaders")}>
                <Chips items={entity.loader.uses} onPick={(k) => onSelect(nodeId.loader(k))} />
              </Field>
            ) : null}
            <Field label={t("reads", { count: entity.loader.tables.length })}>
              <Chips
                items={entity.loader.tables}
                onPick={(t) => onSelect(nodeId.table(t))}
                empty={t("noneDirectly")}
              />
            </Field>
            <Field label={t("walksFiles", { count: entity.loader.via.length })}>
              <FileList files={entity.loader.via} />
            </Field>
          </>
        ) : null}

        {entity.kind === "module" ? (
          <>
            {entity.module.move ? (
              <Field label={t("journey")}>{graphT(`${entity.module.id}.move`)}</Field>
            ) : null}
            <Field label={t("page")}>
              <Link
                className={styles.link}
                href={entity.module.route === "/" ? "/betty" : `/betty${entity.module.route}`}
              >
                {entity.module.route}
              </Link>
            </Field>
            {entity.module.entry ? (
              <Field label={t("entryComponent")}>
                <FileName file={entity.module.entry} />
              </Field>
            ) : null}
            <Field label={t("liveData")}>
              <Chips
                items={entity.module.dataKeys}
                onPick={(k) => onSelect(nodeId.loader(k))}
                empty={t("noLiveData")}
              />
            </Field>
            {entity.module.staticData.length ? (
              <Field label={t("handAuthored")}>
                <FileList files={entity.module.staticData} />
              </Field>
            ) : null}
            <Field label={t("components", { count: entity.module.components.length })}>
              <FileList files={entity.module.components.map((c) => c.file)} />
            </Field>
          </>
        ) : null}

        {entity.kind === "component" ? (
          <>
            <Field label={t("module")}>
              <Chips
                items={[entity.module.id]}
                format={() => graphT(`${entity.module.id}.title`)}
                onPick={(id) => onSelect(nodeId.module(id))}
              />
            </Field>
            <Field label={t("file")}>
              <FileName file={entity.file} />
            </Field>
            <Field label={t("size")}>{t("lines", { count: entity.lines })}</Field>
            <Field label={t("canSee")}>
              <Chips
                items={entity.module.dataKeys}
                onPick={(k) => onSelect(nodeId.loader(k))}
                empty={t("noneLive")}
              />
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

function Chips({
  items,
  onPick,
  format = (s) => s,
  empty,
}: {
  items: string[];
  onPick: (item: string) => void;
  format?: (item: string) => string;
  empty?: string;
}) {
  const t = useTranslations("betty.dataFlow.technical");
  if (!items.length) return <Muted>{empty ?? t("none")}</Muted>;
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

/** A file or function named in this technical view. Plain text: the source repository is private, so nothing links to it. */
function FileName({ file, text }: { file: string; text?: string }) {
  return <code className={cx(styles.code, styles.fileName)}>{text ?? file}</code>;
}

function FileList({ files }: { files: string[] }) {
  const t = useTranslations("betty.dataFlow.technical");
  if (!files.length) return <Muted>{t("none")}</Muted>;
  return (
    <ul className={styles.fileList}>
      {files.map((file) => (
        <li key={file}>
          <FileName file={file} />
        </li>
      ))}
    </ul>
  );
}

function Muted({ children }: { children: ReactNode }) {
  return <p className={cx("text-sm", styles.muted)}>{children}</p>;
}
