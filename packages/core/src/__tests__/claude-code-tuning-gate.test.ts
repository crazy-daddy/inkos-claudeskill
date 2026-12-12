// Review cycle goal gate, cc parts (spec 2026-12-10-state-reconciliation-review-cycle-design.md,
// wave 3: parts 3.4, 3.6, the audit claim of 3.3 and the bundled-skill claim of 3.7;
// plan 2026-12-10-state-rework-review-cycle.md, build wave B). No operator content.
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Type } from "@sinclair/typebox";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BaseAgent } from "../agents/base.js";
import { CLAUDE_CODE_PLACEHOLDER_BASE_URL } from "../llm/claude-code/constants.js";
import { createLLMClient } from "../llm/provider.js";
import { AgentLLMOverrideSchema, LLMConfigSchema, type LLMConfig } from "../models/project.js";
import { PipelineRunner } from "../pipeline/runner.js";
import type { Logger } from "../utils/logger.js";
import { argValue, installFakeClaude, readFakeLog } from "./helpers/fake-claude.js";
import { ContinuityAuditor } from "../agents/continuity.js";
import { StateValidatorAgent } from "../agents/state-validator.js";
import { gateAssertions, gateTest } from "./helpers/gate.js";

const REPO = join(import.meta.dirname, "..", "..", "..", "..");
const dirs: string[] = [];
const restores: Array<() => void> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const restore of restores.splice(0).reverse()) restore();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const STOP = "gate: stop after the first call";

/** The maxTokens the first submitStructured call of `run` carries (the call is stopped there). */
async function firstMaxTokens(run: () => Promise<unknown>): Promise<number | undefined> {
  let seen: number | undefined;
  vi.spyOn(BaseAgent.prototype as unknown as { submitStructured: (...args: unknown[]) => unknown }, "submitStructured")
    .mockImplementation(async (_messages: unknown, _tool: unknown, options: unknown) => {
      seen = (options as { maxTokens?: number } | undefined)?.maxTokens;
      throw new Error(STOP);
    });
  await run().catch((error: unknown) => { if (!(error instanceof Error && error.message === STOP)) throw error; });
  vi.restoreAllMocks();
  return seen;
}

/** The maxTokens the auditor and the state validator send on a client of `provider`. */
async function caps(provider: "claude-code" | "openai"): Promise<{ auditor: number | undefined; validator: number | undefined }> {
  const ctx = { client: { provider, defaults: { maxTokens: 64000 } }, model: "fixture", projectRoot: "/nonexistent" } as never;
  const auditor = await firstMaxTokens(() => new ContinuityAuditor(ctx).auditChapter("", "The keeper lit the lamp.", 1, undefined, {
    language: "en", contextPackage: { chapter: 1, selectedContext: [] },
  }));
  const snapshot = { currentState: { chapter: 1, facts: [] }, hooks: { hooks: [] } };
  const validator = await firstMaxTokens(() => new StateValidatorAgent(ctx).validate("The keeper lit the lamp.", 1, "", "", "", "", "en", {
    projection: { previous: snapshot, proposed: snapshot },
  } as never));
  return { auditor, validator };
}

describe("review cycle gate, part 3.6: output caps on claude-code", () => {
  // Spec: "On claude-code the auditor and validator calls carry `maxTokens` 16384;
  // on HTTP they are unchanged."
  gateTest("w3p6: claude-code caps", async () => {
    const seen = await caps("claude-code");
    gateAssertions(() => {
      expect(seen).toEqual({ auditor: 16384, validator: 16384 });
    });
  });

  gateTest("w3p6: HTTP unchanged", async () => {
    const seen = await caps("openai");
    gateAssertions(() => {
      expect(seen).toEqual({ auditor: 8192, validator: 8192 });
    });
  });
});

