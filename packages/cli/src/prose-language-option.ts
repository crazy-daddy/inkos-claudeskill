import { proseLanguageName, proseLanguageScriptSupported } from "@actalk/inkos-core";

/** Checks `--prose-lang` before any file access or model call; returns the canonical code. */
export function validateProseLanguageOption(code: string, lang?: string): { code: string; name: string } {
  const name = proseLanguageName(code);
  if (name === undefined) throw new Error(`Unknown language code "${code}" for --prose-lang.`);
  const canonical = Intl.getCanonicalLocales(code)[0]!;
  if (canonical === "zh" || canonical.startsWith("zh-")) {
    throw new Error(`--prose-lang ${code} (${name}) is not supported: use --lang zh for Chinese.`);
  }
  if (!proseLanguageScriptSupported(canonical)) {
    throw new Error(`--prose-lang ${code} (${name}) is not supported: word counts need a language written with spaces between words.`);
  }
  if (lang === "zh") throw new Error("--prose-lang cannot be combined with --lang zh.");
  return { code: canonical, name };
}
