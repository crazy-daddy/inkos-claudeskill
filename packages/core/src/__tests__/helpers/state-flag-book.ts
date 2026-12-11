// State-flags goal gate harness: a synthetic English book (no operator
// content) at chapter 3, and an OpenAI-chat HTTP stub that answers every
// worker step of the write, revise and sync paths with fixed results.
import { mkdir, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { once } from "node:events";
import { join } from "node:path";
import type { ChapterMeta } from "../../models/chapter.js";
import type { Observation } from "../../models/observation.js";
import { PipelineRunner } from "../../pipeline/runner.js";
import { createLLMClient, type LLMClient } from "../../llm/provider.js";
import { StateManager } from "../../state/manager.js";
import { createWorkManifest, saveWorkManifest } from "../../harness/work-store.js";
import { syncWorkSourceArtifacts } from "../../harness/source-sync.js";
import {
  buildRuntimeStateArtifactsFromSnapshot, createInitialRuntimeState, runtimeProjectionWrites,
} from "../../state/runtime-state-store.js";
import type { RuntimeStateSnapshot } from "../../state/state-reducer.js";
import { commitAtomicFileSet, type AtomicFileWrite } from "../../utils/atomic-file-set.js";
import { savePersistedPlan } from "../../pipeline/persisted-governed-plan.js";
import { unresolvedStateObservation } from "../../pipeline/chapter-state-recovery.js";

export type StubKind = "memo" | "draft" | "settle" | "review" | "validation" | "other";

export interface StubRequest {
  readonly kind: StubKind;
  readonly model: string;
  readonly messages: ReadonlyArray<{ role: string; content: unknown }>;
  /** True when the request has no assistant message: the first request of a call. */
  readonly newCall: boolean;
  /** The submit tool the request offers (for kind "other", the tool the stub answered). */
  readonly tool: string;
  /** The request's tool definitions (names, descriptions, parameters) as JSON. */
  readonly toolText: string;
}

export interface ModelStub {
  readonly baseUrl: string;
  readonly requests: StubRequest[];
  settleFacts(subjects: string[]): void;
  disputeValidations(count: number): void;
  reviewObservation(code: string | null): void;
  /**
   * The k-th request without tools (tool "text") answers the k-th reply as
   * plain assistant content; past the list, the last reply. Before any call,
   * tool-less requests keep today's answer.
   */
  scriptText(replies: ReadonlyArray<string>): void;
  /**
   * The review stub's first response records one finding per entry (with
   * `repairScope` when given), the next submits all their codes (off by default).
   */
  reviewFindings(list: ReadonlyArray<{ code: string; assessment: "issue" | "observation"; repairScope?: "local" | "structural" }> | null): void;
  /** The review stub records this one finding (code and assessment), as reviewObservation does for an observation (off by default). */
  reviewFinding(finding: { code: string; assessment: "issue" | "observation" } | null): void;
  /**
   * The k-th settle call (first request of a call) records every listed fact
   * in one response, then submits the receipts it recorded plus
   * `keepPreissued`. Calls past the list keep today's behaviour.
   */
  scriptSettles(calls: ReadonlyArray<ScriptedSettle>): void;
  /**
   * The k-th validation call records these corrections (reason
   * `Gate reason <n>: the record contradicts line 1.`, n counting all
   * corrections; `severity` sent only when given), then submits them.
   * Calls past the list submit no correction.
   */
  scriptValidations(calls: ReadonlyArray<ReadonlyArray<ScriptedCorrection>>): void;
  /** The review stub records one `resolved` observation per code in a request's reviewQuestions (off by default). */
  reviewAnswers(mode: "resolve" | null): void;
  /** Every later answer reports this usage (off by default). */
  reportUsage(usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number } | null): void;
  close(): Promise<void>;
}