describe("review cycle gate, part 3.3: audit claim", () => {
  // Spec: "... `pnpm check`'s semantic audit passes with the `repairScope` entry removed."
  gateTest("w3p3: audit without repairScope", async () => {
    const audit = spawnSync(process.execPath, [join(REPO, "scripts", "check.mjs"), "audit"], { cwd: REPO, encoding: "utf8", timeout: 120_000 });
    const entries = await readFile(join(REPO, "scripts", "audit-semantic-patterns.mjs"), "utf8");
    const seen = { exit: audit.status, listed: entries.includes('["repairScope",') };
    gateAssertions(() => {
      expect(seen).toEqual({ exit: 0, listed: false });
    });
  }, 120_000);
});

describe("review cycle gate, part 3.7: bundled skill", () => {
  // Spec: "Small items: ... the long-writing skill and bundled skill contain the new sections."
  gateTest("w3p7: bundled skill", async () => {
    const files = [join(REPO, "packages", "cli", "assets", "skills", "inkos", "SKILL.md"), join(REPO, ".claude", "skills", "inkos", "SKILL.md")];
    const seen = await Promise.all(files.map(async (file) => (await readFile(file, "utf8")).includes("## Revise briefs")));
    gateAssertions(() => {
      expect(seen).toEqual([true, true]);
    });
  });
});

/** One structured call with a trivial submit tool, under a role's context. */
class Probe extends BaseAgent {
  get name(): string { return "probe"; }
  run(): Promise<unknown> {
    return this.submitStructured([{ role: "system", content: "Probe." }, { role: "user", content: "Submit ok." }],
      { name: "submit_probe", label: "Probe", description: "Submit ok.", parameters: Type.Object({ ok: Type.Boolean() }) }, { maxTokens: 1000 });
  }
}

/** The probe under `role`; a failure (also of building the role's context) is left to the assertions. */
async function probeAs(runner: PipelineRunner, role: string): Promise<void> {
  try { await new Probe(runner.createAgentContext(role)).run(); } catch { /* the zone compares what reached the model */ }
}

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "inkos-tuning-gate-"));
  dirs.push(dir);
  return dir;
}

function quietLogger(warnings: string[]): Logger {
  const logger: Logger = { debug: () => {}, info: () => {}, error: () => {}, warn: (message) => { warnings.push(message); }, child: () => logger };
  return logger;
}

