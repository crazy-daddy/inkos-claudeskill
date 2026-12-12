// The settle and correction-settle calls as their own role ("settler"), so
// `modelOverrides.settler` can give them a model of their own (falls back to
// the writer's; pipeline/runner.ts resolveOverride).
import { BaseAgent } from "./base.js";
import type { StructuredSubmit } from "./settler-correction.js";

export class SettlerAgent extends BaseAgent {
  get name(): string {
    return "settler";
  }

  /** `submitStructured` for the settlement result tool, under this agent's model. */
  readonly submitSettlement: StructuredSubmit = (messages, resultTool, options) => this.submitStructured(messages, resultTool,
    // The caller's cap comes from the writer's client: keep it within this role's client too.
    options?.maxTokens === undefined ? options : { ...options, maxTokens: Math.min(options.maxTokens, this.ctx.client.defaults.maxTokens) });
}