export interface ScriptedFact { readonly subject: string; readonly predicate?: string; readonly object?: string }
export interface ScriptedSettle { readonly facts: ReadonlyArray<ScriptedFact>; readonly keepPreissued?: ReadonlyArray<number> }
/**
 * A scripted correction names a target id, or (`subject`) the target whose
 * proposed record has that subject in the request's target list, so it does
 * not depend on the order of the proposed list.
 */
export type ScriptedCorrection = ({ readonly targetId: string } | { readonly subject: string }) & { readonly severity?: "blocking" | "note" };

/** The id of the request's validation target whose proposed record has `subject`. */
function targetIdFor(body: Body, subject: string): string {
  for (const message of body.messages) {
    if (message.role !== "user" || typeof message.content !== "string") continue;
    try {
      const parsed = JSON.parse(message.content) as { targets?: Array<{ id: string; after?: { subject?: string } }> };
      const found = parsed.targets?.find((t) => t.after?.subject === subject);
      if (found) return found.id;
    } catch { /* not a JSON user message: no targets in it */ }
  }
  throw new Error(`No validation target with subject ${subject}`);
}

const KINDS: Record<string, StubKind> = {
  submit_chapter_memo: "memo",
  submit_chapter_draft: "draft",
  submit_runtime_state_delta: "settle",
  submit_chapter_review: "review",
  submit_state_validation: "validation",
};

/** The synthetic chapter every draft submits: four lines, no operator content. */
export const STUB_CHAPTER = [
  "The keeper lit the lamp at the top of the tower.",
  "Rain came in from the east and the shutters rattled.",
  "She wrote the hour in the log and closed the book.",
  "Below, the harbour bell rang twice and then fell silent.",
].join("\n\n");

type Body = {
  model: string;
  messages: Array<{ role: string; content: unknown; tool_calls?: unknown[] }>;
  tools?: Array<{ function: { name: string; description?: string; parameters?: { properties?: Record<string, unknown> } } }>;
};

function toolMessages(body: Body): Array<Record<string, unknown>> {
  return body.messages.filter((m) => m.role === "tool").map((m) => {
    try { return JSON.parse(typeof m.content === "string" ? m.content : JSON.stringify(m.content)) as Record<string, unknown>; }
    catch { return {}; }
  });
}

/** Codes of the earlier findings a review request asks to re-check (`reviewQuestions`). */
function reviewQuestionCodes(body: Body): string[] {
  for (const message of body.messages) {
    if (message.role !== "user" || typeof message.content !== "string") continue;
    try {
      const parsed = JSON.parse(message.content) as { reviewQuestions?: Record<string, unknown> };
      const codes = Object.keys(parsed.reviewQuestions ?? {});
      if (codes.length > 0) return codes;
    } catch { /* not a JSON user message: no questions in it */ }
  }
  return [];
}

/** Fixed minimal answers for submit tools outside the five kinds (plan row 4); each is listed here. */
const OTHER_ANSWERS: Record<string, unknown> = {
  submit_selected_sources: { selectedSourceIds: [] },
  submit_chapter_length_bounds: { target: 0, minimum: 0, maximum: 0, sourceQuote: "" },
  submit_edit_location: { location: { kind: "paragraphs", boundary: "last", count: 1 } },
  submit_chapter_range_replacements: { selection_0_text: "Below, the harbour bell rang three times." },
  // Line 7 of the numbered stub chapter is the bell line (lines 2, 4, 6 are blank).
  submit_chapter_edit_ranges: { ranges: [{ startLine: 7, endLine: 7 }] },
};

/** The replacement answer names the fields the request offers (range_<i>_content or selection_<i>_text). */
function replacementAnswer(body: Body): unknown {
  const tool = (body.tools ?? []).find((t) => t.function.name === "submit_chapter_range_replacements");
  const fields = Object.keys(tool?.function.parameters?.properties ?? {});
  return fields.length > 0 ? Object.fromEntries(fields.map((field) => [field, "Below, the harbour bell rang three times."])) : OTHER_ANSWERS.submit_chapter_range_replacements;
}