/** Runs the probe as `roles` on a claude-code runner with `overrides`; the fake's argv per run, in order. */
async function claudeCodeArgv(overrides: Record<string, unknown>, roles: string[], llm: Partial<LLMConfig> = {}): Promise<string[][]> {
  const dir = await tempDir();
  const fake = await installFakeClaude(dir, [{ when: { tool: "submit_probe" }, responses: [{ toolCalls: [{ name: "submit_probe", args: { ok: true } }] }] }]);
  const saved = Object.fromEntries(Object.keys(fake.env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, fake.env);
  restores.push(() => { for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const config = { provider: "claude-code", service: "custom", configSource: "env", model: "opus", baseUrl: CLAUDE_CODE_PLACEHOLDER_BASE_URL, apiKey: "", apiFormat: "chat", stream: true, thinkingBudget: 0, ...llm } as LLMConfig;
  const runner = new PipelineRunner({ projectRoot: dir, client: createLLMClient(config), model: "opus", defaultLLMConfig: config, modelOverrides: overrides as never });
  for (const role of roles) await probeAs(runner, role);
  return readFakeLog(fake.logPath).map((inv) => inv.argv);
}

/** Runs the probe as the auditor on an HTTP runner with `overrides`; the request bodies the stub got and the warnings. */
async function httpRun(overrides: Record<string, unknown>): Promise<{ bodies: unknown[]; warnings: string[] }> {
  const bodies: unknown[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    bodies.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: [{ id: "p1", type: "function", function: { name: "submit_probe", arguments: JSON.stringify({ ok: true }) } }] } }] }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const warnings: string[] = [];
  try {
    const client = createLLMClient({ service: "custom", provider: "openai", configSource: "studio", model: "fixture", apiKey: "fixture",
      baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, apiFormat: "chat", stream: false, thinkingBudget: 0, temperature: 0 });
    const runner = new PipelineRunner({ projectRoot: await tempDir(), client, model: "fixture", modelOverrides: overrides as never, logger: quietLogger(warnings) });
    // Two auditor steps: the warning comes once per role.
    await probeAs(runner, "auditor");
    await probeAs(runner, "auditor");
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  return { bodies, warnings };
}

describe("review cycle gate, part 3.4: effort per role", () => {
  // Spec: "With `modelOverrides.auditor = {effort: \"high\"}` on claude-code, the fake
  // `claude` receives `--effort high` for the auditor and no `--effort` for the
  // writer; on an HTTP project the same config warns and sends nothing extra.
  // (Dropped with the effort part if the first task finds `--effort` ineffective.)"
  gateTest("w3p4: --effort high for the auditor only", async () => {
    const [auditor, writer] = await claudeCodeArgv({ auditor: { effort: "high" } }, ["auditor", "writer"]);
    const seen = { auditor: argValue(auditor ?? [], "--effort") ?? null, writerHasEffort: (writer ?? ["--effort"]).includes("--effort") };
    gateAssertions(() => {
      expect(seen).toEqual({ auditor: "high", writerHasEffort: false });
    });
  }, 60_000);

  gateTest("w3p4: HTTP warns once and sends nothing extra", async () => {
    const plain = await httpRun({});
    const withEffort = await httpRun({ auditor: { effort: "high" } });
    const seen = {
      warnings: withEffort.warnings.filter((w) => w.includes("effort is ignored on HTTP providers (auditor)")).length,
      sameRequests: JSON.stringify(withEffort.bodies) === JSON.stringify(plain.bodies) && plain.bodies.length === 2,
    };
    gateAssertions(() => {
      expect(seen).toEqual({ warnings: 1, sameRequests: true });
    });
  }, 60_000);
});

describe("effort settings (plan Tasks 15-16)", () => {
  it("an override may set only an effort; it needs a model or an effort, and a model with baseUrl", () => {
    expect(AgentLLMOverrideSchema.safeParse({ effort: "high" }).success).toBe(true);
    expect(AgentLLMOverrideSchema.safeParse({ model: "sonnet", effort: "max" }).success).toBe(true);
    expect(AgentLLMOverrideSchema.safeParse({}).success).toBe(false);
    expect(AgentLLMOverrideSchema.safeParse({ effort: "high", baseUrl: "http://127.0.0.1:1/v1" }).success).toBe(false);
    expect(AgentLLMOverrideSchema.safeParse({ effort: "huge" }).success).toBe(false);
    expect(LLMConfigSchema.shape.effort.safeParse("low").success).toBe(true);
  });

  it("llm.effort reaches every claude-code step unless an override sets its own", async () => {
    const argv = await claudeCodeArgv({ auditor: { effort: "high" }, writer: { model: "sonnet" } }, ["planner", "auditor", "writer"], { effort: "low" });
    expect(argv.map((args) => argValue(args, "--effort"))).toEqual(["low", "high", "low"]);
  }, 60_000);

  it("an effort-only settler override keeps the writer override's model", async () => {
    const [settler] = await claudeCodeArgv({ settler: { effort: "low" }, writer: "sonnet" }, ["settler"]);
    expect({ model: argValue(settler ?? [], "--model"), effort: argValue(settler ?? [], "--effort") }).toEqual({ model: "sonnet", effort: "low" });
  }, 60_000);

  it("llm.effort on an HTTP project warns once", () => {
    const warnings: string[] = [];
    const client = createLLMClient({ service: "custom", provider: "openai", configSource: "studio", model: "fixture", apiKey: "fixture",
      baseUrl: "http://127.0.0.1:1/v1", apiFormat: "chat", stream: false, thinkingBudget: 0 });
    const runner = new PipelineRunner({ projectRoot: "/nonexistent", client, model: "fixture", logger: quietLogger(warnings),
      defaultLLMConfig: { provider: "openai", model: "fixture", effort: "low" } as LLMConfig });
    runner.createAgentContext("writer");
    runner.createAgentContext("auditor");
    expect(warnings).toEqual(["effort is ignored on HTTP providers (llm)"]);
  });
});
