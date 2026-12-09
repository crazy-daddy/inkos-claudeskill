// Goal gate parts 5, 6 and 6b of the claude-code provider (spec:
// .planning/specs/2026-12-08-claude-code-skills-design.md, "Goal gate").
// Plan: .planning/plans/2026-12-08-claude-code-provider.md, Task 9.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Type } from "@sinclair/typebox";
import { afterEach, describe, expect, vi } from "vitest";
import { ComposerAgent } from "../agents/composer.js";
import type { AgentContext } from "../agents/base.js";
import { resolveChapterLengthRequest } from "../agents/chapter-length-request.js";
import { runWorkerAgent, runWorkerAgentTool, type WorkerResultTool } from "../agent/worker-agent.js";
import { completeLongForm } from "../llm/long-form-completion.js";
import { createLLMClient, type LLMClient } from "../llm/provider.js";
import { CLAUDE_CODE_PLACEHOLDER_BASE_URL } from "../llm/claude-code/constants.js";
import { CONTINUE_SENTENCE } from "../llm/claude-code/messages.js";
import type { LLMConfig } from "../models/project.js";
import { PipelineRunner } from "../pipeline/runner.js";
import { createWorkManifest, saveWorkManifest } from "../harness/work-store.js";
import { syncWorkSourceArtifacts } from "../harness/source-sync.js";
import { StateManager } from "../state/manager.js";
import { buildLengthSpec } from "../utils/length-metrics.js";
import { gateAssertions, gateTest } from "./helpers/gate.js";
import { argValue, installFakeClaude, readFakeLog, type FakeScriptEntry } from "./helpers/fake-claude.js";

const dirs: string[] = [];
const restores: Array<() => void> = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const restore of restores.splice(0).reverse()) restore();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function claudeCodeConfig(extra?: Record<string, unknown>): LLMConfig {
  return {
    provider: "claude-code", service: "custom", configSource: "env", model: "opus",
    baseUrl: CLAUDE_CODE_PLACEHOLDER_BASE_URL, apiKey: "", apiFormat: "chat", stream: true, thinkingBudget: 0,
    ...(extra ? { extra } : {}),
  } as LLMConfig;
}

function claudeCodeClient(extra?: Record<string, unknown>): LLMClient {
  return createLLMClient(claudeCodeConfig(extra));
}

