#!/usr/bin/env node
// A stand-in coding agent that speaks the Agent Client Protocol (wire version 1) over stdin and
// stdout. It exists so Okkutsu's ACP client, Unified Mode and their tests can be run without any
// vendor's agent, account or network. It is test equipment: it is never bundled in the app and
// never offered to a person as an agent.
//
// What it does is chosen by the first word of the prompt:
//   say <text>      streams <text> back in three pieces
//   think           a thought, then a reply
//   plan            a three-step plan that advances
//   edit <file>     asks permission, then really writes <file> under the session's folder
//   slow            streams until it is cancelled
//   image           says how many images came with the prompt, and their types and sizes
//   usage           reports context use
//   future          sends update kinds and notifications this client cannot know, then replies
//   crash           exits in the middle of the turn
//   refuse          fails the prompt without a word, as an agent that will not take it does
//   tease           reports its usage (which is no work on the turn), then fails the prompt
//   vanish          exits before it has said or done anything about the prompt
//   signout         fails the prompt because the sign-in is no longer valid
//   anything else   replies with the number of characters it was given
//
// A prompt that names a report file (OKKUTSU-REPORT-<task>-<word>.md, a name of its own for each
// attempt) is a task's brief from a run of several agents. The report is written under exactly
// the name the brief gives. What the stand-in then does is written in the brief itself, on a line that
// holds `FAKE:` (a test puts it in the task's requirements). Attempts are parted by `|` (the
// last one repeats); within an attempt, steps are parted by `;`:
//   write <file> <text>   writes <file> under the session's folder
//   status <word>         the report's STATUS (finished unless said)
//   verdict <word>        the report's VERDICT
//   noreport              writes no report
//   until <file>          says that it is at work, then stays at work until <file> is in the
//                         session's folder (at most a minute)
// Which attempt it is for a task in a folder is counted in the state folder.
//
// Environment: FAKE_ACP_AUTH=required makes session/new fail until `authenticate` is called;
// FAKE_ACP_STATE=<folder> (or the arguments `--state <folder>`) keeps sessions there so
// session/load can replay them; FAKE_ACP_PROTOCOL=<n> answers initialize with that protocol version.
//
// Files in the state folder let a test ask for a start that is different, without restarting
// whatever starts the agent: `fail-next-start` (the agent stops at once; the file is removed
// first, so the start after it is a normal one), `sign-in-expired` (the saved sign-in is
// refused for as long as the file is there), `no-images` (the agent says it takes no images,
// as FAKE_ACP_IMAGES=no does, for as long as the file is there) and `held-until` (holds a time
// in milliseconds: until then session/load is refused with "Invalid request", the way Grok Build
// refuses a conversation that a process of its own which is still ending has not let go of).
import { createInterface } from 'node:readline';
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';

const env = process.env;
const stateArg = process.argv.indexOf('--state');
const stateDir = env.FAKE_ACP_STATE || (stateArg > 0 ? process.argv[stateArg + 1] || '' : '');
const sessions = new Map();
const told = (name) => !!stateDir && existsSync(join(stateDir, name));
if (told('fail-next-start')) {
  rmSync(join(stateDir, 'fail-next-start'), { force: true });
  process.stderr.write('fake agent: told to stop at the start\n');
  process.exit(3);
}
let authenticated = env.FAKE_ACP_AUTH !== 'required' && !told('sign-in-expired');
let nextSession = 1;
let nextRequest = 1000;
const waiting = new Map();

