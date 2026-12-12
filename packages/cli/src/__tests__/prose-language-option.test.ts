import { describe, expect, it } from "vitest";
import { validateProseLanguageOption } from "../prose-language-option.js";

describe("validateProseLanguageOption", () => {
  it("accepts de", () => {
    expect(validateProseLanguageOption("de")).toEqual({ code: "de", name: "German" });
  });

  it("saves the canonical code for DE and de-AT", () => {
    expect(validateProseLanguageOption("DE").code).toBe("de");
    expect(validateProseLanguageOption("de-AT").code).toBe("de-AT");
  });

  it("refuses a nonsense code", () => {
    expect(() => validateProseLanguageOption("xx-nonsense!")).toThrow('Unknown language code "xx-nonsense!" for --prose-lang.');
  });

  it("points zh to --lang zh", () => {
    expect(() => validateProseLanguageOption("zh")).toThrow("use --lang zh for Chinese");
  });

  it("refuses ko", () => {
    expect(() => validateProseLanguageOption("ko")).toThrow("--prose-lang ko (Korean) is not supported: word counts need a language written with spaces between words.");
  });

  it("refuses --lang zh together with a prose language", () => {
    expect(() => validateProseLanguageOption("de", "zh")).toThrow("--prose-lang cannot be combined with --lang zh.");
  });
});
