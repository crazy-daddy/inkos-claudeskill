import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { tmpdir } from "node:os";

describe("project bootstrap", () => {
  const originalHome = process.env.HOME;
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "inkos-bootstrap-"));
    process.env.HOME = tempDir;
  });

  afterEach(async () => {
    process.env.HOME = originalHome;
    await rm(tempDir, { recursive: true, force: true });
  });

  it("creates a minimal Studio-first project when none exists", async () => {
    const { ensureProjectDirectoryInitialized } = await import("../project-bootstrap.js");

    const initialized = await ensureProjectDirectoryInitialized(tempDir, { language: "zh" });

    expect(initialized).toBe(true);
    const config = JSON.parse(await readFile(join(tempDir, "inkos.json"), "utf-8"));
    expect(config.name).toMatch(/^inkos-bootstrap-/);
    expect(config.version).toBe("0.1.0");
    expect(config.llm.provider).toBe("claude-code");
    expect(config.llm.configSource).toBe("env");
    expect(config.llm.service).toBe("custom");
    expect(config.llm.model).toBe("opus");
    expect(config.llm.baseUrl).toBe("");
    await expect(readFile(join(tempDir, ".nvmrc"), "utf-8")).resolves.toBe("22\n");
    await expect(readFile(join(tempDir, ".node-version"), "utf-8")).resolves.toBe("22\n");
  }, 20_000);

  it("does not overwrite support files when auto-initializing", async () => {
    await writeFile(join(tempDir, ".env"), "EXISTING=1\n", "utf-8");
    await writeFile(join(tempDir, ".gitignore"), "CUSTOM\n", "utf-8");

    const { ensureProjectDirectoryInitialized } = await import("../project-bootstrap.js");
    await ensureProjectDirectoryInitialized(tempDir, { language: "zh" });

    await expect(readFile(join(tempDir, ".env"), "utf-8")).resolves.toBe("EXISTING=1\n");
    const gitignore = await readFile(join(tempDir, ".gitignore"), "utf-8");
    expect(gitignore).toContain("CUSTOM\n");
    expect(gitignore).toContain(".env\n");
    expect(gitignore).toContain("node_modules/\n");
    expect(gitignore).toContain(".DS_Store\n");
  });

  it("preserves an existing .gitignore when explicitly initializing", async () => {
    await writeFile(join(tempDir, ".gitignore"), "dist/\n# keep me\n", "utf-8");

    const { initializeProjectDirectory } = await import("../project-bootstrap.js");
    await initializeProjectDirectory(tempDir, { language: "zh" });

    const gitignore = await readFile(join(tempDir, ".gitignore"), "utf-8");
    expect(gitignore).toContain("dist/\n# keep me\n");
    expect(gitignore).toContain(".env\n");
    expect(gitignore).toContain("node_modules/\n");
    expect(gitignore).toContain(".DS_Store\n");
  });

  it("returns false when the directory is already an InkOS project", async () => {
    await writeFile(join(tempDir, "inkos.json"), "{}\n", "utf-8");
    const { ensureProjectDirectoryInitialized } = await import("../project-bootstrap.js");

    await expect(ensureProjectDirectoryInitialized(tempDir, { language: "zh" })).resolves.toBe(false);
  });

  it("writes a claude-code project with Sonnet for small steps that loads with no key", async () => {
    const { ensureProjectDirectoryInitialized, CLAUDE_CODE_DEFAULT_MODEL_OVERRIDES } = await import("../project-bootstrap.js");
    const { resolveEffectiveLLMConfig } = await import("@actalk/inkos-core");
    await ensureProjectDirectoryInitialized(tempDir, { language: "en" });
    const config = JSON.parse(await readFile(join(tempDir, "inkos.json"), "utf-8"));
    expect(config.llm).toMatchObject({ provider: "claude-code", model: "opus", configSource: "env", baseUrl: "" });
    expect(CLAUDE_CODE_DEFAULT_MODEL_OVERRIDES).toMatchObject({ composer: "sonnet" });
    expect(config.modelOverrides).toEqual(CLAUDE_CODE_DEFAULT_MODEL_OVERRIDES);
    const resolved = await resolveEffectiveLLMConfig({ consumer: "cli", projectRoot: tempDir, envLayers: { global: {}, project: {}, process: {} } });
    expect(resolved.llm.apiKey).toBe("");
  }, 20_000);
});

describe("the inkos Claude Code skill", () => {
  const originalHome = process.env.HOME;
  let tempDir: string;
  const cliDir = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
  const asset = () => readFile(join(cliDir, "assets", "skills", "inkos", "SKILL.md"), "utf-8");

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "inkos-skill-"));
    process.env.HOME = tempDir;
  });

  afterEach(async () => {
    process.env.HOME = originalHome;
    await rm(tempDir, { recursive: true, force: true });
  });

  it("is installed into a new project, byte for byte", async () => {
    const { ensureProjectDirectoryInitialized } = await import("../project-bootstrap.js");
    await ensureProjectDirectoryInitialized(tempDir, { language: "en" });
    expect(await readFile(join(tempDir, ".claude", "skills", "inkos", "SKILL.md"), "utf-8")).toBe(await asset());
  }, 20_000);

  it("keeps a SKILL.md the user already has", async () => {
    const { ensureProjectDirectoryInitialized } = await import("../project-bootstrap.js");
    await mkdir(join(tempDir, ".claude", "skills", "inkos"), { recursive: true });
    await writeFile(join(tempDir, ".claude", "skills", "inkos", "SKILL.md"), "mine", "utf-8");
    await ensureProjectDirectoryInitialized(tempDir, { language: "en" });
    expect(await readFile(join(tempDir, ".claude", "skills", "inkos", "SKILL.md"), "utf-8")).toBe("mine");
  }, 20_000);

  it("the repo's copy equals the asset", async () => {
    expect(await readFile(join(cliDir, "..", "..", ".claude", "skills", "inkos", "SKILL.md"), "utf-8")).toBe(await asset());
  });

  it("ships the assets folder in the package", async () => {
    const pkg = JSON.parse(await readFile(join(cliDir, "package.json"), "utf-8")) as { files: string[] };
    expect(pkg.files).toContain("assets");
  });
});
