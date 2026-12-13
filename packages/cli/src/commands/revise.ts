import { Command } from "commander";
import {
  DEFAULT_REVISE_MODE,
  PipelineRunner,
  StateManager,
  createReviseChapterTool,
  executeExplicitCapabilityTool,
  reviseTarget,
  type ReviseMode,
} from "@actalk/inkos-core";
import { loadConfig, buildPipelineConfig, findProjectRoot, resolveBookId, log, logError, resolveCliProfileSkills } from "../utils.js";
import { warnStateFlags } from "../state-flag-warning.js";
import {
  formatNotifyCommandTitle,
  formatNotifyFailureBody,
  formatNotifyReviseBody,
  resolveCliLanguage,
  type CliLanguage,
} from "../localization.js";
import { sendCommandNotification } from "../notify-helper.js";

interface NothingToReviseInput {
  readonly target: NonNullable<Awaited<ReturnType<typeof reviseTarget>>>;
  readonly opts: { readonly json?: boolean; readonly notify?: boolean };
  readonly state: StateManager;
  readonly bookId: string;
  readonly language: CliLanguage;
  readonly bookName: string;
  readonly config: Awaited<ReturnType<typeof loadConfig>>;
}

async function reportNothingToRevise(input: NothingToReviseInput): Promise<void> {
  const { target, opts, state, bookId, language, bookName, config } = input;
  if (opts.json) {
    log(JSON.stringify({ chapterNumber: target.chapterNumber, changed: false, observations: target.current }, null, 2));
  } else {
    for (const finding of target.current) log(`  ${finding.code}: ${finding.summary}`);
    log("  No open issue: nothing revised. Use --mode or --brief to act on a finding.");
    if (target.stale > 0) log(`  ${target.stale} findings are for an earlier text and are not shown.`);
  }
  if (opts.notify) {
    const entry = (await state.loadChapterIndex(bookId)).find((chapter) => chapter.number === target.chapterNumber);
    await sendCommandNotification({
      title: formatNotifyCommandTitle(language, "revise", bookName, true),
      body: formatNotifyReviseBody(language, {
        chapterNumber: target.chapterNumber,
        changed: false,
        wordCount: entry?.wordCount ?? 0,
        observationCount: target.current.length,
      }),
    }, config);
  }
}

export const reviseCommand = new Command("revise")
  .description("Revise a chapter from user direction and review observations")
  .argument("[book-id]", "Book ID (auto-detected if only one book)")
  .argument("[chapter]", "Chapter number (defaults to latest)")
  .option("--mode <mode>", "Revise mode: spot-fix, polish, rewrite, rework, anti-detect (default: from the chapter's open issues; with none, nothing is revised unless --brief is given)")
  .option("--brief <text>", "One-off creative guidance for this revise/rewrite only")
  .option("--json", "Output JSON")
  .option("--notify", "Send a notification to configured notify channels when the command finishes")
  .action(async (bookIdArg: string | undefined, chapterStr: string | undefined, opts) => {
    let notifyLanguage: CliLanguage = "zh";
    let notifyBookName: string | undefined;
    try {
      const config = await loadConfig();
      const root = findProjectRoot();

      let bookId: string;
      let chapterNumber: number | undefined;
      if (bookIdArg && /^\d+$/.test(bookIdArg)) {
        bookId = await resolveBookId(undefined, root);
        chapterNumber = parseInt(bookIdArg, 10);
      } else {
        bookId = await resolveBookId(bookIdArg, root);
        chapterNumber = chapterStr ? parseInt(chapterStr, 10) : undefined;
      }

      const state = new StateManager(root);
      const book = await state.loadBookConfig(bookId);
      const language = resolveCliLanguage(book.language);
      notifyLanguage = language;
      notifyBookName = book.title ?? bookId;
      const pipeline = new PipelineRunner(buildPipelineConfig(config, root, {
        externalContext: opts.brief,
      }));

      // Without --mode or --brief the chapter's open issues pick the mode (all local → spot-fix, any
      // structural → rework); with none, nothing is revised.
      const target = opts.mode === undefined && !opts.brief?.trim()
        ? await reviseTarget(state.bookDir(bookId), await state.loadChapterIndex(bookId), chapterNumber)
        : undefined;
      if (target && target.openIssues === 0) {
        await reportNothingToRevise({ target, opts, state, bookId, language, bookName: notifyBookName, config });
        return;
      }
      const mode = (opts.mode as ReviseMode | undefined) ?? target?.mode ?? DEFAULT_REVISE_MODE;
      if (!opts.json) log(`Revising "${bookId}"${chapterNumber ? ` chapter ${chapterNumber}` : " (latest)"} [mode: ${mode}]...`);

      const activatedSkills = await resolveCliProfileSkills(root, "longform-novel", { includeRecommended: true });
      const action = await executeExplicitCapabilityTool({
        projectRoot: root,
        binding: { capabilityId: "longform", actionId: "revise_chapter", profileId: "longform-novel", risk: "recoverable-write" },
        tool: createReviseChapterTool(pipeline, bookId, { activeSkills: () => activatedSkills }),
        workId: bookId,
        parameters: {
          instruction: opts.brief?.trim() || "Revise the chapter from its persisted observations and Work authority.",
          bookId,
          ...(chapterNumber ? { chapterNumber } : {}),
          mode,
        },
      });
      const result = action.data as {
        readonly chapterNumber: number;
        readonly wordCount: number;
        readonly changed: boolean;
        readonly observations: ReadonlyArray<unknown>;
        readonly stateFlags?: ReadonlyArray<unknown>;
      };
      const pendingSync = result.stateFlags?.length
        ? Boolean((await state.loadChapterIndex(bookId)).find((chapter) => chapter.number === result.chapterNumber)?.pendingStateProjection)
        : false;
      warnStateFlags(bookId, [{ chapterNumber: result.chapterNumber, stateFlags: result.stateFlags, pendingSync }]);

      if (opts.json) {
        log(JSON.stringify(result, null, 2));
      } else {
        log(result.changed
          ? `  Chapter ${result.chapterNumber} revised`
          : `  Chapter ${result.chapterNumber}: no actionable change`);
        log(`  Words: ${result.wordCount}`);
        log(`  Review observations: ${result.observations.length}`);
      }

      // Unlike write commands, the pipeline sends no notification for
      // reviseDraft, so --notify always sends the completion notification here.
      if (opts.notify) {
        await sendCommandNotification({
          title: formatNotifyCommandTitle(language, "revise", notifyBookName, true),
          body: formatNotifyReviseBody(language, {
            chapterNumber: result.chapterNumber,
            changed: result.changed,
            wordCount: result.wordCount,
            observationCount: result.observations.length,
          }),
        }, config);
      }
    } catch (e) {
      if (opts.notify) {
        await sendCommandNotification({
          title: formatNotifyCommandTitle(notifyLanguage, "revise", notifyBookName, false),
          body: formatNotifyFailureBody(notifyLanguage, e),
        });
      }
      if (opts.json) {
        log(JSON.stringify({ error: String(e) }));
      } else {
        logError(`Revise failed: ${e}`);
      }
      process.exit(1);
    }
  });
