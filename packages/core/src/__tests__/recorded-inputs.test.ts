import { describe, expect, it } from "vitest";
import { Type } from "@sinclair/typebox";
import { RecordedInputs } from "../agent/recorded-inputs.js";

describe("RecordedInputs receipts", () => {
  const schema = Type.Object({ value: Type.String() });

  it("receipt carries the label, not the input", async () => {
    const recorded = new RecordedInputs<string>();
    const tool = recorded.tool("t", "d", schema, (input) => input.value, () => "L");
    const result = await tool.execute("call-1", { value: "a long input" });
    expect(result.details).toEqual({ changeId: 1, operation: "t", label: "L" });
  });

  it("receipt without a label names the operation only", async () => {
    const recorded = new RecordedInputs<string>();
    const tool = recorded.tool("t", "d", schema, (input) => input.value);
    const result = await tool.execute("call-1", { value: "a long input" });
    expect(result.details).toEqual({ changeId: 1, operation: "t" });
  });
});
