"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import { useBettyPhase3Status } from "@/hooks/use-betty-phase3-extensions";
import {
  artifactUnavailableReason,
  fetchArtifact,
  fetchArtifactAudit,
  fetchArtifactCatalog,
  fetchSavedArtifacts,
  recordSignOff,
  saveArtifact,
  type Phase3Artifact,
  type Phase3ArtifactCatalogEntry,
  type Phase3AuditEntry,
  type Phase3SavedArtifact,
  type Phase3SignOffDecision,
} from "@/lib/betty/phase3-artifacts";

/**
 * Betty Phase 3 artifact views (issue #387): every module output as one
 * named artifact — brief, reconciliation, exception report, sign-off
 * queue — with its sections, provenance hash and the owner roles whose
 * sign-off the draft needs.
 *
 * Same gates as the extension panels: a default-off backend renders an
 * unavailable state with no figures and no fixture fallback. Viewing an
 * artifact persists and commits nothing; agents draft, named owners
 * sign off.
 */

const CARD =
  "min-w-0 rounded-2xl border border-[var(--betty-border)] bg-[var(--betty-surface)] p-6";
const MUTED = "text-sm leading-relaxed text-[var(--betty-text-muted)]";
const CHIP =
  "inline-flex items-center rounded-full border border-[var(--betty-border)] px-2 py-0.5 text-xs font-medium";
const BUTTON =
  "min-h-9 rounded-lg border border-[var(--betty-border)] bg-[var(--betty-surface)] px-4 text-sm font-medium disabled:opacity-60";

function ArtifactDetail({
  artifact,
  onSave,
  saving,
}: {
  artifact: Phase3Artifact;
  onSave: () => void;
  saving: boolean;
}) {
  const t = useTranslations("betty.phase3.artifacts");
  return (
    <article className={CARD}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-lg font-semibold">{artifact.title}</h3>
        <span className={CHIP}>{artifact.kind}</span>
        <span className={CHIP}>{t("draftBadge")}</span>
        <span className={CHIP}>{t("syntheticBadge")}</span>
      </div>
      <p className={`mt-2 ${MUTED}`}>{artifact.description}</p>
      <dl className="mt-4 space-y-1 text-sm">
        <div>{t("ownerRole", { role: artifact.owner_role })}</div>
        <div>
          {t("signOffPending", { roles: artifact.sign_off.required_roles.join(", ") })}
        </div>
        <div>{t("commitment", { state: artifact.commitment_state })}</div>
        <div className="break-all">
          {t("provenance", { id: artifact.artifact_id, hash: artifact.content_hash })}
        </div>
      </dl>
      <h4 className="mt-4 text-sm font-semibold">{t("sections")}</h4>
      <ul className="mt-2 flex flex-wrap gap-2">
        {artifact.sections.map((section) => (
          <li key={section.name} className={CHIP}>
            {t("section", {
              name: section.name,
              shape: section.shape,
              count: section.count,
            })}
          </li>
        ))}
      </ul>
      <button type="button" className={`${BUTTON} mt-4`} disabled={saving} onClick={onSave}>
        {t("saveDraft")}
      </button>
      <details className="mt-4">
        <summary className="cursor-pointer text-sm font-medium">{t("body")}</summary>
        <pre className="mt-2 max-h-96 overflow-auto rounded-lg border border-[var(--betty-border)] p-3 text-xs">
          {JSON.stringify(artifact.body, null, 2)}
        </pre>
      </details>
    </article>
  );
}


