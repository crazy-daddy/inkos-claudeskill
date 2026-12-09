// Renders InkOS LLM messages into one `claude -p` prompt (claude-code provider).
// The spike showed an assistant line in stream-json input is not used as a
// prefill, so prior assistant output is rendered into the user text instead.
import type { ImageContent } from "@mariozechner/pi-ai";
import type { LLMMessage } from "../provider.js";
import type { ClaudeUserBlock } from "./spawn.js";

export const CONTINUE_SENTENCE = "Continue exactly from the end of <previous-assistant-output>; do not repeat any of it.";

function renderMessage(message: LLMMessage): string {
  return message.role === "assistant"
    ? `<previous-assistant-output>${message.content}</previous-assistant-output>`
    : message.content;
}

/** True when the message before the final user message is an assistant message. */
function continuesAssistant(rest: ReadonlyArray<LLMMessage>): boolean {
  const last = rest.at(-1);
  const beforeLast = rest.at(-2);
  return last?.role === "user" && beforeLast?.role === "assistant";
}

export function toClaudePrompt(
  messages: ReadonlyArray<LLMMessage>,
  images: ReadonlyArray<ImageContent> = [],
): { systemPrompt: string; userContent: ClaudeUserBlock[] } {
  const systemPrompt = messages.filter((message) => message.role === "system").map((message) => message.content).join("\n\n");
  const rest = messages.filter((message) => message.role !== "system");
  if (rest.length === 0) throw new Error("toClaudePrompt: no user or assistant message to send.");
  const parts = rest.map(renderMessage);
  if (continuesAssistant(rest)) parts[parts.length - 1] = `${parts[parts.length - 1]}\n\n${CONTINUE_SENTENCE}`;
  const userContent: ClaudeUserBlock[] = [{ type: "text", text: parts.join("\n\n") }];
  for (const image of images) {
    userContent.push({ type: "image", source: { type: "base64", media_type: image.mimeType, data: image.data } });
  }
  return { systemPrompt, userContent };
}
