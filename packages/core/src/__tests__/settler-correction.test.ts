import { afterEach, describe, expect, it } from "vitest";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLLMClient } from "../llm/provider.js";
import { WriterAgent } from "../agents/writer.js";
import { createSettlementTools } from "../agents/settler-tool.js";
import { buildCorrectionUserPrompt, preissuedChanges } from "../agents/settler-correction.js";
import type { BookConfig } from "../models/book.js";
import type { HookRecord, RuntimeStateDelta } from "../models/runtime-state.js";
import type { RuntimeStateSnapshot } from "../state/state-reducer.js";

const hook = (hookId: string, notes = "n"): HookRecord =>
  ({ hookId, startChapter: 1, type: "mystery", status: "open", lastAdvancedChapter: 1, expectedPayoff: "Reveal", notes });
const emptyDelta = (): RuntimeStateDelta => ({ chapter: 5, factOps: { upsert: [], expire: [] }, hookOps: { upsert: [], mention: [], resolve: [], defer: [] }, newHookCandidates: [] });
const baseline: RuntimeStateSnapshot = {
  manifest: { schemaVersion: 2, language: "en", lastAppliedChapter: 4, projectionVersion: 1 },
  currentState: { chapter: 4, facts: [
    { subject: "Nina", predicate: "location", object: "gallery", validFromChapter: 1, validUntilChapter: null, sourceChapter: 1 },
    { subject: "key", predicate: "location", object: "pocket", validFromChapter: 1, validUntilChapter: null, sourceChapter: 1 },
  ] },
  hooks: { hooks: [hook("H1"), hook("H2"), hook("H3"), hook("H4")] },
  chapterSummaries: { rows: [] },
};
const previous: RuntimeStateDelta = {
  ...emptyDelta(),
  factOps: { upsert: [{ subject: "Nina", predicate: "location", object: "hall" }], expire: [{ subject: "key", predicate: "location", object: "pocket" }] },
  hookOps: { upsert: [{ ...hook("H1"), notes: "advanced", lastAdvancedChapter: 5 }], mention: ["H2"], resolve: ["H3"], defer: ["H4"] },
  newHookCandidates: [{ type: "debt", expectedPayoff: "Paid", notes: "" }],
};

describe("pre-issued receipts", () => {
  it("pre-issued receipts number the earlier operations 1..n", () => {
    const settlement = createSettlementTools(new Set(["H1", "H2", "H3", "H4"]), true, [], previous);
    expect(settlement.preissuedReceipts.map((receipt) => [receipt.changeId, receipt.operation])).toEqual([
      [1, "record_chapter_fact"], [2, "expire_chapter_fact"], [3, "update_existing_hook"],
      [4, "record_hook_transition"], [5, "record_hook_transition"], [6, "record_hook_transition"], [7, "propose_new_hook"],
    ]);
  });

  it("a new tool call after pre-issued receipts gets receipt n+1", async () => {
    const settlement = createSettlementTools(new Set(["H1", "H2", "H3", "H4"]), true, [], previous);
    const tool = settlement.tools.find((candidate) => candidate.name === "record_chapter_fact")!;
    const result = await tool.execute("c1", { subject: "Nina", predicate: "mood", object: "calm" });
    expect((result.details as { changeId: number }).changeId).toBe(8);
  });

  it("preissuedChanges turns created hooks into candidates", () => {
    const delta = { ...emptyDelta(), hookOps: { upsert: [hook("H1"), { ...hook("hook-9"), type: "vow", expectedPayoff: "Kept", notes: "new" }], mention: ["hook-9", "H2"], resolve: [], defer: [] } };
    const changes = preissuedChanges(delta, baseline, true);
    expect(changes.hookOps.upsert.map((item) => item.hookId)).toEqual(["H1"]);
    expect(changes.hookOps.mention).toEqual(["H2"]);
    expect(changes.newHookCandidates).toEqual([{ type: "vow", expectedPayoff: "Kept", notes: "new" }]);
  });

  it("preissuedChanges drops created hooks when new hooks are not allowed", () => {
    const delta = { ...emptyDelta(), hookOps: { upsert: [{ ...hook("hook-9"), type: "vow" }], mention: ["hook-9"], resolve: [], defer: [] }, newHookCandidates: [{ type: "debt", expectedPayoff: "Paid", notes: "" }] };
    const changes = preissuedChanges(delta, baseline, false);
    expect([changes.hookOps.upsert, changes.hookOps.mention, changes.newHookCandidates]).toEqual([[], [], []]);
  });
});

