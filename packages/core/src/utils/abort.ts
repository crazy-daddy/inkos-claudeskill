/** An error raised by an aborted operation (an AbortController signal's reason or an AbortError). */
export function isAbortLike(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === "AbortError";
}
