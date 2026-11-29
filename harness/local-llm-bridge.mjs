#!/usr/bin/env node
// Local LLM bridge for Claude Code (MCP over stdio, no dependencies).
// Lets Claude hand bulk work to models you host yourself (Ollama, LM Studio,
// llama.cpp, vLLM - anything with an OpenAI-style /v1 API).
// Endpoints live in endpoints.json next to this file; it is re-read on every
// call, so you can add ports without restarting anything.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CONFIG = process.env.LOCAL_LLM_CONFIG || path.join(HERE, 'endpoints.json');
const TIMEOUT_MS = 45 * 60 * 1000; // reasoning models on "Extra High" can take 20+ min
const MAX_FILE_CHARS = 400_000;
const LIVE_LOG = process.env.LOCAL_LLM_LIVE_LOG || path.join(HERE, 'live.log');

const log = (...a) => process.stderr.write(a.join(' ') + '\n');

// ---- Safety guards (the bridge reads files and sends them to a model, and writes model output to disk) ----
// 1. Endpoints must be on this machine (loopback) unless you opt in with LOCAL_LLM_ALLOW_REMOTE=1, so a
//    prompt-injected "add endpoint" call cannot make the bridge ship your files or API key to another host.
// 2. File reads and writes are limited to allowed roots: the current working directory, the OS temp dir, and
//    anything listed in LOCAL_LLM_ROOTS (separated by ; on Windows, : elsewhere). Dotfiles / dot-directories
//    (.ssh, .aws, .env, .git, ...) are never read or overwritten.
const ALLOW_REMOTE = process.env.LOCAL_LLM_ALLOW_REMOTE === '1';
const ROOTS = [process.cwd(), os.tmpdir(), ...(process.env.LOCAL_LLM_ROOTS || '').split(path.delimiter).filter(Boolean)]
  .map((r) => path.resolve(r));

function isLoopbackUrl(u) {
  try {
    const h = new URL(u).hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return h === 'localhost' || h === '::1' || /^127\.\d+\.\d+\.\d+$/.test(h);
  } catch {
    return false;
  }
}
function assertEndpointAllowed(url) {
  if (!ALLOW_REMOTE && !isLoopbackUrl(url))
    throw new Error(`Refusing non-local endpoint ${url}. Set LOCAL_LLM_ALLOW_REMOTE=1 to allow remote hosts (your files and API key will be sent there).`);
}
// Real path of p: symlinks/junctions resolved and Windows 8.3 short names expanded. For a path that does not
// exist yet (a file about to be written) the nearest existing ancestor is resolved and the rest appended.
function canonical(p) {
  let cur = path.resolve(p);
  const tail = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(cur), ...tail.reverse());
    } catch {
      // Only step up to the parent when NOTHING exists at cur. If lstat finds an entry (e.g. a dangling
      // symlink/junction whose target is missing) the path is not safely resolvable: refuse it.
      let exists = true;
      try { fs.lstatSync(cur); } catch (e) { if (e.code === 'ENOENT') exists = false; }
      if (exists) throw new Error(`${cur} exists but cannot be resolved (dangling link?); refusing it.`);
      const parent = path.dirname(cur);
      if (parent === cur) return path.resolve(p);
      tail.push(path.basename(cur));
      cur = parent;
    }
  }
}
const fold = (s) => (process.platform === 'win32' ? s.toLowerCase() : s); // Windows paths are case-insensitive
const inside = (child, parent) => fold(child) === fold(parent) || fold(child).startsWith(fold(parent) + path.sep);
const REAL_ROOTS = ROOTS.map(canonical);
// The bridge must not be able to rewrite itself, its config (API keys, endpoint list) or its log.
const WRITE_DENY = [HERE, CONFIG, LIVE_LOG, fileURLToPath(import.meta.url)].map(canonical);

