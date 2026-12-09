// Studio's model page on a claude-code project: name the active provider, and
// ask before a save would switch the project to an HTTP service.

export function claudeCodeLabel(model: string): string {
  return `Claude Code (model: ${model})`;
}

/**
 * `undefined` when the project is not on claude-code (save as today); else
 * the user's answer to switching away (`true` sends `switchProvider: true`).
 */
export function confirmLeavingClaudeCode(
  claudeCode: { model: string } | null,
  target: string,
  confirm: (message: string) => boolean,
  isZh: boolean,
): boolean | undefined {
  if (!claudeCode) return undefined;
  const label = claudeCodeLabel(claudeCode.model);
  return confirm(isZh
    ? `本项目使用 ${label}，走你的订阅。要切换到 ${target} 吗？之后的运行将使用该服务的 API Key。`
    : `This project runs on ${label} with your subscription. Switch it to ${target}? Runs will then use that service's API key.`);
}
