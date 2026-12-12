import { SEVERITY_LINE } from "../agents/correction-severity.js";
import { buildStateReconciliationFeedback } from "../pipeline/chapter-state-recovery.js";
import { describe, expect, it } from "vitest";
import { validateRuntimeState } from "../state/state-validator.js";
import { createServer } from "node:http";
import { once } from "node:events";
import { StateValidatorAgent } from "../agents/state-validator.js";
import { createLLMClient } from "../llm/provider.js";
import type { CurrentStateFact, HookRecord } from "../models/runtime-state.js";
import type { Observation } from "../models/observation.js";

describe("validateRuntimeState", () => {
  it("rejects hook rows with non-integer numeric fields", () => {
    const issues = validateRuntimeState({
      manifest: {
        schemaVersion: 2,
        language: "en",
        lastAppliedChapter: 12,
        projectionVersion: 1,
      },
      currentState: {
        chapter: 12,
        facts: [],
      },
      hooks: {
        hooks: [
          {
            hookId: "mentor-debt",
            startChapter: 1,
            type: "relationship",
            status: "open",
            lastAdvancedChapter: "chapter twelve",
            expectedPayoff: "Reveal the debt.",
            notes: "Bad numeric field.",
          },
        ],
      },
      chapterSummaries: {
        rows: [],
      },
    });

    expect(issues.map((issue) => issue.code)).toContain("invalid_hooks_state");
  });

  it("rejects duplicate hook ids", () => {
    const issues = validateRuntimeState({
      manifest: {
        schemaVersion: 2,
        language: "en",
        lastAppliedChapter: 12,
        projectionVersion: 1,
      },
      currentState: {
        chapter: 12,
        facts: [],
      },
      hooks: {
        hooks: [
          {
            hookId: "mentor-debt",
            startChapter: 1,
            type: "relationship",
            status: "open",
            lastAdvancedChapter: 10,
            expectedPayoff: "Reveal the debt.",
            notes: "",
          },
          {
            hookId: "mentor-debt",
            startChapter: 4,
            type: "mystery",
            status: "progressing",
            lastAdvancedChapter: 12,
            expectedPayoff: "Identify the courier.",
            notes: "",
          },
        ],
      },
      chapterSummaries: {
        rows: [],
      },
    });

    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "duplicate_hook_id",
          path: "hooks.mentor-debt",
        }),
      ]),
    );
  });

  it("accepts stale open hooks as valid runtime state", () => {
    const issues = validateRuntimeState({
      manifest: {
        schemaVersion: 2,
        language: "zh",
        lastAppliedChapter: 30,
        projectionVersion: 1,
      },
      currentState: {
        chapter: 30,
        facts: [],
      },
      hooks: {
        hooks: [
          {
            hookId: "mentor-oath",
            startChapter: 2,
            type: "relationship",
            status: "open",
            lastAdvancedChapter: 8,
            expectedPayoff: "揭开师债真相",
            notes: "已经很多章没推进，但仍然有效。",
          },
        ],
      },
      chapterSummaries: {
        rows: [],
      },
    });

    expect(issues).toEqual([]);
  });
});