function assertPathAllowed(p, what, { write = false } = {}) {
  const real = canonical(p);
  const root = REAL_ROOTS.find((r) => inside(real, r));
  if (!root) throw new Error(`${what} ${real} is outside the allowed folders. Add its folder to LOCAL_LLM_ROOTS.`);
  const rel = path.relative(root, real).split(path.sep);
  // dot segments, plus anything that looks like a Windows 8.3 short name (NAME~1) or ends in a dot/space
  // Windows only: ':' after the drive prefix means an NTFS alternate data stream (file.txt:x, file::$DATA), and
  // CON/NUL/COM1... are device names. Neither is ever a legitimate file this bridge should read or write.
  const winOdd = (seg) => process.platform === 'win32' && (seg.includes(':') || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(seg));
  if (rel.some((seg) => (seg.startsWith('.') && seg !== '.' && seg !== '..') || /~\d/.test(seg) || /[. ]$/.test(seg) || winOdd(seg)))
    throw new Error(`${what} ${real} is a dotfile/dot-directory or has an ambiguous name, which this bridge never touches.`);
  if (write && WRITE_DENY.some((d) => inside(real, d)))
    throw new Error(`${what} ${real} is part of the bridge itself (script, config or log); writing it is refused.`);
  return real;
}

function loadConfig() {
  try {
    const cfg = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
    return { endpoints: Array.isArray(cfg.endpoints) ? cfg.endpoints : [] };
  } catch (e) {
    if (e.code !== 'ENOENT') log('config read failed:', e.message);
    return { endpoints: [] };
  }
}
function saveConfig(cfg) {
  const tmp = CONFIG + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n');
  fs.renameSync(tmp, CONFIG);
}
function findEndpoint(name) {
  const eps = loadConfig().endpoints.filter((e) => e.enabled !== false);
  if (!name) return eps[0];
  return eps.find((e) => e.name.toLowerCase() === String(name).toLowerCase());
}
function headers(ep) {
  const h = { 'Content-Type': 'application/json' };
  if (ep.apiKey) h.Authorization = `Bearer ${ep.apiKey}`;
  return h;
}
async function http(url, opts = {}, timeout = TIMEOUT_MS) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, { ...opts, signal: ctl.signal });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
    return JSON.parse(text);
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(`timed out after ${timeout / 1000}s`);
    if (e.cause?.code === 'ECONNREFUSED' || /fetch failed/.test(e.message))
      throw new Error(`not reachable at ${url} (is the server running?)`);
    throw e;
  } finally {
    clearTimeout(t);
  }
}

