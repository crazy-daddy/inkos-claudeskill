// Which state-validator errors stop the run instead of applying the chapter
// flagged "not validated". Kept free of pipeline imports so every path
// (write, revise, sync, reconciliation retries) can use it without a cycle.
import { isAbortLike } from "../utils/abort.js";

/** Provider error codes that stop the run when a state validation raises them. */
export const STATE_VALIDATION_STOP_CODES: ReadonlySet<string> = new Set<string>(["CLAUDE_CODE_USAGE_LIMIT"]);

/** An abort, or an error whose string `code` is in STATE_VALIDATION_STOP_CODES. */
export function isStateValidationStopError(error: unknown): boolean {
  if (isAbortLike(error)) return true;
  const code = typeof error === "object" && error !== null && "code" in error ? (error as { code: unknown }).code : undefined;
  return typeof code === "string" && STATE_VALIDATION_STOP_CODES.has(code);
}
