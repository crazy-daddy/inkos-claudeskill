// `inkos review <book> --resolve <n>`: after the operator fixes a chapter's
// disputed records by hand, clear that chapter's state flags and accept the
// hand-edited story files as the current source.
import { captureWorkSourceState, syncWorkSourceArtifacts } from "../harness/source-sync.js";
import { StateManager } from "../state/manager.js";
import { STATE_FLAG_CODES } from "./state-flags.js";

/** Remove chapter `chapterNumber`'s state flags under the book lock; returns how many were removed. */
export async function resolveStateFlags(projectRoot: string, bookId: string, chapterNumber: number): Promise<number> {
  const state = new StateManager(projectRoot);
  const release = await state.acquireBookLock(bookId);
  try {
    const index = await state.loadChapterIndex(bookId);
    const entry = index.find((chapter) => chapter.number === chapterNumber);
    if (!entry) {
      throw Object.assign(new Error(`Chapter ${chapterNumber} is absent from the saved book.`), { code: "CHAPTER_NOT_FOUND", chapterNumber });
    }
    const kept = entry.observations.filter((observation) => !STATE_FLAG_CODES.has(observation.code));
    const removed = entry.observations.length - kept.length;
    if (removed > 0) {
      await state.saveChapterIndex(bookId, index.map((chapter) => chapter.number === chapterNumber ? { ...chapter, observations: kept } : chapter));
    }
    const storyFiles = await captureWorkSourceState(projectRoot, bookId, (path) => path.startsWith("source/story/"));
    await syncWorkSourceArtifacts({ projectRoot, workId: bookId, accept: true, acceptPaths: ["source/chapters/index.json", ...storyFiles.keys()] });
    return removed;
  } finally {
    await release();
  }
}