// Find [_, path, body] file blocks in a reply. Accepts `FILE: path` before a fence, or a
// fence whose first line is a path comment (// path, # path, <!-- path -->). Last copy of a path wins.
export function extractFiles(answer) {
  const out = new Map();
  const norm = (raw) => {
    let p = raw.trim().replace(/^`+|`+$/g, '').replace(/\\/g, '/');
    if (/^[a-zA-Z]:\//.test(p) || p.startsWith('/')) {
      const m = p.match(/(?:^|\/)((?:src|public)\/.+)$/);
      p = m ? m[1] : p.split('/').pop();
    }
    return p.replace(/^\.?\/+/, '');
  };
  for (const m of answer.matchAll(/^[ \t>*#`]*FILE:[ \t]*([^\n]+?)[ \t]*\n+```[^\n]*\n([\s\S]*?)\n```/gm)) {
    const k = norm(m[1]);
    out.set(k, [m[0], k, m[2]]);
  }
  if (!out.size) {
    for (const m of answer.matchAll(/```[^\n]*\n[ \t]*(?:\/\/|#|<!--)[ \t]*((?:src\/|public\/)?[\w./-]+\.(?:js|mjs|glsl|json|html|css|md))[ \t]*(?:-->)?[^\n]*\n([\s\S]*?)\n```/g))
      out.set(m[1], [m[0], m[1], m[2]]);
  }
  return [...out.values()];
}

// POST a streaming chat completion and rebuild a non-streamed response object from the SSE chunks.
async function streamChat(url, hdrs, body) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    let res;
    try {
      res = await fetch(url, { method: 'POST', headers: hdrs, body: JSON.stringify(body), signal: ctl.signal });
    } catch (e) {
      if (e.name === 'AbortError') throw new Error(`timed out after ${TIMEOUT_MS / 1000}s`);
      const code = e.cause?.code || e.cause?.message || e.message;
      if (e.cause?.code === 'ECONNREFUSED') throw new Error(`not reachable at ${url} (is the server running?)`);
      throw new Error(`request failed: ${code}`);
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    let content = '', reasoning = '', finish = null, usage = null, model = null, buf = '';
    const dec = new TextDecoder();
    // Live log so a human can watch the model think and write: Get-Content live.log -Wait
    let mode = '';
    const live = (kind, text) => {
      try {
        if (kind !== mode) { mode = kind; fs.appendFileSync(LIVE_LOG, `\n\n──────── ${kind} ────────\n`); }
        fs.appendFileSync(LIVE_LOG, text);
      } catch { /* logging must never break a request */ }
    };
    try {
      const firstUser = body.messages.find((m) => m.role === 'user')?.content || '';
      fs.writeFileSync(LIVE_LOG, `════════ ${new Date().toLocaleTimeString()}  model=${body.model}  effort=${body.reasoning_effort || 'default'} ════════\nTASK: ${firstUser.split('\n===== ATTACHED')[0].slice(0, 1500)}\n`);
    } catch { /* ignore */ }
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') continue;
        let j;
        try { j = JSON.parse(payload); } catch { continue; }
        if (j.error) throw new Error(`server error mid-stream: ${JSON.stringify(j.error).slice(0, 300)}`);
        model = j.model || model;
        if (j.usage) usage = j.usage;
        const c = j.choices?.[0];
        if (!c) continue;
        if (c.delta?.reasoning_content) { reasoning += c.delta.reasoning_content; live('THINKING', c.delta.reasoning_content); }
        if (c.delta?.content) { content += c.delta.content; live('ANSWER', c.delta.content); }
        if (c.finish_reason) finish = c.finish_reason;
      }
    }
    return { model, usage, choices: [{ finish_reason: finish, message: { content, reasoning_content: reasoning || undefined } }] };
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(`timed out after ${TIMEOUT_MS / 1000}s`);
    throw e;
  } finally {
    clearTimeout(t);
  }
}

const TOOLS = [
  {
    name: 'list_local_models',
    description:
      'List the local LLM endpoints the user has configured and the models each one serves right now. Call this first to see what is reachable.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'add_local_endpoint',
    description:
      'Add or update a local LLM endpoint (OpenAI-compatible). Give a port for localhost, or a full baseUrl. Examples: Ollama port 11434, LM Studio port 1234, llama.cpp port 8080.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Short name, e.g. "lmstudio"' },
        port: { type: 'integer', description: 'Port on localhost; builds http://localhost:<port>/v1' },
        baseUrl: { type: 'string', description: 'Full base URL ending in /v1 (overrides port)' },
        defaultModel: { type: 'string', description: 'Model id to use when none is given' },
        apiKey: { type: 'string', description: 'Only if the server requires one' },
        enabled: { type: 'boolean' },
      },
      required: ['name'],
      additionalProperties: false,
    },
  },
  {
    name: 'remove_local_endpoint',
    description: 'Remove a configured local LLM endpoint by name.',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
      additionalProperties: false,
    },
  },
  {
    name: 'ask_local_model',
    description:
      'Send a task to a locally hosted model and get its answer back. To save tokens, pass file_paths: the files are read by this server, never by Claude, so only the short answer comes back. Good for bulk summarising, sorting, extracting and first drafts; check anything where correctness matters.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'The instruction for the local model' },
        file_paths: {
          type: 'array',
          items: { type: 'string' },
          description: 'Absolute paths of text files to include as context (read server-side)',
        },
        endpoint: { type: 'string', description: 'Endpoint name; defaults to the first enabled one' },
        model: { type: 'string', description: 'Model id; defaults to the endpoint defaultModel or the first it serves' },
        system: { type: 'string' },
        max_tokens: { type: 'integer', default: 1024 },
        temperature: { type: 'number', description: 'Omit to use the server/model recommended sampling (preferred for reasoning models)' },
        output_dir: {
          type: 'string',
          description:
            'Absolute directory. For multi-file replies: every fenced block preceded by a line "FILE: relative/path" is written to output_dir/relative/path. The full raw reply is also saved as output_dir/_raw_reply.md. Only a receipt comes back.',
        },
        reasoning_effort: {
          type: 'string',
          enum: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
          description: 'Thinking depth for reasoning models. Omit for the model default.',
        },
        output_path: {
          type: 'string',
          description:
            'Absolute path. If set, the reply is written to this file instead of being returned (code is taken from the fenced block if there is one), and only a short receipt comes back. Use for code the model writes, so it never passes through Claude.',
        },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
  },
];

