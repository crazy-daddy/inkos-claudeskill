// The control documents' shipped templates (StateManager creates them for a new
// book). A `current_focus.md` still equal to its template says nothing, so the
// planner and the composer leave it out of the context (spec Q16).

export function defaultCurrentFocus(language: "zh" | "en"): string {
  return language === "zh"
    ? "# 当前聚焦\n\n## 当前重点\n\n（描述接下来 1-3 章最需要优先推进的内容。）\n"
    : "# Current Focus\n\n## Active Focus\n\n(Describe what the next 1-3 chapters should prioritize.)\n";
}

/** True when `text`, trimmed, equals either language's current-focus template, trimmed. */
export function isTemplateCurrentFocus(text: string): boolean {
  const trimmed = text.trim();
  return trimmed === defaultCurrentFocus("en").trim() || trimmed === defaultCurrentFocus("zh").trim();
}
