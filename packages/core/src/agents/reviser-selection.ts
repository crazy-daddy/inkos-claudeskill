// The spot-fix range selection as its own role ("reviser-selection"), so
// `modelOverrides["reviser-selection"]` can give it a model of its own (falls
// back to the reviser's; pipeline/runner.ts resolveOverride).
import { Type } from "@sinclair/typebox";
import type { LLMMessage } from "../llm/provider.js";
import { TextEditRangeSchema, textRangeEditContract } from "../utils/text-range-edits.js";
import { BaseAgent } from "./base.js";

export type SelectedRanges = ReadonlyArray<{ readonly startLine: number; readonly endLine: number }>;

export class ReviserRangeSelector extends BaseAgent {
  get name(): string {
    return "reviser-selection";
  }

  /** The `submit_chapter_edit_ranges` call of a spot-fix: the smallest line ranges the change needs. */
  async selectRanges(messages: ReadonlyArray<LLMMessage>, originalChapter: string, maxTokens: number): Promise<{
    readonly ranges: SelectedRanges; readonly usage: { readonly promptTokens: number; readonly completionTokens: number; readonly totalTokens: number };
  }> {
    const plan = await this.submitStructured(messages, {
      name: "submit_chapter_edit_ranges", label: "Select chapter edit ranges",
      description: "Select the smallest non-overlapping inclusive source line ranges needed for the requested local changes. Include every line that states or depends on the fact you change. Do not submit prose or select unrelated passages.",
      parameters: Type.Object({ ranges: Type.Array(TextEditRangeSchema, { minItems: 1 }) }, { additionalProperties: false }),
      validate: (result) => { textRangeEditContract(originalChapter, result.ranges); return result; },
    }, { maxTokens: Math.min(maxTokens, 4096, this.ctx.client.defaults.maxTokens), professionalGuidance: false });
    return { ranges: plan.result.ranges, usage: plan.usage };
  }
}
