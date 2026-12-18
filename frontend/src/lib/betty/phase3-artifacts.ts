import { apiClient } from "@/lib/api-client";
import {
  parsePhase3Envelope,
  Phase3UnavailableError,
  type Phase3UnavailableReason,
} from "@/lib/betty/phase3-extensions";

/**
 * Betty Phase 3 artifact views (issue #387): every module output as one
 * named artifact — brief, reconciliation, exception report, sign-off
 * queue — read from `/api/v1/betty/phase3/artifacts*` through the
 * platform proxy.
 *
 * Same contract as the extension panels: the labelled synthetic
 * envelope or nothing, no fixture fallback, and a default-off backend
 * renders an unavailable state instead of invented figures. An artifact
 * view is a draft that commits nothing; sign-off roles are shown so a
 * named owner knows what awaits them.
 */

export type Phase3ArtifactCatalogEntry = {
  slug: string;
  kind: string;
  title: string;
  description: string;
  owner_role: string;
  required_roles: string[];
  available: boolean;
  draft_pr: number;
};

export type Phase3ArtifactSection = {
  name: string;
  shape: "list" | "object" | "value";
  count: number;
};

export type Phase3Artifact = {
  artifact_id: string;
  slug: string;
  kind: string;
  title: string;
  description: string;
  owner_role: string;
  required_roles: string[];
  state: "draft";
  synthetic: true;
  commits_nothing: true;
  commitment_state: string;
  sign_off: { state: "pending"; required_roles: string[]; decisions: unknown[] };
  content_hash: string;
  sections: Phase3ArtifactSection[];
  body: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringOr(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/** Structural normalisation: missing fields render empty, never invented. */
export function normalizeArtifactCatalog(data: unknown): Phase3ArtifactCatalogEntry[] {
  const record = isRecord(data) ? data : {};
  const artifacts = Array.isArray(record.artifacts) ? record.artifacts : [];
  return artifacts.filter(isRecord).map((entry) => ({
    slug: stringOr(entry.slug),
    kind: stringOr(entry.kind),
    title: stringOr(entry.title),
    description: stringOr(entry.description),
    owner_role: stringOr(entry.owner_role),
    required_roles: stringList(entry.required_roles),
    available: entry.available === true,
    draft_pr: typeof entry.draft_pr === "number" ? entry.draft_pr : 0,
  }));
}

/**
 * One artifact, refused unless it wears the draft/synthetic/
 * commits-nothing label itself (the envelope check is upstream).
 */
export function normalizeArtifact(data: unknown): Phase3Artifact {
  const record = isRecord(data) ? data : {};
  const artifact = isRecord(record.artifact) ? record.artifact : {};
  if (
    artifact.state !== "draft" ||
    artifact.synthetic !== true ||
    artifact.commits_nothing !== true ||
    typeof artifact.slug !== "string" ||
    typeof artifact.content_hash !== "string"
  ) {
    throw new Phase3UnavailableError("error", null);
  }
  const signOff = isRecord(artifact.sign_off) ? artifact.sign_off : {};
  const sections = Array.isArray(artifact.sections) ? artifact.sections : [];
  return {
    artifact_id: stringOr(artifact.artifact_id),
    slug: artifact.slug,
    kind: stringOr(artifact.kind),
    title: stringOr(artifact.title),
    description: stringOr(artifact.description),
    owner_role: stringOr(artifact.owner_role),
    required_roles: stringList(artifact.required_roles),
    state: "draft",
    synthetic: true,
    commits_nothing: true,
    commitment_state: stringOr(artifact.commitment_state),
    sign_off: {
      state: "pending",
      required_roles: stringList(signOff.required_roles),
      decisions: Array.isArray(signOff.decisions) ? signOff.decisions : [],
    },
    content_hash: artifact.content_hash,
    sections: sections.filter(isRecord).map((section) => ({
      name: stringOr(section.name),
      shape:
        section.shape === "list" || section.shape === "object" ? section.shape : "value",
      count: typeof section.count === "number" ? section.count : 0,
    })),
    body: artifact.body ?? null,
  };
}

export function artifactUnavailableReason(error: unknown): Phase3UnavailableReason {
  if (error instanceof Phase3UnavailableError) return error.reason;
  return "error";
}

export async function fetchArtifactCatalog(): Promise<Phase3ArtifactCatalogEntry[]> {
  const payload = await apiClient.get<unknown>("/betty/phase3/artifacts");
  return normalizeArtifactCatalog(parsePhase3Envelope(payload).data);
}

export async function fetchArtifact(slug: string): Promise<Phase3Artifact> {
  const payload = await apiClient.get<unknown>(
    `/betty/phase3/artifacts/${encodeURIComponent(slug)}`,
  );
  return normalizeArtifact(parsePhase3Envelope(payload).data);
}

/**
 * Saved artifacts + recorded sign-off (issue #387). A saved artifact is
 * a durable draft; a decision is recorded against a named owner role
 * by the signed-in person. Signing off records a review — it commits
 * no headcount, budget or hire, and this module exposes no path that
 * could turn it into one.
 */
export type Phase3SignOffDecision = {
  actor_user_id: string;
  actor_role: string;
  decision: "approve" | "request_changes" | "reject";
  rationale: string;
  decided_at: string;
};

export type Phase3SavedArtifact = {
  id: string;
  artifact_id: string;
  slug: string;
  kind: string;
  title: string;
  owner_role: string;
  required_roles: string[];
  state: "draft" | "pending_sign_off" | "signed_off" | "changes_requested" | "rejected";
  synthetic: true;
  commits_nothing: true;
  commitment_state: "none";
  content_hash: string;
  created_at: string | null;
  sign_off: {
    state: string;
    required_roles: string[];
    missing_roles: string[];
    decisions: Phase3SignOffDecision[];
  };
};

export type Phase3AuditEntry = {
  event: string;
  actor_user_id: string | null;
  actor_kind: string;
  actor_role: string | null;
  detail: Record<string, unknown>;
  created_at: string | null;
};

const SAVED_STATES = [
  "draft",
  "pending_sign_off",
  "signed_off",
  "changes_requested",
  "rejected",
] as const;

/** Refuse a stored answer that does not wear the synthetic/no-commit label. */
export function parseStoredEnvelope(payload: unknown): Record<string, unknown> {
  if (!isRecord(payload)) throw new Phase3UnavailableError("error", null);
  if (
    payload.synthetic !== true ||
    payload.persisted !== true ||
    payload.commits_nothing !== true ||
    payload.commitment_state !== "none"
  ) {
    throw new Phase3UnavailableError("error", null);
  }
  return isRecord(payload.data) ? payload.data : {};
}

export function normalizeSavedArtifact(data: unknown): Phase3SavedArtifact {
  const record = isRecord(data) ? data : {};
  const artifact = isRecord(record.artifact) ? record.artifact : record;
  if (
    artifact.synthetic !== true ||
    artifact.commits_nothing !== true ||
    artifact.commitment_state !== "none" ||
    typeof artifact.id !== "string" ||
    !SAVED_STATES.includes(artifact.state as (typeof SAVED_STATES)[number])
  ) {
    throw new Phase3UnavailableError("error", null);
  }
  const signOff = isRecord(artifact.sign_off) ? artifact.sign_off : {};
  const decisions = Array.isArray(signOff.decisions) ? signOff.decisions : [];
  return {
    id: artifact.id,
    artifact_id: stringOr(artifact.artifact_id),
    slug: stringOr(artifact.slug),
    kind: stringOr(artifact.kind),
    title: stringOr(artifact.title),
    owner_role: stringOr(artifact.owner_role),
    required_roles: stringList(artifact.required_roles),
    state: artifact.state as Phase3SavedArtifact["state"],
    synthetic: true,
    commits_nothing: true,
    commitment_state: "none",
    content_hash: stringOr(artifact.content_hash),
    created_at: typeof artifact.created_at === "string" ? artifact.created_at : null,
    sign_off: {
      state: stringOr(signOff.state),
      required_roles: stringList(signOff.required_roles),
      missing_roles: stringList(signOff.missing_roles),
      decisions: decisions.filter(isRecord).map((entry) => ({
        actor_user_id: stringOr(entry.actor_user_id),
        actor_role: stringOr(entry.actor_role),
        decision:
          entry.decision === "request_changes" || entry.decision === "reject"
            ? entry.decision
            : "approve",
        rationale: stringOr(entry.rationale),
        decided_at: stringOr(entry.decided_at),
      })),
    },
  };
}

export async function saveArtifact(
  artifact: Phase3Artifact,
): Promise<Phase3SavedArtifact> {
  const payload = await apiClient.post<unknown>("/betty/phase3/artifacts/saved", {
    data_classification: "synthetic",
    slug: artifact.slug,
    body: artifact.body,
    content_hash: artifact.content_hash,
  });
  return normalizeSavedArtifact(parseStoredEnvelope(payload));
}

export async function fetchSavedArtifacts(): Promise<Phase3SavedArtifact[]> {
  const payload = await apiClient.get<unknown>("/betty/phase3/artifacts/saved");
  const data = parseStoredEnvelope(payload);
  const artifacts = Array.isArray(data.artifacts) ? data.artifacts : [];
  return artifacts.map((entry) => normalizeSavedArtifact(entry));
}

export async function recordSignOff(
  savedId: string,
  role: string,
  decision: Phase3SignOffDecision["decision"],
  rationale: string,
): Promise<Phase3SavedArtifact> {
  const payload = await apiClient.post<unknown>(
    `/betty/phase3/artifacts/saved/${encodeURIComponent(savedId)}/sign-off`,
    { data_classification: "synthetic", role, decision, rationale },
  );
  return normalizeSavedArtifact(parseStoredEnvelope(payload));
}

export async function fetchArtifactAudit(savedId: string): Promise<Phase3AuditEntry[]> {
  const payload = await apiClient.get<unknown>(
    `/betty/phase3/artifacts/saved/${encodeURIComponent(savedId)}/audit`,
  );
  const data = parseStoredEnvelope(payload);
  const entries = Array.isArray(data.audit_log) ? data.audit_log : [];
  return entries.filter(isRecord).map((entry) => ({
    event: stringOr(entry.event),
    actor_user_id: typeof entry.actor_user_id === "string" ? entry.actor_user_id : null,
    actor_kind: stringOr(entry.actor_kind),
    actor_role: typeof entry.actor_role === "string" ? entry.actor_role : null,
    detail: isRecord(entry.detail) ? entry.detail : {},
    created_at: typeof entry.created_at === "string" ? entry.created_at : null,
  }));
}
