#!/usr/bin/env node
// FAKE `claude` for testing spike.mjs plumbing only. Not a model. Not product code.
// Usage: CLAUDE_BIN="node fake-claude.mjs" node spike.mjs
// FAKE_REJECT_FLAG=--setting-sources makes it fail like an unknown option (tests the retry path).
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';

const argv = process.argv.slice(2);
const reject = process.env.FAKE_REJECT_FLAG;
if (reject && argv.includes(reject)) { process.stderr.write(`error: unknown option '${reject}'\n`); process.exit(1); }
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const sessionId = randomUUID();
const out = (o) => process.stdout.write(JSON.stringify({ ...o, session_id: sessionId }) + '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let mcpUrl = null;
const cfgArg = opt('--mcp-config');
if (cfgArg) {
  const cfg = JSON.parse(cfgArg.trim().startsWith('{') ? cfgArg : fs.readFileSync(cfgArg, 'utf8'));
  mcpUrl = cfg.mcpServers?.inkos?.url;
}
const system = opt('--system-prompt') || '';
const model = opt('--model');

// read input
let userText = ''; let hasImage = false; let hasAssistantLine = false;
if (opt('--input-format') === 'stream-json') {
  const raw = fs.readFileSync(0, 'utf8');
  for (const line of raw.split('\n').filter((l) => l.trim())) {
    const m = JSON.parse(line);
    if (m.type === 'assistant') hasAssistantLine = true;
    for (const b of m.message?.content || []) { if (b.type === 'text') userText += b.text + '\n'; if (b.type === 'image') hasImage = true; }
  }
} else userText = argv[argv.indexOf('-p') + 1] || '';

// MCP client
let sid = null; let rpcId = 0; let listChanged = false;
async function rpc(method, params, notify = false) {
  const body = { jsonrpc: '2.0', method, ...(params ? { params } : {}), ...(notify ? {} : { id: ++rpcId }) };
  const res = await fetch(mcpUrl, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(sid ? { 'mcp-session-id': sid, 'mcp-protocol-version': '2025-06-18' } : {}) }, body: JSON.stringify(body) });
  if (res.headers.get('mcp-session-id')) sid = res.headers.get('mcp-session-id');
  if (notify) return null;
  const j = await res.json();
  if (j.error) throw new Error(JSON.stringify(j.error));
  return j.result;
}
async function openSse() {
  const ac = new AbortController();
  const res = await fetch(mcpUrl, { headers: { accept: 'text/event-stream', 'mcp-session-id': sid }, signal: ac.signal });
  (async () => {
    const dec = new TextDecoder(); let buf = '';
    try {
      for await (const c of res.body) {
        buf += dec.decode(c);
        let i; while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
          if (data && JSON.parse(data).method === 'notifications/tools/list_changed') listChanged = true;
        }
      }
    } catch {}
  })();
  return ac;
}

let tools = [];
let sse;
const usage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
let turns = 0;
function assistantMsg(blocks, stop = 'tool_use') {
  const id = 'msg_fake_' + randomUUID().slice(0, 8); turns++;
  const u = { input_tokens: 5, output_tokens: 20, cache_creation_input_tokens: 3000, cache_read_input_tokens: 10000 };
  for (const k in u) usage[k] += u[k];
  // real CLI emits one assistant event per content block, same message.id
  for (const b of blocks) out({ type: 'assistant', message: { id, type: 'message', role: 'assistant', model, content: [b], stop_reason: b === blocks.at(-1) ? stop : null, usage: u }, parent_tool_use_id: null });
  return id;
}
async function callTools(calls) {
  const blocks = calls.map(([name, input]) => ({ type: 'tool_use', id: 'toolu_' + randomUUID().slice(0, 8), name: `mcp__inkos__${name}`, input }));
  assistantMsg(blocks);
  const results = await Promise.all(calls.map(([name, input]) => rpc('tools/call', { name, arguments: input })));
  results.forEach((r, i) => out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: blocks[i].id, content: r.content, is_error: !!r.isError }] }, parent_tool_use_id: null }));
  return results;
}

const t0 = Date.now();
if (mcpUrl) {
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'fake-claude', version: '0' } });
  await rpc('notifications/initialized', null, true);
  sse = await openSse();
  tools = (await rpc('tools/list')).tools;
}
out({ type: 'system', subtype: 'init', cwd: process.cwd(), tools: tools.map((t) => `mcp__inkos__${t.name}`), mcp_servers: mcpUrl ? [{ name: 'inkos', status: 'connected' }] : [], model, permissionMode: 'default', slash_commands: [], apiKeySource: 'none' });

const has = (n) => tools.some((t) => t.name === n);
let resultText = 'done';
if (has('record_note') && /THREE/i.test(userText)) {
  await callTools([['record_note', { code: 'N1', text: 'a' }], ['record_note', { code: 'N2', text: 'b' }], ['record_note', { code: 'N3', text: 'c' }]]);
} else if (has('record_note')) {
  await callTools([['record_note', { code: 'X1', text: 'first' }]]);
  await sleep(100);
  if (listChanged) tools = (await rpc('tools/list')).tools;
  await callTools([['record_note', { code: 'X2', text: 'second' }]]); // deliberately try the removed tool
}
if (has('inspect_region')) await callTools([['inspect_region', {}]]);
if (has('submit_answer')) {
  let answer = /'hello'/.test(userText) ? 'hello' : hasImage ? 'red' : has('inspect_region') ? 'blue' : /French/.test(system) ? 'Bonjour !' : 'done';
  const en = tools.find((t) => t.name === 'submit_answer').inputSchema.properties.answer.enum;
  if (en) answer = en[0];
  let [r] = await callTools([['submit_answer', { answer }]]);
  if (r.isError) [r] = await callTools([['submit_answer', { answer: answer.toUpperCase() }]]);
  resultText = `Submitted ${answer}.`;
  assistantMsg([{ type: 'text', text: resultText }], 'end_turn');
} else {
  const max = Number(process.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS || 0);
  resultText = hasAssistantLine ? ' Elias, who counted ships.' : max ? 'Once upon a time '.repeat(60) : 'a lighthouse keeper named Elias.';
  assistantMsg([{ type: 'text', text: resultText }], max ? 'max_tokens' : 'end_turn');
}
sse?.abort();
if (mcpUrl && sid) await fetch(mcpUrl, { method: 'DELETE', headers: { 'mcp-session-id': sid } }).catch(() => {});
out({ type: 'result', subtype: 'success', is_error: false, duration_ms: Date.now() - t0, duration_api_ms: 1, num_turns: turns, result: resultText, total_cost_usd: 0.0123, usage, modelUsage: { [model]: { inputTokens: usage.input_tokens } }, permission_denials: [] });
