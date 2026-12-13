import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ContextPackage } from "../models/input-governance.js";

export const BOOK_RULES_SOURCE = "story/book_rules.md";

/**
 * Append the book's rules as one protected entry. A missing or blank file adds
 * nothing (supporting evidence only); any other read error propagates.
 */
export async function withBookRules(
  bookDir: string,
  contextPackage: ContextPackage,
  reason: string,
): Promise<ContextPackage> {
  if (contextPackage.selectedContext.some((entry) => entry.source === BOOK_RULES_SOURCE)) {
    return contextPackage;
  }
  let rules: string;
  try {
    rules = await readFile(join(bookDir, BOOK_RULES_SOURCE), "utf-8");
  } catch (error) {
    // A book without the file simply has no rules to send.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return contextPackage;
    throw error;
  }
  if (rules.trim().length === 0) return contextPackage;
  return {
    ...contextPackage,
    selectedContext: [
      ...contextPackage.selectedContext,
      { source: BOOK_RULES_SOURCE, reason, excerpt: rules, protection: "protected" },
    ],
  };
}
