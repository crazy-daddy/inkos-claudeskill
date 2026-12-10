// The stderr warning after a save whose story records the state validator
// still disputes (records applied and flagged). stderr keeps --json stdout clean.

export function stateFlagWarning(bookId: string, chapterNumber: number, count: number): string {
  return `Chapter ${chapterNumber}: ${count} story record(s) disputed by the validator; records applied. See: inkos review ${bookId} · clear after fixing: inkos review ${bookId} --resolve ${chapterNumber}`;
}

/** One stderr line per chapter with a non-empty `stateFlags`; nothing else. */
export function warnStateFlags(
  bookId: string,
  chapters: ReadonlyArray<{ readonly chapterNumber: number; readonly stateFlags?: ReadonlyArray<unknown> }>,
): void {
  for (const chapter of chapters) {
    if (chapter.stateFlags && chapter.stateFlags.length > 0) {
      process.stderr.write(stateFlagWarning(bookId, chapter.chapterNumber, chapter.stateFlags.length) + "\n");
    }
  }
}
