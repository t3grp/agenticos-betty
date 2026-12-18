import { describe, expect, it } from "vitest";

import { normalizeKbIngestionData } from "@/lib/betty/phase3-kb-ingestion";

describe("normalizeKbIngestionData", () => {
  it("normalises an ingestion answer for display", () => {
    const data = normalizeKbIngestionData({
      totals: {
        documents: 2,
        rows_received: 3,
        rows_accepted: 2,
        rows_quarantined: 1,
        documents_refused: 0,
        exceptions: 1,
      },
      documents: [
        {
          filename: "plan.csv",
          format: "csv",
          classified_as: "ap27",
          rows_received: 1,
          rows_accepted: 1,
          rows_quarantined: 0,
          refused: false,
          refusal_reason: "",
        },
      ],
      exceptions: [
        {
          filename: "roles.csv",
          kind: "myscheduling",
          row_ref: "ROLE-2",
          reason: "unmatched account_id ACCT-UNKNOWN",
          owner_role: "planning_lead_role",
        },
      ],
      reconciliations: [
        {
          id: "revenue_to_atp",
          left_label: "affordable_fte",
          left_total: 10,
          right_label: "official_atp_fte",
          right_total: 13,
          matched_total: 10,
          unmatched_total: 3,
          variance_pct: 23.08,
          placeholder: true,
          exceptions: ["revenue extract missing"],
          owner_role: "finance_role",
        },
      ],
      artifacts: [
        {
          artifact_id: "artifact_1",
          kind: "executive_brief",
          title: "Executive brief",
          state: "draft",
          owner_role: "planning_lead_role",
          sign_off_required: true,
          body_markdown: "# Executive brief (draft)",
        },
      ],
      affordability_placeholder: true,
    });
    expect(data.totals.rows_accepted).toBe(2);
    expect(data.documents[0]?.classified_as).toBe("ap27");
    expect(data.exceptions[0]?.reason).toContain("unmatched account_id");
    expect(data.reconciliations[0]?.placeholder).toBe(true);
    expect(data.artifacts[0]?.state).toBe("draft");
    expect(data.affordability_placeholder).toBe(true);
  });

  it("renders empty rather than invented figures for a malformed answer", () => {
    const data = normalizeKbIngestionData(null);
    expect(data.totals.documents).toBe(0);
    expect(data.documents).toEqual([]);
    expect(data.artifacts).toEqual([]);
    expect(data.affordability_placeholder).toBe(false);
  });
});
