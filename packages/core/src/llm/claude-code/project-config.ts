// Loading a claude-code project (spec decision 11, Q1). When inkos.json says
// `llm.provider: "claude-code"`, the project file wins: no .env layer, shell
// variable, service entry or Studio secret can switch it back to API billing.
import { ProjectConfigSchema } from "../../models/project.js";
import type {
  EffectiveLLMConfigResult,
  LLMConfigMode,
  LLMValueSource,
  ResolveEffectiveLLMConfigInput,
} from "../../utils/effective-llm-config.js";
import { CLAUDE_CODE_PLACEHOLDER_BASE_URL, CLAUDE_CODE_PROVIDER } from "./constants.js";

export const CLAUDE_CODE_IGNORED_FLAGS_WARNING = "claude-code project: --service, --llm-base-url and --api-key-env are ignored.";

/** The same rule as resolveConfigMode in effective-llm-config.ts, for the diagnostics only. */
function configModeOf(input: ResolveEffectiveLLMConfigInput, llm: Record<string, unknown>): LLMConfigMode {
  if (input.consumer === "studio") return "studio-project";
  if (llm.configSource === "env") return "environment";
  if (llm.configSource === "studio" || (Array.isArray(llm.services) && llm.services.length > 0)) return "cli-project";
  return "environment";
}

export function resolveClaudeCodeProjectConfig(
  config: Record<string, unknown>,
  input: ResolveEffectiveLLMConfigInput,
): EffectiveLLMConfigResult {
  const file = { ...((config.llm ?? {}) as Record<string, unknown>) };
  const cliModel = input.cli?.model;
  const llm = {
    ...file,
    provider: CLAUDE_CODE_PROVIDER,
    apiKey: "",
    baseUrl: typeof file.baseUrl === "string" && file.baseUrl ? file.baseUrl : CLAUDE_CODE_PLACEHOLDER_BASE_URL,
    ...(cliModel ? { model: cliModel } : {}),
  };
  const warnings = input.cli?.service || input.cli?.baseUrl || input.cli?.apiKeyEnv ? [CLAUDE_CODE_IGNORED_FLAGS_WARNING] : [];
  const parsed = ProjectConfigSchema.parse({ ...config, llm });
  const project: LLMValueSource = "project";
  return {
    config: parsed,
    llm: parsed.llm,
    diagnostics: {
      configMode: configModeOf(input, file),
      serviceSource: project,
      modelSource: cliModel ? "cli" : project,
      apiKeySource: project,
      warnings,
    },
  };
}
