import type { BookConfig } from "../models/book.js";

// Scripts written without word spacing or CJK: `en_words` cannot count them.
const UNSUPPORTED_SCRIPTS = new Set(["Hani", "Hans", "Hant", "Jpan", "Kore", "Hang", "Thai", "Laoo", "Mymr", "Khmr", "Tibt"]);

/** Assumes a valid code; callers check `proseLanguageName` first. */
export function proseLanguageScriptSupported(code: string): boolean {
  const script = new Intl.Locale(code).maximize().script;
  return !script || !UNSUPPORTED_SCRIPTS.has(script);
}

export function proseLanguageName(code: string): string | undefined {
  try {
    const canonical = Intl.getCanonicalLocales(code)[0];
    if (!canonical) return undefined;
    return new Intl.DisplayNames(["en"], { type: "language", fallback: "none" }).of(canonical);
  } catch (error) {
    // Only an invalid code is swallowed: callers report it as "unknown language code".
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}

export function outputLanguageDirective(name: string): string {
  return `Output language: write all prose, names, titles, notes, summaries, findings and every other text you produce in ${name}. Quote supplied text exactly as written; never translate a quotation. Keep supplied ids, codes, keys, subjects, predicates, tool names and field names exactly as given, and keep section headings, markers and delimiters that the requested output format specifies exactly as specified.`;
}

export function targetLanguageName(book: Pick<BookConfig, "language" | "proseLanguage">): string {
  if (book.proseLanguage !== undefined) {
    const name = proseLanguageName(book.proseLanguage);
    if (name === undefined) throw new Error(`Unknown prose language code ${book.proseLanguage} in book.json`);
    return name;
  }
  return book.language === "zh" ? "Chinese" : "English";
}
