// Review tool schemas: written finding criteria and the optional repairScope (spec Q14, Q20).
import { Value } from "@sinclair/typebox/value";
import { describe, expect, it } from "vitest";
import { REVIEW_FINDING_CRITERIA } from "../agents/correction-severity.js";
import { ArtifactReviewIndexToolSchema, SourcedReviewIndexToolSchema, SourcedReviewToolSchema } from "../agents/review-tool.js";
import { ObservationSchema } from "../models/observation.js";

const finding = { code: "x", summary: "s", assessment: "issue", sourceRefs: [{ sourceId: "chapter-4", startLine: 1, endLine: 1 }] };

describe("review tool schemas", () => {
  it("describe issue and observation with the written criteria", () => {
    expect(SourcedReviewToolSchema.properties.observations.items.properties.assessment.description).toContain(REVIEW_FINDING_CRITERIA);
    expect(SourcedReviewIndexToolSchema.properties.observations.items.properties.assessment.description).toContain(REVIEW_FINDING_CRITERIA);
  });

  it("accept an optional repairScope of local, structural or unknown", () => {
    const items = SourcedReviewIndexToolSchema.properties.observations.items;
    for (const repairScope of ["local", "structural", "unknown"]) expect(Value.Check(items, { ...finding, repairScope })).toBe(true);
    expect(Value.Check(items, finding)).toBe(true);
    expect(Value.Check(items, { ...finding, repairScope: "huge" })).toBe(false);
    expect(Value.Check(ArtifactReviewIndexToolSchema.properties.observations.items, { ...finding, category: "quality", repairScope: "local" })).toBe(true);
  });

  it("keep repairScope on a saved observation", () => {
    expect(ObservationSchema.parse({ code: "x", summary: "s", assessment: "issue", repairScope: "structural" }).repairScope).toBe("structural");
  });
});
