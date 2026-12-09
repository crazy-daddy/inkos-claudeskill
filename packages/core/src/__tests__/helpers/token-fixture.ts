// Token-usage goal gate harness. Opens the operator's book snapshot (never
// committed: the path comes from INKOS_TOKEN_FIXTURE) in a temp dir, rolls its
// current state back to chapter 10, and captures each role's chapter-11 prompt
// through the real agents against an HTTP stub that records every request.
import { execFile } from "node:child_process";
import { cp, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { BookConfig } from "../../models/book.js";
import type { ContextPackage } from "../../models/input-governance.js";
import type { PlanChapterOutput } from "../../agents/planner.js";
import { PlannerAgent } from "../../agents/planner.js";
import { ComposerAgent, type OutlineSectionSelectionRequest } from "../../agents/composer.js";
import { WriterAgent } from "../../agents/writer.js";
import { StateValidatorAgent, withStateProjectionContext } from "../../agents/state-validator.js";
import { ContinuityAuditor } from "../../agents/continuity.js";
import { ReviserAgent } from "../../agents/reviser.js";
import type { AgentContext } from "../../agents/base.js";
import { createLLMClient } from "../../llm/provider.js";
import { loadRuntimeStateSnapshot, loadRuntimeStateSnapshotAtChapter } from "../../state/runtime-state-store.js";
import type { RuntimeStateSnapshot } from "../../state/state-reducer.js";
import {
  renderChapterSummariesProjection, renderCurrentStateProjection, renderHooksProjection,
} from "../../state/state-projections.js";
import { chapterDocumentBody } from "../../utils/chapter-document.js";

export const TOKEN_FIXTURE: string | undefined = process.env.INKOS_TOKEN_FIXTURE;

/** Prompt characters per role on upstream 21bc2d2, measured on the fixture 2026-12-09 (reviser = both calls). */
export const TODAY_CHARS = { projector: 265239, validator: 189957, writer: 197200, auditor: 240193, reviser: 382159 } as const;

export interface TokenFixture {
  readonly root: string;
  readonly bookDir: string;
  readonly bookId: string;
  readonly book: BookConfig;
  /** The stored chapter-11 document (heading included) and its body. */
  readonly chapter11: { readonly title: string; readonly content: string; readonly document: string };
  readonly intent11: string;
  readonly plan11: PlanChapterOutput;
  readonly snapshot10: RuntimeStateSnapshot;
  readonly snapshot11: RuntimeStateSnapshot;
  cleanup(): Promise<void>;
}

const run = promisify(execFile);

export async function openTokenFixture(archive: string): Promise<TokenFixture> {
  const root = await mkdtemp(join(tmpdir(), "inkos-token-fixture-"));
  await run("tar", ["-xzf", archive, "-C", root]);
  const works = await readdir(join(root, "works"));
  if (works.length !== 1) throw new Error(`Fixture must hold one work, found ${works.length}`);
  const bookId = works[0]!;
  const bookDir = join(root, "works", bookId, "source");
  await rollBackToChapter(bookDir, 10);
  const book = JSON.parse(await readFile(join(bookDir, "book.json"), "utf-8")) as BookConfig;
  const chapter11 = await readChapter(bookDir, 11, book.language);
  const runtimeDir = join(bookDir, "story", "runtime");
  const intent11 = await readFile(join(runtimeDir, "chapter-0011.intent.md"), "utf-8");
  const stored = JSON.parse(await readFile(join(runtimeDir, "chapter-0011.plan.json"), "utf-8")) as
    Pick<PlanChapterOutput, "intent" | "memo" | "plannerInputs">;
  const plan11: PlanChapterOutput = {
    intent: stored.intent, memo: stored.memo, plannerInputs: stored.plannerInputs ?? [],
    intentMarkdown: intent11, runtimePath: join(runtimeDir, "chapter-0011.intent.md"),
  };
  const at = (chapterNumber: number) => loadRuntimeStateSnapshotAtChapter({ bookDir, chapterNumber, language: book.language });
  const [snapshot10, snapshot11] = await Promise.all([at(10), at(11)]);
  return {
    root, bookDir, bookId, book, chapter11, intent11, plan11, snapshot10, snapshot11,
    cleanup: () => rm(root, { recursive: true, force: true }),
  };
}

/** Make chapter N the book's current state: snapshot state and projections over the live copies. */
async function rollBackToChapter(bookDir: string, chapter: number): Promise<void> {
  const story = join(bookDir, "story");
  const snapshot = join(story, "snapshots", String(chapter));
  await cp(join(snapshot, "state"), join(story, "state"), { recursive: true, force: true });
  for (const name of await readdir(snapshot)) {
    if (name.endsWith(".md")) await cp(join(snapshot, name), join(story, name), { force: true });
  }
}

async function readChapter(bookDir: string, number: number, language: "zh" | "en") {
  const index = JSON.parse(await readFile(join(bookDir, "chapters", "index.json"), "utf-8")) as
    Array<{ number: number; title: string }>;
  const title = index.find((chapter) => chapter.number === number)?.title;
  if (!title) throw new Error(`Fixture index has no chapter ${number}`);
  const prefix = `${String(number).padStart(4, "0")}_`;
  const file = (await readdir(join(bookDir, "chapters"))).find((name) => name.startsWith(prefix) && name.endsWith(".md"));
  if (!file) throw new Error(`Fixture has no chapter ${number} file`);
  const document = await readFile(join(bookDir, "chapters", file), "utf-8");
  return { title, document, content: chapterDocumentBody(document, number, title, language) };
}

export interface StubRequest { readonly body: { readonly messages: Array<{ role: string; content: unknown }> } }

export function promptChars(request: StubRequest): number {
  return request.body.messages.reduce((total, message) => total + (typeof message.content === "string"
    ? message.content.length : JSON.stringify(message.content).length), 0);
}

export function userText(request: StubRequest): string {
  return request.body.messages.filter((message) => message.role === "user")
    .map((message) => typeof message.content === "string" ? message.content : JSON.stringify(message.content)).join("\n");
}

export interface RolePrompts {
  readonly projector: StubRequest;
  readonly validator: StubRequest;
  readonly writer: StubRequest;
  readonly auditor: StubRequest;
  readonly reviser: readonly [StubRequest, StubRequest];
  readonly planner: StubRequest;
  readonly currentStateCandidates: ReadonlyArray<{ readonly source: string; readonly excerpt: string }>;
  /** Requests recorded per role: setup guards check single-call roles made exactly one. */
  readonly requestCounts: Readonly<Record<string, number>>;
  /** Chapter of the snapshot the composer loaded (the current state on disk). */
  readonly composerSnapshotChapter: number;
}

export type Reply = (body: StubRequest["body"]) => unknown;

export interface Stub {
  readonly baseUrl: string;
  readonly requests: Array<{ role: string; request: StubRequest }>;
  role: string;
  reply?: Reply;
  close(): Promise<void>;
}

/** Records each request under the current role; replies with `reply`, else a non-retryable 400 that ends the run. */
export async function startStub(): Promise<Stub> {
  const stub = { requests: [], role: "none" } as unknown as Stub & { baseUrl: string };
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString("utf-8")) as StubRequest["body"];
    stub.requests.push({ role: stub.role, request: { body } });
    const reply = stub.reply?.(body);
    if (reply === undefined) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "token-usage gate: prompt captured", type: "invalid_request_error" } }));
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(reply));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  stub.baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
  stub.close = async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  };
  return stub;
}