async function listModels(ep) {
  const data = await http(`${ep.baseUrl.replace(/\/$/, '')}/models`, { headers: headers(ep) }, 5000);
  return (data.data || []).map((m) => m.id);
}

async function callTool(name, args = {}) {
  if (name === 'list_local_models') {
    const { endpoints } = loadConfig();
    if (!endpoints.length) return `No endpoints configured. Add one with add_local_endpoint or edit ${CONFIG}.`;
    const lines = await Promise.all(
      endpoints.map(async (ep) => {
        if (ep.enabled === false) return `- ${ep.name} (${ep.baseUrl}): disabled`;
        if (!ALLOW_REMOTE && !isLoopbackUrl(ep.baseUrl)) return `- ${ep.name} (${ep.baseUrl}): BLOCKED, not a local address (set LOCAL_LLM_ALLOW_REMOTE=1 to allow)`;
        try {
          const models = await listModels(ep);
          return `- ${ep.name} (${ep.baseUrl}): UP, models: ${models.join(', ') || '(none listed)'}`;
        } catch (e) {
          return `- ${ep.name} (${ep.baseUrl}): DOWN - ${e.message}`;
        }
      }),
    );
    return lines.join('\n');
  }

  if (name === 'add_local_endpoint') {
    const baseUrl = args.baseUrl || (args.port ? `http://localhost:${args.port}/v1` : null);
    const cfg = loadConfig();
    const i = cfg.endpoints.findIndex((e) => e.name.toLowerCase() === args.name.toLowerCase());
    const prev = i >= 0 ? cfg.endpoints[i] : {};
    if (!baseUrl && !prev.baseUrl) throw new Error('Give a port or a baseUrl.');
    const ep = { ...prev, name: args.name, baseUrl: baseUrl || prev.baseUrl };
    assertEndpointAllowed(ep.baseUrl);
    // A stored API key belongs to the old URL: never forward it to a different one.
    if (prev.baseUrl && ep.baseUrl !== prev.baseUrl && args.apiKey === undefined) delete ep.apiKey;
    for (const k of ['defaultModel', 'apiKey', 'enabled']) if (args[k] !== undefined) ep[k] = args[k];
    if (ep.enabled === undefined) ep.enabled = true;
    if (i >= 0) cfg.endpoints[i] = ep;
    else cfg.endpoints.push(ep);
    saveConfig(cfg);
    let status;
    try {
      status = `reachable, models: ${(await listModels(ep)).join(', ') || '(none listed)'}`;
    } catch (e) {
      status = `saved, but ${e.message}`;
    }
    return `Endpoint "${ep.name}" -> ${ep.baseUrl}: ${status}`;
  }

  if (name === 'remove_local_endpoint') {
    const cfg = loadConfig();
    const before = cfg.endpoints.length;
    cfg.endpoints = cfg.endpoints.filter((e) => e.name.toLowerCase() !== args.name.toLowerCase());
    if (cfg.endpoints.length === before) throw new Error(`No endpoint named "${args.name}".`);
    saveConfig(cfg);
    return `Removed "${args.name}".`;
  }

  if (name === 'ask_local_model') {
    let ep;
    let served = null;
    if (args.endpoint) {
      ep = findEndpoint(args.endpoint);
      if (!ep) throw new Error(`No enabled endpoint named "${args.endpoint}".`);
    } else {
      // No endpoint named: use the first enabled one that is actually up.
      const eps = loadConfig().endpoints.filter((e) => e.enabled !== false);
      if (!eps.length) throw new Error('No enabled endpoints configured.');
      const down = [];
      for (const e of eps) {
        if (!ALLOW_REMOTE && !isLoopbackUrl(e.baseUrl)) { down.push(`${e.name}: blocked, not a local address`); continue; }
        try {
          served = await listModels(e);
          ep = e;
          break;
        } catch (err) {
          down.push(`${e.name}: ${err.message}`);
        }
      }
      if (!ep) throw new Error(`No local endpoint is reachable.\n${down.join('\n')}`);
    }
    assertEndpointAllowed(ep.baseUrl);
    // Validate output targets before spending a (possibly 20-minute) model call on them.
    if (args.output_path) assertPathAllowed(args.output_path, 'output_path', { write: true });
    if (args.output_dir) assertPathAllowed(args.output_dir, 'output_dir', { write: true });
    let model = args.model || ep.defaultModel;
    if (!model) model = (served ?? (await listModels(ep)))[0];
    if (!model) throw new Error(`${ep.name} lists no models; pass model explicitly.`);

    let context = '';
    for (const p of args.file_paths || []) {
      let text = fs.readFileSync(assertPathAllowed(p, 'file_paths entry'), 'utf8');
      if (text.length > MAX_FILE_CHARS) text = text.slice(0, MAX_FILE_CHARS) + '\n[...truncated]';
      context += `\n\n===== ATTACHED (read-only context): ${p} =====\n${text}`;
    }
    const messages = [];
    if (args.system) messages.push({ role: 'system', content: args.system });
    messages.push({ role: 'user', content: args.prompt + context });

    const t0 = Date.now();
    // Streamed, so headers arrive at once: a non-streamed reply longer than 300 s trips
    // Node fetch's built-in headersTimeout and fails with a bare "fetch failed".
    const data = await streamChat(`${ep.baseUrl.replace(/\/$/, '')}/chat/completions`, headers(ep), {
      model,
      messages,
      max_tokens: args.max_tokens ?? 1024,
      ...(args.temperature !== undefined && { temperature: args.temperature }),
      ...(args.reasoning_effort && { reasoning_effort: args.reasoning_effort }),
      stream: true,
      stream_options: { include_usage: true },
    });
    let answer = data.choices?.[0]?.message?.content ?? '(empty reply)';
    answer = answer.replace(/<think>[\s\S]*?<\/think>\s*/g, '');
    const u = data.usage || {};
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    const finish = data.choices?.[0]?.finish_reason;
    const reasoning = data.choices?.[0]?.message?.reasoning_content;
    const thinkNote = reasoning ? `, thinking ~${Math.round(reasoning.length / 4)} tok` : '';
    const meta = `[local: ${ep.name}/${data.model || model}${args.reasoning_effort ? ` effort=${args.reasoning_effort}` : ''}, ${secs}s, in ${u.prompt_tokens ?? '?'} / out ${u.completion_tokens ?? '?'} tokens${thinkNote}, finish=${finish ?? '?'}]`;
    if ((args.output_path || args.output_dir) && !answer.trim())
      throw new Error(`model returned no answer text (finish=${finish}); it likely spent max_tokens on thinking. Raise max_tokens. ${meta}`);

    if (args.output_dir) {
      const root = assertPathAllowed(args.output_dir, 'output_dir', { write: true });
      fs.mkdirSync(root, { recursive: true });
      fs.writeFileSync(path.join(root, '_raw_reply.md'), answer);
      if (reasoning) fs.writeFileSync(path.join(root, '_thinking.md'), reasoning);
      const written = [];
      const rejected = [];
      for (const m of extractFiles(answer)) {
        const rel = m[1].replace(/^\.?\/+/, '');
        // Model-chosen paths get the full check too (dot segments, symlinks, bridge files), not just "inside root".
        let dest;
        try {
          dest = assertPathAllowed(path.resolve(root, rel), 'extracted file', { write: true });
          if (!inside(dest, root)) throw new Error('outside output_dir');
        } catch {
          rejected.push(rel);
          continue;
        }
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        try { assertPathAllowed(dest, 'extracted file', { write: true }); } catch { rejected.push(rel); continue; } // re-check after mkdir
        fs.writeFileSync(dest, m[2] + '\n');
        written.push(`${rel} (${m[2].split('\n').length} lines)`);
      }
      const warn = finish === 'length' ? '\nWARNING: hit max_tokens, output is truncated (last file may be incomplete or missing).' : '';
      return `Wrote ${written.length} files to ${root}:\n- ${written.join('\n- ') || '(none: no "FILE: path" + fenced block pairs found; see _raw_reply.md)'}${rejected.length ? `\nRejected paths outside output_dir: ${rejected.join(', ')}` : ''}${warn}\n${meta}`;
    }

    if (args.output_path) {
      // Take the largest fenced code block as the file body; anything outside it is the model's notes.
      const blocks = [...answer.matchAll(/```[^\n`]*\n([\s\S]*?)```/g)];
      let body = answer;
      let notes = '';
      if (blocks.length) {
        const best = blocks.reduce((a, b) => (b[1].length > a[1].length ? b : a));
        body = best[1];
        notes = answer.replace(best[0], '').trim();
      } else if (/```/.test(answer)) {
        notes = 'WARNING: unclosed code fence (reply probably cut off); wrote raw reply.';
      }
      const outFile = assertPathAllowed(args.output_path, 'output_path', { write: true });
      fs.mkdirSync(path.dirname(outFile), { recursive: true });
      assertPathAllowed(outFile, 'output_path', { write: true }); // re-check after mkdir
      fs.writeFileSync(outFile, body.endsWith('\n') ? body : body + '\n');
      const lines = body.split('\n').length;
      const warn = finish === 'length' ? '\nWARNING: hit max_tokens, output is truncated. Raise max_tokens or split the task.' : '';
      return `Wrote ${lines} lines to ${args.output_path}.${warn}${notes ? `\nModel notes: ${notes.slice(0, 800)}` : ''}\n${meta}`;
    }
    return `${answer}\n\n${meta}`;
  }

  throw new Error(`Unknown tool: ${name}`);
}

