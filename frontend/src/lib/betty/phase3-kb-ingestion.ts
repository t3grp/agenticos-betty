import { apiClient } from "@/lib/api-client";
import {
  parsePhase3Envelope,
  Phase3UnavailableError,
  type Phase3Envelope,
  type Phase3UnavailableReason,
} from "@/lib/betty/phase3-extensions";

/**
 * Betty Phase 3 — knowledge-base ingestion workflow (issue #387).
 *
 * Upload any synthetic document (csv/xlsx/pdf/docx/txt/json); the backend
 * extracts, classifies (AP27/ATP/myScheduling/MMS/revenue/unknown), maps
 * rows onto the talent spine (rp + skill + month + account, surrogate
 * spine_line_id), quarantines what does not join, and returns draft
 * artifacts: executive brief, three reconciliations, exception report.
 *
 * Same contract as the extension panels: the labelled synthetic envelope
 * or nothing, no fixture fallback, default-off backend renders an
 * unavailable state. Agents draft, named owner roles sign off outside
 * this page; uploading here persists and commits nothing.
 */

export const KB_INGESTION_ACCEPT = ".csv,.xlsx,.pdf,.docx,.txt,.json";
export const KB_INGESTION_MAX_FILES = 10;

export type KbDocumentReport = {
  filename: string;
  format: string;
  classified_as: string;
  rows_received: number;
  rows_accepted: number;
  rows_quarantined: number;
  refused: boolean;
  refusal_reason: string;
};

export type KbException = {
  filename: string;
  kind?: string;
  row_ref?: string;
  reason: string;
  owner_role: string;
};

export type KbReconciliation = {
  id: string;
  left_label: string;
  left_total: number;
  right_label: string;
  right_total: number;
  matched_total: number;
  unmatched_total: number;
  variance_pct: number;
  placeholder: boolean;
  exceptions: string[];
  owner_role: string;
};

export type KbArtifact = {
  artifact_id: string;
  kind: string;
  title: string;
  state: "draft";
  owner_role: string;
  sign_off_required: true;
  body_markdown: string;
};

export type KbIngestionData = {
  totals: {
    documents: number;
    rows_received: number;
    rows_accepted: number;
    rows_quarantined: number;
    documents_refused: number;
    exceptions: number;
  };
  documents: KbDocumentReport[];
  exceptions: KbException[];
  reconciliations: KbReconciliation[];
  artifacts: KbArtifact[];
  affordability_placeholder: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function numberOr(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function stringOr(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

/**
 * Normalise the backend ingestion answer for display. Structural only:
 * anything missing renders as empty/zero rather than invented figures,
 * and the envelope check upstream has already refused unlabelled data.
 */
export function normalizeKbIngestionData(data: unknown): KbIngestionData {
  const record = isRecord(data) ? data : {};
  const totals = isRecord(record.totals) ? record.totals : {};
  const documents = Array.isArray(record.documents) ? record.documents : [];
  const exceptions = Array.isArray(record.exceptions) ? record.exceptions : [];
  const reconciliations = Array.isArray(record.reconciliations) ? record.reconciliations : [];
  const artifacts = Array.isArray(record.artifacts) ? record.artifacts : [];
  return {
    totals: {
      documents: numberOr(totals.documents),
      rows_received: numberOr(totals.rows_received),
      rows_accepted: numberOr(totals.rows_accepted),
      rows_quarantined: numberOr(totals.rows_quarantined),
      documents_refused: numberOr(totals.documents_refused),
      exceptions: numberOr(totals.exceptions),
    },
    documents: documents.filter(isRecord).map((doc) => ({
      filename: stringOr(doc.filename),
      format: stringOr(doc.format),
      classified_as: stringOr(doc.classified_as, "unknown"),
      rows_received: numberOr(doc.rows_received),
      rows_accepted: numberOr(doc.rows_accepted),
      rows_quarantined: numberOr(doc.rows_quarantined),
      refused: doc.refused === true,
      refusal_reason: stringOr(doc.refusal_reason),
    })),
    exceptions: exceptions.filter(isRecord).map((item) => ({
      filename: stringOr(item.filename),
      kind: typeof item.kind === "string" ? item.kind : undefined,
      row_ref: typeof item.row_ref === "string" ? item.row_ref : undefined,
      reason: stringOr(item.reason),
      owner_role: stringOr(item.owner_role),
    })),
    reconciliations: reconciliations.filter(isRecord).map((rec) => ({
      id: stringOr(rec.id),
      left_label: stringOr(rec.left_label),
      left_total: numberOr(rec.left_total),
      right_label: stringOr(rec.right_label),
      right_total: numberOr(rec.right_total),
      matched_total: numberOr(rec.matched_total),
      unmatched_total: numberOr(rec.unmatched_total),
      variance_pct: numberOr(rec.variance_pct),
      placeholder: rec.placeholder === true,
      exceptions: Array.isArray(rec.exceptions)
        ? rec.exceptions.filter((entry): entry is string => typeof entry === "string")
        : [],
      owner_role: stringOr(rec.owner_role),
    })),
    artifacts: artifacts.filter(isRecord).map((artifact) => ({
      artifact_id: stringOr(artifact.artifact_id),
      kind: stringOr(artifact.kind),
      title: stringOr(artifact.title),
      state: "draft",
      owner_role: stringOr(artifact.owner_role),
      sign_off_required: true,
      body_markdown: stringOr(artifact.body_markdown),
    })),
    affordability_placeholder: record.affordability_placeholder === true,
  };
}

export function kbUnavailableReason(error: unknown): Phase3UnavailableReason {
  return error instanceof Phase3UnavailableError ? error.reason : "error";
}

async function envelopeFrom(request: Promise<unknown>): Promise<Phase3Envelope<KbIngestionData>> {
  const envelope = parsePhase3Envelope(await request);
  return { ...envelope, data: normalizeKbIngestionData(envelope.data) };
}

/** The synthetic planted-mismatch batch, for seeing the workflow end to end. */
export function fetchKbIngestionSynthetic(): Promise<Phase3Envelope<KbIngestionData>> {
  return envelopeFrom(apiClient.get<unknown>("/betty/phase3/kb-ingestion/synthetic"));
}

/**
 * Upload one batch for ingestion. The synthetic declaration is part of
 * the form: this surface has no client-data path, and the backend refuses
 * a batch that does not declare itself synthetic.
 */
export function uploadKbIngestion(files: File[]): Promise<Phase3Envelope<KbIngestionData>> {
  const form = new FormData();
  form.append("data_classification", "synthetic");
  for (const file of files.slice(0, KB_INGESTION_MAX_FILES)) {
    form.append("files", file);
  }
  return envelopeFrom(apiClient.post<unknown>("/betty/phase3/kb-ingestion/ingest", form));
}
