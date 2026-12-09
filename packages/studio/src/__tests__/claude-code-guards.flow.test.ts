// Goal gate part 4 (Studio): the daemon and the in-app chat refuse on a
// claude-code project. Spec: .planning/specs/2026-12-08-claude-code-skills-design.md.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CHAT_DISABLED_TEXT, DAEMON_DISABLED_TEXT, REMOTE_STUDIO_DISABLED_TEXT } from "@actalk/inkos-core";
import { createStudioServer, startStudioServer } from "../api/server.js";
import { gateAssertions, gateTest } from "./helpers/gate.js";
import { installFakeClaude, readFakeLog } from "./helpers/fake-claude.js";

// "The disabled text": the refusal's error.message, compared exactly.
const errorMessage = (text: string): string | null => {
  try {
    return (JSON.parse(text) as { error?: { message?: string } } | null)?.error?.message ?? null;
  } catch {
    return null;
  }
};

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

  gateTest("part4: studio daemon start refuses", async () => {
    const app = createStudioServer({} as never, root);
    const before = readFakeLog(logPath).length;
    const response = await app.request("/api/v1/daemon/start", post({}));
    const text = await response.text();
    if (response.status === 200) await app.request("/api/v1/daemon/stop", post({}));
    const newInvocations = readFakeLog(logPath).length - before;
    gateAssertions(() => {
      expect({ status: response.status, disabledText: errorMessage(text) === DAEMON_DISABLED_TEXT, newInvocations })
        .toEqual({ status: 409, disabledText: true, newInvocations: 0 });
    });
  });

  gateTest("part4: studio agent refuses", async () => {
    const app = createStudioServer({} as never, root);
    const before = readFakeLog(logPath).length;
    const response = await app.request("/api/v1/agent", post({ instruction: "hello" }));
    const text = await response.text();
    const newInvocations = readFakeLog(logPath).length - before;
    gateAssertions(() => {
      expect({ status: response.status, disabledText: errorMessage(text) === CHAT_DISABLED_TEXT, newInvocations })
        .toEqual({ status: 409, disabledText: true, newInvocations: 0 });
    });
  });
});

describe("Studio on a claude-code project refuses a remote host", () => {
  let base: string;

  afterAll(async () => {
    if (base) await rm(base, { recursive: true, force: true });
  });

  it("startStudioServer rejects 0.0.0.0", async () => {
    base = await mkdtemp(join(tmpdir(), "inkos-studio-remote-"));
    await mkdir(join(base, ".inkos"), { recursive: true });
    await writeFile(join(base, "inkos.json"), JSON.stringify({
      name: "gate", version: "0.1.0", language: "en",
      llm: { provider: "claude-code", service: "custom", configSource: "env", model: "opus", baseUrl: "", apiFormat: "chat", stream: true },
    }));
    await expect(startStudioServer(base, 0, { hostname: "0.0.0.0" })).rejects.toThrow(REMOTE_STUDIO_DISABLED_TEXT);
  });
});
