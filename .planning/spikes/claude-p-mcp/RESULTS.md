# Spike results (2026-12-08, operator's machine)

Windows 11, Node 24.21.0, Claude Code 2.1.326 (`claude.exe` on PATH), model `sonnet` (claude-sonnet-5-5), OAuth login, `ANTHROPIC_*` stripped. 10 runs, all completed; full log stayed on the operator's machine.

| # | Question | Observed |
| --- | --- | --- |
| e1 | MCP tool call reaches host; OAuth without key | Yes. `system:init` reports `apiKeySource=none`, MCP server `connected`. All listed flags accepted (none dropped). |
| e1 | Usage fields | `result.usage` {input, cache_creation_input, cache_read_input, output}, `total_cost_usd`, `modelUsage[model].contextWindow` (1,000,000 for sonnet), `maxOutputTokens` 128000. |
| e2 | Tool error → retry in same run | Yes, second call in a new response. |
| e3 | stdout granularity / order | One `assistant` stdout event **per content block**; blocks of one response share `message.id`. The `tool_use` stdout event arrives 4-15 ms **before** the matching MCP `tools/call`. "Parallel" calls are executed sequentially (~200-300 ms apart). Submit after a supporting call came in a new `message.id`. |
| e4 | `notifications/tools/list_changed` mid-run | Client opens GET SSE, receives the push, re-lists tools within ~4 ms, and uses the new schema (enum). The model still tried the removed tool once (server returned an error) before adapting. |
| e5 | Image in stream-json user input (`{type:image, source:{type:base64,...}}`) | Accepted and read correctly. |
| e6 | Image in MCP tool result (`{type:image, data, mimeType}`) | Seen correctly by the model. |
| e7 | Output limit (`CLAUDE_CODE_MAX_OUTPUT_TOKENS=300`) | CLI continues by itself for a few turns, then ends: exit 1, `result.is_error=true`, `result.api_error="max_output_tokens"`, `terminal_reason="api_error"`, last assistant event `error="max_output_tokens"`. |
| e8a | Assistant turn in stream-json input as prefill | Accepted but **not** honoured as prefill (model restarted). |
| e8b | Partial embedded in user message ("continue exactly from") | Works; continuation without repeating the partial. |
| e9 | `--system-prompt` honoured; fixed overhead | Honoured. Fixed overhead ~1.4k input tokens per call, cached (1h cache). Tiny call ≈ $0.004-0.008 list cost. |

Protocol notes: client sends `server/discover` before `initialize` and `MCP-Protocol-Version: 2026-07-28`; the hand-rolled server in `spike.mjs` handled it and everything else. Spike's e4 push timestamp is measured from script start, not spawn (reporting bug only).
