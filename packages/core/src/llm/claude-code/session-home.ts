// Where `claude -p` runs keep their transcripts (opt-in: `llm.persistSessions`
// in inkos.json). Off: each run starts in a throwaway temp folder with
// --no-session-persistence. On: each run starts in `<root>/<book-id>` (or
// `<root>/_project` when no book is known), so Claude Code files the runs of
// one book under one project. Process-wide: one CLI command works on one book.
import { mkdirSync } from "node:fs";
import { join } from "node:path";

let sessionsRoot: string | undefined;
let sessionBook: string | undefined;

/** Turns persistence on under `root`, or off with undefined. */
export function persistClaudeSessions(root: string | undefined): void {
  sessionsRoot = root;
}

/** The book this process's runs belong to. */
export function setClaudeSessionBook(bookId: string | undefined): void {
  sessionBook = bookId;
}

/** The folder a run starts in when sessions persist (created on demand), else undefined. */
export function claudeSessionHome(): string | undefined {
  if (sessionsRoot === undefined) return undefined;
  const dir = join(sessionsRoot, sessionBook ?? "_project");
  mkdirSync(dir, { recursive: true });
  return dir;
}
