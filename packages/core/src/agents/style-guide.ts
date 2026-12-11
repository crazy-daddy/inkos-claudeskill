import type { LLMClient } from "../llm/provider.js";
import { runWorkerAgent } from "../agent/worker-agent.js";
import { prepareWorkerMessages } from "./base.js";
import type { ActivatedSkillGuidance } from "../agent/skill-tool.js";
import type { LengthCountingMode } from "../models/length-governance.js";
import { countChapterLength, resolveLengthCountingMode } from "../utils/length-metrics.js";
import { loadAvailableAgentSkills, mergeActivatedSkillGuidance } from "../skills/index.js";
import { outputLanguageDirective, proseLanguageName } from "../utils/prose-language.js";

function proseLanguageMessages(code: string | undefined): ReadonlyArray<{ readonly role: "system"; readonly content: string }> {
  if (code === undefined) return [];
  const name = proseLanguageName(code);
  if (name === undefined) throw new Error(`Unknown prose language code ${code} in book.json`);
  return [{ role: "system", content: outputLanguageDirective(name) }];
}

export async function compileStyleGuide(input: {
  readonly client: LLMClient;
  readonly model: string;
  readonly projectRoot: string;
  readonly referenceText: string;
  readonly sourceName?: string;
  readonly language?: "zh" | "en";
  // Every caller passes the book's proseLanguage (spec C-11).
  readonly proseLanguage?: string;
  readonly activeSkills?: ReadonlyArray<ActivatedSkillGuidance>;
  readonly signal?: AbortSignal;
}): Promise<string> {
  const sample = input.referenceText.trim();
  if (!sample) throw new Error("Reference text is required for style extraction.");
  const language = input.language ?? "zh";
  const directive = proseLanguageMessages(input.proseLanguage);
  const available = await loadAvailableAgentSkills({ projectRoot: input.projectRoot });
  const skills = ["inkos-long-story-analysis", "inkos-imitation-writing"].map((id) => {
    const skill = available.skills.find((candidate) => candidate.id === id);
    if (!skill) throw new Error(`Style extraction requires unavailable skill: ${id}`);
    return { skill, resources: [] };
  });
  const response = await runWorkerAgent(input.client, input.model, await prepareWorkerMessages({ ...input, activatedSkills: mergeActivatedSkillGuidance(input.activeSkills ?? [], skills) }, [
    ...directive,
    {
      role: "system",
      content: language === "en"
        ? "Compile the reference into an evidence-backed operational style guide. Return Markdown only."
        : "把参考文本编译为有证据、可执行的文风指南，只返回 Markdown。",
    },
    {
      role: "user",
      content: language === "en"
        ? `Source: ${input.sourceName?.trim() || "reference"}\n\n${sample}`
        : `来源：${input.sourceName?.trim() || "参考文本"}\n\n${sample}`,
    },
  ], undefined, "style-guide"), {

    signal: input.signal,
  });
  const guide = response.content.trim();
  if (!guide) throw new Error("Style extraction returned an empty guide.");
  return guide;
}

export const STYLE_GUIDE_HEADINGS = ["Narrator", "Register", "Voices", "Rhythm", "Callbacks", "Self-check", "Exemplars"] as const;
export const STYLE_GUIDE_CAP: Readonly<Record<LengthCountingMode, number>> = { en_words: 1200, zh_chars: 2000 };
export const STYLE_GUIDE_SKILL_ID = "inkos-style-guide";

function normaliseQuote(text: string): string {
  return text
    .replace(/[\u201C\u201D\u201E\u2033\u00AB\u00BB]/g, "\"")
    .replace(/[\u2018\u2019\u201A\u2032\u2039\u203A]/g, "'")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[*_]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Exemplar paragraphs of the guide's Exemplars section that are not a substring of the chapters. */
export function unquotedExemplars(guide: string, chapters: string): string[] {
  const lines = guide.split("\n");
  const start = lines.findIndex((line) => line.startsWith("## Exemplars"));
  if (start < 0) return ["(no exemplar)"];
  const paragraphs: string[] = [];
  let current: string[] = [];
  const flush = () => {
    if (current.length > 0) paragraphs.push(current.join("\n"));
    current = [];
  };
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("## ")) break;
    if (!line.startsWith(">")) { flush(); continue; }
    const content = line.replace(/^> ?/, "");
    if (content.trim() === "") flush();
    else current.push(content);
  }
  flush();
  if (paragraphs.length === 0) return ["(no exemplar)"];
  const bodies = chapters.split(/^## Chapter \d+\s*$/m).map(normaliseQuote);
  return paragraphs.filter((paragraph) => {
    const needle = normaliseQuote(paragraph);
    return !bodies.some((body) => body.includes(needle));
  });
}

type ComposeSource =
  | { readonly kind: "foundation"; readonly foundation: string }
  | { readonly kind: "chapters"; readonly chapters: string; readonly currentGuide?: string };

