import { isStaleClaudeCodeAlias } from "../llm/claude-code/overrides.js";
import { withClaudeCodeEffort } from "../llm/claude-code/client.js";
import {withWorkMutationScope} from "../utils/work-mutation-scope.js";
import {resolveChapterLengthRequest} from '../agents/chapter-length-request.js';
import {currentExecutionAuthorRequest} from '../harness/execution-evidence.js';
import {chapterRevisionCandidate} from './chapter-revision-candidate.js';
import { AsyncLocalStorage } from "node:async_hooks";
import {readPinnedParentCanon} from "../harness/parent-canon.js";
import {renderChapterDocument,chapterDocumentBody} from '../utils/chapter-document.js';
import {changedSourceRegion} from '../utils/source-text.js';
import {withTokenUsageMeter,type TokenUsageMeter} from '../utils/token-usage-meter.js';
import {chapterReviewContentHash} from '../utils/chapter-review-hash.js';
import {createBuiltInWorkProfileRegistry} from "../harness/builtin-profiles.js";
import type { LLMClient, OnStreamProgress } from "../llm/provider.js";
import { createLLMClient, withLLMModel } from "../llm/provider.js";
import type { Logger } from "../utils/logger.js";
import type { BookConfig, FanficMode } from "../models/book.js";
import type { ChapterMeta } from "../models/chapter.js";
import type { NotifyChannel, LLMConfig, AgentLLMOverride } from "../models/project.js";
import { ArchitectAgent, type ArchitectOutput } from "../agents/architect.js";
import { PlannerAgent, type PlanChapterOutput } from "../agents/planner.js";
import { ComposerAgent, type ComposeChapterOutput } from "../agents/composer.js";
import { WriterAgent, type WriteChapterInput, type WriteChapterOutput } from "../agents/writer.js";
import { ContinuityAuditor, VOICE_DRIFT_CODE } from "../agents/continuity.js";
import { ReviserAgent, DEFAULT_REVISE_MODE, type ReviseMode } from "../agents/reviser.js";
import { StateValidatorAgent, withStateProjectionContext, type ValidationResult } from "../agents/state-validator.js";
import { RadarAgent } from "../agents/radar.js";
import type { RadarSource } from "../agents/radar-source.js";
import { StateManager } from "../state/manager.js";
import { archiveChapterVersion, readChapterUserBrief } from "../state/chapter-workspace.js";
import { dispatchNotification, dispatchWebhookEvent } from "../notify/dispatcher.js";
import type { WebhookEvent } from "../notify/webhook.js";
import type { AgentContext } from "../agents/base.js";
import type { AuditResult } from "../agents/continuity.js";
import type { Observation } from "../models/observation.js";
import type { RadarResult } from "../agents/radar.js";
import type { LengthSpec, LengthTelemetry } from "../models/length-governance.js";
import type { ChapterMemo, ChapterTrace, ContextPackage } from "../models/input-governance.js";
import type { ContextCompressionCallback } from "../models/context-compression.js";
import { buildLengthSpec, chapterLengthDelivery, countChapterLength, formatLengthCount, resolveLengthCountingMode, type LengthLanguage } from "../utils/length-metrics.js";
import {
  readCharacterContext,
  readStoryFrame,
  readVolumeMap,
} from "../utils/outline-paths.js";
import {
  createInitialRuntimeState,
  loadRuntimeStateSnapshot,
  loadRuntimeStateSnapshotAtChapter,
} from "../state/runtime-state-store.js";
import {
  renderChapterSummariesProjection,
  renderCurrentStateProjection,
  renderHooksProjection,
} from "../state/state-projections.js";
import { readFile, readdir, writeFile, mkdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { reconcileChapterStateAfterReview, settleRevisedChapter, unavailableStateValidation, unresolvedStateObservation } from "./chapter-state-recovery.js";
import { persistChapterArtifacts } from "./chapter-persistence.js";
import { createWorkManifest, loadWorkManifest, saveWorkManifest } from "../harness/work-store.js";
import { WorkManifestSchema, type WorkManifest } from "../harness/contracts.js";
import { syncWorkSourceArtifacts, captureWorkSourceState, changedWorkSourcePaths } from "../harness/source-sync.js";
import { reviewChapterDraft } from "./chapter-review.js";
import { firstPendingChapterProjection, projectionRecovery, replayChapterProjections } from "./chapter-projection-replay.js";
import { validateChapterTruthPersistence } from "./chapter-truth-validation.js";
import { applyFlaggedProjection, keepStateFlags, looseEndsBlock, savedStateObservations, stateGapMessage, stateNotes, withFirstValidationNotes } from "./state-flags.js";
import { isStateValidationStopError } from "./state-validation-stop.js";
import type { FlaggedChapter } from "./chapter-projection-replay.js";
import { loadPersistedPlan, relativeToBookDir, savePersistedPlan } from "./persisted-governed-plan.js";
import { alreadySeenFindings, reReviewContext } from "./re-review.js";
import { readStoredChapterContent } from "./revise-mode.js";
import { SettlerAgent } from "../agents/settler-agent.js";
import { ReviserRangeSelector } from "../agents/reviser-selection.js";
import { selectBookReferenceContext } from "../references/reference-context.js";
import type { ActivatedSkillGuidance } from "../agent/skill-tool.js";
import { loadAvailableAgentSkills, mergeActivatedSkillGuidance } from "../skills/index.js";
import { commitAtomicFileSet } from "../utils/atomic-file-set.js";
import { compileStyleGuide, composeStyleGuide, STYLE_GUIDE_CAP } from "../agents/style-guide.js";
import { compileImportSource, renderCompleteImportSource } from "../agents/import-context.js";

function mergeChapterRevisionInstructions(
  persistedBrief: string,
  currentInstruction?: string,
): string | undefined {
  const persisted = persistedBrief.trim();
  const current = currentInstruction?.trim() ?? "";
  if (!persisted) return current || undefined;
  if (!current || current === persisted) return persisted;
  return [
    "## Persisted chapter brief",
    persisted,
    "",
    "## Current revision instruction",
    current,
  ].join("\n");
}

/** Override keys that fall back to another role's override when unset. */
const OVERRIDE_FALLBACKS: Readonly<Record<string, string>> = { settler: "writer", "reviser-selection": "reviser" };

export function buildSpinoffFoundationContext(
  parentCanon: string,
  direction: string | undefined,
  language: "zh" | "en",
): string {
  const dir = direction?.trim();
  if (language === "en") {
    return [
      "## This is a SIDE-STORY (番外)",
      dir ? `\n## Side-story direction\n${dir}` : "",
      `\n## Parent canon\n${parentCanon}`,
    ].filter(Boolean).join("\n");
  }
  return [
    "## 这是一部番外",
    dir ? `\n## 番外方向\n${dir}` : "",
    `\n## 正传正典\n${parentCanon}`,
  ].filter(Boolean).join("\n");
}

export function buildImportFoundationSource(
  chapters: ReadonlyArray<{ readonly title: string; readonly content: string }>,
  language: LengthLanguage,
): string {
  return renderCompleteImportSource(chapters, language);
}

export interface PipelineConfig {
  readonly client: LLMClient;
  readonly model: string;
  readonly projectRoot: string;
  readonly defaultLLMConfig?: LLMConfig;
  readonly notifyChannels?: ReadonlyArray<NotifyChannel>;
  readonly radarSources?: ReadonlyArray<RadarSource>;
  readonly externalContext?: string;
  readonly modelOverrides?: Record<string, string | AgentLLMOverride>;
  readonly logger?: Logger;
  readonly onStreamProgress?: OnStreamProgress;
  readonly onContextCompression?: ContextCompressionCallback;
}

export interface TokenUsageSummary {
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly totalTokens: number;
}

export interface ChapterContextTraceSummary {
  readonly tracePath: string;
  readonly selectedSources: ReadonlyArray<string>;
  readonly protectedSources: ReadonlyArray<string>;
  readonly compressibleSources: ReadonlyArray<string>;
  readonly tokenBudget: ChapterTrace["tokenBudget"];
  readonly retrieval?: ChapterTrace["retrieval"];
  readonly compression?: ChapterTrace["compression"];
}

export interface ChapterPipelineResult {
  readonly pendingStateProjection?: ChapterMeta["pendingStateProjection"];
  readonly delivery?: ReturnType<typeof chapterLengthDelivery>;
  readonly chapterNumber: number;
  readonly title: string;
  readonly wordCount: number;
  readonly review: AuditResult;
  readonly lengthTelemetry?: LengthTelemetry;
  readonly tokenUsage?: TokenUsageSummary;
  readonly contextTrace?: ChapterContextTraceSummary;
  /** Disputed state records of an applied projection (present only when non-empty). */
  readonly stateFlags?: ReadonlyArray<Observation>;
}

interface RebuiltChapterState extends ChapterPipelineResult {
  readonly rebuiltChapters: readonly number[];
  readonly reusedChapters: readonly number[];
  /** Replayed chapters applied with state flags; present only when one was flagged. */
  readonly flaggedChapters?: ReadonlyArray<FlaggedChapter>;
}

export interface WriteChaptersOptions {
  readonly startChapterNumber?: number;
  readonly wordCount?: number;
  readonly temperatureOverride?: number;
  readonly externalContext?: string;
  readonly onChapterComplete?: (
    result: ChapterPipelineResult,
    completedCount: number,
    requestedCount: number,
  ) => void;
}

export interface ReviseResult {
  readonly editPermission?: import('../agents/reviser.js').ReviseOutput['editPermission'];
  readonly reviewedContentHash?: string;
  readonly changedRegion?:ReturnType<typeof changedSourceRegion>;
  readonly delivery?: ReturnType<typeof chapterLengthDelivery>;
  readonly chapterNumber: number;
  readonly wordCount: number;
  readonly changed: boolean;
  readonly observations: ReadonlyArray<Observation>;
  readonly lengthTelemetry?: LengthTelemetry;
  /** Flags of a revise whose state stayed disputed; present only when non-empty. */
  readonly stateFlags?: ReadonlyArray<Observation>;
  /** Usage of every model call this revise made (absent when nothing needed revising). */
  readonly tokenUsage?: TokenUsageSummary;
}

export interface ImportChaptersInput {
  readonly continuationInstruction?: string;
  readonly bookId: string;
  readonly chapters: ReadonlyArray<{ readonly title: string; readonly content: string }>;
  readonly resumeFrom?: number;
  /** "continuation" (default) = pick up where the text left off, no new spacetime.
   *  "series" = shared universe but independent new story, requires new spacetime. */
  readonly importMode?: "continuation" | "series";
}

export interface ImportChaptersResult {
  readonly bookId: string;
  readonly importedCount: number;
  readonly totalWords: number;
  readonly nextChapter: number;
}

export interface InitBookOptions {
  readonly externalContext?: string;
  readonly authorIntent?: string;
  readonly currentFocus?: string;
  /** Skip the style-guide request (imitation books get theirs from the reference text). */
  readonly skipStyleGuide?: boolean;
}

/** Rejection handler for reads of files that may not exist: a missing path yields `fallback`, any other error is rethrown. */
function ignoreMissing<T>(fallback: T): (error: unknown) => T {
  return (error) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return fallback;
    throw error;
  };
}

/** Read a UTF-8 file; undefined only when it does not exist. */
function readFileIfPresent(path: string): Promise<string | undefined> {
  return readFile(path, "utf-8").catch(ignoreMissing<string | undefined>(undefined));
}

export class PipelineRunner {
  private readonly state: StateManager;
  private readonly config: PipelineConfig;
  private readonly agentClients = new Map<string, LLMClient>();
  private readonly chapterLengthRequests = new Map<string, Promise<LengthSpec>>();
  private readonly operationContext = new AsyncLocalStorage<{
    readonly signal?: AbortSignal;
    readonly activatedSkills?: ReadonlyArray<ActivatedSkillGuidance>;
    readonly workerSkills?: (agent: string) => ReadonlyArray<ActivatedSkillGuidance>;
  }>();

  constructor(config: PipelineConfig) {
    this.config = config;
    this.state = new StateManager(config.projectRoot);
  }

  async runWithAbortSignal<T>(
    signal: AbortSignal | undefined,
    task: () => Promise<T>,
  ): Promise<T> {
    return this.runWithAgentContext({ signal }, task);
  }

  async runWithAgentContext<T>(
    context: {
      readonly signal?: AbortSignal;
      readonly activatedSkills?: ReadonlyArray<ActivatedSkillGuidance>;
      readonly workerSkills?: (agent: string) => ReadonlyArray<ActivatedSkillGuidance>;
    },
    task: () => Promise<T>,
  ): Promise<T> {
    const current = this.operationContext.getStore();
    const merged = {
      signal: context.signal ?? current?.signal,
      activatedSkills: context.activatedSkills ?? current?.activatedSkills,
      workerSkills: context.workerSkills ?? current?.workerSkills,
    };
    merged.signal?.throwIfAborted();
    return this.operationContext.run(merged, async () => {
      merged.signal?.throwIfAborted();
      return task();
    });
  }

  private currentAbortSignal(): AbortSignal | undefined {
    return this.operationContext.getStore()?.signal;
  }

  private currentActivatedSkills(agent: string): ReadonlyArray<ActivatedSkillGuidance> | undefined {
    const context = this.operationContext.getStore();
    const selected = context?.workerSkills?.(agent) ?? [];
    return mergeActivatedSkillGuidance(selected, context?.activatedSkills ?? []);
  }

  private throwIfOperationAborted(): void {
    this.currentAbortSignal()?.throwIfAborted();
  }

  private localize(language: LengthLanguage, messages: { zh: string; en: string }): string {
    return language === "en" ? messages.en : messages.zh;
  }

  private async resolveBookLanguage(
    book: Pick<BookConfig, "genre" | "language">,
  ): Promise<LengthLanguage> {
    if (book.language) {
      return book.language;
    }

    return book.language;
  }

  private async resolveBookLanguageById(bookId: string): Promise<LengthLanguage> {
    const book = await this.state.loadBookConfig(bookId);
    return this.resolveBookLanguage(book);
  }