const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
const reply = (id, result) => send({ id, result });
const fail = (id, code, message, data) => send({ id, error: { code, message, ...(data === undefined ? {} : { data }) } });
const update = (sessionId, u) => send({ method: 'session/update', params: { sessionId, update: u } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ask = (method, params) => new Promise((res) => { const id = 'a' + nextRequest++; waiting.set(id, res); send({ id, method, params }); });

const MODELS = [
  { group: 'fast', name: 'Fast', options: [{ value: 'fake-small', name: 'Fake Small' }] },
  { group: 'deep', name: 'Deep', options: [{ value: 'fake-large', name: 'Fake Large' }, { value: 'fake-huge', name: 'Fake Huge' }] },
];
const EFFORTS = { 'fake-small': ['low', 'medium'], 'fake-large': ['low', 'medium', 'high'], 'fake-huge': ['low', 'medium', 'high', 'xhigh'] };

function options(s) {
  const efforts = EFFORTS[s.model];
  if (!efforts.includes(s.effort)) s.effort = efforts[efforts.length - 1];
  return [
    { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: s.model, options: MODELS },
    { id: 'effort', name: 'Reasoning', category: 'thought_level', type: 'select', currentValue: s.effort,
      options: efforts.map((e) => ({ value: e, name: e[0].toUpperCase() + e.slice(1) })) },
    { id: 'web', name: 'Web search', category: 'other', type: 'boolean', currentValue: s.web },
  ];
}

function remember(s, u) {
  s.history.push(u);
  if (stateDir) { mkdirSync(stateDir, { recursive: true }); writeFileSync(join(stateDir, s.id + '.json'), JSON.stringify({ cwd: s.cwd, model: s.model, effort: s.effort, web: s.web, history: s.history })); }
}
function say(s, kind, text, messageId) { const u = { sessionUpdate: kind, content: { type: 'text', text }, ...(messageId ? { messageId } : {}) }; remember(s, u); update(s.id, u); }

async function prompt(id, p) {
  const s = sessions.get(p.sessionId);
  if (!s) return fail(id, -32602, 'Unknown session');
  const blocks = Array.isArray(p.prompt) ? p.prompt : [];
  const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  for (const b of blocks) remember(s, { sessionUpdate: 'user_message_chunk', content: b.type === 'image' ? { type: 'text', text: '[image]' } : b });
  const [word, ...rest] = text.trim().split(/\s+/);
  const arg = rest.join(' ');
  s.cancelled = false;
  s.turn++;
  const mid = `m${s.turn}`;
  const done = (stopReason = 'end_turn') => reply(id, { stopReason });

  // The name with an attempt's own word in it is the one to report under, wherever else the
  // text may mention a report file.
  const brief = /OKKUTSU-REPORT-(T\d{1,3})-[0-9a-f]{12}\.md/.exec(text) || /OKKUTSU-REPORT-(T\d{1,3})\.md/.exec(text);
  if (brief) {
    const task = brief[1];
    const line = (/FAKE:\s*(.+)$/m.exec(text) || [])[1] || 'status finished';
    let n = 0;
    if (stateDir) {
      const count = join(stateDir, 'brief-' + createHash('sha256').update(`${s.cwd}|${task}`).digest('hex').slice(0, 16));
      try { n = Number(readFileSync(count, 'utf8')) || 0; } catch { n = 0; }
      writeFileSync(count, String(n + 1));
    }
    const attempts = line.split('|').map((x) => x.trim());
    const steps = attempts[Math.min(n, attempts.length - 1)];
    let status = 'finished', verdict = '', report = true;
    const wrote = [];
    for (const step of steps.split(';').map((x) => x.trim()).filter(Boolean)) {
      const [w, ...r] = step.split(/\s+/);
      if (w === 'write' && r[0]) {
        const path = resolve(s.cwd, r[0]);
        if (!(path + sep).startsWith(resolve(s.cwd) + sep)) continue;
        writeFileSync(path, r.slice(1).join(' ') + '\n');
        wrote.push(r[0]);
      } else if (w === 'status') status = r[0] || status;
      else if (w === 'verdict') verdict = r[0] || '';
      else if (w === 'noreport') report = false;
      else if (w === 'until' && r[0]) {
        const path = resolve(s.cwd, r[0]);
        if (!(path + sep).startsWith(resolve(s.cwd) + sep)) continue;
        // As a real agent does, it shows that it has taken the turn before it goes quiet:
        // Okkutsu calls a task started only once its agent has shown that.
        say(s, 'agent_message_chunk', `Stand-in, ${task}: at work until ${r[0]} is here. `, mid);
        for (let left = 60000; left > 0 && !s.cancelled && !existsSync(path); left -= 100) await sleep(100);
      }
    }
    if (report) {
      writeFileSync(resolve(s.cwd, brief[0]), [`STATUS: ${status}`, ...(verdict ? [`VERDICT: ${verdict}`] : []), '', '## What I did',
        wrote.length ? `Wrote ${wrote.join(', ')}.` : 'Changed nothing.', ''].join('\n'));
    }
    say(s, 'agent_message_chunk', `Stand-in, ${task}, attempt ${n + 1}: ${steps}`, mid);
    return done();
  }

  if (word === 'say') {
    const t = arg || 'hello';
    const a = Math.ceil(t.length / 3), b = Math.ceil(t.length * 2 / 3);
    for (const piece of [t.slice(0, a), t.slice(a, b), t.slice(b)]) { if (piece) say(s, 'agent_message_chunk', piece, mid); await sleep(15); }
    return done();
  }
  if (word === 'think') {
    say(s, 'agent_thought_chunk', 'Considering the request.', mid + 't');
    say(s, 'agent_message_chunk', 'Done **thinking**.\n\n```sh\necho ok\n```\n', mid);
    return done();
  }
  if (word === 'plan') {
    const steps = ['Read the code', 'Make the change', 'Run the tests'];
    for (let i = 0; i <= steps.length; i++) {
      const u = { sessionUpdate: 'plan', entries: steps.map((c, j) => ({ content: c, priority: 'medium', status: j < i ? 'completed' : j === i ? 'in_progress' : 'pending' })) };
      remember(s, u); update(s.id, u); await sleep(15);
    }
    say(s, 'agent_message_chunk', 'Plan finished.', mid);
    return done();
  }
  if (word === 'edit') {
    const rel = arg || 'fake-edit.txt';
    const path = resolve(s.cwd, rel);
    if (!(path + sep).startsWith(resolve(s.cwd) + sep)) { say(s, 'agent_message_chunk', 'That file is outside the project.', mid); return done(); }
    const oldText = existsSync(path) ? readFileSync(path, 'utf8') : null;
    const newText = (oldText || '') + `edited by the fake agent, turn ${s.turn}\n`;
    const toolCallId = `t${s.turn}`;
    const call = { sessionUpdate: 'tool_call', toolCallId, title: `Edit ${rel}`, kind: 'edit', status: 'pending', locations: [{ path }],
      content: [{ type: 'diff', path, oldText, newText }] };
    remember(s, call); update(s.id, call);
    const r = await ask('session/request_permission', {
      sessionId: s.id, toolCall: { toolCallId, title: `Edit ${rel}`, kind: 'edit', status: 'pending', locations: [{ path }] },
      options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }, { optionId: 'always', name: 'Always allow edits', kind: 'allow_always' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }],
    });
    const outcome = r && r.result && r.result.outcome;
    if (!outcome || outcome.outcome === 'cancelled' || s.cancelled) {
      const u = { sessionUpdate: 'tool_call_update', toolCallId, status: 'failed' }; remember(s, u); update(s.id, u);
      return done('cancelled');
    }
    if (outcome.optionId === 'no') {
      const u = { sessionUpdate: 'tool_call_update', toolCallId, status: 'failed' }; remember(s, u); update(s.id, u);
      say(s, 'agent_message_chunk', `${rel} was not changed.`, mid);
      return done();
    }
    writeFileSync(path, newText);
    const u = { sessionUpdate: 'tool_call_update', toolCallId, status: 'completed' }; remember(s, u); update(s.id, u);
    say(s, 'agent_message_chunk', `Edited ${rel}.`, mid);
    return done();
  }
  if (word === 'slow') {
    for (let i = 0; i < 600 && !s.cancelled; i++) { say(s, 'agent_message_chunk', `tick ${i} `, mid); await sleep(50); }
    return done(s.cancelled ? 'cancelled' : 'end_turn');
  }
  if (word === 'image') {
    const images = blocks.filter((b) => b.type === 'image');
    const detail = images.map((b) => `${b.mimeType} ${Buffer.from(b.data || '', 'base64').length} bytes`).join(', ');
    say(s, 'agent_message_chunk', `Images received: ${images.length}${detail ? ' (' + detail + ')' : ''}.`, mid);
    return done();
  }
  if (word === 'usage') {
    update(s.id, { sessionUpdate: 'usage_update', used: 12000, size: 200000, cost: { amount: 0.25, currency: 'USD' } });
    say(s, 'agent_message_chunk', 'Usage reported.', mid);
    return done();
  }
  if (word === 'future') {
    update(s.id, { sessionUpdate: 'kind_from_the_future', anything: { goes: true } });
    send({ method: '_fake/announcement', params: { text: 'ignore me' } });
    send({ id: 'x' + nextRequest++, method: '_fake/unknown_request', params: {} });
    say(s, 'agent_message_chunk', 'Still here.', mid);
    return done();
  }
  if (word === 'refuse') return fail(id, -32603, 'Refused on purpose');
  if (word === 'tease') {
    update(s.id, { sessionUpdate: 'usage_update', used: 100, size: 200000 });
    await sleep(20);
    return fail(id, -32603, 'Refused after a report that says nothing about the message');
  }
  if (word === 'vanish') { await sleep(20); process.exit(4); }
  if (word === 'signout') { authenticated = false; return fail(id, -32000, 'Authentication required'); }
  if (word === 'crash') {
    say(s, 'agent_message_chunk', 'About to stop.', mid);
    process.stderr.write('fake agent: stopping on purpose\n');
    await sleep(20);
    process.exit(3);
  }
  say(s, 'agent_message_chunk', `Received ${text.length} characters.`, mid);
  return done();
}

