// The stderr warning after a save whose story records the state validator
// still disputes (records applied and flagged). stderr keeps --json stdout clean.

export function stateFlagWarning(bookId: string, chapterNumber: number, count: number): string {
  return `Chapter ${chapterNumber}: ${count} story record(s) disputed by the validator; records applied. See: inkos review ${bookId} · clear after fixing: inkos review ${bookId} --resolve ${chapterNumber}`;
}

/** A flagged revise of an older chapter: its records wait for `write sync` (live state is not rewound). */
export function stateFlagSyncWarning(bookId: string, chapterNumber: number, count: number): string {
  return `Chapter ${chapterNumber}: ${count} story record(s) disputed by the validator; saved as flags, not applied yet. Run: inkos write sync ${bookId} ${chapterNumber}`;
}

/**
 * One stderr line per chapter with a non-empty `stateFlags`; nothing else.
 * `pendingSync` marks a chapter whose records are not applied until `write sync`.
 */
export function warnStateFlags(
  bookId: string,
  chapters: ReadonlyArray<{ readonly chapterNumber: number; readonly stateFlags?: ReadonlyArray<unknown>; readonly pendingSync?: boolean }>,
): void {
  for (const chapter of chapters) {
    if (chapter.stateFlags && chapter.stateFlags.length > 0) {
      const line = chapter.pendingSync
        ? stateFlagSyncWarning(bookId, chapter.chapterNumber, chapter.stateFlags.length)
        : stateFlagWarning(bookId, chapter.chapterNumber, chapter.stateFlags.length);
      process.stderr.write(line + "\n");
    }
  }
}