describe("StateValidatorAgent projection input (E2)", () => {
  const fact = (subject: string, predicate: string, object: string, validFromChapter: number, validUntilChapter: number | null): CurrentStateFact =>
    ({ subject, predicate, object, validFromChapter, validUntilChapter, sourceChapter: validFromChapter });
  const hook = (hookId: string, notes: string): HookRecord =>
    ({ hookId, startChapter: 1, type: "mystery", status: "open", lastAdvancedChapter: 1, expectedPayoff: "Reveal", notes });
  const A = fact("Nina", "location", "gallery", 1, null);
  const B = fact("Old", "mood", "sad", 1, 2);
  const C = fact("key", "location", "pocket", 1, null);
  const D = fact("key", "owner", "Nina", 5, null);
  const previous = { currentState: { chapter: 4, facts: [A, B, C] }, hooks: { hooks: [hook("H1", "one"), hook("H2", "two")] } };
  const proposed = { currentState: { chapter: 5, facts: [A, B, { ...C, validUntilChapter: 4 }, D] }, hooks: { hooks: [hook("H1", "one"), hook("H2", "two, advanced")] } };

  async function runValidation(correctionTarget?: string, severity?: "blocking" | "note", repair?: { rejected: typeof proposed; corrections: Observation[] }) {
    const requests: Array<{ messages: Array<{ role: string; content: string }> }> = [];
    const server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      requests.push(body);
      const call = (name: string, args: unknown) => ({ id: `call-${requests.length}`, type: "function", function: { name, arguments: JSON.stringify(args) } });
      const receipts = body.messages.filter((m: { role: string }) => m.role === "tool")
        .map((m: { content: string }) => JSON.parse(m.content)).filter((m: { correctionId?: unknown }) => typeof m.correctionId === "number");
      const calls = correctionTarget && requests.length === 1
        ? [call("record_state_correction", { targetId: correctionTarget, reason: "The chapter changes it.", ...(severity ? { severity } : {}), sourceRefs: [{ sourceId: "chapter", startLine: 1, endLine: 1 }] })]
        : [call("submit_state_validation", { correctionIds: receipts.map((r: { correctionId: number }) => r.correctionId), observations: "" })];
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: calls } }] }));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const client = createLLMClient({ service: "custom", provider: "openai", configSource: "studio", model: "fixture", apiKey: "fixture", baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, apiFormat: "chat", stream: false, thinkingBudget: 0 });
      const validator = new StateValidatorAgent({ client, model: "fixture", projectRoot: "/tmp" });
      const result = await validator.validate("Nina keeps the gallery. The key changes hands.", 5, "", "", "", "", "en", { projection: { previous, proposed, ...(repair ? { repair } : {}) } });
      const input = JSON.parse(requests[0]!.messages.find(m => m.role === "user")!.content);
      const system = requests[0]!.messages.find(m => m.role === "system")!.content;
      return { result, input, system };
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  }

  it("validator targets hold only changed or new records", async () => {
    const { input } = await runValidation();
    expect(input.targets.map((t: { id: string }) => t.id)).toEqual(["fact-2", "fact-3", "hook-1"]);
  });

  it("validator lists unchanged active facts by id", async () => {
    const { input } = await runValidation();
    expect(input.unchangedActive).toEqual([{ id: "fact-0", subject: A.subject, predicate: A.predicate, object: A.object }]);
  });

  it("validator accepts a correction to an unchanged active fact", async () => {
    const { result } = await runValidation("fact-0");
    expect(result.observations.map(o => o.code)).toEqual(["state-reconciliation:fact-0"]);
  });

  it("validator accepts a correction to an unchanged expired fact id", async () => {
    const { result } = await runValidation("fact-1");
    expect(result.observations.map(o => o.code)).toEqual(["state-reconciliation:fact-1"]);
  });

  it("validator system prompt explains unchangedActive", async () => {
    const { system } = await runValidation();
    expect(system).toContain("unchangedActive lists current facts the projection did not change; a correction may target one of them by id when the chapter changes it.");
  });

  it("a note-only submission is consistent and saved as one scoped state-projection-review", async () => {
    const { result } = await runValidation("fact-3", "note");
    expect({ consistent: result.consistent, reconciliationRequired: result.reconciliationRequired }).toEqual({ consistent: true, reconciliationRequired: false });
    expect(result.observations.map(o => ({ code: o.code, assessment: o.assessment, scope: o.scope, summary: o.summary })))
      .toEqual([{ code: "state-projection-review", assessment: "observation", scope: "key / owner / from chapter 5", summary: "The chapter changes it." }]);
  });

  it("a correction with no severity is blocking (back-compat)", async () => {
    const { result } = await runValidation("fact-3");
    expect({ consistent: result.consistent, codes: result.observations.map(o => o.code) }).toEqual({ consistent: false, codes: ["state-reconciliation:fact-3"] });
  });

  it("validator system prompt states the severity line", async () => {
    const { system } = await runValidation();
    expect(system).toContain(SEVERITY_LINE);
  });
});

describe("buildStateReconciliationFeedback with notes", () => {
  it("omits notes from the repair feedback", () => {
    const note = { code: "state-projection-review", category: "execution" as const, assessment: "observation" as const, scope: "door / lock / from chapter 4", summary: "A small slip.", evidence: [] };
    const blocking = { code: "state-reconciliation:fact-0", category: "execution" as const, assessment: "issue" as const, summary: "The lamp is lit.", evidence: [] };
    const feedback = buildStateReconciliationFeedback([blocking, note], "en");
    expect({ blocking: feedback.includes("The lamp is lit."), note: feedback.includes("A small slip.") }).toEqual({ blocking: true, note: false });
  });
});