  private async chapterLengthSpec(book:BookConfig,chapterNumber:number,fallback:LengthSpec):Promise<LengthSpec>{
    const authorRequest=currentExecutionAuthorRequest();
    if(!authorRequest?.trim())return fallback;
    const key=JSON.stringify([book.id,chapterNumber,authorRequest,fallback]);
    let pending=this.chapterLengthRequests.get(key);
    if(!pending){
      pending=resolveChapterLengthRequest(this.agentCtxFor('writer',book.id),{authorRequest,workTitle:book.title,chapterNumber,fallback});
      this.chapterLengthRequests.set(key,pending);
      pending.catch(()=>this.chapterLengthRequests.delete(key));
    }
    return pending;
  }

  private languageFromLengthSpec(lengthSpec: Pick<LengthSpec, "countingMode">): LengthLanguage {
    return lengthSpec.countingMode === "en_words" ? "en" : "zh";
  }

  private logStage(language: LengthLanguage, message: { zh: string; en: string }): void {
    this.config.logger?.info(
      `${this.localize(language, { zh: "阶段：", en: "Stage: " })}${this.localize(language, message)}`,
    );
  }

  private logInfo(language: LengthLanguage, message: { zh: string; en: string }): void {
    this.config.logger?.info(this.localize(language, message));
  }

  private logWarn(language: LengthLanguage, message: { zh: string; en: string }): void {
    this.config.logger?.warn(this.localize(language, message));
  }

