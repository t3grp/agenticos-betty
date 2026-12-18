import { describe, expect, it } from "vitest";

import {
  normalizeArtifact,
  normalizeArtifactCatalog,
  normalizeSavedArtifact,
  parseStoredEnvelope,
} from "@/lib/betty/phase3-artifacts";

const ARTIFACT = {
  artifact_id: "atp_signoff:abc123",
  slug: "atp_signoff",
  kind: "sign_off_queue",
  title: "ATP sign-off queue",
  description: "What awaits owner sign-off.",
  owner_role: "rp_lead",
  required_roles: ["rp_lead", "engine_lead", "tsc_finance", "cg_lead"],
  state: "draft",
  synthetic: true,
  commits_nothing: true,
  commitment_state: "none - draft record only",
  sign_off: { state: "pending", required_roles: ["rp_lead"], decisions: [] },
  content_hash: "abc123",
  sections: [{ name: "queue", shape: "list", count: 3 }],
  body: { queue: [] },
};

describe("phase3 artifacts", () => {
  it("normalises the catalog", () => {
    const catalog = normalizeArtifactCatalog({
      artifacts: [
        {
          slug: "atp_signoff",
          kind: "sign_off_queue",
          title: "ATP sign-off queue",
          description: "x",
          owner_role: "rp_lead",
          required_roles: ["rp_lead"],
          available: true,
          draft_pr: 408,
        },
      ],
    });
    expect(catalog).toHaveLength(1);
    expect(catalog[0]?.available).toBe(true);
  });

  it("normalises a labelled draft artifact", () => {
    const artifact = normalizeArtifact({ artifact: ARTIFACT });
    expect(artifact.kind).toBe("sign_off_queue");
    expect(artifact.sign_off.state).toBe("pending");
    expect(artifact.sections[0]?.count).toBe(3);
  });

  it("normalises a saved artifact and its decisions", () => {
    const saved = normalizeSavedArtifact({
      artifact: {
        id: "row-1",
        artifact_id: "atp_signoff:abc123",
        slug: "atp_signoff",
        kind: "sign_off_queue",
        title: "ATP sign-off queue",
        owner_role: "rp_lead",
        required_roles: ["rp_lead", "tsc_finance"],
        state: "pending_sign_off",
        synthetic: true,
        commits_nothing: true,
        commitment_state: "none",
        content_hash: "abc123",
        created_at: "2027-01-10T00:00:00Z",
        sign_off: {
          state: "pending_sign_off",
          required_roles: ["rp_lead", "tsc_finance"],
          missing_roles: ["tsc_finance"],
          decisions: [
            {
              actor_user_id: "user-1",
              actor_role: "rp_lead",
              decision: "approve",
              rationale: "reviewed",
              decided_at: "2027-01-10T01:00:00Z",
            },
          ],
        },
      },
    });
    expect(saved.state).toBe("pending_sign_off");
    expect(saved.sign_off.missing_roles).toEqual(["tsc_finance"]);
    expect(saved.commitment_state).toBe("none");
  });

  it("refuses a stored envelope that commits something", () => {
    expect(() =>
      parseStoredEnvelope({
        synthetic: true,
        persisted: true,
        commits_nothing: false,
        commitment_state: "none",
        data: {},
      }),
    ).toThrow();
  });

  it("refuses an unlabelled artifact", () => {
    expect(() =>
      normalizeArtifact({ artifact: { ...ARTIFACT, synthetic: false } }),
    ).toThrow();
    expect(() =>
      normalizeArtifact({ artifact: { ...ARTIFACT, commits_nothing: false } }),
    ).toThrow();
  });
});