describe("StateValidatorAgent re-check after a repair", () => {
  const fact = (subject: string, predicate: string, object: string, validFromChapter: number): CurrentStateFact =>
    ({ subject, predicate, object, validFromChapter, validUntilChapter: null, sourceChapter: validFromChapter });
  const previous = { currentState: { chapter: 4, facts: [] as CurrentStateFact[] }, hooks: { hooks: [] } };
  const rejected = { currentState: { chapter: 5, facts: [fact("lamp", "state", "dark", 5), fact("tower", "door", "shut", 5), fact("gate", "state", "open", 5)] }, hooks: { hooks: [] } };
  const proposed = { currentState: { chapter: 5, facts: [fact("lamp", "state", "lit", 5), fact("tower", "door", "shut", 5)] }, hooks: { hooks: [] } };
  const correction: Observation = { code: "state-reconciliation:fact-0", category: "execution", assessment: "issue", summary: "The lamp is lit in line 1.", evidence: [],
    sourceRefs: [{ sourceId: "projection:fact-0", quote: JSON.stringify({ id: "fact-0", kind: "state", active: true, after: rejected.currentState.facts[0] }) }] };

  it("lists only the changed record, the removed one and the original correction, with no unchangedActive", async () => {
    const requests: Array<{ messages: Array<{ role: string; content: string }> }> = [];
    const server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      requests.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: [{ id: "c1", type: "function", function: { name: "submit_state_validation", arguments: JSON.stringify({ correctionIds: [], observations: "" }) } }] } }] }));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const client = createLLMClient({ service: "custom", provider: "openai", configSource: "studio", model: "fixture", apiKey: "fixture", baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, apiFormat: "chat", stream: false, thinkingBudget: 0 });
      await new StateValidatorAgent({ client, model: "fixture", projectRoot: "/tmp" })
        .validate("The keeper lit the lamp.", 5, "", "", "", "", "en", { projection: { previous, proposed, repair: { rejected, corrections: [correction] } } });
      const input = JSON.parse(requests[0]!.messages.find(m => m.role === "user")!.content);
      expect({ ids: input.targets.map((t: { id: string }) => t.id), removed: input.removedRecords, original: input.originalCorrections, unchanged: "unchangedActive" in input })
        .toEqual({ ids: ["fact-0"], removed: ["gate / state / from chapter 5"], original: [{ record: "lamp / state / from chapter 5", targetId: "fact-0", summary: "The lamp is lit in line 1." }], unchanged: false });
      expect(JSON.stringify(requests[0]!.messages).includes("This is a re-check after a repair.")).toBe(true);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  });

  it("still lists a corrected record the repair left unchanged, and gives its id with the correction", async () => {
    const requests: Array<{ messages: Array<{ role: string; content: string }> }> = [];
    const server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      requests.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: [{ id: "c1", type: "function", function: { name: "submit_state_validation", arguments: JSON.stringify({ correctionIds: [], observations: "" }) } }] } }] }));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const client = createLLMClient({ service: "custom", provider: "openai", configSource: "studio", model: "fixture", apiKey: "fixture", baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, apiFormat: "chat", stream: false, thinkingBudget: 0 });
      const same = { currentState: { chapter: 5, facts: rejected.currentState.facts.slice(0, 2) }, hooks: { hooks: [] } };
      await new StateValidatorAgent({ client, model: "fixture", projectRoot: "/tmp" })
        .validate("The keeper lit the lamp.", 5, "", "", "", "", "en", { projection: { previous, proposed: same, repair: { rejected: same, corrections: [correction] } } });
      const input = JSON.parse(requests[0]!.messages.find(m => m.role === "user")!.content);
      expect({ ids: input.targets.map((t: { id: string }) => t.id), original: input.originalCorrections })
        .toEqual({ ids: ["fact-0"], original: [{ record: "lamp / state / from chapter 5", targetId: "fact-0", summary: "The lamp is lit in line 1." }] });
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  });
});
