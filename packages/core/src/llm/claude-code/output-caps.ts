// Output caps for the review and validation calls (spec wave 3, Q15). On
// claude-code a call is not billed per token, and a truncated review or
// validation costs a retry, so the caps are higher; HTTP providers keep theirs.

/** The review call's cap before the reviewer doubles it for its result turn (base.ts submitSourcedReview). */
export function reviewOutputCap(provider: string): number {
  return provider === "claude-code" ? 8192 : 4096;
}

/** The state validator's cap. */
export function validatorOutputCap(provider: string): number {
  return provider === "claude-code" ? 16384 : 8192;
}
