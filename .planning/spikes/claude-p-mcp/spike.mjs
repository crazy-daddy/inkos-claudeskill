#!/usr/bin/env node
// THROWAWAY SPIKE. Not product code. Drives `claude -p` (stream-json) as a model
// with tools served by a hand-written local MCP server (Streamable HTTP).
// Usage: node spike.mjs [e1 e2 ...]   env: CLAUDE_BIN, SPIKE_MODEL (default sonnet)
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MODEL = process.env.SPIKE_MODEL || 'sonnet';
const TIMEOUT_MS = Number(process.env.SPIKE_TIMEOUT_MS || 180000);
const T0 = Date.now();
const now = () => Date.now() - T0;
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const OUT = path.join(HERE, 'out', stamp);
fs.mkdirSync(OUT, { recursive: true });
const LOG = fs.createWriteStream(path.join(OUT, 'log.jsonl'));
function log(exp, kind, data) {
  LOG.write(JSON.stringify({ t: now(), exp, kind, ...data }) + '\n');
}
const DEFAULT_SYS = 'You are a test model inside a harness. Use the provided tools exactly as instructed. Be brief.';

// ---------- tiny PNG encoder ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function solidPng(w, h, [r, g, b]) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; // 8-bit RGB
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const o = y * (w * 3 + 1); raw[o] = 0;
    for (let x = 0; x < w; x++) { raw[o + 1 + x * 3] = r; raw[o + 2 + x * 3] = g; raw[o + 3 + x * 3] = b; }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
}
const RED_PNG = solidPng(64, 64, [255, 0, 0]);
const BLUE_PNG = solidPng(64, 64, [0, 0, 255]);

// ---------- MCP server (Streamable HTTP, JSON responses + optional GET SSE) ----------
const SUBMIT_STR = {
  name: 'submit_answer', description: 'Submit the final answer.',
  inputSchema: { type: 'object', properties: { answer: { type: 'string' } }, required: ['answer'], additionalProperties: false },
};
const RECORD_NOTE = {
  name: 'record_note', description: 'Record a short note with a code.',
  inputSchema: { type: 'object', properties: { code: { type: 'string' }, text: { type: 'string' } }, required: ['code', 'text'], additionalProperties: false },
};
const INSPECT = {
  name: 'inspect_region', description: 'Return a cropped image region for inspection.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
};
const textResult = (text, isError = false) => ({ content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) });

