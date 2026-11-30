import { describe, expect, it } from "vitest";
import graphData from "@/lib/betty/data-flow-graph.json";
import type { DataFlowGraph } from "@/lib/betty/data-flow-types";
import { hydrateFlow } from "@/components/betty/data-flow/business-flow";
import { INFRASTRUCTURE_PRODUCTS } from "@/lib/betty/copy-orgs";
import {
  DATA_FLOW_TECHNICAL_ENV,
  buildBusinessFlow,
  loadDataFlow,
  toPublicFlow,
} from "./data-flow";

const graph = graphData as DataFlowGraph;

describe("loadDataFlow", () => {
  it("sends the technical graph only when the server flag is exactly true", () => {
    for (const env of [
      {},
      { [DATA_FLOW_TECHNICAL_ENV]: "1" },
      { [DATA_FLOW_TECHNICAL_ENV]: "TRUE" },
      { [DATA_FLOW_TECHNICAL_ENV]: "" },
    ]) {
      const result = loadDataFlow(env);
      expect(result.technical).toBeNull();
      expect(result.flow.technical).toBe(false);
    }
    const on = loadDataFlow({ [DATA_FLOW_TECHNICAL_ENV]: "true" });
    expect(on.technical?.graph.tables).toEqual(graph.tables);
    expect(Object.keys(on.technical?.graph ?? {}).sort()).toEqual([
      "architecture",
      "loaders",
      "modules",
      "tables",
      "writers",
    ]);
    expect(on.technical?.graph.architecture).not.toHaveProperty("models");
    // Every model identifier, and the two families the scan names, stay out of the whole payload.
    const payload = JSON.stringify(on);
    for (const model of Object.values(graph.architecture.models))
      expect(payload).not.toContain(model);
    expect(payload).not.toContain("claude-");
    expect(payload).not.toContain("embed-v4");
    expect(on.flow.technical).toBe(true);
  });

  it("reads the process environment by default", () => {
    expect(loadDataFlow().technical).toBeNull();
  });

  it("keeps every source path, table name, loader and component file out of the public payload", () => {
    const loaded = loadDataFlow({});
    const shipped = JSON.stringify(loaded);
    // A table can share its name with a topic or a source ("skills"); those ids are public.
    const publicIds = new Set([
      ...loaded.flow.sources.map((s) => s.id),
      ...loaded.flow.topics.map((t) => t.id),
      ...loaded.flow.modules.map((m) => m.id),
    ]);
    for (const table of graph.tables)
      if (!publicIds.has(table.name)) expect(shipped).not.toContain(`"${table.name}"`);
    for (const writer of graph.writers) expect(shipped).not.toContain(writer.file);
    for (const loader of graph.loaders) {
      expect(shipped).not.toContain(loader.file);
      expect(shipped).not.toContain(loader.fn);
      expect(shipped).not.toContain(loader.endpoint);
    }
    for (const mod of graph.modules) {
      expect(shipped).not.toContain(mod.entry ?? "no entry");
      for (const component of mod.components) expect(shipped).not.toContain(component.file);
    }
    expect(shipped).not.toMatch(/scripts\/|\.tsx?"|\.mjs|\.sql/);
    expect(shipped).not.toMatch(INFRASTRUCTURE_PRODUCTS);
    expect(loaded.facts).not.toHaveProperty("models");
  });

  it("keeps the same boxes and links in the public payload, only without the technical lists", () => {
    const full = buildBusinessFlow(graph);
    const publicFlow = loadDataFlow({}).flow;
    expect(publicFlow.sources.map((s) => s.id)).toEqual(full.sources.map((s) => s.source.id));
    expect(publicFlow.sources.map((s) => s.topics)).toEqual(full.sources.map((s) => s.topics));
    expect(publicFlow.topics.map((t) => t.modules)).toEqual(full.topics.map((t) => t.modules));
    expect(publicFlow.sources.every((s) => s.writers.length === 0 && s.tables.length === 0)).toBe(
      true,
    );
    expect(publicFlow.topics.every((t) => t.tables.length === 0)).toBe(true);
  });

  it("restores the catalog entries on the client and keeps the lists when technical", () => {
    const full = buildBusinessFlow(graph);
    const restored = hydrateFlow(toPublicFlow(full, true));
    expect(restored.technical).toBe(true);
    expect(restored.sources.map((s) => [s.source.id, s.writers, s.tables])).toEqual(
      full.sources.map((s) => [s.source.id, s.writers, s.tables]),
    );
    expect(restored.topics.map((t) => [t.topic.id, t.tables])).toEqual(
      full.topics.map((t) => [t.topic.id, t.tables]),
    );
    expect(restored.modules).toEqual(full.modules);
  });

  it("marks a module made of prepared content as having no data", () => {
    const flow = buildBusinessFlow(graph);
    for (const mod of graph.modules)
      expect(flow.modules.find((m) => m.id === mod.id)?.hasData).toBe(mod.dataKeys.length > 0);
  });
});