export function agentContext(fx: TokenFixture, stub: Stub): AgentContext {
  const client = createLLMClient({
    service: "custom", provider: "openai", configSource: "studio", model: "fixture", apiKey: "fixture",
    baseUrl: stub.baseUrl, apiFormat: "chat", stream: false, thinkingBudget: 0,
  } as Parameters<typeof createLLMClient>[0]);
  return { client, model: "fixture", projectRoot: fx.root, bookId: fx.bookId };
}

/** Runs one role against the stub. The stub's 400 ends the run, so the call is expected to reject. */
async function captureRole(stub: Stub, role: string, call: () => Promise<unknown>, reply?: Reply): Promise<StubRequest[]> {
  stub.role = role;
  stub.reply = reply;
  await call().then(
    () => { throw new Error(`Role ${role} finished without reaching the stub's capture reply`); },
    (error: unknown) => {
      // Expected: the stub refuses the request it captures. Anything else is a setup failure.
      if (!String(error).includes("prompt captured")) throw error;
    },
  );
  stub.reply = undefined;
  return stub.requests.filter((entry) => entry.role === role).map((entry) => entry.request);
}

export async function composeChapter11(fx: TokenFixture, ctx: AgentContext, stub: Stub) {
  const candidates: Array<{ source: string; excerpt: string }> = [];
  stub.role = "composer";
  const outlineSectionSelector = async (request: OutlineSectionSelectionRequest) => {
    if (request.kind === "current-state") candidates.push(...request.candidates.map(({ source, excerpt }) => ({ source, excerpt })));
    return request.candidates.map((candidate) => candidate.source);
  };
  const composed = await new ComposerAgent(ctx).composeChapter({
    book: fx.book, bookDir: fx.bookDir, chapterNumber: 11, plan: fx.plan11, outlineSectionSelector,
    memorySemanticSelector: async (request) => request.candidates.map((candidate) => candidate.id),
  });
  const composerRequests = stub.requests.filter((entry) => entry.role === "composer").length;
  if (composerRequests !== 0) throw new Error(`Compose made ${composerRequests} model requests; it must make none`);
  const loaded = await loadRuntimeStateSnapshot(fx.bookDir);
  return { contextPackage: composed.contextPackage, candidates, composerSnapshotChapter: loaded.manifest.lastAppliedChapter };
}

