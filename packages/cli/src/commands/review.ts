import { Command } from "commander";
import { StateManager, formatLengthCount, resolveLengthCountingMode, resolveStateFlags } from "@actalk/inkos-core";
import { findProjectRoot, log, logError } from "../utils.js";

export const reviewCommand = new Command("review")
  .description("Show persisted review observations")
  .argument("[book-id]", "Book ID; omit to inspect all works")
  .option("--json", "Output JSON")
  .option("--resolve <chapter>", "Clear a chapter's state flags after fixing its story records by hand (needs a book ID)")
  .action(async (bookId: string | undefined, opts) => {
    try {
      const root = findProjectRoot();
      if (opts.resolve !== undefined) {
        const chapter = Number(opts.resolve);
        if (!bookId) throw new Error("--resolve needs a book ID: inkos review <book-id> --resolve <chapter>");
        if (!Number.isInteger(chapter) || chapter < 1) throw new Error(`--resolve expects a chapter number, got "${opts.resolve}"`);
        const removed = await resolveStateFlags(root, bookId, chapter);
        log(opts.json ? JSON.stringify({ chapter, removed }) : `Chapter ${chapter}: removed ${removed} state flag(s).`);
        return;
      }
      const state = new StateManager(root);
      const rows: unknown[] = [];
      for (const id of bookId ? [bookId] : await state.listBooks()) {
        const [book, chapters] = await Promise.all([
          state.loadBookConfig(id),
          state.loadChapterIndex(id),
        ]);
        const countingMode = resolveLengthCountingMode(book.language);
        for (const chapter of chapters.filter((item) => item.observations.length > 0)) {
          const row = {
            bookId: id,
            chapter: chapter.number,
            title: chapter.title,
            wordCount: chapter.wordCount,
            observations: chapter.observations,
          };
          rows.push(row);
          if (!opts.json) {
            log(`\n${book.title} · Ch.${chapter.number} "${chapter.title}" · ${formatLengthCount(chapter.wordCount, countingMode)}`);
            for (const observation of chapter.observations) {
              log(`  ${observation.code}: ${observation.summary}${observation.scope ? ` (${observation.scope})` : ""}${observation.repairScope ? ` [repair: ${observation.repairScope}]` : ""}`);
            }
          }
        }
      }
      if (opts.json) log(JSON.stringify({ observations: rows }, null, 2));
      else if (rows.length === 0) log("No review observations.");
    } catch (error) {
      if (opts.json) log(JSON.stringify({ error: String(error) }));
      else logError(opts.resolve !== undefined ? `Failed to resolve state flags: ${error}` : `Failed to load review observations: ${error}`);
      process.exit(1);
    }
  });
