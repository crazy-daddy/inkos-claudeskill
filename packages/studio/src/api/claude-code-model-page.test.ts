// Studio's model page on a claude-code project: saving a service or a default
// model keeps the project on Claude Code unless the user confirmed a switch.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createStudioServer } from "./server.js";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const CLAUDE_LLM = { provider: "claude-code", service: "custom", configSource: "env", model: "opus", baseUrl: "", apiFormat: "chat", stream: true };
const OPENAI_LLM = { provider: "openai", service: "openai", configSource: "studio", model: "gpt-4o", baseUrl: "https://api.openai.com/v1", apiFormat: "chat", stream: true };

async function project(llm: Record<string, unknown>) {
  const root = await mkdtemp(join(tmpdir(), "inkos-studio-model-page-"));
  dirs.push(root);
  await writeFile(join(root, "inkos.json"), JSON.stringify({ name: "p", version: "0.1.0", language: "en", llm }));
  const app = createStudioServer({} as never, root);
  const llmOf = async () => (JSON.parse(await readFile(join(root, "inkos.json"), "utf-8")) as { llm: Record<string, unknown> }).llm;
  const put = (path: string, body: unknown) => app.request(path, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { app, llmOf, put };
}

const SERVICE_BODY = { service: "openai", services: [{ service: "openai" }] };

describe("Studio model page on a claude-code project", () => {
  it("saving a service keeps provider, model and baseUrl", async () => {
    const { llmOf, put } = await project(CLAUDE_LLM);
    expect((await put("/api/v1/services/config", SERVICE_BODY)).status).toBe(200);
    expect(await llmOf()).toMatchObject({ provider: "claude-code", model: "opus", baseUrl: "", service: "openai" });
  });

  it("a confirmed switch mirrors the service as on an HTTP project", async () => {
    const http = await project(OPENAI_LLM);
    await http.put("/api/v1/services/config", SERVICE_BODY);
    const httpLlm = await http.llmOf();
    const { llmOf, put } = await project(CLAUDE_LLM);
    await put("/api/v1/services/config", { ...SERVICE_BODY, switchProvider: true });
    expect(await llmOf()).toMatchObject({ provider: httpLlm.provider, baseUrl: httpLlm.baseUrl, service: "openai" });
  });

  it("saving the default model keeps the claude-code model", async () => {
    const { llmOf, put } = await project(CLAUDE_LLM);
    expect((await put("/api/v1/project/default-model", { defaultModel: "gpt-x" })).status).toBe(200);
    expect(await llmOf()).toMatchObject({ provider: "claude-code", model: "opus", defaultModel: "gpt-x" });
  });

  it("both GETs name the Claude Code model", async () => {
    const { app } = await project(CLAUDE_LLM);
    expect(await (await app.request("/api/v1/services/config")).json()).toMatchObject({ claudeCode: { model: "opus" } });
    expect(await (await app.request("/api/v1/project/default-model")).json()).toMatchObject({ claudeCode: { model: "opus" } });
  });
});

describe("Studio model page on an HTTP project", () => {
  it("GETs return claudeCode null and the PUTs mirror as before", async () => {
    const { app, llmOf, put } = await project(OPENAI_LLM);
    expect(await (await app.request("/api/v1/services/config")).json()).toMatchObject({ claudeCode: null });
    expect(await (await app.request("/api/v1/project/default-model")).json()).toMatchObject({ claudeCode: null });
    await put("/api/v1/project/default-model", { defaultModel: "gpt-x" });
    expect(await llmOf()).toMatchObject({ model: "gpt-x", defaultModel: "gpt-x" });
  });
});