async function withFake(script: FakeScriptEntry[]): Promise<{ logPath: string; restore(): void }> {
  const dir = await mkdtemp(join(tmpdir(), "inkos-cc-gate-"));
  dirs.push(dir);
  const fake = await installFakeClaude(dir, script);
  const saved = Object.fromEntries(Object.keys(fake.env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, fake.env);
  const restore = () => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  restores.push(restore);
  return { logPath: fake.logPath, restore };
}

const caught = <T>(action: Promise<T>): Promise<T | { error: string }> =>
  action.then((value) => value, (error: { code?: string; name?: string }) => ({ error: error?.code ?? error?.name ?? "Error" }));

describe("claude-code goal gate, part 5: long-form continuation", () => {
  async function part5() {
    const { logPath } = await withFake([
      { when: { mode: "text" }, responses: [{ text: "PART-ONE" }], apiError: "max_output_tokens" },
      { when: { mode: "text" }, responses: [{ text: "PART-TWO" }] },
    ]);
    const outcome = await caught(completeLongForm({
      language: "en",
      messages: [{ role: "system", content: "S" }, { role: "user", content: "Write it." }],
      generate: (messages) => runWorkerAgent(claudeCodeClient(), "opus", messages),
    }));
    const second = readFakeLog(logPath)[1];
    const line = second?.stdinLines[0] as { message?: { content?: Array<{ text?: string }> } } | undefined;
    // C3: one block per message; the previous output and the continue sentence sit in separate blocks.
    const texts = line?.message?.content?.map((block) => block.text ?? "") ?? [];
    const secondText = texts.length > 0 ? texts.join("\n\n") : null;
    return { outcome, second, secondText };
  }

  gateTest("part5: continuation result is merged", async () => {
    const { outcome } = await part5();
    gateAssertions(() => {
      expect({ result: (outcome as { content?: string }).content ?? outcome }).toEqual({ result: "PART-ONE\nPART-TWO" });
    });
  }, 30_000);

  gateTest("part5: second invocation carries the previous output and the continue sentence", async () => {
    const { secondText } = await part5();
    gateAssertions(() => {
      expect({
        previous: secondText?.includes("<previous-assistant-output>PART-ONE</previous-assistant-output>") ?? false,
        continues: secondText?.includes(CONTINUE_SENTENCE) ?? false,
      }).toEqual({ previous: true, continues: true });
    });
  }, 30_000);

  gateTest("part5: second invocation carries CLAUDE_CODE_MAX_OUTPUT_TOKENS", async () => {
    const { second } = await part5();
    gateAssertions(() => {
      expect({ carries: second?.maxOutputTokens !== undefined }).toEqual({ carries: true });
    });
  }, 30_000);
});

describe("claude-code goal gate, part 6: tool list follows the review state", () => {
  function probeTool() {
    const recorded = new Set<string>();
    const parameters = Type.Object({ key: Type.String() });
    const tool: WorkerResultTool<typeof parameters> = {
      name: "submit_probe", label: "Probe", description: "Submit the probe result.", parameters,
      validate: (value) => {
        if (!recorded.has(value.key)) throw Object.assign(new Error("unrecorded"), { code: "PROBE_UNRECORDED" });
        return value;
      },
      supportingTools: [
        {
          name: "lookup", label: "Lookup", description: "Look up evidence.", parameters: Type.Object({ q: Type.String() }),
          execute: async () => ({ content: [{ type: "text", text: "evidence for Q1" }], details: {} }),
        },
        {
          name: "record_input", label: "Record", description: "Record an input.", parameters: Type.Object({ key: Type.String() }),
          execute: async (_id: string, params: unknown) => {
            recorded.add((params as { key: string }).key);
            return { content: [{ type: "text", text: "recorded" }], details: {} };
          },
        },
      ],
      pendingInputs: () => ({ toolName: "record_input", keys: recorded.has("Q1") ? [] : ["Q1"] }),
      finalParameters: () => Type.Object({ key: Type.String({ enum: [...recorded] }) }),
      maxTurns: 4,
    };
    return tool;
  }

  async function part6() {
    const { logPath } = await withFake([{ when: { tool: "submit_probe" }, responses: [
      { toolCalls: [{ name: "lookup", args: { q: "Q1" } }] },
      { toolCalls: [{ name: "record_input", args: { key: "Q1" } }] },
      { toolCalls: [{ name: "submit_probe", args: { key: "Q1" } }] },
    ] }]);
    const outcome = await caught(runWorkerAgentTool(claudeCodeClient(), "opus",
      [{ role: "system", content: "S" }, { role: "user", content: "Probe." }], probeTool()));
    const inv = readFakeLog(logPath)[0];
    const lists = inv?.toolLists.map((list) => list.map((tool) => tool.name)) ?? [];
    return { outcome, inv, lists };
  }

  gateTest("part6: collect mode lists only record_input after lookup", async () => {
    const { inv, lists } = await part6();
    gateAssertions(() => {
      expect({ pushed: (inv?.listChangedPushes ?? 0) >= 1, second: lists[1] ?? null }).toEqual({ pushed: true, second: ["record_input"] });
    });
  }, 30_000);

  gateTest("part6: final turn lists only the result tool with the recorded enum", async () => {
    const { inv } = await part6();
    const third = inv?.toolLists[2];
    gateAssertions(() => {
      expect({
        names: third?.map((tool) => tool.name) ?? null,
        keyEnum: (third?.[0]?.inputSchema as { properties?: { key?: { enum?: unknown } } } | undefined)?.properties?.key?.enum ?? null,
      }).toEqual({ names: ["submit_probe"], keyEnum: ["Q1"] });
    });
  }, 30_000);

  gateTest("part6: submission is accepted", async () => {
    const { outcome } = await part6();
    gateAssertions(() => {
      expect({ outcome }).toEqual({ outcome: { key: "Q1" } });
    });
  }, 30_000);
});

describe("claude-code goal gate, part 6b: HTTP override beside claude-code", () => {
  async function museumBook(): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), "inkos-cc-6b-"));
    dirs.push(root);
    const bookId = "museum";
    const state = new StateManager(root);
    const now = new Date().toISOString();
    await saveWorkManifest(root, createWorkManifest({ id: bookId, title: "Inventory", profileId: "longform-novel", language: "en" }));
    await state.saveBookConfig(bookId, { id: bookId, title: "Inventory", genre: "general", platform: "other", status: "active",
      targetChapters: 1, chapterWordCount: 1000, language: "en", createdAt: now, updatedAt: now });
    const dir = state.bookDir(bookId);
    await mkdir(join(dir, "story"), { recursive: true });
    await mkdir(join(dir, "chapters"), { recursive: true });
    await writeFile(join(dir, "story/book_rules.md"), "Review museum records.");
    await state.saveChapterIndex(bookId, [{ number: 1, title: "Inventory", provenance: "imported", wordCount: 20,
      createdAt: now, updatedAt: now, observations: [] } as never]);
    const prose = "The curator labels a pair of paintings: Dawn, Noon, and Dusk.\nThe inventory assigns all three to Gallery B.";
    await syncWorkSourceArtifacts({ projectRoot: root, workId: bookId, accept: true,
      writes: [{ relativePath: "works/museum/source/chapters/0001_Inventory.md", content: `# Chapter 1: Inventory\n\n${prose}\n` }] });
    return root;
  }

  async function startStub(): Promise<{ server: Server; port: number; seen: Array<string | null> }> {
    const seen: Array<string | null> = [];
    const server = createServer(async (req, res) => {
      for await (const _chunk of req) { /* drain */ }
      seen.push(req.headers.authorization ?? null);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: [{ id: "final", type: "function",
        function: { name: "submit_chapter_review", arguments: JSON.stringify({ summary: "Reviewed.", observationCodes: [] }) } }] } }] }));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    return { server, port: (server.address() as { port: number }).port, seen };
  }

  async function part6b() {
    const root = await museumBook();
    const stub = await startStub();
    const savedKey = process.env.STUB_KEY;
    process.env.STUB_KEY = "k1";
    restores.push(() => { if (savedKey === undefined) delete process.env.STUB_KEY; else process.env.STUB_KEY = savedKey; });
    const resolved: unknown[] = [];
    vi.spyOn(ComposerAgent.prototype, "selectTaskContext").mockImplementation(async function (this: ComposerAgent) {
      resolved.push(await resolveChapterLengthRequest((this as unknown as { ctx: AgentContext }).ctx, {
        authorRequest: "Write chapter two in 8 to 12 words.", workTitle: "Inventory", chapterNumber: 2, fallback: buildLengthSpec(20, "en"),
      }));
      return { chapter: 1, selectedContext: [] } as never;
    });
    const { logPath } = await withFake([{ when: { tool: "submit_chapter_length_bounds" }, responses: [{ toolCalls: [{
      name: "submit_chapter_length_bounds",
      args: { target: 0, minimum: 8, maximum: 12, sourceQuote: "Write chapter two in 8 to 12 words." },
    }] }] }]);
    try {
      const runner = new PipelineRunner({
        projectRoot: root, client: claudeCodeClient(), model: "opus",
        defaultLLMConfig: claudeCodeConfig(),
        modelOverrides: { auditor: { model: "stub", baseUrl: `http://127.0.0.1:${stub.port}/v1`, apiKeyEnv: "STUB_KEY", stream: false } },
      });
      const outcome = await caught(runner.reviewChapter("museum", 1));
      return { outcome, stub: stub.seen, logPath, resolved };
    } finally {
      stub.server.closeAllConnections();
      await new Promise<void>((resolve) => stub.server.close(() => resolve()));
    }
  }

  gateTest("part6b: the audit step reaches the HTTP stub with the override key", async () => {
    const { stub } = await part6b();
    gateAssertions(() => {
      expect({ requests: stub.length, authorization: stub[0] ?? null }).toEqual({ requests: 1, authorization: "Bearer k1" });
    });
  }, 30_000);

  gateTest("part6b: the other steps reach the fake", async () => {
    const { logPath, resolved } = await part6b();
    gateAssertions(() => {
      expect({
        // C2 (token-usage spec): a run ends before its accepted submit's reply is written, so the proof is the fake's
        // sent submit plus the host's result: the step resolved to the fake's bounds (12), not the fallback (20).
        composerStepOnFake: readFakeLog(logPath).some((inv) => argValue(inv.argv, "--allowedTools") === "mcp__inkos__submit_chapter_length_bounds"
          && inv.sentCalls.some((call) => call.name === "submit_chapter_length_bounds"))
          && resolved.some((length) => (length as { maxChapterLength?: number }).maxChapterLength === 12),
      }).toEqual({ composerStepOnFake: true });
    });
  }, 30_000);
});