function editRangesReply(body: StubRequest["body"]): unknown {
  const tools = (body as { tools?: Array<{ function: { name: string } }> }).tools ?? [];
  if (!tools.some((tool) => tool.function.name === "submit_chapter_edit_ranges")) return undefined;
  const call = { id: "ranges-1", type: "function", function: { name: "submit_chapter_edit_ranges", arguments: JSON.stringify({ ranges: [{ startLine: 1, endLine: 1 }] }) } };
  return { choices: [{ finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: [call] } }] };
}

export async function captureRolePrompts(fx: TokenFixture): Promise<RolePrompts> {
  const stub = await startStub();
  try {
    const ctx = agentContext(fx, stub);
    const { contextPackage, candidates, composerSnapshotChapter } = await composeChapter11(fx, ctx, stub);
    const captured = await captureWorkerRoles(fx, ctx, stub, contextPackage);
    const requestCounts = Object.fromEntries(Object.entries(captured).map(([role, list]) => [role, list.length]));
    const last = (role: keyof typeof captured) => {
      const list = captured[role];
      if (list.length === 0) throw new Error(`Role ${role} made no request`);
      return list[list.length - 1]!;
    };
    if (captured.reviser.length !== 2) throw new Error(`Reviser made ${captured.reviser.length} requests; expected 2`);
    return {
      projector: last("projector"), validator: last("validator"), writer: last("writer"), auditor: last("auditor"),
      reviser: [captured.reviser[0]!, captured.reviser[1]!], planner: last("planner"),
      currentStateCandidates: candidates, requestCounts, composerSnapshotChapter,
    };
  } finally {
    await stub.close();
  }
}

async function captureWorkerRoles(fx: TokenFixture, ctx: AgentContext, stub: Stub, contextPackage: ContextPackage) {
  const { book, bookDir, chapter11, snapshot10, snapshot11 } = fx;
  const language = book.language;
  const writer = () => new WriterAgent(ctx);
  const projector = await captureRole(stub, "projector", () => writer().settleChapterState({
    book, bookDir, chapterNumber: 11, title: chapter11.title, content: chapter11.content,
    baselineSnapshot: snapshot10, chapterIntent: fx.intent11, contextPackage,
  }));
  const authority = {
    storyFrame: await readFile(join(bookDir, "story", "outline", "story_frame.md"), "utf-8"),
    bookRules: await readFile(join(bookDir, "story", "book_rules.md"), "utf-8"),
    chapterSummaries: renderChapterSummariesProjection(snapshot10.chapterSummaries, language),
  };
  const validator = await captureRole(stub, "validator", () => new StateValidatorAgent(ctx).validate(
    chapter11.content, 11,
    renderCurrentStateProjection(snapshot10.currentState, language), renderCurrentStateProjection(snapshot11.currentState, language),
    renderHooksProjection(snapshot10.hooks, language), renderHooksProjection(snapshot11.hooks, language),
    language, withStateProjectionContext(authority, snapshot10, snapshot11),
  ));
  const writerRequests = await captureRole(stub, "writer", () => writer().writeChapter({
    book, bookDir, chapterNumber: 11, chapterIntent: fx.intent11, chapterMemo: fx.plan11.memo,
    chapterIntentData: fx.plan11.intent, contextPackage,
  }));
  const auditor = await captureRole(stub, "auditor", () => new ContinuityAuditor(ctx).auditChapter(
    bookDir, chapter11.content, 11, book.genre, { language, contextPackage },
  ));
  const reviser = await captureRole(stub, "reviser", () => new ReviserAgent(ctx).reviseChapter(
    bookDir, chapter11.document, 11, [], "spot-fix", book.genre,
    { language, chapterTitle: chapter11.title, instruction: "Tighten the opening paragraph.", contextPackage },
  ), editRangesReply);
  const planner = await captureRole(stub, "planner", () => new PlannerAgent(ctx).planChapter({ book, bookDir, chapterNumber: 11 }));
  return { projector, validator, writer: writerRequests, auditor, reviser, planner };
}

export function factKey(fact: { readonly subject: string; readonly predicate: string; readonly validFromChapter: number }): string {
  return `${fact.subject}|${fact.predicate}|${fact.validFromChapter}`;
}

/** Parses `subject:` / `predicate:` / `validFromChapter:` line triples out of rendered context or candidate excerpts. */
export function excerptFactKeys(text: string): string[] {
  const keys: string[] = [];
  const pattern = /(?:^|: )subject: (.*)\r?\n\s*predicate: (.*)\r?\n\s*object: [\s\S]*?^\s*validFromChapter: (\d+)\s*$/gm;
  for (const match of text.matchAll(pattern)) {
    keys.push(factKey({ subject: match[1]!.trim(), predicate: match[2]!.trim(), validFromChapter: Number(match[3]) }));
  }
  return keys;
}
