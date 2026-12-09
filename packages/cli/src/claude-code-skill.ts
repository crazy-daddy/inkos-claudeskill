// The `inkos` Claude Code skill, installed into each project on init so Claude
// Code can run InkOS for the user (spec: the "inkos" skill).
import { copyFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Resolves the same from `src/` and `dist/`. */
export const INKOS_SKILL_SOURCE = new URL("../assets/skills/inkos/SKILL.md", import.meta.url);

/** Copies the skill to `<projectDir>/.claude/skills/inkos/SKILL.md` unless one is there; returns whether it copied. */
export async function installInkosSkill(projectDir: string): Promise<boolean> {
  const dir = join(projectDir, ".claude", "skills", "inkos");
  const target = join(dir, "SKILL.md");
  if (existsSync(target)) return false;
  await mkdir(dir, { recursive: true });
  await copyFile(fileURLToPath(INKOS_SKILL_SOURCE), target);
  return true;
}