describe("correction prompt", () => {
  const common = { chapterNumber: 5, title: "T", content: "Body.", baselineBlock: "\n\n## Settlement baseline\n{}", receipts: [], language: "en" as const };

  it("a revision trigger renders the changed passages", () => {
    const text = buildCorrectionUserPrompt({ ...common, trigger: { kind: "revision", changedPassages: "### Passage 1\nBefore:\na\nAfter:\nb" } });
    expect(text).toContain("## Changed passages\n### Passage 1\nBefore:\na\nAfter:\nb");
    expect(text).not.toContain("## Reconciliation observations");
  });

  it("a validation trigger renders the observations", () => {
    const text = buildCorrectionUserPrompt({ ...common, trigger: { kind: "validation", feedback: "[state-reconciliation:fact-0] moved" } });
    expect(text).toContain("## Reconciliation observations\n[state-reconciliation:fact-0] moved");
    expect(text).not.toContain("## Changed passages");
  });
});

describe("WriterAgent.settleCorrectionState", () => {
  let bookDir: string | undefined;
  afterEach(async () => { if (bookDir) await rm(bookDir, { recursive: true, force: true }); });

  async function runCorrection(earlier: RuntimeStateDelta = previous) {
    bookDir = await mkdtemp(join(tmpdir(), "inkos-correction-"));
    await mkdir(join(bookDir, "story"), { recursive: true });
    await writeFile(join(bookDir, "story/book_rules.md"), "# Rules");
    await writeFile(join(bookDir, "story/book_rules.json"), JSON.stringify({ version: "2", prohibitions: [], enableFullCastTracking: false, allowedDeviations: [] }));
    const requests: Array<{ messages: Array<{ role: string; content: string }> }> = [];
    const server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      requests.push(body);
      const user = body.messages.find((m: { role: string }) => m.role === "user").content as string;
      const ids = [...user.matchAll(/"changeId":(\d+)/g)].map((match) => Number(match[1]));
      const args = { postSettlement: "", title: "T", characters: "", events: "", stateChanges: "", hookActivity: "", mood: "", chapterType: "", changeIds: ids };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: [{ id: "c1", type: "function", function: { name: "submit_runtime_state_delta", arguments: JSON.stringify(args) } }] } }] }));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const client = createLLMClient({ service: "custom", provider: "openai", configSource: "studio", model: "fixture", apiKey: "fixture", baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, apiFormat: "chat", stream: false, thinkingBudget: 0 });
      const writer = new WriterAgent({ client, model: "fixture", projectRoot: "/tmp" });
      const output = await writer.settleCorrectionState({
        book: { title: "Book", language: "en" } as BookConfig, bookDir, chapterNumber: 5, title: "T", content: "Nina walks to the hall.",
        baselineSnapshot: baseline, chapterIntent: "unused", contextPackage: { chapter: 5, selectedContext: [] },
        previous: earlier, trigger: { kind: "revision", changedPassages: "### Passage 1\nBefore:\na\nAfter:\nb" },
      });
      return { output, requests };
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  }

  it("keeping every receipt reproduces the earlier delta", async () => {
    const { output } = await runCorrection();
    const delta = output.runtimeStateDelta!;
    expect(delta.factOps).toEqual(previous.factOps);
    expect(delta.hookOps.upsert.map((item) => item.hookId).sort()).toEqual(["H1", "hook"]);
    expect([delta.hookOps.mention, delta.hookOps.resolve, delta.hookOps.defer]).toEqual([["H2"], ["H3"], ["H4"]]);
  });

  it("the correction prompt has no Selected Context or control block", async () => {
    const { requests } = await runCorrection();
    const user = requests[0]!.messages.find((m) => m.role === "user")!.content;
    expect(user).toContain("## Previous projection of this chapter");
    expect(user).not.toContain("Selected Context");
    expect(user).not.toContain("## Chapter Control Inputs");
  });

  it("names receipts only when there are some", async () => {
    const closing = (requests: Array<{ messages: Array<{ role: string; content: string }> }>) =>
      requests[0]!.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
    const withReceipts = closing((await runCorrection()).requests);
    expect(withReceipts).toMatch(/Receipts 1–\d+ are this chapter's earlier projection/);
    await rm(bookDir!, { recursive: true, force: true });
    const without = closing((await runCorrection(emptyDelta())).requests);
    expect(without).not.toContain("Receipts 1–0");
    expect(without).toContain("This chapter's earlier projection recorded no changes.");
  });
});
