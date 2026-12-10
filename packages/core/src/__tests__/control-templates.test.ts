// isTemplateCurrentFocus: a current_focus.md equal to the shipped template is left out of context (spec Q16).
import { describe, expect, it } from "vitest";
import { defaultCurrentFocus, isTemplateCurrentFocus } from "../utils/control-templates.js";

describe("isTemplateCurrentFocus", () => {
  it("is true for either language's template, whitespace aside", () => {
    expect(isTemplateCurrentFocus(defaultCurrentFocus("en"))).toBe(true);
    expect(isTemplateCurrentFocus(`\n${defaultCurrentFocus("zh")}\n\n`)).toBe(true);
  });

  it("is false once the operator wrote a focus", () => {
    expect(isTemplateCurrentFocus(`${defaultCurrentFocus("en")}\nThe storm breaks in chapter 5.`)).toBe(false);
    expect(isTemplateCurrentFocus("")).toBe(false);
  });
});