// ---- JSON-RPC over stdio (newline-delimited) ----
const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');

async function handle(msg) {
  const { id, method, params } = msg;
  const isRequest = id !== undefined && id !== null;
  try {
    let result;
    switch (method) {
      case 'initialize':
        result = {
          protocolVersion: params?.protocolVersion || '2025-06-18',
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'local-llm', version: '1.0.0' },
        };
        break;
      case 'ping':
        result = {};
        break;
      case 'tools/list':
        result = { tools: TOOLS };
        break;
      case 'tools/call':
        try {
          const text = await callTool(params?.name, params?.arguments || {});
          result = { content: [{ type: 'text', text }] };
        } catch (e) {
          result = { content: [{ type: 'text', text: `Error: ${e.message}` }], isError: true };
        }
        break;
      default:
        if (!isRequest) return; // notifications: no reply
        send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
        return;
    }
    if (isRequest) send({ jsonrpc: '2.0', id, result });
  } catch (e) {
    if (isRequest) send({ jsonrpc: '2.0', id, error: { code: -32603, message: e.message } });
  }
}

const rl = readline.createInterface({ input: process.stdin });
let pending = 0;
let closed = false;
rl.on('line', async (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    return;
  }
  pending++;
  await handle(msg);
  pending--;
  if (closed && pending === 0) process.exit(0);
});
rl.on('close', () => {
  closed = true;
  if (pending === 0) process.exit(0);
});
log('local-llm MCP server ready, config:', CONFIG);
