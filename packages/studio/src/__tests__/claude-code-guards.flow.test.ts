// Goal gate part 4 (Studio): the daemon and the in-app chat refuse on a
// claude-code project. Spec: .planning/specs/2026-12-08-claude-code-skills-design.md.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect } from "vitest";
import { createStudioServer } from "../api/server.js";
import { gateAssertions, markedGateTest } from "./helpers/gate.js";
import { installFakeClaude, readFakeLog } from "./helpers/fake-claude.js";

const NAMES_SKILL = /\binkos\b.*skill|skill.*\binkos\b/i;

describe("claude-code goal gate, part 4: Studio refuses the daemon and the chat", () => {
  let base: string;
  let root: string;
  let logPath: string;
  const savedEnv: Record<string, string | undefined> = {};

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), "inkos-studio-claude-code-"));
    root = join(base, "project");
    const bin = join(base, "bin");
    await Promise.all([mkdir(join(root, ".inkos"), { recursive: true }), mkdir(bin)]);
    await writeFile(join(root, "inkos.json"), JSON.stringify({
      name: "gate", version: "0.1.0", language: "en",
      llm: { provider: "claude-code", service: "custom", configSource: "env", model: "opus", baseUrl: "", apiFormat: "chat", stream: true },
    }));
    const fake = await installFakeClaude(bin, [{ responses: [{ text: "OK" }] }]);
    logPath = fake.logPath;
    for (const [key, value] of Object.entries(fake.env)) {
      savedEnv[key] = process.env[key];
      process.env[key] = value;
    }
  });

  afterAll(async () => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(base, { recursive: true, force: true });
  });

  const post = (body: unknown) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  markedGateTest("part4: studio daemon start refuses", async () => {
    const app = createStudioServer({} as never, root);
    const before = readFakeLog(logPath).length;
    const response = await app.request("/api/v1/daemon/start", post({}));
    const text = await response.text();
    if (response.status === 200) await app.request("/api/v1/daemon/stop", post({}));
    const newInvocations = readFakeLog(logPath).length - before;
    gateAssertions(() => {
      expect({ status: response.status, namesSkill: NAMES_SKILL.test(text), newInvocations })
        .toEqual({ status: 409, namesSkill: true, newInvocations: 0 });
    });
  });

  markedGateTest("part4: studio agent refuses", async () => {
    const app = createStudioServer({} as never, root);
    const before = readFakeLog(logPath).length;
    const response = await app.request("/api/v1/agent", post({ instruction: "hello" }));
    const text = await response.text();
    const newInvocations = readFakeLog(logPath).length - before;
    gateAssertions(() => {
      expect({ status: response.status, namesSkill: NAMES_SKILL.test(text), newInvocations })
        .toEqual({ status: 409, namesSkill: true, newInvocations: 0 });
    });
  });
});
