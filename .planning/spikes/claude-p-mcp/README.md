_THROWAWAY SPIKE. Not product code; no plan, no review. Keeping any of it is a new request._

# claude -p + MCP spike (THROWAWAY)

Throwaway experiment, not product code. It drives the real `claude` CLI (`claude -p`, stream-json in/out) as a model, with tools served by a hand-written local MCP server (Streamable HTTP on 127.0.0.1). It records how the CLI behaves: tool calls, retries, event granularity and ordering, tools/list_changed, images, output limits, prefill, system prompt and token overhead.

Run it from this folder with Node 22 (no npm install needed). `claude` must be logged in with a subscription (OAuth); ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN and ANTHROPIC_BASE_URL are removed from the child env.

    node spike.mjs            # all experiments (about 10 small calls on `sonnet`)
    node spike.mjs e1 e3      # just some of them

Env: `SPIKE_MODEL` (default `sonnet`), `CLAUDE_BIN` (default `claude`, may include args), `SPIKE_TIMEOUT_MS` (default 180000 per run).

Output goes to `out/<timestamp>/`: `log.jsonl` (every MCP request, stdout event, stderr chunk, with ms timestamps) and `summary.md` (per-experiment answers, plus an ordering table), which is also printed at the end. Send back the whole `out/<timestamp>/` folder.

`fake-claude.mjs` exists only to test the plumbing without a model: `CLAUDE_BIN="node fake-claude.mjs" node spike.mjs`. Its answers mean nothing.