  async prepareDraftBook(book: BookConfig): Promise<void> {
    let manifest: WorkManifest;
    try {
      manifest = await loadWorkManifest(this.config.projectRoot, book.id);
      if (!createBuiltInWorkProfileRegistry(this.config.projectRoot).require(manifest.profileId).capabilityIds.includes("longform")) {
        throw new Error(`Work "${book.id}" does not declare long-form production capability.`);
      }
      if (manifest.status !== "draft" && await this.state.isCompleteBookDirectory(this.state.bookDir(book.id))) {
        throw new Error(`Book "${book.id}" already exists as a completed Work.`);
      }
      manifest = WorkManifestSchema.parse({
        ...manifest,
        title: book.title,
        language: book.language,
        status: "draft",
        metadata: {
          ...manifest.metadata,
          genre: book.genre,
          platform: book.platform,
          ...(book.fanficMode ? { fanficMode: book.fanficMode } : {}),
        },
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      manifest = createWorkManifest({
        id: book.id,
        title: book.title,
        profileId: "longform-novel",
        language: book.language,
        status: "draft",
        now: book.createdAt,
        lineage: book.parentBookId
          ? [{ relation: "derived-from", sourceWorkId: book.parentBookId }]
          : [],
        metadata: {
          genre: book.genre,
          platform: book.platform,
          ...(book.fanficMode ? { fanficMode: book.fanficMode } : {}),
        },
      });
    }
    await saveWorkManifest(this.config.projectRoot, manifest);
    await this.state.saveBookConfigAt(this.state.bookDir(book.id), book);
    await syncWorkSourceArtifacts({ projectRoot: this.config.projectRoot, workId: book.id, accept: false });
  }

  private async preserveFailedWork(bookId: string, originalError: unknown): Promise<never> {
    try {
      const manifest = await loadWorkManifest(this.config.projectRoot, bookId);
      await saveWorkManifest(this.config.projectRoot, WorkManifestSchema.parse({
        ...manifest,
        status: "draft",
        updatedAt: new Date().toISOString(),
      }));
      await syncWorkSourceArtifacts({ projectRoot: this.config.projectRoot, workId: bookId, accept: false });
    } catch (recordError) {
      if ((recordError as NodeJS.ErrnoException).code !== "ENOENT") {
        throw new AggregateError([originalError, recordError], `Work creation failed and candidate artifacts could not be recorded: ${bookId}`);
      }
    }
    throw new Error(
      `Work creation is incomplete; draft Work "${bookId}" and its candidate artifacts were preserved. ${originalError instanceof Error ? originalError.message : String(originalError)}`,
      { cause: originalError },
    );
  }


  /** Roles already warned that their override's effort is ignored on an HTTP provider. */
  private readonly effortWarned = new Set<string>();

  private resolveOverride(agentName: string): { model: string; client: LLMClient } {
    if (this.config.defaultLLMConfig?.effort && this.config.client.provider !== "claude-code" && !this.effortWarned.has("llm")) {
      this.effortWarned.add("llm");
      this.config.logger?.warn("effort is ignored on HTTP providers (llm)");
    }
    const override = this.overrideFor(agentName);
    const resolved = this.overrideClient(override);
    const effort = override && typeof override !== "string" ? override.effort : undefined;
    if (!effort) return resolved;
    if (resolved.client.provider === "claude-code") return { ...resolved, client: withClaudeCodeEffort(resolved.client, effort) };
    if (!this.effortWarned.has(agentName)) {
      this.effortWarned.add(agentName);
      this.config.logger?.warn(`effort is ignored on HTTP providers (${agentName})`);
    }
    return resolved;
  }

  private overrideFor(agentName: string): string | AgentLLMOverride | undefined {
    // "stateValidator" is the revise path's old key; "state-validator" wins when both are set.
    // "settler" falls back to the writer's override, "reviser-selection" to the reviser's.
    const fallback = OVERRIDE_FALLBACKS[agentName];
    const override = this.config.modelOverrides?.[agentName]
      ?? (agentName === "state-validator" ? this.config.modelOverrides?.["stateValidator"] : undefined)
      ?? (fallback ? this.config.modelOverrides?.[fallback] : undefined);
    if (!override || isStaleClaudeCodeAlias(override, this.config.client.provider)) return undefined;
    // An effort-only settler/reviser-selection override keeps the model its fallback role would give it.
    if (typeof override === "string" || override.model || !fallback) return override;
    const parent = this.config.modelOverrides?.[fallback];
    if (!parent || isStaleClaudeCodeAlias(parent, this.config.client.provider)) return override;
    return typeof parent === "string" ? { ...override, model: parent } : { ...parent, ...override, model: parent.model };
  }

  private overrideClient(override: string | AgentLLMOverride | undefined): { model: string; client: LLMClient } {
    if (!override) {
      return { model: this.config.model, client: this.config.client };
    }
    if (typeof override === "string") {
      return { model: override, client: withLLMModel(this.config.client, override) };
    }
    // Full override — needs its own client if baseUrl differs
    // An override with only an effort keeps the project's model.
    if (!override.model) return { model: this.config.model, client: this.config.client };
    if (!override.baseUrl) {
      return { model: override.model, client: withLLMModel(this.config.client, override.model) };
    }
    const base = this.config.defaultLLMConfig;
    const provider = override.provider ?? (base?.provider === "claude-code" ? "custom" : base?.provider) ?? "custom";
    const apiKeySource = override.apiKeyEnv
      ? `env:${override.apiKeyEnv}`
      : `base:${base?.apiKey ?? ""}`;
    const stream = override.stream ?? base?.stream ?? true;
    const apiFormat = base?.apiFormat ?? "chat";
    const cacheKey = [
      override.model,
      provider,
      override.baseUrl,
      apiKeySource,
      `stream:${stream}`,
      `format:${apiFormat}`,
    ].join("|");
    let client = this.agentClients.get(cacheKey);
    if (!client) {
      const apiKey = override.apiKeyEnv
        ? process.env[override.apiKeyEnv] ?? ""
        : base?.apiKey ?? "";
      client = createLLMClient({
        provider,
        service: base?.service ?? "custom",
        configSource: base?.configSource ?? "env",
        baseUrl: override.baseUrl,
        apiKey,
        model: override.model,
        temperature: base?.temperature,
        thinkingBudget: base?.thinkingBudget ?? 0,
        apiFormat,
        stream,
      });
      this.agentClients.set(cacheKey, client);
    }
    return { model: override.model, client };
  }

  /** A writer whose settle and correction-settle calls run as the "settler" role. */
  private writerAgent(bookId: string): WriterAgent {
    return new WriterAgent(this.agentCtxFor("writer", bookId), { settler: new SettlerAgent(this.agentCtxFor("settler", bookId)) });
  }

  /** A reviser whose spot-fix range selection runs as the "reviser-selection" role. */
  private reviserAgent(bookId: string): ReviserAgent {
    return new ReviserAgent(this.agentCtxFor("reviser", bookId), { selector: new ReviserRangeSelector(this.agentCtxFor("reviser-selection", bookId)) });
  }

  private agentCtxFor(agent: string, bookId?: string): AgentContext {
    const { model, client } = this.resolveOverride(agent);
    return {
      client,
      model,
      projectRoot: this.config.projectRoot,
      bookId,
      logger: this.config.logger?.child(agent),
      onStreamProgress: this.config.onStreamProgress,
      signal: this.currentAbortSignal(),
      activatedSkills: this.currentActivatedSkills(agent),
    };
  }

  public createAgentContext(agent: string, bookId?: string): AgentContext {
    return this.agentCtxFor(agent, bookId);
  }

  private async pathExists(path: string): Promise<boolean> {
    try {
      await stat(path);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }
  }

  // ---------------------------------------------------------------------------
  // Atomic operations (composable by OpenClaw or agent mode)
  // ---------------------------------------------------------------------------

  async runRadar(): Promise<RadarResult> {
    const available = await loadAvailableAgentSkills({ projectRoot: this.config.projectRoot });
    const marketSkill = [...available.skills].reverse().find((skill) => skill.id === "inkos-long-market-research");
    if (!marketSkill) throw new Error("Radar requires unavailable skill: inkos-long-market-research");
    const baseContext = this.agentCtxFor("radar");
    const radar = new RadarAgent({
      ...baseContext,
      activatedSkills: mergeActivatedSkillGuidance(
        baseContext.activatedSkills ?? [],
        [{ skill: marketSkill, resources: [] }],
      ),
    }, this.config.radarSources);
    return radar.scan();
  }

  async initBook(book: BookConfig, options: InitBookOptions = {}): Promise<void> {
    await this.prepareDraftBook(book);
    if (await this.state.isCompleteBookDirectory(this.state.bookDir(book.id))) {
      const saved = await loadWorkManifest(this.config.projectRoot, book.id);
      const foundationPaths = saved.artifacts.flatMap(artifact => artifact.revisions.map(revision => revision.path))
        .filter(path => path === "source/book.json" || path === "source/chapters/index.json" || path.startsWith("source/story/"));
      await syncWorkSourceArtifacts({ projectRoot: this.config.projectRoot, workId: book.id, accept: true, acceptPaths: foundationPaths });
      return;
    }
    const architect = new ArchitectAgent(this.agentCtxFor("architect", book.id));
    const bookDir = this.state.bookDir(book.id);
    const stagingBookDir = join(
      this.state.booksDir,
      `.tmp-book-create-${book.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    );
    const stageLanguage = await this.resolveBookLanguage(book);
    const effectiveExternalContext = options.externalContext ?? this.config.externalContext;
    if (effectiveExternalContext?.trim()) {
      await commitAtomicFileSet({ rootDir: bookDir, writes: [
        { relativePath: "story/brief.md", content: effectiveExternalContext },
      ] });
    }

    this.logStage(stageLanguage, { zh: "生成基础设定", en: "generating foundation" });
    const foundation = await architect.generateFoundation(book, effectiveExternalContext, undefined, {
        onOutline: (outline) => this.persistDraftFoundationOutline(book.id, outline),
      }).catch((error) => this.preserveFailedWork(book.id, error));
    try {
      this.logStage(stageLanguage, { zh: "保存书籍配置", en: "saving book config" });
      await this.state.saveBookConfigAt(stagingBookDir, book);

      this.logStage(stageLanguage, { zh: "写入基础设定文件", en: "writing foundation files" });
      await architect.writeFoundationFiles(
        stagingBookDir,
        foundation,
        book.language,
      );

      if (effectiveExternalContext && effectiveExternalContext.trim().length > 0) {
        const storyDir = join(stagingBookDir, "story");
        await mkdir(storyDir, { recursive: true });
        await writeFile(join(storyDir, "brief.md"), effectiveExternalContext, "utf-8");
      }

      this.logStage(stageLanguage, { zh: "初始化控制文档", en: "initializing control documents" });
      await this.state.ensureControlDocumentsAt(
        stagingBookDir,
        book.language,
        options.authorIntent ?? effectiveExternalContext,
      );
      if (options.currentFocus?.trim()) {
        await writeFile(
          join(stagingBookDir, "story", "current_focus.md"),
          options.currentFocus.trimEnd() + "\n",
          "utf-8",
        );
      }

      await this.state.saveChapterIndexAt(stagingBookDir, []);

      this.logStage(stageLanguage, { zh: "创建初始快照", en: "creating initial snapshot" });
      await this.state.snapshotStateAt(stagingBookDir, 0);

      await this.writeFoundationStyleGuide(book, stagingBookDir, options, stageLanguage);

      if (await this.pathExists(bookDir)) {
        if (await this.state.isCompleteBookDirectory(bookDir)) {
          throw new Error(`Book "${book.id}" already exists as a Work. Use a different title or delete the existing book first.`);
        }
      }
      const writes: Array<{ relativePath: string; content: string }> = [];
      const collect = async (directory: string): Promise<void> => {
        for (const entry of await readdir(join(stagingBookDir, directory), { withFileTypes: true })) {
          const path = join(directory, entry.name);
          if (entry.isDirectory()) await collect(path);
          else if (entry.isFile()) writes.push({ relativePath: path, content: await readFile(join(stagingBookDir, path), "utf8") });
        }
      };
      await collect("");
      await syncWorkSourceArtifacts({ projectRoot: this.config.projectRoot, workId: book.id, accept: true,
        writes: writes.map(write => ({...write,relativePath: join("works", book.id, "source", write.relativePath)})),
      });
      await rm(stagingBookDir, { recursive: true, force: true });
    } catch (error) {
      try {
        await rm(stagingBookDir, { recursive: true, force: true });
      } catch (cleanupError) {
        throw new AggregateError(
          [error, cleanupError],
          `Work creation failed and staging cleanup was incomplete: ${book.id}`,
        );
      }
      await this.preserveFailedWork(book.id, error);
    }
  }

  /** Compose the style guide into the staged book unless skipped or the live book already has one. */
  private async writeFoundationStyleGuide(
    book: BookConfig,
    stagingBookDir: string,
    options: InitBookOptions,
    stageLanguage: LengthLanguage,
  ): Promise<void> {
    if (options.skipStyleGuide || await this.pathExists(join(this.state.bookDir(book.id), "story", "style_guide.md"))) return;
    this.logStage(stageLanguage, { zh: "生成文风指南", en: "writing style guide" });
    const guide = await this.composeFoundationStyleGuide(book, join(stagingBookDir, "story"));
    if (guide !== undefined) await writeFile(join(stagingBookDir, "story", "style_guide.md"), guide, "utf-8");
  }

  /** Foundation files the style guide is composed from, each under its path in `story/`. */
  private async styleGuideFoundationText(storyDir: string): Promise<string> {
    const read = (path: string) => readFileIfPresent(join(storyDir, path));
    const roles: string[] = [];
    const walk = async (directory: string): Promise<void> => {
      const entries = await readdir(join(storyDir, directory), { withFileTypes: true }).catch(ignoreMissing([]));
      for (const entry of entries) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) await walk(path);
        else if (entry.isFile()) roles.push(path);
      }
    };
    await walk("roles");
    const paths = ["brief.md", join("outline", "story_frame.md"), join("outline", "volume_map.md"), "book_rules.md", ...roles.sort()];
    const sections: string[] = [];
    for (const path of paths) {
      const content = await read(path);
      if (content !== undefined) sections.push(`## ${path}\n${content}`);
    }
    return sections.join("\n\n");
  }

  private warnStyleGuideOverCap(language: "zh" | "en", guide: string): void {
    const cap = STYLE_GUIDE_CAP[resolveLengthCountingMode(language)];
    const size = countChapterLength(guide, resolveLengthCountingMode(language));
    this.logWarn(language, {
      zh: `文风指南 ${size} 字，超过 ${cap} 字上限，仍已保存。`,
      en: `style guide is ${size} words, over the ${cap}-word cap; saved anyway.`,
    });
  }

  private async composeFoundationStyleGuide(book: BookConfig, storyDir: string): Promise<string | undefined> {
    const language = book.language === "en" ? "en" : "zh";
    try {
      const result = await composeStyleGuide({
        client: this.config.client,
        model: this.config.model,
        projectRoot: this.config.projectRoot,
        language: book.language,
        proseLanguage: book.proseLanguage,
        activeSkills: this.currentActivatedSkills("style-guide"),
        signal: this.currentAbortSignal(),
        source: { kind: "foundation", foundation: await this.styleGuideFoundationText(storyDir) },
      });
      if (result.overCap) this.warnStyleGuideOverCap(language, result.guide);
      return result.guide;
    } catch (error) {
      const code = typeof error === "object" && error !== null && "code" in error ? (error as { code: unknown }).code : undefined;
      if (isStateValidationStopError(error) || code === "CLAUDE_CODE_NOT_SUBSCRIPTION") throw error;
      const message = error instanceof Error ? error.message : String(error);
      this.logWarn(language, {
        zh: `文风指南未写入（${message}）；前几章满意后请运行 \`inkos style refresh ${book.id}\`。`,
        en: `style guide not written (${message}); run \`inkos style refresh ${book.id}\` once the first chapters are good.`,
      });
      return undefined;
    }
  }

  private async persistDraftFoundationOutline(
    bookId: string,
    outline: { readonly storyFrame: string; readonly volumeMap: string },
  ): Promise<void> {
    await commitAtomicFileSet({
      rootDir: this.state.bookDir(bookId),
      writes: [
        { relativePath: join("story", "outline", "story_frame.md"), content: `${outline.storyFrame.trim()}\n` },
        { relativePath: join("story", "outline", "volume_map.md"), content: `${outline.volumeMap.trim()}\n` },
      ],
    });
    await syncWorkSourceArtifacts({ projectRoot: this.config.projectRoot, workId: bookId, accept: false });
  }

  /** Revise an existing Work foundation without touching runtime chapter state. */
  async reviseFoundation(bookId: string, feedback: string): Promise<void> {
    const sourceBefore = await captureWorkSourceState(this.config.projectRoot, bookId);
    const bookDir = this.state.bookDir(bookId);
    const storyDir = join(bookDir, "story");
    // Accepting imported canon can make the Work active before its foundation
    // exists. Recovery depends on persisted readiness, not that coarse status.
    if (!(await this.state.isCompleteBookDirectory(bookDir))
      || !(await this.pathExists(join(storyDir, "state", "manifest.json")))) {
      await this.recoverDraftFoundation(bookId, feedback);
      return;
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backupDir = join(storyDir, `.backup-foundation-${timestamp}`);
    await mkdir(backupDir, { recursive: true });
    await this.copyDirShallow(join(storyDir, "outline"), join(backupDir, "outline"));
    await this.copyDirRecursive(join(storyDir, "roles"), join(backupDir, "roles"));
    await writeFile(
      join(backupDir, "book_rules.md"),
      await readFile(join(storyDir, "book_rules.md"), "utf-8"),
      "utf-8",
    );

    const book = await this.state.loadBookConfig(bookId);
    const [oldStoryFrame, oldVolumeMap, oldBookRules, oldRoles] = await Promise.all([
      readStoryFrame(bookDir),
      readVolumeMap(bookDir),
      readFile(join(storyDir, "book_rules.md"), "utf-8"),
      readCharacterContext(bookDir),
    ]);

    const architect = new ArchitectAgent(this.agentCtxFor("architect", bookId));
    const foundation = await architect.generateFoundation(book, undefined, undefined, {
      reviseFrom: {
        storyFrame: oldStoryFrame,
        volumeMap: oldVolumeMap,
        bookRules: oldBookRules,
        roles: oldRoles,
        userFeedback: feedback,
      },
    });

    await architect.writeFoundationFiles(
      bookDir,
      foundation,
      book.language,
      "revise",
    );
    await syncWorkSourceArtifacts({ projectRoot: this.config.projectRoot, workId: bookId, accept: true , acceptPaths: await changedWorkSourcePaths(this.config.projectRoot, bookId, sourceBefore) });
  }

  /** Complete a preserved draft without discarding its canon or revision history. */
  private async recoverDraftFoundation(bookId: string, feedback: string): Promise<void> {
    const sourceBefore = await captureWorkSourceState(this.config.projectRoot, bookId);
    const bookDir = this.state.bookDir(bookId);
    const chapters = await this.state.loadChapterIndex(bookId);
    if (chapters.length > 0) {
      throw Object.assign(new Error("Cannot initialize draft state over existing chapters."), { code: "DRAFT_HAS_CHAPTERS" });
    }
    const book = await this.state.loadBookConfig(bookId);
    const context: string[] = [];
    for (const path of ["brief.md", "author_intent.md", "parent_canon.md", "fanfic_canon.md", "style_guide.md", "outline/story_frame.md", "outline/volume_map.md"]) {
      try { context.push(`## ${path}\n${await readFile(join(bookDir, "story", path), "utf8")}`); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    }
    context.push(feedback);
    const architect = new ArchitectAgent(this.agentCtxFor("architect", bookId));
    try {
      const foundation = await architect.generateFoundation(book, context.join("\n\n"));
      await architect.writeFoundationFiles(bookDir, foundation, book.language, "revise");
      if (!(await this.pathExists(join(bookDir, "story", "state", "manifest.json")))) {
        await createInitialRuntimeState({ bookDir, language: book.language, hooks: foundation.initialHooks });
      }
      await this.state.ensureControlDocuments(bookId, feedback);
      await this.state.saveChapterIndex(bookId, []);
      await this.state.snapshotState(bookId, 0);
      const referencePath = join(bookDir, "story", "imitation_reference.md");
      if (await this.pathExists(referencePath)) {
        await this.generateStyleGuide(bookId, await readFile(referencePath, "utf8"), "Preserved imitation reference");
      }
      const storyDir = join(bookDir, "story");
      const hasOwnVoiceSource = (await Promise.all(["style_guide.md", "imitation_reference.md", "parent_canon.md", "fanfic_canon.md"]
        .map((name) => this.pathExists(join(storyDir, name))))).some(Boolean);
      if (!hasOwnVoiceSource) {
        const guide = await this.composeFoundationStyleGuide(book, storyDir);
        if (guide !== undefined) await writeFile(join(storyDir, "style_guide.md"), guide, "utf-8");
      }
      await syncWorkSourceArtifacts({ projectRoot: this.config.projectRoot, workId: bookId, accept: true , acceptPaths: ["source/book.json", ...await changedWorkSourcePaths(this.config.projectRoot, bookId, sourceBefore)] });
    } catch (error) {
      await this.preserveFailedWork(bookId, error);
    }
  }

  private async copyDirShallow(src: string, dest: string): Promise<void> {
    await mkdir(dest, { recursive: true });
    const entries = await readdir(src, { withFileTypes: true });
    await Promise.all(entries.filter((entry) => entry.isFile()).map(async (entry) => {
      const content = await readFile(join(src, entry.name), "utf-8");
      await writeFile(join(dest, entry.name), content, "utf-8");
    }));
  }

  private async copyDirRecursive(src: string, dest: string): Promise<void> {
    await mkdir(dest, { recursive: true });
    const entries = await readdir(src, { withFileTypes: true });
    for (const entry of entries) {
      const srcPath = join(src, entry.name);
      const destPath = join(dest, entry.name);
      if (entry.isDirectory()) {
        await this.copyDirRecursive(srcPath, destPath);
      } else if (entry.isFile()) {
        const content = await readFile(srcPath, "utf-8");
        await writeFile(destPath, content, "utf-8");
      }
    }
  }

  /** Import external source material and generate fanfic_canon.md */
  async importFanficCanon(
    bookId: string,
    sourceText: string,
    sourceName: string,
    fanficMode: FanficMode,
    options: { readonly accept?: boolean } = {},
  ): Promise<string> {
    const { FanficCanonImporter } = await import("../agents/fanfic-canon-importer.js");
    const importer = new FanficCanonImporter(this.agentCtxFor("fanfic-canon-importer", bookId));
    const language = await this.resolveBookLanguageById(bookId);
    const result = await importer.importFromText(sourceText, sourceName, fanficMode, language);

    const bookDir = this.state.bookDir(bookId);
    const storyDir = join(bookDir, "story");
    await mkdir(storyDir, { recursive: true });
    await writeFile(join(storyDir, "fanfic_canon.md"), result.fullDocument, "utf-8");

    await syncWorkSourceArtifacts({
      projectRoot: this.config.projectRoot,
      workId: bookId,
      accept: options.accept !== false,
      acceptPaths: ["source/story/fanfic_canon.md"],
    });
    return result.fullDocument;
  }

  /** One-step fanfic book creation: create book + import canon + generate foundation */
  async initFanficBook(
    book: BookConfig,
    sourceText: string,
    sourceName: string,
    fanficMode: FanficMode,
  ): Promise<void> {
    const sourceBefore = await captureWorkSourceState(this.config.projectRoot, book.id);
    const stageLanguage = await this.resolveBookLanguage(book);
    await this.prepareDraftBook(book);
    const bookDir = this.state.bookDir(book.id);
    try {
      this.logStage(stageLanguage, { zh: "导入同人正典", en: "importing fanfic canon" });
      const fanficCanon = await this.importFanficCanon(book.id, sourceText, sourceName, fanficMode, { accept: false });

      const architect = new ArchitectAgent(this.agentCtxFor("architect", book.id));
      this.logStage(stageLanguage, { zh: "生成同人基础设定", en: "generating fanfic foundation" });
      const foundation = await architect.generateFanficFoundation(book, fanficCanon, fanficMode, undefined, {
        onOutline: (outline) => this.persistDraftFoundationOutline(book.id, outline),
      });
      this.logStage(stageLanguage, { zh: "写入基础设定文件", en: "writing foundation files" });
      await architect.writeFoundationFiles(
        bookDir,
        foundation,
        book.language,
      );
      this.logStage(stageLanguage, { zh: "初始化控制文档", en: "initializing control documents" });
      await this.state.ensureControlDocuments(book.id, this.config.externalContext);

      this.logStage(stageLanguage, { zh: "创建初始快照", en: "creating initial snapshot" });
      await mkdir(join(bookDir, "chapters"), { recursive: true });
      await this.state.saveChapterIndex(book.id, []);
      await this.state.snapshotState(book.id, 0);
      await syncWorkSourceArtifacts({ projectRoot: this.config.projectRoot, workId: book.id, accept: true , acceptPaths: ["source/book.json", ...await changedWorkSourcePaths(this.config.projectRoot, book.id, sourceBefore)] });
    } catch (error) {
      await this.preserveFailedWork(book.id, error);
    }
  }

  /**
   * Create a side-story (番外) book: a standalone companion that inherits a
   * parent book's world/characters via parent_canon.md, but tells an INDEPENDENT
   * side plot that does not advance or contradict the parent's main-line state.
   * Reuses importCanon (which already builds the parent-canon reference for
   * side-story writing) + the standard original-foundation architect path.
   */
  async initSpinoffBook(book: BookConfig, parentBookId: string, direction?: string): Promise<void> {
    const sourceBefore = await captureWorkSourceState(this.config.projectRoot, book.id);
    const stageLanguage = await this.resolveBookLanguage(book);
    await this.prepareDraftBook(book);
    const bookDir = this.state.bookDir(book.id);
    if (direction?.trim()) await commitAtomicFileSet({ rootDir: bookDir, writes: [{ relativePath: "story/brief.md", content: direction }] });
    try {
      this.logStage(stageLanguage, { zh: "导入正传正典参照", en: "importing parent canon" });
      const parentCanon = await this.importCanon(book.id, parentBookId);

      const architect = new ArchitectAgent(this.agentCtxFor("architect", book.id));
      const resolvedLanguage = book.language;
      const spinoffContext = buildSpinoffFoundationContext(parentCanon, direction, resolvedLanguage);

      this.logStage(stageLanguage, { zh: "生成番外基础设定", en: "generating side-story foundation" });
      const foundation = await architect.generateFoundation(book, spinoffContext, undefined, {
        onOutline: (outline) => this.persistDraftFoundationOutline(book.id, outline),
      });

      this.logStage(stageLanguage, { zh: "写入基础设定文件", en: "writing foundation files" });
      await architect.writeFoundationFiles(bookDir, foundation, book.language);

      this.logStage(stageLanguage, { zh: "初始化控制文档", en: "initializing control documents" });
      await this.state.ensureControlDocuments(book.id, direction?.trim() || this.config.externalContext);

      this.logStage(stageLanguage, { zh: "创建初始快照", en: "creating initial snapshot" });
      await mkdir(join(bookDir, "chapters"), { recursive: true });
      await this.state.saveChapterIndex(book.id, []);
      await this.state.snapshotState(book.id, 0);
      await syncWorkSourceArtifacts({ projectRoot: this.config.projectRoot, workId: book.id, accept: true , acceptPaths: ["source/book.json", ...await changedWorkSourcePaths(this.config.projectRoot, book.id, sourceBefore)] });
    } catch (error) {
      await this.preserveFailedWork(book.id, error);
    }
  }

  /**
   * Create an imitation (仿写) book: an ORIGINAL story whose prose imitates the
   * voice of a reference work. The architect builds an original foundation from
   * the user's story idea; the reference text becomes the book's style_guide.md
   * so the writer mimics its style. The style guide is mandatory here (imitation
   * is the whole point), so a failure to generate it surfaces rather than being
   * silently skipped.
   */
  async initImitationBook(
    book: BookConfig,
    referenceText: string,
    storyIdea: string,
    sourceName?: string,
  ): Promise<void> {
    const sourceBefore = await captureWorkSourceState(this.config.projectRoot, book.id);
    await this.prepareDraftBook(book);
    await commitAtomicFileSet({ rootDir: this.state.bookDir(book.id), writes: [
      { relativePath: "story/imitation_reference.md", content: referenceText },
      { relativePath: "story/brief.md", content: storyIdea },
    ] });
    try {
      if (!(await this.state.isCompleteBookDirectory(this.state.bookDir(book.id)))) {
        await this.initBook(book, { externalContext: storyIdea, skipStyleGuide: true });
      }
      const manifest = await loadWorkManifest(this.config.projectRoot, book.id);
      await saveWorkManifest(this.config.projectRoot, WorkManifestSchema.parse({
        ...manifest,
        status: "draft",
        updatedAt: new Date().toISOString(),
      }));
      const stageLanguage = await this.resolveBookLanguage(book);
      this.logStage(stageLanguage, { zh: "提取参考作品风格指纹", en: "extracting reference style fingerprint" });
      await this.generateStyleGuide(book.id, referenceText, sourceName?.trim() || "reference");
      await syncWorkSourceArtifacts({ projectRoot: this.config.projectRoot, workId: book.id, accept: true , acceptPaths: ["source/book.json", ...await changedWorkSourcePaths(this.config.projectRoot, book.id, sourceBefore)] });
    } catch (error) {
      await this.preserveFailedWork(book.id, error);
    }
  }

  /** Review the existing chapter and save observations without replanning its story. */
  async reviewChapter(bookId: string, chapterNumber?: number, stateSource?: "rebuilt-checkpoint"): Promise<AuditResult & { readonly chapterNumber: number; readonly delivery?: ReturnType<typeof chapterLengthDelivery> }> {
    return withWorkMutationScope(this.config.projectRoot, bookId, () => this.state.acquireBookLock(bookId),
      () => this.reviewRegisteredChapter(bookId, chapterNumber, stateSource));
  }

  private async reviewRegisteredChapter(bookId: string, chapterNumber?: number, stateSource?: "rebuilt-checkpoint") {
    const book = await this.state.loadBookConfig(bookId);
    const bookDir = this.state.bookDir(bookId);
    const targetChapter = chapterNumber ?? (await this.state.getNextChapterNumber(bookId)) - 1;
    if (targetChapter < 1) {
      throw new Error(`No chapters to audit for "${bookId}"`);
    }

    const content = await this.readChapterContent(bookDir, targetChapter);
    const index = await this.state.loadChapterIndex(bookId);
    const entry = index.find(ch => ch.number === targetChapter);
    if (!entry) {
      throw Object.assign(new Error("The selected chapter has no registered index entry."), {
        code: "CHAPTER_INDEX_ENTRY_MISSING", chapterNumber: targetChapter,
      });
    }
    const hash = chapterReviewContentHash(content, targetChapter);
    const sourceId = `chapter-${targetChapter}`;
    const priorFindings = entry.observations.filter(finding => {
      if (finding.targetHash !== hash || finding.category === "scope" || finding.category === "execution") return false;
      if (finding.assessment === "unavailable") return finding.reviewQuestion !== undefined;
      return finding.assessment === "issue" && (finding.reviewQuestion !== undefined ||
        finding.sourceRefs?.some(ref => ref.sourceId === sourceId));
    });
    const chapterBrief = await readChapterUserBrief(bookDir, targetChapter);
    const governed = await this.prepareExistingChapterContext(book,targetChapter,
      chapterBrief ?? (book.language==='en'?`Review existing chapter ${targetChapter}.`:`审查现有第${targetChapter}章。`), stateSource ? targetChapter : undefined);
    const auditor = new ContinuityAuditor(this.agentCtxFor("auditor", bookId));
    const language = book.language;
    this.logStage(language, {
      zh: `审计第${targetChapter}章`,
      en: `auditing chapter ${targetChapter}`,
    });
    const evaluation = await this.collectReviewObservations({
      auditor,
      book,
      bookDir,
      chapterContent: content,
      chapterNumber: targetChapter,
      language,
      auditOptions: { contextPackage: governed.contextPackage, priorFindings },
    });
    const result: AuditResult = evaluation;

    // Update index with audit result
    const updated = index.map((ch) =>
      ch.number === targetChapter
        ? {
            ...ch,
            updatedAt: new Date().toISOString(),
            observations: keepStateFlags(ch.observations, result.observations),
          }
        : ch,
    );
    await this.state.saveChapterIndex(bookId, updated);

    await this.emitWebhook("review-complete", bookId, targetChapter, {
      summary: result.summary,
      observationCount: result.observations.length,
    });

    await syncWorkSourceArtifacts({ projectRoot: this.config.projectRoot, workId: bookId, accept: true, acceptPaths: ["source/chapters/index.json"] });
    const spec=entry.lengthSpec??buildLengthSpec(book.chapterWordCount,book.language,book);
    const delivery=chapterLengthDelivery(countChapterLength(content,spec.countingMode),spec);
    return { ...result, chapterNumber: targetChapter,...(delivery?{delivery}:{}) };
  }

  /** Revise the latest (or specified) chapter from user direction and review observations. */
  async reviseDraft(bookId: string, chapterNumber?: number, mode: ReviseMode = DEFAULT_REVISE_MODE, externalContext?: string, editScope?:{readonly targetText?:string}): Promise<ReviseResult> {
    return withTokenUsageMeter(usageMeter => this._reviseDraftMetered(usageMeter, bookId, chapterNumber, mode, externalContext, editScope));
  }

  private async _reviseDraftMetered(usageMeter: TokenUsageMeter, bookId: string, chapterNumber: number | undefined, mode: ReviseMode, externalContext?: string, editScope?:{readonly targetText?:string}): Promise<ReviseResult> {
    const releaseLock = await this.state.acquireBookLock(bookId);
    try {
    const sourceBefore = await captureWorkSourceState(this.config.projectRoot, bookId);
      const book = await this.state.loadBookConfig(bookId);
      const bookDir = this.state.bookDir(bookId);
      const targetChapter = chapterNumber ?? (await this.state.getNextChapterNumber(bookId)) - 1;
      if (targetChapter < 1) {
        throw new Error(`No chapters to revise for "${bookId}"`);
      }

      const stageLanguage = await this.resolveBookLanguage(book);
      // Read the current review observations from the index.
      this.logStage(stageLanguage, {
        zh: `加载第${targetChapter}章修订上下文`,
        en: `loading revision context for chapter ${targetChapter}`,
      });
      const index = await this.state.loadChapterIndex(bookId);
      const chapterMeta = index.find((ch) => ch.number === targetChapter);
      if (!chapterMeta) {
        throw new Error(`Chapter ${targetChapter} not found in index`);
      }
      const latestChapter = index.length > 0
        ? Math.max(...index.map((chapter) => chapter.number))
        : targetChapter;
      const isLatestChapter = targetChapter === latestChapter;

      const content = await this.readChapterContent(bookDir, targetChapter);
      const auditor = new ContinuityAuditor(this.agentCtxFor("auditor", bookId));
      const language = book.language;
      const countingMode = resolveLengthCountingMode(language);
      const persistedChapterBrief = await readChapterUserBrief(bookDir, targetChapter);
      const effectiveExternalContext = mergeChapterRevisionInstructions(
        persistedChapterBrief,
        externalContext ?? this.config.externalContext,
      );
      const revisionIntent=effectiveExternalContext?.trim() || (language==='en'
        ? `Review and revise the existing chapter ${targetChapter} in ${mode} mode.`
        : `审查并以 ${mode} 模式修订现有第${targetChapter}章。`);
      const reviseControlInput=await this.prepareExistingChapterContext(book,targetChapter,revisionIntent);
      const explicitRevisionRequested = Boolean(effectiveExternalContext?.trim())
        || editScope?.targetText !== undefined
        || mode === "rewrite"
        || mode === "rework";
      const currentReviewHash=chapterReviewContentHash(content,targetChapter);
      const preRevision:AuditResult = explicitRevisionRequested
        // D-15: an explicit revise also hands the saved voice-drift note to the reviser.
        ? { observations: chapterMeta.observations.filter(observation => ((observation.assessment === 'issue'
            && observation.category !== 'execution') || observation.code === VOICE_DRIFT_CODE)
            && observation.targetHash === currentReviewHash),
            summary: language === "en" ? "User-directed revision" : "用户定向修订" }
        : await this.collectReviewObservations({
            auditor,
            book,
            bookDir,
            chapterContent: content,
            chapterNumber: targetChapter,
            language,
            auditOptions: {
              contextPackage: reviseControlInput.contextPackage,
            },
          });
      // Without an explicit request only issue findings start a revision (spec Q14);
      // observations are kept for the re-review as already seen.
      const revisionFindings = explicitRevisionRequested
        ? preRevision.observations
        : preRevision.observations.filter((observation) => observation.assessment === "issue");
      if (!explicitRevisionRequested && revisionFindings.length === 0) {
        const delivery=chapterLengthDelivery(countChapterLength(content,countingMode),
          chapterMeta.lengthSpec??buildLengthSpec(book.chapterWordCount,language,book));
        return {
          chapterNumber: targetChapter,
          wordCount: countChapterLength(content, countingMode),
          changed: false,
          // Observations only: nothing to revise, but report what the review found.
          observations: preRevision.observations,
          reviewedContentHash:preRevision.reviewedContentHash,
          ...(delivery?{delivery}:{}),
        };
      }

      const chapterLengthTarget = chapterMeta.lengthTelemetry?.target ?? book.chapterWordCount;
      const lengthLanguage = chapterMeta.lengthTelemetry?.countingMode === "en_words"
        ? "en"
        : language;
      const lengthSpec = await this.chapterLengthSpec(book,targetChapter,chapterMeta.lengthSpec??buildLengthSpec(
        chapterLengthTarget,
        lengthLanguage,
        book,
      ));
      const earlierGap = await firstPendingChapterProjection(bookDir, index.filter(ch=>ch.number<targetChapter), await loadRuntimeStateSnapshot(bookDir));
      if (earlierGap !== undefined) throw Object.assign(new Error(stateGapMessage(bookId, earlierGap)), {
        code:"STATE_PROJECTION_GAP",firstPendingChapter:earlierGap,requestedChapter:targetChapter,recovery:projectionRecovery(bookId,earlierGap),
      });
      const baselineChapter = targetChapter - 1;
      const baselineSnapshot = await loadRuntimeStateSnapshotAtChapter({
        bookDir,
        chapterNumber: baselineChapter,
        language,
      }).catch((error) => {
        throw new Error(
          `Cannot revise chapter ${targetChapter} safely: baseline snapshot ${baselineChapter} is unavailable (${String(error)})`,
        );
      });
      const baselineState = renderCurrentStateProjection(baselineSnapshot.currentState, language);
      const baselineHooks = renderHooksProjection(baselineSnapshot.hooks, language);
      const [authorityStoryFrame, authorityBookRules] = await Promise.all([
        readStoryFrame(bookDir), readFile(join(bookDir, "story", "book_rules.md"), "utf-8"),
      ]);
      const authorityContext = {storyFrame:authorityStoryFrame,bookRules:authorityBookRules,
        chapterSummaries:renderChapterSummariesProjection(baselineSnapshot.chapterSummaries,language)};

      const reviser = this.reviserAgent(bookId);
      const revisionCandidate=await chapterRevisionCandidate({projectRoot:this.config.projectRoot,bookId,chapterNumber:targetChapter,
        source:content,authorRequest:currentExecutionAuthorRequest()??revisionIntent,lengthSpec});
      const revisionAuthority=JSON.stringify({version:1,scopeSelectorVersion:2,title:chapterMeta.title,language,baselineSnapshot,authorityContext,
        explicitOperation:currentExecutionAuthorRequest()?undefined:{mode,targetText:editScope?.targetText}});
      const savedRevision=revisionCandidate.readyForSettlement(revisionAuthority);
      this.logStage(stageLanguage, {
        zh: savedRevision?`沿用第${targetChapter}章已保存的修订，继续核对故事状态`:`修订第${targetChapter}章`,
        en: savedRevision?`resuming story-state checks for the saved chapter ${targetChapter} revision`:`revising chapter ${targetChapter}`,
      });
      const reviseOutput = savedRevision ?? await reviser.reviseChapter(
        bookDir,
        content,
        targetChapter,
        revisionFindings,
        mode,
        book.genre,
        {
          language,
          chapterTitle:chapterMeta.title,
          instruction:revisionIntent,
          targetText:editScope?.targetText,
          candidateText:revisionCandidate.current()?.content,
          onCandidate:async candidate=>revisionCandidate.record(candidate),
          contextPackage: reviseControlInput.contextPackage,
          lengthSpec,
        },
      ).catch(error=>{
        const candidate=revisionCandidate.current();
        if(candidate)Object.assign(error,{candidatePreserved:true,candidateLength:candidate.count,recovery:{action:'longform__revise_chapter',workId:bookId,
          parameters:{bookId,chapterNumber:targetChapter,mode,...(externalContext?{instruction:externalContext}:{}),...(editScope?.targetText?{targetText:editScope.targetText}:{})},
          reason:'The accepted source is unchanged. Retry resumes the closest saved candidate under the same original author request and source; it is still subject to scope, length, review and state checks.'}});
        throw error;
      });

      if (reviseOutput.revisedContent.length === 0) {
        throw new Error("Reviser returned empty content");
      }
      if(!savedRevision)await revisionCandidate.prepareSettlement(reviseOutput,revisionAuthority);
      const revisedContent = reviseOutput.revisedContent;
      const changed = revisedContent !== content;
      const revisedCount = countChapterLength(revisedContent, lengthSpec.countingMode);
      const writer = this.writerAgent(bookId);
      const stateValidator = new StateValidatorAgent(this.agentCtxFor("state-validator", bookId));
      const settled = await settleRevisedChapter({writer,validator:stateValidator,book,bookDir,chapterNumber:targetChapter,title:chapterMeta.title,
        storedContent:content,revisedContent,mode,changedRanges:reviseOutput.changedRanges,controlInput:reviseControlInput,baselineSnapshot,
        oldState:baselineState,oldHooks:baselineHooks,authorityContext,language,logger:this.config.logger,
      }).catch(error=>{
        Object.assign(error,{candidatePreserved:true,recovery:{action:'longform__revise_chapter',workId:bookId,
          parameters:{bookId,chapterNumber:targetChapter,mode,...(externalContext?{instruction:externalContext}:{}),...(editScope?.targetText?{targetText:editScope.targetText}:{})},
          reason:'The scope- and length-checked revision is saved but not published. Retry continues its story-state projection and review without regenerating prose while the original source, author request and story authority are unchanged.'}});
        throw error;
      });
      const { output: settledRevision, stateFlags } = settled.recovery === "unresolved" ? applyFlaggedProjection(settled.output, settled.validation, language) : { output: settled.output, stateFlags: [] as Observation[] };
      const stateValidation = settled.validation;
      const postRevision = await this.collectReviewObservations({
        auditor,
        book,
        bookDir,
        chapterContent: revisedContent,
        chapterNumber: targetChapter,
        language,
        auditOptions: {
          // The re-review checks against the chapter's own memo goal, not the revise brief.
          // An unreadable plan file only loses the memo here; the revise is already done.
          contextPackage: reReviewContext(reviseControlInput.contextPackage, (await loadPersistedPlan(bookDir, targetChapter).catch(() => null))?.memo),
          alreadySeen: alreadySeenFindings(chapterMeta.observations, preRevision.observations, currentReviewHash),
          revisionRequest: revisionIntent,
          // The re-review runs before the revision is saved, so the saved
          // revisions cannot give it the pre-edit text: pass it here.
          revision: revisionForReview(content, revisedContent, reviseOutput.changedRanges),
          priorFindings: preRevision.observations.filter(observation => observation.assessment === "issue"
            && observation.category !== "execution" && observation.category !== "scope"),
        },
      });
      const postRevisionObservations = [
        ...postRevision.observations,
        ...(settled.recovery === "unresolved"
          ? savedStateObservations(stateValidation, stateFlags, language)
          : stateValidation.observations.length > 0
            ? stateValidation.observations
            : !stateValidation.consistent || stateValidation.reconciliationRequired
              ? [unresolvedStateObservation(language)]
              : []),
      ];
      const revisionBaseCount = countChapterLength(content, lengthSpec.countingMode);
      const lengthTelemetry = this.buildLengthTelemetry({
        lengthSpec,
        writerCount: revisionBaseCount,
        postReviseCount: revisedCount,
        finalCount: revisedCount,
        repairApplied: revisedContent !== content,
      });

      const remainingObservations = postRevisionObservations;
      // Every model call of this revise: review, reviser, settle, state validation, re-review.
      const reviseUsage = usageMeter.current();

      // Save revised chapter file
      this.logStage(stageLanguage, {
        zh: `落盘第${targetChapter}章修订结果`,
        en: `persisting revision for chapter ${targetChapter}`,
      });
      const chaptersDir = join(bookDir, "chapters");
      const files = await readdir(chaptersDir);
      const paddedNum = String(targetChapter).padStart(4, "0");
      const existingFile = files.find((f) => f.startsWith(paddedNum) && f.endsWith(".md"));
      if (!existingFile) {
        throw new Error(`Chapter ${targetChapter} file not found in ${chaptersDir} (expected filename starting with ${paddedNum})`);
      }
      if (stateFlags.length > 0) this.throwIfOperationAborted();
      if (changed) await archiveChapterVersion(bookDir, targetChapter, content, "revision");
      const reviseLang = book.language;

      const downstreamRevisionNotice = language === "en"
        ? `Chapter ${targetChapter} changed; re-review this downstream chapter for continuity.`
        : `第${targetChapter}章已重写，请重新检查本章与前文的连续性。`;
      const updatedIndex = index.map((ch) => {
        if (ch.number === targetChapter) {
          return {
            ...ch,
            wordCount: revisedCount,
            updatedAt: new Date().toISOString(),
            observations: [...postRevisionObservations],
            provenance: "edited" as const,
            revisionTokenUsage: PipelineRunner.addUsage(ch.revisionTokenUsage ?? { promptTokens: 0, completionTokens: 0, totalTokens: 0 }, reviseUsage),
            pendingStateProjection: isLatestChapter && settledRevision.runtimeStateApplied ? undefined : {
              status:"degraded" as const, missingStages:["state-projection" as const], lastAppliedChapter:baselineChapter,
              code:!isLatestChapter ? "STATE_PROJECTION_SOURCE_CHANGED" : stateValidation.failureCode ?? "STATE_PROJECTION_UNRESOLVED",
            },
            lengthTelemetry,
            lengthSpec,
          };
        }
        if (ch.number > targetChapter) {
          return {
            ...ch,
            updatedAt: new Date().toISOString(),
            observations: [
              ...ch.observations.filter((observation) => observation.code !== "upstream-revision"),
              {
                code: "upstream-revision",
                summary: downstreamRevisionNotice,
                evidence: [],
              },
            ],
          };
        }
        return ch;
      });

      // Only the latest chapter owns current truth. Reworking an older chapter
      // invalidates its descendants, but must not rewind the live story state.
      if (isLatestChapter) {
        await writer.saveChapter(bookDir, settledRevision, reviseLang, updatedIndex);
      } else {
        await commitAtomicFileSet({
          rootDir: bookDir,
          writes: [
            {
              relativePath: join("chapters", existingFile),
              content: renderChapterDocument(targetChapter,chapterMeta.title,revisedContent,reviseLang),
            },
            {
              relativePath: join("chapters", "index.json"),
              content: `${JSON.stringify(updatedIndex, null, 2)}\n`,
            },
          ],
        });
      }

      // Re-snapshot
      this.logStage(stageLanguage, {
        zh: `更新第${targetChapter}章索引与快照`,
        en: `updating chapter index and snapshots for chapter ${targetChapter}`,
      });

      await this.emitWebhook("revision-complete", bookId, targetChapter, {
        wordCount: revisedCount,
        observationCount: remainingObservations.length,
      });

      await syncWorkSourceArtifacts({ projectRoot: this.config.projectRoot, workId: bookId, accept: true , acceptPaths: await changedWorkSourcePaths(this.config.projectRoot, bookId, sourceBefore) });
      await revisionCandidate.complete();
      return {
        chapterNumber: targetChapter,
        wordCount: revisedCount,
        changed,
        ...(reviseOutput.editPermission ? {editPermission: reviseOutput.editPermission} : {}),
        changedRegion:changedSourceRegion(chapterDocumentBody(content,targetChapter,chapterMeta.title,language),revisedContent),
        observations: remainingObservations,
        reviewedContentHash:postRevision.reviewedContentHash,
        lengthTelemetry,
        ...(chapterLengthDelivery(revisedCount,lengthSpec)?{delivery:chapterLengthDelivery(revisedCount,lengthSpec)}:{}),
        ...(stateFlags.length > 0 ? { stateFlags } : {}),
        tokenUsage: reviseUsage,
      };
    } finally {
      await releaseLock();
    }
  }

  // ---------------------------------------------------------------------------
  // Long-form production capability
  // ---------------------------------------------------------------------------

  async writeNextChapter(
    bookId: string,
    wordCount?: number,
    temperatureOverride?: number,
    externalContext?: string,
  ): Promise<ChapterPipelineResult> {
    this.throwIfOperationAborted();
    const releaseLock = await this.state.acquireBookLock(bookId);
    try {
      const result = await this._writeNextChapterLocked(
        bookId,
        wordCount,
        temperatureOverride,
        externalContext ?? this.config.externalContext,
      );
      return result;
    } finally {
      await releaseLock();
    }
  }

  async writeChapters(
    bookId: string,
    chapterCount: number,
    options: WriteChaptersOptions = {},
  ): Promise<ReadonlyArray<ChapterPipelineResult>> {
    if (!Number.isInteger(chapterCount) || chapterCount < 1) {
      throw new Error(`chapterCount must be a positive integer; received ${chapterCount}.`);
    }

    this.throwIfOperationAborted();
    const releaseLock = await this.state.acquireBookLock(bookId);
    try {
      if (options.startChapterNumber !== undefined) {
        const startChapterNumber = options.startChapterNumber;
        if (!Number.isInteger(startChapterNumber) || startChapterNumber < 1) {
          throw Object.assign(new Error("startChapterNumber must be a positive integer."), { code: "CHAPTER_WRITE_RANGE_INVALID" });
        }
        const nextChapterNumber = await this.state.getNextChapterNumber(bookId);
        if (startChapterNumber !== nextChapterNumber) {
          throw Object.assign(new Error("The requested chapter range does not begin at the next unwritten chapter."), {
            code: "CHAPTER_WRITE_RANGE_CONFLICT", workId: bookId,
            requestedRange: { startChapterNumber, endChapterNumber: startChapterNumber + chapterCount - 1 },
            nextChapterNumber,
            recovery: { action: "workspace__inspect_work", parameters: { workId: bookId },
              requestedRange: { startChapterNumber, endChapterNumber: startChapterNumber + chapterCount - 1 }, nextChapterNumber,
              reason: "Inspect the persisted chapters. Review, revise or export existing targets; write only the still-missing range authorized by the author." },
          });
        }
      }
      const results: ChapterPipelineResult[] = [];
      for (let index = 0; index < chapterCount; index += 1) {
        this.throwIfOperationAborted();
        const result = await this._writeNextChapterLocked(
          bookId,
          options.wordCount,
          options.temperatureOverride,
          options.externalContext ?? this.config.externalContext,
        ).catch(async error=>{
          if(error.candidatePreserved){const next=await this.state.getNextChapterNumber(bookId);Object.assign(error,{recovery:{action:'longform__write_chapters',workId:bookId,
            parameters:{bookId,startChapterNumber:next,chapterCount:chapterCount-index,...(options.wordCount?{chapterWordCount:options.wordCount}:{}),...(options.externalContext?{instruction:options.externalContext}:{})},
            reason:'Completed chapters remain saved. Retry only this remaining range; the unfinished chapter resumes its closest candidate before story-state settlement.'}});}
          throw error;
        });
        results.push(result);
        options.onChapterComplete?.(result, results.length, chapterCount);
      }
      return results;
    } finally {
      await releaseLock();
    }
  }

  async resyncChapterStateAndAudit(
    bookId: string,
    chapterNumber?: number,
    options: { readonly allowNewHooks?: boolean } = {},
  ): Promise<{
    readonly chapter: RebuiltChapterState;
    readonly audit: AuditResult & { readonly chapterNumber: number };
  }> {
    return withWorkMutationScope(this.config.projectRoot, bookId, () => this.state.acquireBookLock(bookId), async () => {
      const chapter = await this._resyncChapterArtifactsLocked(bookId, chapterNumber, options);
      const audit = await this.reviewRegisteredChapter(bookId, chapter.chapterNumber, "rebuilt-checkpoint").catch(cause => {
        this.throwIfOperationAborted();
        throw Object.assign(new Error("The rebuilt state was saved; the subsequent chapter audit did not finish.", {cause}),{
          code:"STATE_PROJECTION_AUDIT_UNAVAILABLE",rebuiltChapters:chapter.rebuiltChapters,
          recovery:{action:"longform__review_chapter",parameters:{bookId,chapterNumber:chapter.chapterNumber}},
        });
      });
      return { chapter, audit };
    });
  }

  private async _writeNextChapterLocked(
    bookId: string,
    wordCount?: number,
    temperatureOverride?: number,
    externalContext?: string,
  ): Promise<ChapterPipelineResult> {
    const bookDir = this.state.bookDir(bookId);
    if (!await this.state.isCompleteBookDirectory(bookDir)) {
      throw Object.assign(new Error(`Work "${bookId}" is not ready for chapter writing. Complete or recover its foundation first.`), {
        code: "WORK_NOT_READY", workId: bookId, recoveryAction: "revise_foundation",
      });
    }
    const chapterNumber = await this.state.getNextChapterNumber(bookId);
    const paddedChapter = String(chapterNumber).padStart(4, "0");
    const sourceBefore = await captureWorkSourceState(this.config.projectRoot, bookId);
    const result = await withTokenUsageMeter(usageMeter => this._executeNextChapterLocked(
      bookId,
      usageMeter,
      wordCount,
      temperatureOverride,
      externalContext,
    ));
    const chapterFile = (await readdir(join(bookDir, "chapters")))
      .find((file) => file.startsWith(`${paddedChapter}_`) && file.endsWith(".md"));
    if (!chapterFile) {
      throw new Error(`Chapter ${chapterNumber} completed without a persisted chapter artifact.`);
    }
    // Publish at the same chapter boundary as native progress. A later model
    // failure in this batch must not hide already completed chapters from Work readers.
    await syncWorkSourceArtifacts({projectRoot:this.config.projectRoot,workId:bookId,accept:true,
      acceptPaths:await changedWorkSourcePaths(this.config.projectRoot,bookId,sourceBefore)});
    return result;
  }

  private async _executeNextChapterLocked(
    bookId: string,
    usageMeter: TokenUsageMeter,
    wordCount?: number,
    temperatureOverride?: number,
    externalContext?: string,
  ): Promise<ChapterPipelineResult> {
    this.throwIfOperationAborted();
    await this.state.ensureControlDocuments(bookId);
    const book = await this.state.loadBookConfig(bookId);
    const bookDir = this.state.bookDir(bookId);
    const chapterNumber = await this.state.getNextChapterNumber(bookId);
    const runtimeSnapshot = await loadRuntimeStateSnapshot(bookDir);
    const chapterIndexBeforePersist = await this.state.loadChapterIndex(bookId);
    const gap = await firstPendingChapterProjection(bookDir, chapterIndexBeforePersist, runtimeSnapshot);
    if (gap !== undefined) {
      throw Object.assign(new Error(stateGapMessage(bookId, gap)), {
        code:"STATE_PROJECTION_GAP", firstPendingChapter:gap, requestedChapter:chapterNumber, recovery:projectionRecovery(bookId,gap),
      });
    }
    const stageLanguage = await this.resolveBookLanguage(book);
    this.logStage(stageLanguage, { zh: "准备章节输入", en: "preparing chapter inputs" });
    const writeInput = await this.prepareWriteInput(
      book,
      bookDir,
      chapterNumber,
      externalContext,
    );
    const reducedControlInput = {
      chapterIntent: writeInput.chapterIntent,
      chapterMemo: writeInput.chapterMemo,
      chapterIntentData: writeInput.chapterIntentData,
      contextPackage: writeInput.contextPackage,
    };
    const pipelineLang = book.language;
    const lengthSpec = await this.chapterLengthSpec(book,chapterNumber,buildLengthSpec(
      wordCount ?? book.chapterWordCount,
      pipelineLang,
      book,
    ));
    const storyDir = join(bookDir, "story");
    const [authorityStoryFrame, authorityBookRules, styleGuide] = await Promise.all([readStoryFrame(bookDir),readFile(join(storyDir,"book_rules.md"),"utf-8"),
      readFile(join(storyDir,"style_guide.md"),"utf-8").catch(error=>{if(error.code==='ENOENT')return '';throw error;}),
    ]);
    const draftCandidate=await chapterRevisionCandidate({projectRoot:this.config.projectRoot,bookId,chapterNumber,
      source:JSON.stringify({runtimeSnapshot,authorityStoryFrame,authorityBookRules,styleGuide,genre:book.genre,language:book.language}),
      authorRequest:currentExecutionAuthorRequest()??externalContext??writeInput.chapterIntent,lengthSpec});
    // 1. Write chapter
    const writer = this.writerAgent(bookId);
    this.logStage(stageLanguage, { zh: "撰写章节草稿", en: "writing chapter draft" });
    const output = await writer.writeChapter({
      book,
      bookDir,
      chapterNumber,
      ...writeInput,
      lengthSpec,
      candidateDraft:draftCandidate.current(),
      onCandidate:async draft=>draftCandidate.record(draft.content,draft.title),
      ...(wordCount ? { wordCountOverride: lengthSpec.target } : {}),
      ...(temperatureOverride !== undefined ? { temperatureOverride } : {}),
      knownLooseEnds: looseEndsBlock((await this.state.loadChapterIndex(bookId)).find((c) => c.number === chapterNumber - 1), pipelineLang),
    }).catch(error=>{const candidate=draftCandidate.current();if(candidate)Object.assign(error,{candidatePreserved:true,candidateLength:candidate.count});throw error;});
    this.throwIfOperationAborted();
    const writerCount = countChapterLength(output.content, lengthSpec.countingMode);

    // The writer's usage; the chapter's saved record reads usageMeter instead.
    const totalUsage: TokenUsageSummary = output.tokenUsage ?? { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
    this.logStage(stageLanguage, { zh: "生成章节审查观察", en: "collecting chapter review observations" });
    const reviewResult = await reviewChapterDraft({
      book: { genre: book.genre },
      bookDir,
      chapterNumber,
      output,
      controlInput: reducedControlInput,
      lengthSpec,
      initialUsage: totalUsage,
      auditor: new ContinuityAuditor(this.agentCtxFor("auditor", bookId)),
      assertNotEmpty: (content) => this.assertChapterContentNotEmpty(content, chapterNumber, "draft generation"),
      addUsage: PipelineRunner.addUsage,
    });
    let finalContent = reviewResult.content;
    let finalWordCount = reviewResult.wordCount;
    let auditResult = reviewResult.review;

    this.throwIfOperationAborted();
    // 4. Save the final chapter and truth files from a single persistence source
    this.logStage(stageLanguage, { zh: "落盘最终章节", en: "persisting final chapter" });
    this.logStage(stageLanguage, { zh: "生成最终真相文件", en: "rebuilding final truth files" });
    let persistenceOutput = await this.buildPersistenceOutput(
      bookId,
      book,
      bookDir,
      chapterNumber,
      output,
      finalContent,
      lengthSpec.countingMode,
      reducedControlInput,
    );
    finalWordCount = persistenceOutput.wordCount;
    const lengthTelemetry = this.buildLengthTelemetry({
      lengthSpec,
      writerCount,
      postReviseCount: 0,
      finalCount: finalWordCount,
      repairApplied: false,
    });

    // 4.1 Validate settler output before writing
    this.logStage(stageLanguage, { zh: "校验真相文件变更", en: "validating truth file updates" });
    const oldState = renderCurrentStateProjection(runtimeSnapshot.currentState, pipelineLang);
    const oldHooks = renderHooksProjection(runtimeSnapshot.hooks, pipelineLang);
    const authorityChapterSummaries = renderChapterSummariesProjection(runtimeSnapshot.chapterSummaries, pipelineLang);
    const validator = new StateValidatorAgent(this.agentCtxFor("state-validator", bookId));
    const truthValidation = await validateChapterTruthPersistence({
      writer,
      validator,
      book,
      bookDir,
      chapterNumber,
      title: persistenceOutput.title,
      content: finalContent,
      persistenceOutput,
      previousTruth: {
        oldState,
        oldHooks,
        snapshot:runtimeSnapshot,
      },
      authorityContext: {
        storyFrame: authorityStoryFrame,
        bookRules: authorityBookRules,
        chapterSummaries: authorityChapterSummaries,
      },
      reducedControlInput,
      language: pipelineLang,
      logWarn: (message) => this.logWarn(pipelineLang, message),
      logger: this.config.logger,
    });
    persistenceOutput = truthValidation.persistenceOutput;
    if (!truthValidation.validation.consistent || truthValidation.validation.reconciliationRequired) {
      auditResult = {
        ...auditResult,
        observations: [
          ...auditResult.observations,
          ...savedStateObservations(truthValidation.validation, truthValidation.stateFlags, pipelineLang),
        ],
      };
    } else {
      auditResult = { ...auditResult, observations: [...auditResult.observations, ...stateNotes(truthValidation.validation.observations)] };
    }

    const pendingStateProjection: ChapterMeta["pendingStateProjection"] = persistenceOutput.runtimeStateApplied ? undefined : {
      status:"degraded", missingStages:["state-projection"], lastAppliedChapter:persistenceOutput.runtimeStateSnapshot.manifest.lastAppliedChapter,
      code:truthValidation.validation.failureCode ?? "STATE_PROJECTION_UNRESOLVED",
    };
    if (truthValidation.stateFlags.length > 0) this.throwIfOperationAborted();
    // Every model call of this chapter (planner, writer, settler, reviewer, state
    // validation and its corrections), not only those that pass their usage on.
    const chapterUsage = usageMeter.current();
    await persistChapterArtifacts({
      pendingStateProjection, chapterNumber,
      chapterTitle: persistenceOutput.title,
      auditResult,
      finalWordCount,
      lengthTelemetry,
      lengthSpec,
      tokenUsage: chapterUsage,
      loadChapterIndex: () => this.state.loadChapterIndex(bookId),
      saveChapter: (index) => writer.saveChapter(bookDir, persistenceOutput, pipelineLang, index),
      markBookActiveIfNeeded: () => this.markBookActiveIfNeeded(bookId),
    });
    await draftCandidate.complete();

    // 6. Send notification
    if (this.config.notifyChannels && this.config.notifyChannels.length > 0) {
      const chapterLength = formatLengthCount(finalWordCount, lengthSpec.countingMode);
      await dispatchNotification(this.config.notifyChannels, {
        title: `${book.title} 第${chapterNumber}章`,
        body: [
          `**${persistenceOutput.title}** | ${chapterLength}`,
          auditResult.summary,
          ...auditResult.observations.map((observation) => `- ${observation.code}: ${observation.summary}`),
        ]
          .filter(Boolean)
          .join("\n"),
      });
    }

    await this.emitWebhook("pipeline-complete", bookId, chapterNumber, {
      title: persistenceOutput.title,
      wordCount: finalWordCount,
      observationCount: auditResult.observations.length,
    });

    return {
      ...(pendingStateProjection ? {pendingStateProjection} : {}),
      chapterNumber,
      title: persistenceOutput.title,
      wordCount: finalWordCount,
      review: auditResult,
      lengthTelemetry,
      ...(chapterLengthDelivery(finalWordCount,lengthSpec)?{delivery:chapterLengthDelivery(finalWordCount,lengthSpec)}:{}),
      tokenUsage: chapterUsage,
      ...(writeInput.contextTrace ? { contextTrace: writeInput.contextTrace } : {}),
      ...(truthValidation.stateFlags.length > 0 ? { stateFlags: truthValidation.stateFlags } : {}),
    };
  }

  private async _resyncChapterArtifactsLocked(
    bookId: string,
    chapterNumber?: number,
    options: { readonly allowNewHooks?: boolean } = {},
  ): Promise<RebuiltChapterState> {
    const book = await this.state.loadBookConfig(bookId);
    const bookDir = this.state.bookDir(bookId);
    const stageLanguage = await this.resolveBookLanguage(book);
    const index = [...(await this.state.loadChapterIndex(bookId))];
    if (index.length === 0) {
      throw new Error(`Book "${bookId}" has no persisted chapters to sync.`);
    }

    const latest = Math.max(...index.map(c => c.number));
    const live = await loadRuntimeStateSnapshot(bookDir);
    const firstPending = await firstPendingChapterProjection(bookDir, index, live);
    const target = chapterNumber ?? firstPending ?? latest;
    const targetMeta = index.find(c => c.number === target);
    if (!targetMeta) throw Object.assign(new Error(`Chapter ${target} is absent from the saved book.`),{code:"CHAPTER_NOT_FOUND",chapterNumber:target});
    const first = Math.min(target, firstPending ?? target);
    const writer = this.writerAgent(bookId);
    const validator = new StateValidatorAgent(this.agentCtxFor("state-validator", bookId));
    const [storyFrame, bookRules] = await Promise.all([readStoryFrame(bookDir),readFile(join(bookDir,"story","book_rules.md"),"utf8")]);
    this.logStage(stageLanguage,{zh:`从已保存正文重建第${first}至${latest}章状态`,en:`rebuilding saved chapter projections ${first} through ${latest}`});
    const projectionReceipt = await replayChapterProjections({projectRoot:this.config.projectRoot,bookDir,bookId,chapters:index,first,allowNewHooks:options.allowNewHooks,language:book.language,signal:this.currentAbortSignal(),
      project: async (chapter,baseline) => {
        const content = await this.readChapterContent(bookDir,chapter.number);
        const chapterIntent = book.language==="en" ? "Project the facts of the saved chapter." : "根据已保存的正文重建事实。";
        const control = {chapterIntent,contextPackage:{chapter:chapter.number,selectedContext:[
          {source:"story/book_rules.md",reason:"Author constraints.",excerpt:bookRules,protection:"protected" as const},
        ]}};
        const oldState = renderCurrentStateProjection(baseline.currentState,book.language);
        const oldHooks = renderHooksProjection(baseline.hooks,book.language);
        const authority = {storyFrame,bookRules,chapterSummaries:renderChapterSummariesProjection(baseline.chapterSummaries,book.language)};
        try {
          const operatorGuidance = chapter.number === target ? this.config.externalContext : undefined;
          let output = await writer.settleChapterState({book,bookDir,chapterNumber:chapter.number,title:chapter.title,content,
            ...control,baselineSnapshot:baseline,allowNewHooks:options.allowNewHooks,operatorGuidance});
          let stateFlags: Observation[] = [];
          let validation: ValidationResult | undefined;
          try {
            validation = await validator.validate(content,chapter.number,oldState,output.updatedState,oldHooks,output.updatedHooks,
              book.language,withStateProjectionContext(authority,baseline,output.runtimeStateSnapshot));
          } catch (error) {
            if (isStateValidationStopError(error)) throw error;
            ({ output, stateFlags } = applyFlaggedProjection(output, unavailableStateValidation(error), book.language));
          }
          if (validation && (!validation.consistent || validation.reconciliationRequired)) {
            const recovery = await reconcileChapterStateAfterReview({writer,validator,book,bookDir,chapterNumber:chapter.number,
              failedDelta:output.runtimeStateDelta,failedSnapshot:output.runtimeStateSnapshot,title:chapter.title,content,reducedControlInput:control,allowNewHooks:options.allowNewHooks,oldState,oldHooks,
              originalValidation:validation,authorityContext:authority,previousProjection:baseline,language:book.language,logger:this.config.logger,operatorGuidance});
            ({ output, stateFlags } = recovery.kind === "reconciled"
              ? { output: recovery.output, stateFlags: [] }
              : applyFlaggedProjection(recovery.output, recovery.validation, book.language));
            validation = recovery.repairRecheck ? withFirstValidationNotes(validation, recovery.validation) : recovery.validation;
          }
          return {snapshot:output.runtimeStateSnapshot,currentStateMarkdown:output.updatedState,hooksMarkdown:output.updatedHooks,chapterSummariesMarkdown:output.updatedChapterSummaries,
            ...(stateFlags.length > 0 ? { stateFlags } : {}), stateNotes: stateNotes(validation?.observations ?? [])};
        } catch (cause) {
          this.throwIfOperationAborted();
          const code = cause instanceof Error && "code" in cause && typeof cause.code==="string" ? cause.code : "STATE_PROJECTION_REPLAY_FAILED";
          throw Object.assign(new Error(`State recovery stopped at chapter ${chapter.number}: ${String(cause)}`,{cause}),{
            code,chapterNumber:chapter.number,recovery:projectionRecovery(bookId,first)});
        }
      },
    });
    return {chapterNumber:target,title:targetMeta.title,wordCount:targetMeta.wordCount,...projectionReceipt,
      review:{observations:[],summary:"Rebuilt derived state from the saved prose."},lengthTelemetry:targetMeta.lengthTelemetry,tokenUsage:targetMeta.tokenUsage};
  }

  // ---------------------------------------------------------------------------
  // Import operations (style imitation + canon for spinoff)
  // ---------------------------------------------------------------------------

  /** Rewrite the guide from the text of the named chapters; the old guide is backed up first. */
  async refreshStyleGuide(bookId: string, chapters: ReadonlyArray<number>): Promise<{ guide: string; backupPath?: string }> {
    const numbers = [...new Set(chapters)].sort((x, y) => x - y);
    if (numbers.length > 8) {
      throw Object.assign(new Error(`STYLE_GUIDE_CHAPTERS_TOO_MANY: name at most 8 chapters, got ${numbers.length}.`), { code: "STYLE_GUIDE_CHAPTERS_TOO_MANY" });
    }
    const known = new Set((await this.state.loadChapterIndex(bookId)).map((c) => c.number));
    const missing = numbers.filter((n) => !known.has(n));
    if (missing.length > 0) {
      throw Object.assign(new Error(`STYLE_GUIDE_CHAPTERS_MISSING: no such chapters: ${missing.join(", ")}.`), { code: "STYLE_GUIDE_CHAPTERS_MISSING" });
    }
    const bookDir = this.state.bookDir(bookId);
    const book = await this.state.loadBookConfig(bookId);
    const text = (await Promise.all(numbers.map(async (n) => `## Chapter ${n}\n\n${await readStoredChapterContent(bookDir, n)}`))).join("\n\n");
    const current = ((await readFileIfPresent(join(bookDir, "story", "style_guide.md"))) ?? "").trim();
    const result = await composeStyleGuide({
      client: this.config.client,
      model: this.config.model,
      projectRoot: this.config.projectRoot,
      language: book.language,
      proseLanguage: book.proseLanguage,
      activeSkills: this.currentActivatedSkills("style-guide"),
      signal: this.currentAbortSignal(),
      source: { kind: "chapters", chapters: text, ...(current ? { currentGuide: current } : {}) },
    });
    if (result.overCap) this.warnStyleGuideOverCap(book.language === "en" ? "en" : "zh", result.guide);
    const backupPath = await this.backupStyleGuide(bookId);
    await this.writeStyleGuide(bookId, result.guide);
    return { guide: result.guide, ...(backupPath ? { backupPath } : {}) };
  }

  private async writeStyleGuide(bookId: string, guide: string): Promise<void> {
    await syncWorkSourceArtifacts({projectRoot:this.config.projectRoot,workId:bookId,accept:true,
      writes:[{relativePath:join("works",bookId,"source/story/style_guide.md"),content:guide}]});
  }

  /** Copy the current guide to `.inkos/style-guide-backups/<bookId>/<timestamp>.md`; undefined when there is none. */
  private async backupStyleGuide(bookId: string): Promise<string | undefined> {
    const old = await readFileIfPresent(join(this.state.bookDir(bookId), "story", "style_guide.md"));
    if (old === undefined) return undefined;
    const dir = join(this.config.projectRoot, ".inkos", "style-guide-backups", bookId);
    await mkdir(dir, { recursive: true });
    const path = join(dir, `${new Date().toISOString().replace(/[:.]/g, "-")}.md`);
    await writeFile(path, old, "utf-8");
    return path;
  }

  async generateStyleGuide(bookId: string, referenceText: string, sourceName?: string): Promise<string> {
    const sample = referenceText.trim();
    if (!sample) throw new Error("Reference text is required for style extraction.");

    const bookDir = this.state.bookDir(bookId);
    const storyDir = join(bookDir, "story");
    await mkdir(storyDir, { recursive: true });
    const book = await this.state.loadBookConfig(bookId);
    const language = book.language;
    const guide = await compileStyleGuide({
      client: this.config.client,
      model: this.config.model,
      projectRoot: this.config.projectRoot,
      referenceText: sample,
      sourceName,
      language,
      proseLanguage: book.proseLanguage,
      activeSkills: this.currentActivatedSkills("style-guide"),
      signal: this.currentAbortSignal(),
    });
    await this.backupStyleGuide(bookId);
    await this.writeStyleGuide(bookId, guide);
    return guide;
  }

  /**
   * Import canon from parent book for spinoff writing.
   * Projects the parent's current truth files into parent_canon.md without
   * asking an LLM to reinterpret facts the host already owns.
   */
  async importCanon(targetBookId: string, parentBookId: string): Promise<string> {
    const source=await readPinnedParentCanon(this.config.projectRoot,targetBookId,parentBookId);
    const target=await loadWorkManifest(this.config.projectRoot,targetBookId);
    await syncWorkSourceArtifacts({
      projectRoot:this.config.projectRoot,workId:targetBookId,accept:true,status:target.status,lineage:source.lineage,
      writes:[
        {relativePath:join("works",targetBookId,"source/story/parent_canon.md"),content:source.canon},
        ...(source.styleGuide?.trim()?[{relativePath:join("works",targetBookId,"source/story/style_guide.md"),content:source.styleGuide}]:[]),
      ],
    });
    return source.canon;
  }

  // ---------------------------------------------------------------------------
  // Chapter import (for continuation writing from existing chapters)
  // ---------------------------------------------------------------------------

  /**
   * Import existing chapters into a book. Reverse-engineers all truth files
   * via sequential replay so the Writer and Auditor can continue naturally.
   *
   * Step 1: Generate foundation (story_frame, volume_map, book_rules) from all chapters.
   * Step 2: Sequentially replay each chapter through ChapterAnalyzer to build truth files.
   */
  async importChapters(input: ImportChaptersInput): Promise<ImportChaptersResult> {
    this.throwIfOperationAborted();
    const emptyChapterNumbers = input.chapters.flatMap((chapter, index) => chapter.content.trim() ? [] : [index + 1]);
    if (!input.chapters.length || emptyChapterNumbers.length) {
      throw Object.assign(new Error(`Import requires manuscript text in every source chapter. Empty source chapters: ${JSON.stringify(emptyChapterNumbers)}.`), {
        code: 'CHAPTER_IMPORT_EMPTY_CONTENT', emptyChapterNumbers,
      });
    }
    const releaseLock = await this.state.acquireBookLock(input.bookId);
    try {
      const sourceBefore = await captureWorkSourceState(this.config.projectRoot, input.bookId);
      const book = await this.state.loadBookConfig(input.bookId);
      const bookDir = this.state.bookDir(input.bookId);
      const resolvedLanguage = book.language;

      const startFrom = input.resumeFrom ?? 1;
      const directionPath=join(bookDir,'story','import-direction.md');
      let continuationInstruction=input.continuationInstruction?.trim();
      if(continuationInstruction){
        await mkdir(join(bookDir,'story'),{recursive:true});
        await writeFile(directionPath,continuationInstruction+'\n','utf8');
      }else{
        try{continuationInstruction=(await readFile(directionPath,'utf8')).trim();}
        catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
      }

      const log = this.config.logger?.child("import");

      // Step 1: Generate foundation once. A failed replay preserves the draft
      // foundation, so retry can resume without paying for Architect again.
      const foundationReady = await this.state.isCompleteBookDirectory(bookDir);
      if (startFrom === 1 && !foundationReady) {
        log?.info(this.localize(resolvedLanguage, {
          zh: `步骤 1：从 ${input.chapters.length} 章生成基础设定...`,
          en: `Step 1: Generating foundation from ${input.chapters.length} chapters...`,
        }));
        const importContext = await compileImportSource({
          client: this.config.client,
          model: this.config.model,
          projectRoot: this.config.projectRoot,
          chapters: input.chapters,
          language: resolvedLanguage,
          activeSkills: this.currentActivatedSkills("import-context"),
          signal: this.currentAbortSignal(),
        });
        const foundationSource = importContext.markdown;
        if (importContext.compiled) {
          const runtimeDir = join(bookDir, "story", "runtime");
          await mkdir(runtimeDir, { recursive: true });
          await writeFile(join(runtimeDir, "import-context-trace.json"), JSON.stringify({
            mode: "semantic-compilation",
            sourceChapters: input.chapters.length,
            chunkCount: importContext.chunkCount,
          }, null, 2), "utf-8");
        }

        const architect = new ArchitectAgent(this.agentCtxFor("architect", input.bookId));
        const isSeries = input.importMode === "series";
        const foundation = await architect.generateFoundationFromImport(
          book,
          foundationSource,
          continuationInstruction,
          undefined,
          { importMode: isSeries ? "series" : "continuation" },
        );
        this.throwIfOperationAborted();
        await architect.writeFoundationFiles(
          bookDir,
          foundation,
          resolvedLanguage,
        );
        await this.resetImportReplayTruthFiles(bookDir, resolvedLanguage);
        await this.state.saveChapterIndex(input.bookId, [], { allowEmptyWithChapterFiles: true });
        await this.state.snapshotState(input.bookId, 0);

        log?.info(this.localize(resolvedLanguage, {
          zh: "基础设定已生成。",
          en: "Foundation generated.",
        }));
      } else if (startFrom === 1) {
        log?.info(this.localize(resolvedLanguage, {
          zh: "复用已保存的基础设定候选。",
          en: "Reusing the preserved foundation candidate.",
        }));
      }

      // Step 2: Sequential replay
      log?.info(this.localize(resolvedLanguage, {
        zh: `步骤 2：从第 ${startFrom} 章开始顺序回放...`,
        en: `Step 2: Sequential replay from chapter ${startFrom}...`,
      }));
      const writer = this.writerAgent(input.bookId);
      const countingMode = resolveLengthCountingMode(book.language);
      let totalWords = 0;
      let importedCount = 0;

      for (let i = startFrom - 1; i < input.chapters.length; i++) {
        this.throwIfOperationAborted();
        const ch = input.chapters[i]!;
        const chapterNumber = i + 1;
        const chapterIntent=resolvedLanguage==='en'
          ? `Reconstruct the established facts and unresolved threads of imported chapter ${chapterNumber}. Preserve the supplied source text.`
          : `重建导入的第${chapterNumber}章已发生的事实和未解决线索，保留输入原文。`;
        const {contextPackage}=await this.prepareExistingChapterContext(book,chapterNumber,chapterIntent);

        log?.info(this.localize(resolvedLanguage, {
          zh: `分析章节 ${chapterNumber}/${input.chapters.length}：${ch.title}...`,
          en: `Analyzing chapter ${chapterNumber}/${input.chapters.length}: ${ch.title}...`,
        }));

        // Analyze chapter to get truth file updates
        const output = await writer.settleChapterState({
          book,
          bookDir,
          chapterNumber,
          baselineChapter:chapterNumber-1,
          content: ch.content,
          title: ch.title,
          chapterIntent,
          contextPackage,
        });
        this.throwIfOperationAborted();

        const chapterWordCount = countChapterLength(ch.content, countingMode);
        const persistedOutput: WriteChapterOutput = {
          ...output,
          content: ch.content,
          wordCount: chapterWordCount,
        };

        const existingIndex = await this.state.loadChapterIndex(input.bookId);
        const now = new Date().toISOString();
        const newEntry: ChapterMeta = {
          number: chapterNumber,
          title: output.title,
          wordCount: chapterWordCount,
          createdAt: now,
          updatedAt: now,
          observations: [],
          provenance: "imported",
          // The author's new-chapter limits do not rewrite preserved source.
          lengthSpec:buildLengthSpec(Math.max(1,chapterWordCount),book.language),
        };
        // Replace if exists (resume case), otherwise append
        const existingIdx = existingIndex.findIndex((e) => e.number === chapterNumber);
        const updatedIndex = existingIdx >= 0
          ? existingIndex.map((e, idx) => idx === existingIdx ? newEntry : e)
          : [...existingIndex, newEntry];
        await writer.saveChapter(bookDir, persistedOutput, resolvedLanguage, updatedIndex);

        importedCount++;
        totalWords += chapterWordCount;
      }

      if (input.chapters.length > 0) {
        await this.markBookActiveIfNeeded(input.bookId);
      }

      const nextChapter = input.chapters.length + 1;
      log?.info(this.localize(resolvedLanguage, {
        zh: `完成。已导入 ${importedCount} 章，共 ${formatLengthCount(totalWords, countingMode)}。下一章：${nextChapter}`,
        en: `Done. ${importedCount} chapters imported, ${formatLengthCount(totalWords, countingMode)}. Next chapter: ${nextChapter}`,
      }));

      // A resumed import also completes the preserved foundation and earlier
      // chapters named by this import, even when their bytes need no rewrite.
      const importPaths = [...(await captureWorkSourceState(this.config.projectRoot,input.bookId)).keys()].filter(path => {
        if (path === "source/book.json" || path === "source/chapters/index.json" || path.startsWith("source/story/")) return true;
        const chapter = /^source\/chapters\/(\d+)(?:_|\.)/.exec(path);
        return chapter !== null && Number(chapter[1]) >= 1 && Number(chapter[1]) <= input.chapters.length;
      });
      await syncWorkSourceArtifacts({projectRoot:this.config.projectRoot,workId:input.bookId,accept:true,
        acceptPaths:[...importPaths,...await changedWorkSourcePaths(this.config.projectRoot,input.bookId,sourceBefore)]});

      return {
        bookId: input.bookId,
        importedCount,
        totalWords,
        nextChapter,
      };
    } finally {
      await releaseLock();
    }
  }

  private static addUsage(
    a: TokenUsageSummary,
    b?: { readonly promptTokens: number; readonly completionTokens: number; readonly totalTokens: number },
  ): TokenUsageSummary {
    if (!b) return a;
    return {
      promptTokens: a.promptTokens + b.promptTokens,
      completionTokens: a.completionTokens + b.completionTokens,
      totalTokens: a.totalTokens + b.totalTokens,
    };
  }

  private async buildPersistenceOutput(
    bookId: string,
    book: BookConfig,
    bookDir: string,
    chapterNumber: number,
    output: WriteChapterOutput,
    finalContent: string,
    countingMode: Parameters<typeof countChapterLength>[1],
    reducedControlInput: {
      chapterIntent: string;
      contextPackage: ContextPackage;
    },
  ): Promise<WriteChapterOutput> {
    if (finalContent === output.content) {
      return output;
    }

    const writer = this.writerAgent(bookId);
    const analyzed = await writer.settleChapterState({
      book,
      bookDir,
      chapterNumber,
      content: finalContent,
      title: output.title,
      chapterIntent: reducedControlInput.chapterIntent,
      contextPackage: reducedControlInput.contextPackage,
    });

    return {
      ...analyzed,
      content: finalContent,
      wordCount: countChapterLength(finalContent, countingMode),
      tokenUsage: output.tokenUsage,
    };
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private async prepareWriteInput(
    book: BookConfig,
    bookDir: string,
    chapterNumber: number,
    externalContext?: string,
  ): Promise<Pick<WriteChapterInput, "externalContext" | "chapterIntent" | "chapterMemo" | "chapterIntentData" | "contextPackage"> & {
    readonly contextTrace?: ChapterContextTraceSummary;
  }> {
    const { plan, composed } = await this.createGovernedArtifacts(
      book,
      bookDir,
      chapterNumber,
      externalContext,
      { reuseExistingIntentWhenContextMissing: true },
    );

    return {
      externalContext,
      chapterIntent: plan.intentMarkdown,
      chapterMemo: plan.memo,
      chapterIntentData: plan.intent,
      contextPackage: composed.contextPackage,
      contextTrace: {
        tracePath: relativeToBookDir(bookDir, composed.tracePath),
        selectedSources: [...composed.trace.selectedSources],
        protectedSources: [...composed.trace.contextTiers.protectedSources],
        compressibleSources: [...composed.trace.contextTiers.compressibleSources],
        tokenBudget: { ...composed.trace.tokenBudget },
        ...(composed.trace.retrieval ? {
          retrieval: {
            ...composed.trace.retrieval,
            candidates: composed.trace.retrieval.candidates.map((candidate) => ({ ...candidate })),
            ...(composed.trace.retrieval.semanticSelectedIds
              ? { semanticSelectedIds: [...composed.trace.retrieval.semanticSelectedIds] }
              : {}),
          },
        } : {}),
        ...(composed.trace.compression ? {
          compression: {
            ...composed.trace.compression,
            protectedSources: [...composed.trace.compression.protectedSources],
            compressedSources: [...composed.trace.compression.compressedSources],
          },
        } : {}),
      },
    };
  }

  private async resetImportReplayTruthFiles(
    bookDir: string,
    language: LengthLanguage,
  ): Promise<void> {
    const storyDir = join(bookDir, "story");

    await Promise.all([
      writeFile(
        join(storyDir, "current_state.md"),
        this.buildImportReplayStateSeed(language),
        "utf-8",
      ),
      writeFile(
        join(storyDir, "pending_hooks.md"),
        this.buildImportReplayHooksSeed(language),
        "utf-8",
      ),
      rm(join(storyDir, "chapter_summaries.md"), { force: true }),
      rm(join(storyDir, "volume_summaries.md"), { force: true }),
      rm(join(storyDir, "memory.db"), { force: true }),
      rm(join(storyDir, "memory.db-shm"), { force: true }),
      rm(join(storyDir, "memory.db-wal"), { force: true }),
      rm(join(storyDir, "state"), { recursive: true, force: true }),
      rm(join(storyDir, "snapshots"), { recursive: true, force: true }),
    ]);
    await createInitialRuntimeState({ bookDir, language, hooks: [] });
  }

  private buildImportReplayStateSeed(language: LengthLanguage): string {
    if (language === "en") {
      return [
        "# Current State",
        "",
        "| Field | Value |",
        "| --- | --- |",
        "| Current Chapter | 0 |",
        "| Current Location | (not set) |",
        "| Protagonist State | (not set) |",
        "| Current Goal | (not set) |",
        "| Current Constraint | (not set) |",
        "| Current Alliances | (not set) |",
        "| Current Conflict | (not set) |",
        "",
      ].join("\n");
    }

    return [
      "# 当前状态",
      "",
      "| 字段 | 值 |",
      "| --- | --- |",
      "| 当前章节 | 0 |",
      "| 当前位置 | （未设定） |",
      "| 主角状态 | （未设定） |",
      "| 当前目标 | （未设定） |",
      "| 当前限制 | （未设定） |",
      "| 当前敌我 | （未设定） |",
      "| 当前冲突 | （未设定） |",
      "",
    ].join("\n");
  }

  private buildImportReplayHooksSeed(language: LengthLanguage): string {
    if (language === "en") {
      return [
        "# Pending Hooks",
        "",
        "| hook_id | start_chapter | type | status | last_advanced_chapter | expected_payoff | notes |",
        "| --- | --- | --- | --- | --- | --- | --- |",
        "",
      ].join("\n");
    }

    return [
      "# 伏笔池",
      "",
      "| hook_id | 起始章节 | 类型 | 状态 | 最近推进 | 预期回收 | 备注 |",
      "| --- | --- | --- | --- | --- | --- | --- |",
      "",
    ].join("\n");
  }

  private assertChapterContentNotEmpty(content: string, chapterNumber: number, stage: string): void {
    if (content.trim().length > 0) return;
    throw new Error(`Chapter ${chapterNumber} has empty chapter content after ${stage}`);
  }

  private buildLengthTelemetry(params: {
    lengthSpec: LengthSpec;
    writerCount: number;
    postReviseCount: number;
    finalCount: number;
    repairApplied: boolean;
  }): LengthTelemetry {
    return {
      target: params.lengthSpec.target,
      countingMode: params.lengthSpec.countingMode,
      writerCount: params.writerCount,
      postReviseCount: params.postReviseCount,
      finalCount: params.finalCount,
      repairApplied: params.repairApplied,
    };
  }

  private async collectReviewObservations(params: {
    auditor: ContinuityAuditor;
    book: BookConfig;
    bookDir: string;
    chapterContent: string;
    chapterNumber: number;
    language: LengthLanguage;
    auditOptions: {
      temperature?: number;
      priorFindings?: readonly Observation[];
      contextPackage: ContextPackage;
      revision?: { readonly before: string; readonly changedRanges?: ReadonlyArray<{ readonly before: string; readonly after: string }> };
      alreadySeen?: readonly Observation[];
      revisionRequest?: string;
      /** A re-review over the whole chapter instead of the changed passages. */
      wholeChapter?: boolean;
    };
  }): Promise<AuditResult> {
    const contextPackage = await this.withPreviousChapterContext(
      params.bookDir,
      params.chapterNumber,
      params.auditOptions.contextPackage,
    );
    const llmAudit = await params.auditor.auditChapter(
      params.bookDir,
      params.chapterContent,
      params.chapterNumber,
      params.book.genre,
      {
        language: params.language,
        contextPackage,
        priorFindings: params.auditOptions.priorFindings,
        ...(params.auditOptions.revision ? { revision: params.auditOptions.revision } : {}),
        ...(params.auditOptions.alreadySeen?.length ? { alreadySeen: params.auditOptions.alreadySeen } : {}),
        ...(params.auditOptions.revisionRequest ? { revisionRequest: params.auditOptions.revisionRequest } : {}),
        ...(params.auditOptions.wholeChapter ? { wholeChapter: true } : {}),
        ...(params.auditOptions.temperature === undefined ? {} : { temperature: params.auditOptions.temperature }),
      },
    );
    return {
      ...llmAudit,
      observations: llmAudit.observations,
      summary: llmAudit.summary,
      tokenUsage: llmAudit.tokenUsage,
    };
  }

  private async withPreviousChapterContext(
    bookDir: string,
    chapterNumber: number,
    contextPackage: ContextPackage,
  ): Promise<ContextPackage> {
    if (chapterNumber <= 1) return contextPackage;
    const previousContent = await this.readChapterContent(bookDir, chapterNumber - 1);
    return {
      ...contextPackage,
      selectedContext: [
        ...contextPackage.selectedContext,
        {
          source: `runtime/previous_chapter#${chapterNumber - 1}`,
          reason: "Previous chapter text required for transition review.",
          excerpt: previousContent,
          protection: "protected",
        },
      ],
    };
  }

  private async markBookActiveIfNeeded(bookId: string): Promise<void> {
    const book = await this.state.loadBookConfig(bookId);
    if (book.status !== "outlining") return;

    await this.state.saveBookConfig(bookId, {
      ...book,
      status: "active",
      updatedAt: new Date().toISOString(),
    });
  }

  private async prepareExistingChapterContext(book:BookConfig,chapterNumber:number,chapterIntent:string,checkpointChapter?:number) {
    const contextPackage=await new ComposerAgent(this.agentCtxFor('composer',book.id)).selectTaskContext({
      bookDir:this.state.bookDir(book.id),chapterNumber,goal:chapterIntent,language:book.language,checkpointChapter,
    });
    const rules=await readFile(join(this.state.bookDir(book.id),'story/book_rules.md'),'utf8');
    const authorRequest=currentExecutionAuthorRequest();
    // selectTaskContext synthesizes this memo from the coordinator's task.
    // It is not an author-authored rule or an established story fact.
    const selectedContext=authorRequest?contextPackage.selectedContext.map(entry=>entry.source==='runtime/chapter_memo'
      ? {source:'author_request',reason:'Original author request for this operation.',excerpt:authorRequest,protection:'protected' as const}
      : entry):contextPackage.selectedContext;
    return {chapterIntent,contextPackage:{...contextPackage,selectedContext:[...selectedContext,
      {source:'story/book_rules.md',reason:'Author constraints for the existing chapter.',excerpt:rules,protection:'protected' as const},
    ]}};
  }

  private async createGovernedArtifacts(
    book: BookConfig,
    bookDir: string,
    chapterNumber: number,
    externalContext?: string,
    options?: {
      readonly reuseExistingIntentWhenContextMissing?: boolean;
    },
  ): Promise<{
    plan: PlanChapterOutput;
    composed: ComposeChapterOutput;
  }> {
    const plan = await this.resolveGovernedPlan(book, bookDir, chapterNumber, externalContext, options);
    const composerCtx = this.agentCtxFor("composer", book.id);
    const composer = new ComposerAgent(composerCtx);
    const composed = await composer.composeChapter({
      book,
      bookDir,
      chapterNumber,
      plan,
      referenceContextProvider: (request) => selectBookReferenceContext(
        this.config.projectRoot,
        book.id,
        request,
        (selectionRequest) => composer.selectReferenceSections(selectionRequest),
      ),
      onContextCompression: this.config.onContextCompression,
    });

    return { plan, composed };
  }

  private async resolveGovernedPlan(
    book: BookConfig,
    bookDir: string,
    chapterNumber: number,
    externalContext?: string,
    options?: {
      readonly reuseExistingIntentWhenContextMissing?: boolean;
    },
  ): Promise<PlanChapterOutput> {
    if (
      options?.reuseExistingIntentWhenContextMissing &&
      (!externalContext || externalContext.trim().length === 0)
    ) {
      const persisted = await loadPersistedPlan(bookDir, chapterNumber);
      if (persisted) return persisted;
    }

    const planner = new PlannerAgent(this.agentCtxFor("planner", book.id));
    const plan = await planner.planChapter({
      book,
      bookDir,
      chapterNumber,
      externalContext,
    });
    // Persist in the new memo format so subsequent compose/write phases can
    // skip the planner LLM call when no new context is supplied.
    await savePersistedPlan(bookDir, plan);
    return plan;
  }

  private async emitWebhook(
    event: WebhookEvent,
    bookId: string,
    chapterNumber?: number,
    data?: Record<string, unknown>,
  ): Promise<void> {
    if (!this.config.notifyChannels || this.config.notifyChannels.length === 0) return;
    await dispatchWebhookEvent(this.config.notifyChannels, {
      event,
      bookId,
      chapterNumber,
      timestamp: new Date().toISOString(),
      data,
    });
  }

  private async readChapterContent(bookDir: string, chapterNumber: number): Promise<string> {
    return readStoredChapterContent(bookDir, chapterNumber);
  }

}

/**
 * The pre-edit text for a re-review. Changed passages are passed alone only
 * when replacing them in order turns the pre-edit text into the revised text,
 * so the review's "everything else is unchanged" note is checked here.
 */
export function revisionForReview(
  before: string,
  after: string,
  changedRanges?: ReadonlyArray<{ readonly before: string; readonly after: string }>,
): { readonly before: string; readonly changedRanges?: ReadonlyArray<{ readonly before: string; readonly after: string }> } {
  if (!changedRanges?.length) return { before };
  let rebuilt = "";
  let rest = before;
  for (const range of changedRanges) {
    const at = range.before === "" ? -1 : rest.indexOf(range.before);
    if (at < 0) return { before };
    rebuilt += rest.slice(0, at) + range.after;
    rest = rest.slice(at + range.before.length);
  }
  return rebuilt + rest === after ? { before, changedRanges } : { before };
}