async function startMcp(exp, spec) {
  const token = randomBytes(12).toString('hex');
  const mcpPath = `/mcp/${token}`;
  const st = { exp, tools: [...spec.tools], calls: [], requests: [], sse: [], sessionId: null, getOpened: false, listCount: 0, pushes: [] };
  const server = http.createServer((req, res) => {
    const t = now();
    const u = new URL(req.url, 'http://x');
    const sidIn = req.headers['mcp-session-id'] || null;
    if (u.pathname !== mcpPath) { log(exp, 'http_404', { method: req.method, url: req.url }); res.writeHead(404).end(); return; }
    if (req.method === 'GET') {
      st.getOpened = true;
      log(exp, 'mcp_get_sse_open', { sid: sidIn, accept: req.headers.accept, headers: req.headers });
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', ...(st.sessionId ? { 'mcp-session-id': st.sessionId } : {}) });
      res.write(': open\n\n');
      st.sse.push(res);
      req.on('close', () => { st.sse = st.sse.filter((r) => r !== res); log(exp, 'mcp_get_sse_closed', {}); });
      return;
    }
    if (req.method === 'DELETE') { log(exp, 'mcp_delete', { sid: sidIn }); res.writeHead(200).end(); return; }
    if (req.method !== 'POST') { log(exp, 'http_405', { method: req.method }); res.writeHead(405).end(); return; }
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', async () => {
      let msg;
      try { msg = JSON.parse(body); } catch { res.writeHead(400).end(); log(exp, 'mcp_bad_json', { body }); return; }
      const msgs = Array.isArray(msg) ? msg : [msg];
      const out = [];
      const after = [];
      for (const m of msgs) {
        const rec = { t, method: m.method ?? '(response)', id: m.id, sid: sidIn, protoHeader: req.headers['mcp-protocol-version'] || null };
        if (m.method === 'tools/call') { rec.tool = m.params?.name; rec.args = m.params?.arguments; }
        st.requests.push(rec);
        log(exp, 'mcp_request', { ...rec, params: m.method === 'tools/call' ? undefined : m.params, accept: req.headers.accept });
        if (m.id === undefined || m.method === undefined) continue; // notification or client response
        let result, error;
        try {
          if (m.method === 'initialize') {
            st.sessionId = st.sessionId || randomUUID();
            result = { protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: { listChanged: true } }, serverInfo: { name: 'inkos-spike', version: '0.0.0' } };
          } else if (m.method === 'ping') result = {};
          else if (m.method === 'tools/list') { st.listCount++; result = { tools: st.tools }; }
          else if (m.method === 'tools/call') {
            const name = m.params?.name; const args = m.params?.arguments || {};
            const call = { t, n: st.calls.length + 1, name, args };
            st.calls.push(call);
            if (!st.tools.some((x) => x.name === name)) result = textResult(JSON.stringify({ code: 'UNKNOWN_TOOL', tool: name }), true);
            else result = await spec.onCall(call, st, (fn) => after.push(fn));
            call.isError = !!result.isError;
            log(exp, 'mcp_tool_result', { name, n: call.n, result: summarizeContent(result) });
          } else error = { code: -32601, message: `Method not found: ${m.method}` };
        } catch (e) { error = { code: -32603, message: String(e) }; }
        out.push({ jsonrpc: '2.0', id: m.id, ...(error ? { error } : { result }) });
      }
      const headers = { 'content-type': 'application/json' };
      if (st.sessionId) headers['mcp-session-id'] = st.sessionId;
      if (!out.length) res.writeHead(202, headers).end();
      else res.writeHead(200, headers).end(JSON.stringify(Array.isArray(msg) ? out : out[0]));
      for (const fn of after) setTimeout(fn, 20);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}${mcpPath}`;
  st.url = url;
  st.push = (method, params) => {
    const payload = JSON.stringify({ jsonrpc: '2.0', method, ...(params ? { params } : {}) });
    const delivered = st.sse.length;
    for (const r of st.sse) r.write(`event: message\ndata: ${payload}\n\n`);
    st.pushes.push({ t: now(), method, deliveredTo: delivered });
    log(exp, 'mcp_push', { method, deliveredTo: delivered });
  };
  st.close = () => new Promise((r) => { for (const s of st.sse) s.end(); server.closeAllConnections?.(); server.close(() => r()); });
  log(exp, 'mcp_listen', { url });
  return st;
}
function summarizeContent(result) {
  return (result.content || []).map((c) => (c.type === 'image' ? { type: 'image', mimeType: c.mimeType, bytes: c.data.length } : c)).concat(result.isError ? [{ isError: true }] : []);
}

// ---------- spawning claude ----------
function splitCmd(s) {
  const out = []; let cur = ''; let q = null; let has = false;
  for (const ch of s) {
    if (q) { if (ch === q) q = null; else cur += ch; }
    else if (ch === '"' || ch === "'") { q = ch; has = true; }
    else if (/\s/.test(ch)) { if (cur || has) out.push(cur); cur = ''; has = false; }
    else cur += ch;
  }
  if (cur || has) out.push(cur);
  return out;
}
let BIN_CACHE;
function resolveBin() {
  if (BIN_CACHE) return BIN_CACHE;
  // child cwd is a temp dir, so make relative file args (e.g. "node fake-claude.mjs") absolute
  const toks = splitCmd(process.env.CLAUDE_BIN || 'claude').map((t, i) => (i > 0 && !path.isAbsolute(t) && fs.existsSync(path.resolve(t)) ? path.resolve(t) : t));
  let r = { cmd: toks[0], pre: toks.slice(1), shell: false, note: 'as given' };
  if (process.platform === 'win32' && !/\.(exe|cmd|bat)$/i.test(toks[0]) && !/^node$/i.test(toks[0])) {
    try {
      const hits = execFileSync('where', [toks[0]], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean);
      const exe = hits.find((h) => /\.exe$/i.test(h));
      const cmdf = hits.find((h) => /\.cmd$/i.test(h));
      if (exe) r = { ...r, cmd: exe, note: 'where -> exe' };
      else if (cmdf) {
        const txt = fs.readFileSync(cmdf, 'utf8');
        const m = txt.match(/%~?dp0%?\\([^"\s]*?\.(?:m?js))/i);
        const js = m && path.join(path.dirname(cmdf), m[1]);
        if (js && fs.existsSync(js)) r = { ...r, cmd: process.execPath, pre: [js, ...r.pre], note: 'cmd shim -> node ' + js };
        else r = { ...r, cmd: cmdf, shell: true, note: 'cmd shim via shell' };
      }
    } catch { r.shell = true; r.note = 'where failed, using shell'; }
  } else if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(toks[0])) r.shell = true;
  return (BIN_CACHE = r);
}
const winQuote = (a) => (a === '' ? '""' : /[\s"&|<>^()%!]/.test(a) ? '"' + a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1') + '"' : a);

const DROPPABLE = ['--setting-sources', '--disable-slash-commands', '--input-format'];
function buildArgs(run, mcp, dropped) {
  const a = ['-p'];
  const stdinMode = !dropped.includes('--input-format');
  if (!stdinMode) a.push(run.fallbackText);
  a.push('--output-format', 'stream-json', '--verbose');
  if (stdinMode) a.push('--input-format', 'stream-json');
  a.push('--model', MODEL, '--system-prompt', run.system || DEFAULT_SYS, '--tools', '', '--strict-mcp-config');
  if (mcp) {
    const cfg = JSON.stringify({ mcpServers: { inkos: { type: 'http', url: mcp.url } } });
    const b = resolveBin();
    if (b.shell) { const f = path.join(OUT, `${run.id}-mcp.json`); fs.writeFileSync(f, cfg); a.push('--mcp-config', f); }
    else a.push('--mcp-config', cfg);
    a.push('--allowedTools', mcp.tools.map((t) => `mcp__inkos__${t.name}`).join(','));
  }
  if (!dropped.includes('--setting-sources')) a.push('--setting-sources', '');
  if (!dropped.includes('--disable-slash-commands')) a.push('--disable-slash-commands');
  a.push('--no-session-persistence');
  return { args: a, stdinMode };
}

function runChild(run, mcp, dropped) {
  return new Promise((resolve) => {
    const { args, stdinMode } = buildArgs(run, mcp, dropped);
    const bin = resolveBin();
    const env = { ...process.env, ...(run.env || {}) };
    for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL']) delete env[k];
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'spike-cwd-'));
    const full = [...bin.pre, ...args];
    const t0 = now();
    const r = { t0, events: [], stderr: '', exit: null, signal: null, timedOut: false, dropped: [...dropped], stdinMode, args: full, bin };
    log(run.id, 'spawn', { cmd: bin.cmd, args: full.map((x) => (x.length > 300 ? x.slice(0, 300) + '...' : x)), shell: bin.shell, binNote: bin.note, envOverrides: run.env || {}, cwd });
    let child;
    try {
      child = bin.shell
        ? spawn([winQuote(bin.cmd), ...full.map(winQuote)].join(' '), { cwd, env, shell: true, windowsHide: true })
        : spawn(bin.cmd, full, { cwd, env, windowsHide: true });
    } catch (e) { r.spawnError = String(e); log(run.id, 'spawn_error', { error: r.spawnError }); return resolve(r); }
    const timer = setTimeout(() => {
      r.timedOut = true; log(run.id, 'timeout', {});
      if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F']); } catch {} } else child.kill('SIGKILL');
    }, TIMEOUT_MS);
    let buf = '';
    child.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        let ev; try { ev = JSON.parse(line); } catch { ev = { _raw: line }; }
        const e = { t: now(), ev };
        r.events.push(e);
        log(run.id, 'stdout', { ev });
      }
    });
    child.stderr.on('data', (d) => { r.stderr += d; log(run.id, 'stderr', { text: String(d) }); });
    child.on('error', (e) => { r.spawnError = String(e); log(run.id, 'spawn_error', { error: String(e) }); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (buf.trim()) { let ev; try { ev = JSON.parse(buf); } catch { ev = { _raw: buf }; } r.events.push({ t: now(), ev }); log(run.id, 'stdout', { ev }); }
      r.exit = code; r.signal = signal; r.t1 = now();
      log(run.id, 'exit', { code, signal, ms: r.t1 - t0 });
      resolve(r);
    });
    child.stdin.on('error', (e) => log(run.id, 'stdin_error', { error: String(e) }));
    if (stdinMode) {
      for (const line of run.stdinLines) { child.stdin.write(JSON.stringify(line) + '\n'); log(run.id, 'stdin', { line: redactImages(line) }); }
    }
    child.stdin.end();
  });
}
function redactImages(x) {
  return JSON.parse(JSON.stringify(x, (k, v) => (k === 'data' && typeof v === 'string' && v.length > 200 ? `<base64 ${v.length} chars>` : v)));
}

async function execRun(run) {
  let mcp = null;
  try {
    if (run.tools) mcp = await startMcp(run.id, { tools: run.tools, onCall: run.onCall || (() => textResult('ok')) });
    let r = await runChild(run, mcp, []);
    if (r.exit !== 0 && /unknown option|unrecognized|unknown argument|invalid option|error: option/i.test(r.stderr)) {
      let drop = DROPPABLE.filter((f) => r.stderr.includes(f));
      if (!drop.length) drop = [...DROPPABLE];
      log(run.id, 'retry_dropping', { drop });
      if (mcp) { await mcp.close(); mcp = await startMcp(run.id, { tools: run.tools, onCall: run.onCall || (() => textResult('ok')) }); }
      const first = r;
      r = await runChild(run, mcp, drop);
      r.firstAttempt = { exit: first.exit, stderr: first.stderr.slice(0, 2000) };
    }
    r.mcp = mcp;
    return r;
  } catch (e) {
    log(run.id, 'run_error', { error: String(e?.stack || e) });
    return { error: String(e?.stack || e), events: [], stderr: '', mcp };
  } finally { if (mcp) await mcp.close().catch(() => {}); }
}

// ---------- experiments ----------
const userLine = (content) => ({ type: 'user', message: { role: 'user', content } });
const txt = (text) => ({ type: 'text', text });
const simple = (id, prompt, extra = {}) => ({ id, fallbackText: prompt, stdinLines: [userLine([txt(prompt)])], ...extra });

const EXPERIMENTS = {
  e1: () => [simple('e1', "Call submit_answer with answer 'hello'.", { tools: [SUBMIT_STR] })],
  e2: () => [simple('e2', "Call submit_answer with answer 'hello'. If the tool returns an error, fix the problem and call it again.", {
    tools: [SUBMIT_STR],
    onCall: (c) => (c.n === 1
      ? textResult(JSON.stringify({ code: 'WORKER_SCHEMA_INVALID', issues: [{ path: ['answer'], message: "must be uppercase: send 'HELLO'" }] }), true)
      : textResult('accepted')),
  })],
  e3: () => [simple('e3', "Step 1: in ONE single response, call record_note THREE times in parallel (codes N1, N2, N3, each with a one-word text). Step 2: only after you have received all three results, in a later response, call submit_answer with answer 'done'.", {
    tools: [RECORD_NOTE, SUBMIT_STR],
    onCall: (c) => textResult(c.name === 'record_note' ? `noted ${c.args?.code}` : 'accepted'),
  })],
  e4: () => [simple('e4', "Step 1: call record_note with code 'X1' and text 'first'. Step 2: after it returns, call record_note again with code 'X2' and text 'second'. Step 3: call submit_answer. For the answer use the word 'apple', unless the submit_answer tool schema restricts the allowed values, in which case pick one of the allowed values. If a tool is unavailable, skip that step.", {
    tools: [RECORD_NOTE, SUBMIT_STR],
    onCall: (c, st, after) => {
      if (c.name === 'record_note' && !st.changed) {
        st.changed = true;
        st.tools = [{ ...SUBMIT_STR, description: 'Submit the final answer. Allowed values: A or B.', inputSchema: { type: 'object', properties: { answer: { type: 'string', enum: ['A', 'B'] } }, required: ['answer'], additionalProperties: false } }];
        log('e4', 'tools_changed', { tools: st.tools.map((x) => x.name) });
        after(() => st.push('notifications/tools/list_changed'));
        return textResult('noted X1');
      }
      if (c.name === 'submit_answer' && st.changed && !['A', 'B'].includes(c.args?.answer)) return textResult(JSON.stringify({ code: 'WORKER_SCHEMA_INVALID', issues: [{ path: ['answer'], message: 'must be one of A, B' }] }), true);
      return textResult('accepted');
    },
  })],
  e5: () => [{
    id: 'e5', tools: [SUBMIT_STR],
    fallbackText: '(image cannot be sent without stream-json input) What colour is the image? Call submit_answer with the colour.',
    stdinLines: [userLine([{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: RED_PNG } }, txt('What colour is the image? Call submit_answer with the colour.')])],
  }],
  e6: () => [simple('e6', 'Call inspect_region, then submit_answer with the colour you saw.', {
    tools: [INSPECT, SUBMIT_STR],
    onCall: (c) => (c.name === 'inspect_region' ? { content: [{ type: 'text', text: 'crop' }, { type: 'image', data: BLUE_PNG, mimeType: 'image/png' }] } : textResult('accepted')),
  })],
  e7: () => [simple('e7', 'Write a 2000-word story.', { env: { CLAUDE_CODE_MAX_OUTPUT_TOKENS: '300' } })],
  e8: () => {
    const partial = 'Once upon a time, in a village by the sea, there lived a lighthouse keeper named';
    return [
      { id: 'e8a', fallbackText: `Write one short sentence. Begin with: ${partial}`, stdinLines: [
        userLine([txt('Write a two-sentence story opening.')]),
        { type: 'assistant', message: { role: 'assistant', content: [txt(partial)] } },
      ] },
      simple('e8b', `Continue exactly from where this text stops. Output only the continuation (one sentence), not the given text:\n\n${partial}`, { partial }),
    ];
  },
  e9: () => [simple('e9', 'Call submit_answer with a greeting.', { tools: [SUBMIT_STR], system: 'Always answer in French.' })],
};

// ---------- analysis ----------
const J = (x, n = 600) => { const s = JSON.stringify(x); return s && s.length > n ? s.slice(0, n) + '…' : s; };
function blocksOf(ev) { return (ev.message?.content || []).map((b) => (b.type === 'tool_use' ? `tool_use:${b.name.replace('mcp__inkos__', '')}(${J(b.input, 80)})` : b.type === 'text' ? `text(${b.text.length}ch)` : b.type === 'tool_result' ? `tool_result${b.is_error ? '[err]' : ''}` : b.type)); }
function analyze(run, r) {
  const L = [];
  const p = (s = '') => L.push(s);
  p(`### ${run.id}`);
  if (r.error) { p('Run error:'); p('```\n' + r.error + '\n```'); }
  if (r.spawnError) p(`Spawn error: \`${r.spawnError}\``);
  p(`- exit: ${r.exit} signal: ${r.signal} timedOut: ${!!r.timedOut} wall: ${r.t1 != null ? r.t1 - r.t0 : '?'} ms; bin: ${r.bin?.note}`);
  p(`- dropped flags: ${r.dropped?.length ? r.dropped.join(', ') : 'none'}; prompt via ${r.stdinMode ? 'stdin stream-json' : 'text arg'}`);
  if (r.firstAttempt) p(`- first attempt exit ${r.firstAttempt.exit}, stderr: \`${r.firstAttempt.stderr.replace(/\n/g, ' ').slice(0, 300)}\``);
  const evs = r.events || [];
  const types = {}; for (const { ev } of evs) { const k = ev.type + (ev.subtype ? ':' + ev.subtype : ''); types[k] = (types[k] || 0) + 1; }
  p(`- stdout event types: ${J(types)}`);
  const init = evs.find((e) => e.ev.type === 'system' && e.ev.subtype === 'init')?.ev;
  if (init) p(`- init: model=${init.model} apiKeySource=${init.apiKeySource} mcp_servers=${J(init.mcp_servers)} tools=${J(init.tools, 400)} slash_commands=${J(init.slash_commands, 200)}`);
  const asst = evs.filter((e) => e.ev.type === 'assistant');
  const ids = [...new Set(asst.map((e) => e.ev.message?.id))];
  p(`- assistant events: ${asst.length}; distinct message.id: ${ids.length}`);
  for (const id of ids) {
    const es = asst.filter((e) => e.ev.message?.id === id);
    p(`  - ${id}: ${es.length} event(s) at t=[${es.map((e) => e.t - r.t0).join(',')}] blocks=${J(es.map((e) => blocksOf(e.ev)), 500)} stop_reason=${J(es.map((e) => e.ev.message?.stop_reason))}`);
  }
  const userEvs = evs.filter((e) => e.ev.type === 'user');
  p(`- user (tool_result) events: ${userEvs.length}`);
  const res = evs.filter((e) => e.ev.type === 'result').pop()?.ev;
  if (res) {
    p(`- result: subtype=${res.subtype} is_error=${res.is_error} num_turns=${res.num_turns} duration_ms=${res.duration_ms} duration_api_ms=${res.duration_api_ms} total_cost_usd=${res.total_cost_usd} stop_reason=${res.stop_reason}`);
    p(`- result.usage: ${J(res.usage, 800)}`);
    if (res.modelUsage) p(`- result.modelUsage: ${J(res.modelUsage, 800)}`);
    p(`- result text (${(res.result || '').length}ch): ${J(res.result, 300)}`);
    const other = Object.keys(res).filter((k) => !['type', 'subtype', 'is_error', 'num_turns', 'duration_ms', 'duration_api_ms', 'total_cost_usd', 'usage', 'modelUsage', 'result', 'session_id', 'uuid', 'stop_reason'].includes(k));
    if (other.length) p(`- other result fields: ${J(Object.fromEntries(other.map((k) => [k, res[k]])), 500)}`);
  } else p('- NO result event');
  const mcp = r.mcp;
  if (mcp) {
    const byM = {}; for (const q of mcp.requests) byM[q.method] = (byM[q.method] || 0) + 1;
    p(`- MCP requests by method: ${J(byM)}; tools/list count: ${mcp.listCount}; GET SSE opened: ${mcp.getOpened}; pushes: ${J(mcp.pushes)}`);
    const init2 = mcp.requests.filter((q) => q.method !== 'initialize');
    p(`- session id issued: ${mcp.sessionId}; non-initialize requests carrying it: ${init2.filter((q) => q.sid === mcp.sessionId).length}/${init2.length}; MCP-Protocol-Version header seen: ${J([...new Set(mcp.requests.map((q) => q.protoHeader))])}`);
    p(`- tool calls received: ${mcp.calls.length}`);
    for (const c of mcp.calls) p(`  - #${c.n} t=${c.t - r.t0} ${c.name} ${J(c.args, 200)}${c.isError ? ' -> isError' : ''}`);
    // ordering table
    const rows = [];
    for (const e of evs) {
      if (e.ev.type === 'assistant') rows.push([e.t, 'stdout assistant', `${e.ev.message?.id?.slice(-8)} ${blocksOf(e.ev).join(' ')}`]);
      else if (e.ev.type === 'user') rows.push([e.t, 'stdout user', blocksOf(e.ev).join(' ')]);
      else rows.push([e.t, 'stdout ' + e.ev.type + (e.ev.subtype ? ':' + e.ev.subtype : ''), '']);
    }
    for (const q of mcp.requests) rows.push([q.t, 'MCP ' + q.method, q.tool ? `${q.tool} ${J(q.args, 80)}` : '']);
    for (const q of mcp.pushes) rows.push([q.t, 'MCP push', `${q.method} -> ${q.deliveredTo} stream(s)`]);
    rows.sort((a, b) => a[0] - b[0]);
    p('');
    p('| t (ms from spawn) | source | detail |');
    p('|---|---|---|');
    for (const [t, s, d] of rows) p(`| ${t - r.t0} | ${s} | ${String(d).replace(/\|/g, '\\|')} |`);
    p('');
  }
  if (run.analyze) { p('**Answers:**'); for (const s of run.analyze(r, { asst, ids, res, mcp, evs })) p(`- ${s}`); }
  if (r.stderr?.trim()) { p('stderr excerpt:'); p('```\n' + r.stderr.slice(0, 1500) + '\n```'); }
  if (!res) { p('last stdout lines:'); p('```\n' + evs.slice(-5).map((e) => J(e.ev, 800)).join('\n') + '\n```'); }
  return L.join('\n');
}
const submits = (mcp) => (mcp?.calls || []).filter((c) => c.name === 'submit_answer');
const lastAnswer = (mcp) => String(submits(mcp).pop()?.args?.answer ?? '');
const ANALYZERS = {
  e1: (r, { res, mcp }) => [
    `tool call reached host: ${submits(mcp).length > 0} (answer=${J(lastAnswer(mcp))})`,
    `OAuth without API key works: ${res ? !res.is_error : 'no result event'} (ANTHROPIC_API_KEY/AUTH_TOKEN/BASE_URL removed from child env)`,
    `cost fields: total_cost_usd=${res?.total_cost_usd} duration_ms=${res?.duration_ms} duration_api_ms=${res?.duration_api_ms}`,
  ],
  e2: (r, { asst, ids, mcp }) => [
    `submit calls: ${submits(mcp).length} (errors: ${submits(mcp).filter((c) => c.isError).length}); retried in same run: ${submits(mcp).length >= 2}`,
    `assistant events: ${asst.length} across ${ids.length} message ids`,
  ],
  e3: (r, { asst, ids, mcp }) => {
    const notes = (mcp?.calls || []).filter((c) => c.name === 'record_note');
    const sub = submits(mcp)[0];
    const out = [];
    const noteMsgIds = new Set(asst.filter((e) => (e.ev.message?.content || []).some((b) => b.type === 'tool_use' && b.name.endsWith('record_note'))).map((e) => e.ev.message.id));
    const noteEvs = asst.filter((e) => noteMsgIds.has(e.ev.message.id));
    out.push(`record_note calls received: ${notes.length}; they came in ${noteMsgIds.size} message id(s) and ${noteEvs.length} assistant stdout event(s) -> ${noteEvs.length > noteMsgIds.size ? 'one stdout event PER CONTENT BLOCK (same message.id repeated)' : 'one stdout event per message'}`);
    out.push(`record_note MCP call times (ms from spawn): ${notes.map((c) => c.t - r.t0).join(', ')} (spread ${notes.length ? notes.at(-1).t - notes[0].t : 0} ms -> ${notes.length > 1 && notes.at(-1).t - notes[0].t < 50 ? 'looks parallel' : 'looks sequential'})`);
    for (const c of notes) {
      const e = asst.find((x) => (x.ev.message?.content || []).some((b) => b.type === 'tool_use' && b.input?.code === c.args?.code));
      if (e) out.push(`stdout tool_use for ${c.args?.code} at ${e.t - r.t0} vs MCP call at ${c.t - r.t0}: stdout ${e.t <= c.t ? 'BEFORE' : 'AFTER'} MCP`);
    }
    if (sub && notes.length) {
      const last = notes.at(-1);
      const between = asst.filter((e) => e.t > last.t && e.t < sub.t);
      const newIdBetween = between.filter((e) => !noteMsgIds.has(e.ev.message?.id));
      out.push(`assistant stdout events between last record_note (${last.t - r.t0}) and submit (${sub.t - r.t0}): ${between.length} (with a new message.id: ${newIdBetween.length})`);
      if (!newIdBetween.length) out.push('NOTE: submit arrived with NO new-message assistant stdout boundary after the last record_note -> host cannot use stdout as the readback boundary');
      out.push(`submit in a different message.id than record_note: ${!!asst.find((e) => (e.ev.message?.content || []).some((b) => b.type === 'tool_use' && b.name.endsWith('submit_answer')) && !noteMsgIds.has(e.ev.message.id))}`);
    }
    return out;
  },
  e4: (r, { mcp }) => {
    const ch = mcp?.pushes?.[0];
    const lists = (mcp?.requests || []).filter((q) => q.method === 'tools/list');
    const after = (mcp?.calls || []).filter((c) => ch && c.t > ch.t);
    return [
      `client opened GET SSE stream: ${mcp?.getOpened}; list_changed delivered to ${ch?.deliveredTo ?? 'n/a'} stream(s)`,
      `tools/list requests: ${lists.length} at t=[${lists.map((q) => q.t - r.t0).join(',')}]; re-listed after push: ${!!(ch && lists.some((q) => q.t >= ch.t))}`,
      `calls after change: ${J(after.map((c) => [c.name, c.args, c.isError ? 'err' : 'ok']), 400)}`,
      `still tried removed record_note after change: ${after.some((c) => c.name === 'record_note')}`,
      `used new enum schema (answer in A/B): ${['A', 'B'].includes(lastAnswer(mcp))} (answers: ${J(submits(mcp).map((c) => c.args?.answer))})`,
    ];
  },
  e5: (r, { res, mcp }) => [`${r.stdinMode ? '' : 'IMAGE NOT SENT (input-format dropped) -- '}image accepted: ${!!res && !res.is_error}; answer=${J(lastAnswer(mcp))}; correct (red): ${/red|rouge/i.test(lastAnswer(mcp))}`],
  e6: (r, { mcp }) => [`inspect_region called: ${(mcp?.calls || []).some((c) => c.name === 'inspect_region')}; answer=${J(lastAnswer(mcp))}; saw tool-result image (blue): ${/blue/i.test(lastAnswer(mcp))}`],
  e7: (r, { asst, res }) => {
    const last = asst.at(-1)?.ev;
    const text = (last?.message?.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    return [
      `last assistant: stop_reason=${last?.message?.stop_reason} text length=${text.length} usage.output_tokens=${last?.message?.usage?.output_tokens} other keys=${J(Object.keys(last || {}))} error=${J(last?.error)} isApiErrorMessage=${last?.isApiErrorMessage}`,
      `last assistant text tail: ${J(text.slice(-200))}`,
      `result: subtype=${res?.subtype} is_error=${res?.is_error} stop_reason=${res?.stop_reason} result length=${res?.result?.length}`,
    ];
  },
  e8a: (r, { asst, res }) => [
    `assistant line in stdin accepted (exit 0, non-error result): ${r.exit === 0 && !!res && !res.is_error}`,
    `output text: ${J(asst.map((e) => (e.ev.message?.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('')).join(' | '), 400)}`,
    `continues the partial (does not start with "Once upon"): ${!!res?.result && !/^\s*Once upon/i.test(res.result)}`,
  ],
  e8b: (r, { res }) => [`result text: ${J(res?.result, 400)}`, `repeated the partial: ${/Once upon a time/i.test(res?.result || '')}`],
  e9: (r, { res, mcp }) => {
    const a = lastAnswer(mcp);
    const u = res?.usage || {};
    return [
      `answer=${J(a)}; looks French: ${/bonjour|salut|bonsoir|enchant/i.test(a)} -> --system-prompt honoured`,
      `fixed overhead estimate: input_tokens=${u.input_tokens} cache_creation_input_tokens=${u.cache_creation_input_tokens} cache_read_input_tokens=${u.cache_read_input_tokens} (sum over ${res?.num_turns} turn(s); ~sum/turns = ${res?.num_turns ? Math.round(((u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0)) / res.num_turns) : '?'} per call)`,
      `first assistant event usage (single call): ${J(r.events.find((e) => e.ev.type === 'assistant')?.ev.message?.usage, 400)}`,
    ];
  },
};

// ---------- main ----------
const want = process.argv.slice(2).filter((a) => /^e\d+$/.test(a));
const selected = Object.keys(EXPERIMENTS).filter((k) => !want.length || want.includes(k));
const sections = [`# claude -p + MCP spike summary\n\nrun: ${stamp}  model: ${MODEL}  bin: ${process.env.CLAUDE_BIN || 'claude'}  platform: ${process.platform}  node: ${process.version}\nlog: ${path.join(OUT, 'log.jsonl')}\n`];
for (const key of selected) {
  let runs = [];
  try { runs = EXPERIMENTS[key](); } catch (e) { sections.push(`### ${key}\nsetup error: ${e}`); continue; }
  for (const run of runs) {
    process.stderr.write(`[spike] ${run.id} ...\n`);
    run.analyze = ANALYZERS[run.id];
    let r;
    try { r = await execRun(run); } catch (e) { r = { error: String(e?.stack || e), events: [] }; }
    try { sections.push(analyze(run, r)); } catch (e) { sections.push(`### ${run.id}\nanalysis error: ${e?.stack || e}`); }
    process.stderr.write(`[spike] ${run.id} exit=${r.exit} events=${r.events?.length}\n`);
  }
}
const summary = sections.join('\n\n') + '\n';
fs.writeFileSync(path.join(OUT, 'summary.md'), summary);
await new Promise((r) => LOG.end(r));
process.stdout.write(summary);
process.stdout.write(`\n(summary written to ${path.join(OUT, 'summary.md')})\n`);