export async function startModelStub(): Promise<ModelStub> {
  const requests: StubRequest[] = [];
  let subjects: string[] = [];
  let disputes = 0;
  let reasonCount = 0;
  let reviewCode: string | null = null;
  let reviewAssessment: "issue" | "observation" = "observation";
  let reviewList: ReadonlyArray<{ code: string; assessment: "issue" | "observation"; repairScope?: "local" | "structural" }> | null = null;
  let textReplies: ReadonlyArray<string> = [];
  let textCall = 0;
  let callSeq = 0;
  let usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number } | null = null;
  let settleScript: ReadonlyArray<ScriptedSettle> = [];
  let settleCall = 0;
  let currentSettle: ScriptedSettle | undefined;
  let validationScript: ReadonlyArray<ReadonlyArray<ScriptedCorrection>> = [];
  let validationCall = 0;
  let answerQuestions = false;
  const reply = (body: Body): unknown => {
    const names = (body.tools ?? []).map((t) => t.function.name);
    const submit = names.find((n) => n.startsWith("submit_")) ?? names[0] ?? "text";
    const kind = KINDS[submit] ?? "other";
    const newCall = !body.messages.some((m) => m.role === "assistant");
    requests.push({ kind, model: body.model, messages: body.messages, newCall, tool: submit, toolText: JSON.stringify(body.tools ?? []) });
    if (kind === "other" && submit === "text" && textReplies.length > 0) {
      const content = textReplies[Math.min(textCall, textReplies.length - 1)]!;
      textCall += 1;
      return { choices: [{ finish_reason: "stop", message: { role: "assistant", content } }], ...(usage ? { usage } : {}) };
    }
    const call = (name: string, args: unknown) => ({ id: `stub-${++callSeq}`, type: "function", function: { name, arguments: JSON.stringify(args) } });
    const receipts = (key: string) => toolMessages(body).map((m) => m[key]).filter((v): v is number => typeof v === "number");
    let calls: unknown[];
    switch (kind) {
      case "memo":
        calls = [call(submit, { goal: "The keeper keeps the light.", body: "## Plan\nThe keeper keeps the light through the storm.", threadRefs: [] })];
        break;
      case "draft":
        calls = [call(submit, { title: "The Light", content: STUB_CHAPTER })];
        break;
      case "settle": {
        const recorded = receipts("changeId");
        if (newCall) {
          currentSettle = settleScript[settleCall];
          settleCall += 1;
        }
        if (currentSettle) {
          if (newCall) {
            calls = currentSettle.facts.map((fact) => call("record_chapter_fact", {
              subject: fact.subject, predicate: fact.predicate ?? "state", object: fact.object ?? "set",
            }));
          } else {
            calls = [call(submit, {
              postSettlement: "The light is lit.", title: "The Light", characters: "The keeper", events: "The keeper lit the lamp.",
              stateChanges: "The lamp is lit.", hookActivity: "none", mood: "quiet", chapterType: "watch",
              changeIds: [...recorded, ...(currentSettle.keepPreissued ?? [])],
            })];
          }
          break;
        }
        if (newCall || recorded.length === 0) {
          const subject = subjects.shift() ?? "ledger";
          calls = [call("record_chapter_fact", { subject, predicate: "state", object: "set" })];
        } else {
          calls = [call(submit, {
            postSettlement: "The light is lit.", title: "The Light", characters: "The keeper", events: "The keeper lit the lamp.",
            stateChanges: "The lamp is lit.", hookActivity: "none", mood: "quiet", chapterType: "watch", changeIds: [recorded.at(-1)!],
          })];
        }
        break;
      }
      case "validation": {
        const recorded = receipts("correctionId");
        const scripted = newCall && validationCall < validationScript.length ? validationScript[validationCall] : undefined;
        if (newCall && validationScript.length > 0) validationCall += 1;
        if (scripted && scripted.length > 0) {
          calls = scripted.map((correction) => {
            reasonCount += 1;
            return call("record_state_correction", {
              targetId: "targetId" in correction ? correction.targetId : targetIdFor(body, correction.subject), reason: `Gate reason ${reasonCount}: the record contradicts line 1.`,
              ...(correction.severity ? { severity: correction.severity } : {}),
              sourceRefs: [{ sourceId: "chapter", startLine: 1, endLine: 1 }],
            });
          });
        } else if (newCall && validationScript.length > 0) {
          calls = [call(submit, { correctionIds: [], observations: "" })];
        } else if (newCall && disputes > 0) {
          disputes -= 1;
          reasonCount += 1;
          calls = [call("record_state_correction", {
            targetId: "fact-0", reason: `Gate reason ${reasonCount}: the record contradicts line 1.`,
            sourceRefs: [{ sourceId: "chapter", startLine: 1, endLine: 1 }],
          })];
        } else {
          calls = [call(submit, { correctionIds: newCall ? [] : recorded, observations: "" })];
        }
        break;
      }
      case "review": {
        const questions = answerQuestions ? reviewQuestionCodes(body) : [];
        const answered = body.messages.some((m) => m.role === "assistant" && JSON.stringify(m.tool_calls ?? []).includes("record_review_observation"));
        if (questions.length > 0 && !answered) {
          const sourceId = /chapter-\d+/.exec(JSON.stringify(body.messages))?.[0] ?? "chapter";
          calls = questions.map((code) => call("record_review_observation", {
            code, summary: "The finding is resolved in line 1.", assessment: "resolved", category: "quality",
            sourceRefs: [{ sourceId, startLine: 1, endLine: 1 }],
          }));
          break;
        }
        if (questions.length > 0) {
          calls = [call(submit, { summary: "Earlier findings resolved.", observationCodes: questions })];
          break;
        }
        const hasObservation = body.messages.some((m) => m.role === "assistant" && JSON.stringify(m.tool_calls ?? []).includes("record_review_observation"));
        if (reviewList && !hasObservation) {
          const sourceId = /chapter-\d+/.exec(JSON.stringify(body.messages))?.[0] ?? "chapter";
          calls = reviewList.map((finding) => call("record_review_observation", {
            code: finding.code, summary: "The lamp is lit in line 1.", assessment: finding.assessment, category: "quality",
            ...(finding.repairScope ? { repairScope: finding.repairScope } : {}),
            sourceRefs: [{ sourceId, startLine: 1, endLine: 1 }],
          }));
        } else if (reviewList) {
          calls = [call(submit, { summary: "Findings.", observationCodes: reviewList.map((f) => f.code) })];
        } else if (reviewCode && !hasObservation) {
          // The auditor numbers the chapter as source `chapter-<n>` (agents/continuity.ts).
          const sourceId = /chapter-\d+/.exec(JSON.stringify(body.messages))?.[0] ?? "chapter";
          calls = [call("record_review_observation", {
            code: reviewCode, summary: "The lamp is lit in line 1.", assessment: reviewAssessment, category: "quality",
            sourceRefs: [{ sourceId, startLine: 1, endLine: 1 }],
          })];
        } else {
          calls = [call(submit, { summary: reviewCode ? "One observation." : "No findings.", observationCodes: reviewCode ? [reviewCode] : [] })];
        }
        break;
      }
      default:
        calls = [call(submit, submit === "submit_chapter_range_replacements" ? replacementAnswer(body) : OTHER_ANSWERS[submit] ?? {})];
    }
    return { choices: [{ finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: calls } }], ...(usage ? { usage } : {}) };
  };
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Body;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(reply(body)));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`,
    requests,
    settleFacts: (list) => { subjects = [...list]; },
    disputeValidations: (count) => { disputes = count; },
    reviewObservation: (code) => { reviewCode = code; reviewAssessment = "observation"; },
    reviewFinding: (finding) => { reviewCode = finding?.code ?? null; reviewAssessment = finding?.assessment ?? "observation"; },
    scriptText: (replies) => { textReplies = [...replies]; textCall = 0; },
    reviewFindings: (list) => { reviewList = list ? [...list] : null; },
    reportUsage: (value) => { usage = value; },
    scriptSettles: (list) => { settleScript = [...list]; settleCall = 0; },
    scriptValidations: (list) => { validationScript = [...list]; validationCall = 0; },
    reviewAnswers: (mode) => { answerQuestions = mode === "resolve"; },
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

export const BOOK_ID = "tide";

export const CHAPTER_BODIES = [
  "The keeper climbed the tower stairs.",
  "The keeper trimmed the wick.",
  "The keeper watched the harbour.",
];

function emptyDelta(chapter: number, events: string, facts: ReadonlyArray<{ subject: string; predicate: string; object: string }> = []) {
  return {
    chapter, factOps: { upsert: [...facts], expire: [] }, hookOps: { upsert: [], mention: [], resolve: [], defer: [] }, newHookCandidates: [],
    chapterSummary: { chapter, title: `Watch ${chapter}`, characters: "The keeper", events, stateChanges: "", hookActivity: "", mood: "calm", chapterType: "watch" },
  };
}

/**
 * Chapters 1–3 saved, live state and snapshots 0–3 applied, zero facts and
 * zero hooks, persisted plans for chapters 4–6. With `pendingChapter4`,
 * chapter 4 is saved too, in today's on-disk shape for a discarded projection.
 */
export async function seedBookAtChapter3(root: string, options?: {
  pendingChapter4?: boolean;
  /** Facts chapter 3's delta upserts (none by default). */
  facts?: ReadonlyArray<{ subject: string; predicate: string; object: string }>;
  /** Written as `story/style_guide.md` before the final sync. */
  styleGuide?: string;
}): Promise<{ bookDir: string; state: StateManager }> {
  const state = new StateManager(root);
  const bookDir = state.bookDir(BOOK_ID);
  const now = "2026-12-10T00:00:00.000Z";
  await saveWorkManifest(root, createWorkManifest({ id: BOOK_ID, title: "Tide", profileId: "longform-novel", language: "en" }));
  await state.saveBookConfig(BOOK_ID, {
    id: BOOK_ID, title: "Tide", genre: "general", platform: "other", status: "active", language: "en",
    targetChapters: 8, chapterWordCount: 60, minChapterLength: 1, maxChapterLength: 400, createdAt: now, updatedAt: now,
  });
  await mkdir(join(bookDir, "chapters"), { recursive: true });
  await mkdir(join(bookDir, "story", "outline"), { recursive: true });
  for (const [name, content] of Object.entries({
    "outline/story_frame.md": "A lighthouse keeper keeps the light through one storm.",
    "outline/volume_map.md": "Eight short watches.",
    "book_rules.md": "# Rules\nPreserve facts.",
    "book_rules.json": JSON.stringify({ version: "2", prohibitions: [], enableFullCastTracking: false, allowedDeviations: [] }),
  })) await writeFile(join(bookDir, "story", name), content);
  if (options?.styleGuide !== undefined) await writeFile(join(bookDir, "story", "style_guide.md"), options.styleGuide);
  const initial = await createInitialRuntimeState({ bookDir, language: "en" });
  await state.snapshotState(BOOK_ID, 0);
  let snapshot: RuntimeStateSnapshot = initial;
  const writes: AtomicFileWrite[] = [];
  const artifacts = [];
  for (const [i, body] of CHAPTER_BODIES.entries()) {
    const built = buildRuntimeStateArtifactsFromSnapshot({ snapshot, delta: emptyDelta(i + 1, body, i === 2 ? options?.facts : []), language: "en" });
    snapshot = built.snapshot;
    artifacts.push(built);
    writes.push(...runtimeProjectionWrites(`story/snapshots/${i + 1}`, built));
  }
  const pending = options?.pendingChapter4 === true;
  const chapters = pending ? [...CHAPTER_BODIES, STUB_CHAPTER] : CHAPTER_BODIES;
  const index: ChapterMeta[] = chapters.map((_, i) => ({
    number: i + 1, title: `Watch ${i + 1}`, wordCount: 6, createdAt: now, updatedAt: now, provenance: "generated", observations: [],
  }));
  if (pending) {
    const entry4 = index[3]! as ChapterMeta & Record<string, unknown>;
    Object.assign(entry4, {
      title: "The Light",
      pendingStateProjection: { status: "degraded", missingStages: ["state-projection"], lastAppliedChapter: 3, code: "STATE_PROJECTION_UNRESOLVED" },
      observations: [
        {
          code: "state-reconciliation:fact-0", category: "execution", assessment: "issue", summary: "Old dispute.", evidence: [],
          sourceRefs: [
            { sourceId: "projection:fact-0", quote: JSON.stringify({ id: "fact-0", kind: "state", active: true, after: { subject: "lamp", predicate: "state", object: "set", validFromChapter: 4, validUntilChapter: null, sourceChapter: 4 } }) },
            { sourceId: "chapter", quote: STUB_CHAPTER.split("\n")[0]! },
          ],
        },
        unresolvedStateObservation("en"),
      ],
    });
  }
  await commitAtomicFileSet({
    rootDir: bookDir, writes: [
      ...chapters.map((body, i) => {
        const title = i === 3 ? "The Light" : `Watch ${i + 1}`;
        return { relativePath: `chapters/${String(i + 1).padStart(4, "0")}_${title.replace(" ", "_")}.md`, content: `# Chapter ${i + 1}: ${title}\n\n${body}\n` };
      }),
      // Today's save of a discarded projection writes chapter 4's snapshot from the canonical (chapter 3) state.
      ...(pending ? runtimeProjectionWrites("story/snapshots/4", artifacts.at(-1)!) : []),
      { relativePath: "chapters/index.json", content: JSON.stringify(index, null, 2) },
      ...writes,
      ...runtimeProjectionWrites("story", artifacts.at(-1)!),
    ],
  });
  await mkdir(join(bookDir, "story", "runtime"), { recursive: true });
  for (const chapter of [4, 5, 6]) {
    await savePersistedPlan(bookDir, {
      intent: { chapter, goal: "The keeper keeps the light." },
      memo: { chapter, goal: "The keeper keeps the light.", body: "## Plan\nThe keeper keeps the light through the storm.", threadRefs: [] },
      intentMarkdown: "The keeper keeps the light.", runtimePath: `runtime/chapter-${chapter}.intent.md`, plannerInputs: [],
    } as never);
  }
  await syncWorkSourceArtifacts({ projectRoot: root, workId: BOOK_ID, accept: true });
  return { bookDir, state };
}

/** The client `gateRunner` builds: the OpenAI-chat stub at `stub.baseUrl`. */
export function stubClient(stub: ModelStub): LLMClient {
  return createLLMClient({
    service: "custom", provider: "openai", configSource: "studio", model: "fixture", apiKey: "fixture",
    baseUrl: stub.baseUrl, apiFormat: "chat", stream: false, thinkingBudget: 0, temperature: 0,
  });
}

export function gateRunner(
  root: string, stub: ModelStub, modelOverrides?: Record<string, { model: string }>,
  options?: { readonly externalContext?: string },
): PipelineRunner {
  const client = stubClient(stub);
  return new PipelineRunner({
    projectRoot: root, client, model: "fixture", ...(modelOverrides ? { modelOverrides } : {}),
    ...(options?.externalContext ? { externalContext: options.externalContext } : {}),
  });
}

/** The entry's observations with code STATE_RECORD_DISPUTED (or `code`). */
export function stateFlags(entry: ChapterMeta | undefined, code = "STATE_RECORD_DISPUTED"): Observation[] {
  return (entry?.observations ?? []).filter((o) => o.code === code) as Observation[];
}
