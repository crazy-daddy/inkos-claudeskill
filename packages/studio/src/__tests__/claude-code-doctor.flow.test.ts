// Studio's doctor on a claude-code project checks the claude CLI instead of
// probing an HTTP service, and starts no model call.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createStudioServer } from "../api/server.js";
import { installFakeClaude, readFakeLog } from "./helpers/fake-claude.js";

describe("Studio doctor on a claude-code project", () => {
  let base: string;
  let root: string;
  let logPath: string;
  const savedEnv: Record<string, string | undefined> = {};

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), "inkos-studio-claude-code-doctor-"));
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

  it("reports llmConnected from the claude CLI check", async () => {
    const app = createStudioServer({} as never, root);
    const response = await app.request("/api/v1/doctor");
    expect(await response.json()).toMatchObject({ llmConnected: true });
    expect(readFakeLog(logPath)).toHaveLength(0);
  });
});
