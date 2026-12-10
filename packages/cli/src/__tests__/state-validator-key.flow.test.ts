import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const testDir = dirname(fileURLToPath(import.meta.url));
const cliEntry = resolve(testDir, "..", "..", "dist", "index.js");

describe("config set-model state-validator", () => {
  let root: string;
  beforeAll(async () => { root = await mkdtemp(join(tmpdir(), "inkos-validator-key-")); });
  afterAll(async () => { await rm(root, { recursive: true, force: true }); });

  function run(args: string[]) {
    const result = spawnSync("node", [cliEntry, ...args], {
      cwd: root, encoding: "utf-8", timeout: 30_000,
      env: { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("INKOS_"))), HOME: root },
    });
    return { code: result.status ?? -1, stdout: result.stdout ?? "" };
  }

  it("accepts the state-validator key and show-models lists it", () => {
    run(["init"]);
    const set = run(["config", "set-model", "state-validator", "vx"]);
    const shown = run(["config", "show-models", "--json"]);
    let override: unknown;
    try { override = (JSON.parse(shown.stdout) as { overrides?: Record<string, unknown> }).overrides?.["state-validator"]; } catch { override = undefined; }
    expect({ code: set.code, override }).toEqual({ code: 0, override: "vx" });
  });

  it("accepts the settler and reviser-selection keys; show-models shows the settler following the writer", () => {
    const selection = run(["config", "set-model", "reviser-selection", "rx"]);
    const settler = run(["config", "set-model", "settler", "sx"]);
    run(["config", "remove-model", "settler"]);
    run(["config", "set-model", "writer", "wx"]);
    const shown = run(["config", "show-models"]).stdout.split("\n");
    expect({
      codes: [selection.code, settler.code],
      selection: shown.some((line) => line.includes("reviser-selection → rx")),
      follows: shown.some((line) => line.includes("settler → as writer")),
      notDefault: !(shown.find((line) => line.startsWith("Using default:")) ?? "").includes("settler"),
    }).toEqual({ codes: [0, 0], selection: true, follows: true, notDefault: true });
  });

  it("show-models prints an override's effort", async () => {
    const path = join(root, "inkos.json");
    const config = JSON.parse(await readFile(path, "utf-8")) as { modelOverrides?: Record<string, unknown> };
    await writeFile(path, JSON.stringify({ ...config, modelOverrides: { ...config.modelOverrides, auditor: { effort: "high" } } }, null, 2));
    const shown = run(["config", "show-models"]).stdout.split("\n");
    expect(shown.find((line) => line.includes("auditor →")) ?? "").toContain("effort high");
  });
});