function composePrompts(source: ComposeSource, language: "zh" | "en", cap: number): Array<{ role: "system" | "user"; content: string }> {
  const en = language === "en";
  const base = en
    ? `Write the book's style guide with the seven sections of the activated ${STYLE_GUIDE_SKILL_ID} skill, in that order. Keep it under ${cap} words. Return Markdown only.`
    : `按已激活的 ${STYLE_GUIDE_SKILL_ID} 技能的七个部分，依次写出本书的文风指南。全文不超过 ${cap} 字。只返回 Markdown。`;
  if (source.kind === "foundation") {
    const extra = en
      ? 'There are no chapters yet: write two or three short exemplar passages yourself, in the voice the foundation implies, under the heading "## Exemplars (provisional)".'
      : '目前还没有章节：请按设定所暗示的声音，自己写两三段简短的范例，放在标题 "## Exemplars (provisional)" 之下。';
    return [{ role: "system", content: `${base} ${extra}` }, { role: "user", content: `Foundation:\n\n${source.foundation}` }];
  }
  const extra = en
    ? "Every exemplar must be a word-for-word quote from the chapters. Keep the current guide's rules where the chapters support them."
    : "每个范例都必须是章节中的逐字引文。章节支持的地方，保留现有指南的规则。";
  const current = source.currentGuide ? `\n\nCurrent guide:\n\n${source.currentGuide}` : "";
  return [{ role: "system", content: `${base} ${extra}` }, { role: "user", content: `Chapters:\n\n${source.chapters}${current}` }];
}

interface GuideProblems { readonly shape: string[]; readonly quote: string[]; readonly length: string[] }

function checkGuide(guide: string, source: ComposeSource, mode: LengthCountingMode): GuideProblems {
  const lines = guide.split("\n");
  const shape = STYLE_GUIDE_HEADINGS
    .filter((heading) => !lines.some((line) => line.startsWith(`## ${heading}`)))
    .map((heading) => `missing section: ## ${heading}`);
  const quote = source.kind === "chapters" && lines.some((line) => line.startsWith("## Exemplars"))
    ? unquotedExemplars(guide, source.chapters).map((p) => `exemplar not found in the chapters: "${p}"`)
    : [];
  const size = countChapterLength(guide, mode);
  const cap = STYLE_GUIDE_CAP[mode];
  const unit = mode === "en_words" ? "words" : "chars";
  return { shape, quote, length: size > cap ? [`length ${size} ${unit}, cap ${cap}`] : [] };
}

function codedError(code: string, text: string): Error {
  return Object.assign(new Error(`${code}: ${text}`), { code });
}

export async function composeStyleGuide(input: {
  readonly client: LLMClient;
  readonly model: string;
  readonly projectRoot: string;
  readonly language?: "zh" | "en";
  readonly proseLanguage?: string;
  readonly signal?: AbortSignal;
  readonly activeSkills?: ReadonlyArray<ActivatedSkillGuidance>;
  readonly source: ComposeSource;
}): Promise<{ guide: string; overCap: boolean }> {
  const language = input.language ?? "zh";
  const mode = resolveLengthCountingMode(language);
  const directive = proseLanguageMessages(input.proseLanguage);
  const available = await loadAvailableAgentSkills({ projectRoot: input.projectRoot });
  const skill = available.skills.find((candidate) => candidate.id === STYLE_GUIDE_SKILL_ID);
  if (!skill) throw new Error(`Style guide requires unavailable skill: ${STYLE_GUIDE_SKILL_ID}`);
  const messages = await prepareWorkerMessages(
    { ...input, activatedSkills: mergeActivatedSkillGuidance(input.activeSkills ?? [], [{ skill, resources: [] }]) },
    [...directive, ...composePrompts(input.source, language, STYLE_GUIDE_CAP[mode])],
    undefined,
    "style-guide",
  );
  const run = async (conversation: typeof messages): Promise<string> => {
    const response = await runWorkerAgent(input.client, input.model, conversation, { signal: input.signal });
    const guide = response.content.trim();
    if (!guide) throw new Error("Style guide composition returned an empty guide.");
    return guide;
  };
  let guide = await run(messages);
  let problems = checkGuide(guide, input.source, mode);
  const all = [...problems.shape, ...problems.quote, ...problems.length];
  if (all.length > 0) {
    guide = await run([
      ...messages,
      { role: "assistant", content: guide },
      { role: "user", content: ["Fix these problems and return the whole guide again:", ...all.map((line) => `- ${line}`)].join("\n") },
    ]);
    problems = checkGuide(guide, input.source, mode);
  }
  if (problems.shape.length > 0) throw codedError("STYLE_GUIDE_SHAPE", problems.shape.join("; "));
  if (problems.quote.length > 0) throw codedError("STYLE_GUIDE_EXEMPLAR_UNQUOTED", problems.quote.join("; "));
  return { guide, overCap: problems.length.length > 0 };
}
