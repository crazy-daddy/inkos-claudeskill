import { Command } from "commander";
import {
  PipelineRunner,
  createGenerateStyleGuideTool,
  createRefreshStyleGuideTool,
  executeExplicitCapabilityTool,
} from "@actalk/inkos-core";
import { loadConfig, buildPipelineConfig, findProjectRoot, resolveBookId, log, logError, resolveCliProfileSkills } from "../utils.js";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

export const styleCommand = new Command("style")
  .description("Compile a reference text into an operational style guide");

styleCommand
  .command("import")
  .description("Generate and import a Skill-based style guide into a book")
  .argument("<file>", "Reference text file")
  .argument("[book-id]", "Book ID (auto-detected if only one book)")
  .option("--name <name>", "Source name")
  .option("--json", "Output JSON")
  .action(async (file: string, bookIdArg: string | undefined, opts) => {
    try {
      const root = findProjectRoot();
      const bookId = await resolveBookId(bookIdArg, root);
      const text = await readFile(resolve(file), "utf-8");
      const config = await loadConfig();
      const pipeline = new PipelineRunner(buildPipelineConfig(config, root));
      const activatedSkills = await resolveCliProfileSkills(root, "longform-novel", {
        extraSkillIds: ["inkos-long-story-analysis", "inkos-imitation-writing"],
      });
      await executeExplicitCapabilityTool({
        projectRoot: root,
        binding: { capabilityId: "longform", actionId: "generate_style_guide", profileId: "longform-novel", risk: "recoverable-write" },
        tool: createGenerateStyleGuideTool(pipeline, bookId, { activeSkills: () => activatedSkills }),
        workId: bookId,
        parameters: { referenceText: text, sourceName: opts.name ?? file },
      });
      const result = { bookId, file, styleGuide: "story/style_guide.md" };
      log(opts.json ? JSON.stringify(result, null, 2) : `Style guide imported to "${bookId}" from "${file}"`);
    } catch (error) {
      if (opts.json) log(JSON.stringify({ error: String(error) }));
      else logError(`Import failed: ${error}`);
      process.exit(1);
    }
  });

const MAX_REFRESH_CHAPTERS = 8;

export function parseChapterList(text: string): number[] {
  const invalid = () => new Error(`invalid --chapters list: ${text}`);
  const numbers = new Set<number>();
  for (const rawPart of text.split(",")) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(rawPart.trim());
    if (!match) throw invalid();
    const start = Number(match[1]);
    const end = match[2] === undefined ? start : Number(match[2]);
    if (start < 1 || end < start || end - start + 1 > MAX_REFRESH_CHAPTERS) throw invalid();
    for (let n = start; n <= end; n++) numbers.add(n);
    if (numbers.size > MAX_REFRESH_CHAPTERS) throw invalid();
  }
  return [...numbers].sort((a, b) => a - b);
}

styleCommand
  .command("refresh")
  .description("Rewrite a book's style guide from the text of its own chapters")
  .argument("[book-id]", "Book ID (auto-detected if only one book)")
  .option("--chapters <list>", "Chapters to learn from, e.g. 1-3,7", "1-3")
  .option("--json", "Output JSON")
  .action(async (bookIdArg: string | undefined, opts) => {
    try {
      const root = findProjectRoot();
      const bookId = await resolveBookId(bookIdArg, root);
      const chapters = parseChapterList(opts.chapters);
      const config = await loadConfig();
      const pipeline = new PipelineRunner(buildPipelineConfig(config, root));
      const activatedSkills = await resolveCliProfileSkills(root, "longform-novel");
      const action = await executeExplicitCapabilityTool({
        projectRoot: root,
        binding: { capabilityId: "longform", actionId: "refresh_style_guide", profileId: "longform-novel", risk: "recoverable-write" },
        tool: createRefreshStyleGuideTool(pipeline, bookId, { activeSkills: () => activatedSkills }),
        workId: bookId,
        parameters: { chapters },
      });
      const data = action.data as { readonly backupPath?: string };
      const backupPath = data.backupPath;
      const result = { bookId, chapters, styleGuide: "story/style_guide.md", ...(backupPath ? { backupPath } : {}) };
      if (opts.json) {
        log(JSON.stringify(result, null, 2));
      } else {
        log(`Style guide refreshed for "${bookId}" from chapters ${chapters.join(", ")}`);
        log(`Guide: works/${bookId}/source/story/style_guide.md`);
        if (backupPath) log(`Backup: ${backupPath}`);
      }
    } catch (error) {
      if (opts.json) log(JSON.stringify({ error: String(error) }));
      else logError(`Refresh failed: ${error}`);
      process.exit(1);
    }
  });
