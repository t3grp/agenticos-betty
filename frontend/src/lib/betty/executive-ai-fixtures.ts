// i18n-exempt: synthetic aggregate rows for tests, not product copy.
import type { BettyRow } from "./tables-source";
import {
  buildExecutiveAiData,
  type ExecutiveAiData,
  type MaturityDimensionNames,
} from "./executive-ai";

function row(values: Record<string, unknown>): BettyRow {
  return {
    country_code: "SG",
    dataset_key: "m1.ai-maturity-assessment",
    row_kind: "dimension",
    row_key: "0001",
    group_key: null,
    label: "literacy",
    code: "up",
    text_value: "High",
    number_value: 4,
    flag_value: false,
    note: null,
    is_estimate: false,
    refreshed_at: "2026-11-20T00:00:00Z",
    ...values,
  } as BettyRow;
}

/** Synthetic `agg_m1_ai_reference` rows: 3 maturity dimensions, 2 AI-first questions, 1 insights column. */
export function executiveAiFixtureRows(): BettyRow[] {
  // i18n-exempt: synthetic fixture copy for tests, not product copy.
  return [
    row({
      row_key: "0001",
      label: "literacy",
      code: "up",
      text_value: "High",
      number_value: 4,
      flag_value: false,
    }),
    row({
      row_key: "0002",
      label: "fluency",
      code: "flat",
      text_value: "Medium",
      number_value: 2,
      flag_value: true,
    }),
    row({
      row_key: "0003",
      label: "adoption",
      code: "down",
      text_value: "Low",
      number_value: 3,
      flag_value: false,
    }),
    row({
      country_code: "SEA",
      dataset_key: "m1.ai-first-questions",
      row_kind: "statement",
      row_key: "01",
      label: "Do people understand AI, or just use it?",
      code: "ai_literacy_score",
      text_value: "AI Literacy",
      number_value: 72,
      flag_value: false,
      note: "both",
    }),
    row({
      country_code: "SEA",
      dataset_key: "m1.ai-first-questions",
      row_kind: "statement",
      row_key: "02",
      label: "Can people do the hard AI work?",
      code: "workforce_capability_score",
      text_value: "AI Fluency Depth",
      number_value: 48,
      flag_value: true,
      note: "both",
    }),
    row({
      dataset_key: "m1.ai-insights",
      row_kind: "column",
      row_key: "0001",
      group_key: "literacy",
      label: "AI literacy", // i18n-exempt: synthetic source label used only in tests and captures.
      text_value: "What the literacy data says",
    }),
    row({
      dataset_key: "m1.ai-insights",
      row_kind: "metric",
      row_key: "0001-0001",
      group_key: "literacy",
      label: "Verified literate",
      text_value: "62%",
    }),
    row({
      dataset_key: "m1.ai-insights",
      row_kind: "list_item",
      row_key: "0001-0001",
      group_key: "literacy",
      label: "Most people can name the tools",
    }),
    row({
      dataset_key: "m1.ai-insights",
      row_kind: "headline",
      row_key: "working-0001",
      group_key: "working",
      label: "Training reach is wide",
    }),
    row({
      dataset_key: "m1.ai-insights",
      row_kind: "headline",
      row_key: "fixing-0001",
      group_key: "fixing",
      label: "Depth is thin at the top",
    }),
    row({
      dataset_key: "m1.ai-insights",
      row_kind: "dumbbell",
      row_key: "0001",
      label: "Beginner",
      text_value: "Beginner share",
      number_value: 74,
      note: "Share of AI-skilled people",
    }),
    row({
      dataset_key: "m1.ai-insights",
      row_kind: "programme",
      row_key: "literacy-0001",
      group_key: "literacy",
      label: "AI basics",
      number_value: 12000,
    }),
  ];
}

export function executiveAiFixtureData(names?: MaturityDimensionNames): ExecutiveAiData {
  return buildExecutiveAiData(executiveAiFixtureRows(), names);
}