function handle(m) {
  if (m.method === undefined) { const w = waiting.get(m.id); if (w) { waiting.delete(m.id); w(m); } return; }
  const { id, method } = m, p = m.params || {};
  switch (method) {
    case 'initialize': {
      send({ method: '_fake/settings/update', params: { ready: true } });
      return reply(id, {
        protocolVersion: Number(env.FAKE_ACP_PROTOCOL || 1),
        agentCapabilities: { loadSession: true, promptCapabilities: { image: env.FAKE_ACP_IMAGES !== 'no' && !told('no-images'), audio: false, embeddedContext: true },
          mcpCapabilities: { http: false, sse: false }, sessionCapabilities: { close: {}, list: {} } },
        authMethods: [{ id: 'fake-token', name: 'Saved sign-in', description: 'Use the saved test sign-in' },
          { id: 'fake-terminal', name: 'Sign in in a terminal', type: 'terminal', args: ['login'] }],
        agentInfo: { name: 'fake-acp-agent', title: 'Fake Agent', version: '1.0.0' },
        // Real agents send long replies in one line (38 KB seen): the reader must not assume short lines.
        _meta: { padding: 'x'.repeat(40000) },
      });
    }
    case 'authenticate':
      if (p.methodId !== 'fake-token') return fail(id, -32602, 'Unknown sign-in method');
      if (told('sign-in-expired')) return fail(id, -32000, 'The saved sign-in has expired');
      authenticated = true;
      return reply(id, {});
    case 'session/new': {
      if (!authenticated) return fail(id, -32000, 'Authentication required', 'no auth method id provided');
      if (typeof p.cwd !== 'string' || !Array.isArray(p.mcpServers)) return fail(id, -32602, 'cwd and mcpServers are required');
      const s = { id: `fake-${process.pid}-${nextSession++}`, cwd: p.cwd, model: 'fake-large', effort: 'high', web: false, history: [], turn: 0, cancelled: false };
      sessions.set(s.id, s);
      return reply(id, { sessionId: s.id, configOptions: options(s) });
    }
    case 'session/load': {
      if (!authenticated) return fail(id, -32000, 'Authentication required');
      const file = stateDir && join(stateDir, String(p.sessionId).replace(/[^\w.-]/g, '_') + '.json');
      if (!file || !existsSync(file)) return fail(id, -32002, 'Session not found');
      if (told('held-until') && Date.now() < Number(readFileSync(join(stateDir, 'held-until'), 'utf8'))) return fail(id, -32600, 'Invalid request');
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      const s = { id: p.sessionId, cwd: p.cwd || saved.cwd, model: saved.model, effort: saved.effort, web: saved.web, history: saved.history, turn: saved.history.length, cancelled: false };
      sessions.set(s.id, s);
      for (const u of s.history) update(s.id, u);
      return reply(id, { configOptions: options(s) });
    }
    case 'session/set_config_option': {
      const s = sessions.get(p.sessionId);
      if (!s) return fail(id, -32602, 'Unknown session');
      if (p.configId === 'model' && EFFORTS[p.value]) s.model = p.value;
      else if (p.configId === 'effort' && EFFORTS[s.model].includes(p.value)) s.effort = p.value;
      else if (p.configId === 'web' && typeof p.value === 'boolean') s.web = p.value;
      else return fail(id, -32602, 'That value is not offered');
      return reply(id, { configOptions: options(s) });
    }
    case 'session/prompt': return void prompt(id, p).catch((e) => fail(id, -32603, String(e && e.message || e)));
    case 'session/cancel': { const s = sessions.get(p.sessionId); if (s) s.cancelled = true; for (const [k, w] of waiting) { waiting.delete(k); w({ result: { outcome: { outcome: 'cancelled' } } }); } return; }
    case 'session/close': sessions.delete(p.sessionId); return reply(id, {});
    case 'session/list': return reply(id, { sessions: [...sessions.values()].map((s) => ({ sessionId: s.id, cwd: s.cwd })) });
    default:
      if (id !== undefined) fail(id, -32601, `Method not found: ${method}`);
  }
}

// Agents started through a login shell can have shell noise before their first message.
if (env.FAKE_ACP_NOISE) process.stdout.write('Last login: some shell said this first\n');
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => { let m; try { m = JSON.parse(line); } catch (e) { return; } if (m && typeof m === 'object') handle(m); });
rl.on('close', () => process.exit(0));