function SavedArtifacts({
  saved,
  onDecide,
  audit,
  onAudit,
}: {
  saved: Phase3SavedArtifact[];
  onDecide: (
    id: string,
    role: string,
    decision: Phase3SignOffDecision["decision"],
    rationale: string,
  ) => void;
  audit: Record<string, Phase3AuditEntry[]>;
  onAudit: (id: string) => void;
}) {
  const t = useTranslations("betty.phase3.artifacts");
  const [role, setRole] = useState("");
  const [decision, setDecision] =
    useState<Phase3SignOffDecision["decision"]>("approve");
  const [rationale, setRationale] = useState("");
  if (saved.length === 0) return null;
  return (
    <div className={CARD}>
      <h3 className="text-lg font-semibold">{t("savedTitle")}</h3>
      <p className={`mt-2 ${MUTED}`}>{t("savedIntro")}</p>
      <ul className="mt-4 space-y-4">
        {saved.map((entry) => (
          <li
            key={entry.id}
            className="min-w-0 rounded-xl border border-[var(--betty-border)] p-4"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{entry.title}</span>
              <span className={CHIP}>{entry.state}</span>
              <span className={CHIP}>{t("draftBadge")}</span>
            </div>
            <p className={`mt-1 ${MUTED}`}>
              {entry.sign_off.missing_roles.length > 0
                ? t("signOffPending", {
                    roles: entry.sign_off.missing_roles.join(", "),
                  })
                : t("signOffComplete")}
            </p>
            {entry.sign_off.decisions.map((item) => (
              <p key={`${item.actor_role}-${item.decided_at}`} className={`mt-1 ${MUTED}`}>
                {t("decisionLine", {
                  role: item.actor_role,
                  decision: item.decision,
                  when: item.decided_at,
                })}
              </p>
            ))}
            {entry.state === "pending_sign_off" && (
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <label className="text-sm">
                  {t("roleLabel")}
                  <select
                    className="ml-2 min-h-9 rounded-lg border border-[var(--betty-border)] bg-[var(--betty-surface)] px-2"
                    value={role}
                    onChange={(event) => setRole(event.target.value)}
                  >
                    <option value="">{t("rolePlaceholder")}</option>
                    {entry.sign_off.missing_roles.map((missing) => (
                      <option key={missing} value={missing}>
                        {missing}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm">
                  {t("decisionLabel")}
                  <select
                    className="ml-2 min-h-9 rounded-lg border border-[var(--betty-border)] bg-[var(--betty-surface)] px-2"
                    value={decision}
                    onChange={(event) =>
                      setDecision(
                        event.target.value as Phase3SignOffDecision["decision"],
                      )
                    }
                  >
                    <option value="approve">{t("approve")}</option>
                    <option value="request_changes">{t("requestChanges")}</option>
                    <option value="reject">{t("reject")}</option>
                  </select>
                </label>
                <label className="text-sm">
                  {t("rationaleLabel")}
                  <input
                    className="ml-2 min-h-9 rounded-lg border border-[var(--betty-border)] bg-[var(--betty-surface)] px-2"
                    value={rationale}
                    onChange={(event) => setRationale(event.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className={BUTTON}
                  disabled={role === ""}
                  onClick={() => onDecide(entry.id, role, decision, rationale)}
                >
                  {t("recordDecision")}
                </button>
              </div>
            )}
            <button
              type="button"
              className={`${BUTTON} mt-3`}
              onClick={() => onAudit(entry.id)}
            >
              {t("auditTrail")}
            </button>
            {(audit[entry.id] ?? []).map((item, index) => (
              <p key={`${item.event}-${index}`} className={`mt-1 ${MUTED}`}>
                {t("auditLine", {
                  event: item.event,
                  actor: item.actor_role ?? item.actor_kind,
                  when: item.created_at ?? "",
                })}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function BettyPhase3Artifacts() {
  const t = useTranslations("betty.phase3.artifacts");
  const status = useBettyPhase3Status();
  const [catalog, setCatalog] = useState<Phase3ArtifactCatalogEntry[] | null>(null);
  const [artifact, setArtifact] = useState<Phase3Artifact | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingSlug, setLoadingSlug] = useState<string | null>(null);
  const [saved, setSaved] = useState<Phase3SavedArtifact[]>([]);
  const [saving, setSaving] = useState(false);
  const [audit, setAudit] = useState<Record<string, Phase3AuditEntry[]>>({});

  const enabled = status.data?.data.enabled === true;

  useEffect(() => {
    if (!enabled || catalog !== null) return;
    let cancelled = false;
    fetchArtifactCatalog()
      .then((entries) => {
        if (!cancelled) setCatalog(entries);
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(artifactUnavailableReason(caught));
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, catalog]);

  if (status.isPending) return <p role="status">{t("loading")}</p>;
  if (!enabled || error !== null) {
    return (
      <div className={CARD} role="note">
        <h2 className="text-lg font-semibold">{t("title")}</h2>
        <p className={`mt-2 ${MUTED}`}>{t("unavailable")}</p>
      </div>
    );
  }

  const refreshSaved = () => {
    fetchSavedArtifacts()
      .then(setSaved)
      .catch(() => setSaved([]));
  };

  useEffect(() => {
    if (enabled) refreshSaved();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  const open = (slug: string) => {
    setLoadingSlug(slug);
    fetchArtifact(slug)
      .then(setArtifact)
      .catch((caught: unknown) => setError(artifactUnavailableReason(caught)))
      .finally(() => setLoadingSlug(null));
  };

  return (
    <div className="min-w-0 space-y-6">
      <div className={CARD}>
        <h2 className="text-lg font-semibold">{t("title")}</h2>
        <p className={`mt-2 ${MUTED}`}>{t("intro")}</p>
        {catalog === null ? (
          <p role="status" className="mt-4">
            {t("loading")}
          </p>
        ) : (
          <ul className="mt-4 grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {catalog.map((entry) => (
              <li
                key={entry.slug}
                className="min-w-0 rounded-xl border border-[var(--betty-border)] p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{entry.title}</span>
                  <span className={CHIP}>{entry.kind}</span>
                </div>
                <p className={`mt-1 ${MUTED}`}>{entry.description}</p>
                <p className={`mt-1 ${MUTED}`}>
                  {t("ownerRole", { role: entry.owner_role })}
                </p>
                <button
                  type="button"
                  className={`${BUTTON} mt-3`}
                  disabled={!entry.available || loadingSlug === entry.slug}
                  onClick={() => open(entry.slug)}
                >
                  {entry.available
                    ? t("open")
                    : t("notMerged", { pr: entry.draft_pr })}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {artifact !== null && (
        <ArtifactDetail
          artifact={artifact}
          saving={saving}
          onSave={() => {
            setSaving(true);
            saveArtifact(artifact)
              .then(() => refreshSaved())
              .catch((caught: unknown) => setError(artifactUnavailableReason(caught)))
              .finally(() => setSaving(false));
          }}
        />
      )}
      <SavedArtifacts
        saved={saved}
        audit={audit}
        onAudit={(id) => {
          fetchArtifactAudit(id)
            .then((entries) => setAudit((prev) => ({ ...prev, [id]: entries })))
            .catch((caught: unknown) => setError(artifactUnavailableReason(caught)));
        }}
        onDecide={(id, role, decision, rationale) => {
          recordSignOff(id, role, decision, rationale)
            .then(() => refreshSaved())
            .catch((caught: unknown) => setError(artifactUnavailableReason(caught)));
        }}
      />
    </div>
  );
}
