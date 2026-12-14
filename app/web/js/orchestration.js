// Okkutsu Orchestration in the interface (ORCHESTRATION.md): several agents on one project, as
// a run of tasks the person wrote and started. This file keeps each project's run, applies the
// rules (orchmodel.js) when something happens, asks the host for what only it can do (working
// copies, briefs, what git says changed, the tests), and draws the Agents panel.
//
// Nothing here types into an agent or answers one. An agent is started with a brief the person
// read, or said they need not read again for that agent in that run; what an agent wrote is
// shown as text and read only for the two words orchmodel.js knows.
import { S, sessions, overlays, native, shortPath, agentName, label, focusSession, setSetting } from './main.js';
import { h, frag } from './dom.js';
import { ico, presence } from './icons.js';
import * as M from './orchmodel.js';
import * as SW from './switchmodel.js';
import * as C from './continuitymodel.js';
import { openHandoff, center } from './continuity.js';

let api = null;
/// What main.js lends: { runHandover, attachHeld, dropHeld, adoptCommand, signIn, notice, say, renderBar, closeSession, grid }.
export function init(a) { api = a; }

/// A project's top folder, as the host names it → { root, info, run, saving, doing, manual }.
const books = new Map();
let panel = null;

const words = (e) => String(e && e.message ? e.message : e || '').replace(/^Error:\s*/, '') || 'It did not work.';
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const agentOf = (id) => (S.agentsAll || []).find((a) => a.id === id) || null;
const workspaceOf = (b) => S.workspaces.find((w) => w.orch === b) || null;
const alive = (id) => { const s = id === null || id === undefined ? null : sessions.get(id); return s && s.exited === null ? s : null; };

/// The mode an agent can be given a brief in: the one asked for where it can, else the other.
function choiceFor(a, want = {}) {
  const c = SW.settle(a, { mode: want.mode || 'native', model: want.model || '', effort: want.effort || '' });
  if (c.mode && SW.takesHandoff(a, c.mode)) return c;
  const other = SW.settle(a, { mode: c.mode === 'native' ? 'unified' : 'native', model: '', effort: '' });
  return other.mode && other.mode !== c.mode && SW.takesHandoff(a, other.mode) ? other : { ...c, mode: null };
}
const usable = () => (S.agentsAll || []).filter((a) => a.installed && choiceFor(a).mode);
/// Of those, the ones the person said a run may start (Settings, Agents). The host goes by the
/// same list and starts no other.
const named = () => S.settings['orchestration.allowed'] || [];
const allowed = () => usable().filter((a) => named().includes(a.id));

// ---------- keeping a run ----------

/// The run of a workspace's project. Null while it is being read; false when it could not be.
export function ensure(w) {
  if (w.orch !== undefined) return w.orch;
  w.orch = null;
  native('orch.get', { cwd: w.root }).then((info) => {
    let b = books.get(info.root);
    if (!b) {
      b = { root: info.root, info, run: null, saving: Promise.resolve(), doing: new Set(), manual: new Map(), said: new Map(), early: new Map(), unsaved: false, timer: 0 };
      books.set(info.root, b);
      adopt(b, info);
    }
    w.orch = b;
    took(b, info);
    changed(b);
  }, () => { w.orch = false; changed(null); });
  return null;
}

/// A run as it was kept. Okkutsu was closed since, or its interface started over: scheduling
/// is paused, and only tasks whose sessions are still running carry on.
function adopt(b, info) {
  const run = info.run ? M.tidy(info.run) : null;
  b.run = run;
  if (!run) return;
  run.root = b.root;
  // A task takes back only a session the host says it started for that task of this run. The
  // number a kept run remembers is not enough: after Okkutsu was closed it names another session.
  const held = (list) => new Set((list || []).filter((x) => x.run === run.id).map((x) => `${x.task}:${x.session}`));
  const agents = held(info.sessions), tests = held(info.tests);
  const kept = [];
  for (const t of run.tasks) {
    const s = alive(t.session);
    if (s && agents.has(`${t.id}:${s.id}`)) { kept.push(s.id); s.task = t.id; s.orchRoot = b.root; }
    for (const x of sessions.values()) if (x.exited === null && tests.has(`${t.id}:${x.id}`)) { x.testOf = t.id; x.orchRoot = b.root; }
  }
  if (run.state === 'going' || run.state === 'paused') set(b, M.apply(run, { type: 'interrupted', alive: kept }));
}

/// What the host says about the project now. A draft follows the folder as it is (a
/// repository or not). How often a task was started is counted by the host, where a start
/// cannot be uncounted, and the run here follows that count. A report the host read while
/// nobody here was listening is taken up.
function took(b, info) {
  b.info = info;
  if (!b.run) return;
  // (Not while git gives no answer: the next answer says which it is.)
  if (b.run.state === 'draft') { if (!info.noAnswer) set(b, M.ground(b.run, !!info.git)); return; }
  const starts = info.starts || {};
  const tasks = b.run.tasks.map((t) => {
    const n = Math.min(M.LIMITS.attempts.max, Number(starts[t.id]) || 0);
    return n > t.attempts && !b.doing.has('send:' + t.id) ? { ...t, attempts: n } : t;
  });
  if (tasks.some((t, i) => t !== b.run.tasks[i])) set(b, M.apply({ ...b.run, tasks }, { type: 'counted' }));
  for (const [id, said] of Object.entries(info.reports || {})) {
    const t = M.task(b.run, id);
    if (t && (t.status === 'working' || t.status === 'ask')) act(b, { type: 'reported', task: id, said });
  }
}

function saveNow(b) {
  clearTimeout(b.timer); b.timer = 0;
  const kept = b.run ? M.tidy(b.run) : null;
  b.saving = b.saving.then(() => native('orch.save', kept ? { root: b.root, run: kept } : { root: b.root }))
    .then((r) => { b.unsaved = !(r && r.saved); }, () => { b.unsaved = true; });
  return b.saving;
}
/// What the host is asked next goes by the run as it is kept: it is written first.
const saved = (b) => (b.timer ? saveNow(b) : b.saving);

/// `later`: written a moment later (the person is typing). `quiet`: the panel is not drawn
/// again, so the field being typed in keeps its place.
function set(b, run, { later = false, quiet = false } = {}) {
  if (run === b.run) return false;
  b.run = run;
  if (later) { clearTimeout(b.timer); b.timer = setTimeout(() => saveNow(b), 300); } else saveNow(b);
  changed(b, quiet);
  return true;
}

/// Something happened: the run after it, and whatever may start or be looked at now.
function act(b, e) {
  if (!b.run) return false;
  const ok = set(b, M.apply(b.run, e));
  if (ok) pump(b);
  return ok;
}

function changed(b, quiet = false) {
  if (b && b.run) {
    // Said once, politely, when a task comes to need the person.
    for (const t of b.run.tasks) {
      const was = b.said.get(t.id);
      b.said.set(t.id, t.status);
      if (was === undefined || was === t.status || !(panel === null || panel.book !== b)) continue;
      if (t.status === 'brief' && !trusted(b, t)) api.say(`${t.id} is ready to start. Its brief waits for you in Agents.`);
      else if (t.status === 'ask') api.say(`${t.id} needs you. ${t.why}`);
      else if (t.status === 'failed') api.say(`${t.id} failed: ${t.why}.`);
    }
    // The run's own state is said when it changes, not when a kept run is first read.
    const before = b.said.get('run');
    b.said.set('run', b.run.state);
    if (before !== undefined && before !== b.run.state) {
      if (b.run.state === 'ended') api.say('The run has ended: every task is done.');
      else if (b.run.state === 'paused' && b.run.log.length) api.say(b.run.log[b.run.log.length - 1].text);
    }
  }
  api.renderBar();
  if (!quiet && panel && (!b || panel.book === b || !panel.book)) panel.draw();
}

// ---------- what moves a run forward ----------

/// "Do not ask again for this agent in this run" is only offered, and only goes by, where the
/// agent says its use comes out of a subscription. Paid per use, or billing that is not
/// known: every brief is shown first.
const mayTrust = (a) => !!a && SW.billing(a).kind === 'subscription';
const trusted = (b, t) => mayTrust(agentOf(t.agent)) && (b.run.trusted || []).includes(t.agent) && !b.manual.has(t.id);

function pump(b) {
  if (!b.run || b.pumping) return;
  b.pumping = true;
  try {
    // What one round changes (a task that could not start leaves its place to the next) is
    // taken up by the round after it. A handful of rounds is always enough.
    for (let round = 0; round < 6 && b.run; round++) {
      const before = b.run;
      if (!workspaceOf(b)) {
        if (b.run.state === 'going') set(b, M.apply(b.run, { type: 'pause', why: "The project's workspace was closed, so scheduling was paused." }));
        return;
      }
      for (const id of M.schedule(b.run).start) set(b, M.apply(b.run, { type: 'picked', task: id }));
      for (const id of b.run.tasks.map((t) => t.id)) {
        const t = b.run && M.task(b.run, id);
        if (!t) continue;
        // Nothing is started by itself on a run that is paused. Looking at finished work goes on.
        if (t.status === 'brief' && b.run.state === 'going' && !b.doing.has('send:' + id) && trusted(b, t)) sendUnasked(b, id);
        else if (t.status === 'checking' && !b.doing.has('check:' + id)) check(b, id);
        else if (t.status === 'testing' && !b.doing.has('test:' + id)) test(b, id);
      }
      if (b.run === before) break;
    }
  } finally { b.pumping = false; }
}

/// A task's agent and how it is started, or why it cannot be.
function starter(b, id) {
  const t = M.task(b.run, id);
  if (!t || t.status !== 'brief') return null;
  const a = agentOf(t.agent);
  const w = workspaceOf(b);
  const fail = (why) => { act(b, { type: 'startFailed', task: id, why }); return null; };
  if (!w) return fail('Its project is not open in a workspace.');
  if (!a || !a.installed) return fail(`${agentName(t.agent)} is not found on this Mac.`);
  if (!named().includes(a.id)) return fail(`${a.name} is not among the agents you allowed runs to start. Allow it in Settings, under Agents.`);
  const choice = choiceFor(a, t);
  if (!choice.mode) return fail(`${a.name} cannot be started with a first message here.`);
  const prepare = async () => { await saved(b); return native('orch.brief', { root: b.root, task: id }); };
  return { t, a, w, choice, prepare };
}

/// The person reads a task's brief, and sends it or not.
function readBrief(b, id) {
  // A paused run starts nothing, so there is no brief to send yet.
  if (!b.run || b.run.state !== 'going' || b.doing.has('send:' + id)) return;
  const st = starter(b, id);
  if (!st) return;
  const { t, a, choice } = st;
  const sheet = openHandoff({
    agent: a, choice, cwd: b.root, from: null, fromName: null,
    brief: { id, title: t.title, canTrust: mayTrust(a),
      note: [b.manual.get(id) || '', sessionsOf(b, t).some((x) => x.task === id) ? `${id}'s earlier session is still open. It is closed when this attempt starts.` : ''].filter(Boolean).join(' ') },
    prepare: st.prepare,
    onUnprepared: (e) => { act(b, { type: 'startFailed', task: id, why: words(e) }); open(st.w); },
    onSignIn: () => api.signIn(a.id),
    onApprove: async (token, draft) => {
      b.doing.add('send:' + id);
      try {
        if (sheet.trust()) act(b, { type: 'trust', agent: a.id });
        await deliver(b, id, st, draft, sheet);
      } finally { b.doing.delete('send:' + id); pump(b); }
    },
  });
}

/// A brief for an agent the person said not to ask about again in this run. It is still looked
/// at by the host: one that holds what looks like a secret, or is too long, waits for the person.
async function sendUnasked(b, id) {
  const st = starter(b, id);
  if (!st) return;
  b.doing.add('send:' + id);
  try {
    let draft;
    try { draft = await st.prepare(); } catch (e) { act(b, { type: 'startFailed', task: id, why: words(e) }); return; }
    const r = await native('handoff.compose', { token: draft.token, sections: [] }).catch(() => null);
    const looked = C.sendCheck(r, 'The agent', {});
    if (!looked.ok) { b.manual.set(id, `Okkutsu did not send this one by itself. ${looked.text}`); changed(b); return; }
    const quiet = { step() {}, sending() {}, stopped: () => false, alive: () => true, close() {}, fail() {} };
    await deliver(b, id, st, draft, quiet, true);
  } finally { b.doing.delete('send:' + id); pump(b); }
}

/// The approved brief goes to its agent, which starts in its task's folder (the host sees to both).
async function deliver(b, id, { a, w, choice }, draft, sheet, unasked = false) {
  const run = b.run.id;
  // Paused, or stopped, while its brief was being read or looked at: nothing is sent.
  if (b.run.state !== 'going' || !act(b, { type: 'sending', task: id })) {
    sheet.close();
    api.say(`${id} was not started: its run was paused or the task was stopped meanwhile. Nothing was sent.`);
    return;
  }
  await saved(b);
  // An earlier attempt's session for this same task is at rest and has been replaced: it is
  // closed, so two agents are never left on one task. Other tasks' sessions are not touched.
  const earlier = sessionsOf(b, M.task(b.run, id)).filter((x) => x.task === id);
  for (const x of earlier) api.closeSession(x.id);
  if (earlier.length) set(b, { ...b.run, log: [...b.run.log, { at: Date.now(), text: `${id}'s earlier session was closed: its next attempt starts in a new one.` }].slice(-200) });
  const r = await api.runHandover(w, choice, draft.folder, draft.token, sheet);
  const s = r.session || null;
  native('handoff.done', { token: draft.token, result: r.result, error: r.error || '', session: s ? s.id : undefined, to: a.name, provider: a.vendor,
    billing: SW.billing(a).word, mode: choice.mode, fromName: `Task ${id}` }).catch(() => null);
  b.manual.delete(id);
  // Starting took a while. If the task was stopped meanwhile, or its run ended or its
  // workspace was closed, nobody waits for this agent: its session is ended, not left at work.
  const now = b.run && b.run.id === run ? M.task(b.run, id) : null;
  if (!now || now.status !== 'starting' || !S.workspaces.includes(w)) {
    b.early.delete(id);
    if (s) api.dropHeld(s);
    sheet.close();
    if (s) api.say(`${a.name} was being started for ${id} when the task was stopped or its run ended, so that session was closed.`);
    if (b.run) refresh(b);
    return;
  }
  if (r.handed && s) {
    s.task = id; s.orchRoot = b.root;
    api.attachHeld(w, s, { focus: !unasked });
    sheet.close();
    act(b, { type: 'started', task: id, session: s.id });
    // What happened while it was starting is taken up now: a report that was already written
    // by this session, or a conversation whose first turn is already over.
    const before = b.early.get(id);
    b.early.delete(id);
    if (before && (!Number.isInteger(before.session) || before.session === s.id)) pushed(before);
    else if (s.kind === 'unified' && s.view.state.phase !== 'working') sessionRested(s);
    api.say(r.result === 'unseen' || r.result === 'unconfirmed' ? `${id}: ${a.name} was given its brief but has not been seen to start yet. Its tab is open.` : `${id} started: ${a.name} has its brief.`);
    return;
  }
  // Nothing was handed over. A terminal that says why it stopped is kept for the person to read.
  b.early.delete(id);
  const shown = !!(s && r.terminal && s.exited === null);
  // The terminal that is kept is this task's: it is named for it, and closed with it.
  if (shown) { s.task = id; s.orchRoot = b.root; api.attachHeld(w, s, { focus: false }); } else if (s) api.dropHeld(s);
  if (r.result === 'stopped') {
    act(b, { type: 'unpicked', task: id });
    sheet.close();
    api.say(`${id} was not started. Nothing was sent.`);
    return;
  }
  act(b, { type: 'startFailed', task: id, why: r.error || `${a.name} could not be started.`, spent: !!r.spent });
  // An agent that was started and then failed is not at work: the host is told, so it does
  // not count against the run's limit of agents.
  if (r.spent) report(b, id, 'turn');
  if (unasked) return;
  if (sheet.alive()) sheet.fail(r, { show: null, drop: null });
}

const ownSession = (s) => {
  const b = s.task && books.get(s.orchRoot);
  const t = b && b.run ? M.task(b.run, s.task) : null;
  return t && t.session === s.id ? { b, t } : null;
};

/// A session ended. Where it was a working task's agent, its report is looked for one last time.
export function sessionExited(s) {
  const own = ownSession(s);
  if (own && (own.t.status === 'working' || own.t.status === 'ask')) report(own.b, own.t.id, 'exit');
  else if (own) changed(own.b);
}

/// A task's agent ended its turn, or (a conversation) stopped in the middle of one.
export function sessionRested(s) {
  const own = ownSession(s);
  if (!own || !(own.t.status === 'working' || own.t.status === 'ask')) return;
  const phase = s.kind === 'unified' ? s.view.state.phase : 'ready';
  report(own.b, own.t.id, 'turn', phase === 'ready' ? '' : phase === 'signIn' ? 'Its agent needs you to sign in again. Its conversation is in its tab.'
    : 'Its agent stopped in the middle of its work without a report. Its conversation, in its tab, says why.');
}

/// A task's agent left its terminal, and the shell is back: it will write no report now.
export function agentQuit(s) {
  const own = ownSession(s);
  if (own && own.t.status === 'working') report(own.b, own.t.id, 'quit', 'Its agent quit without a report. Its terminal is still open.');
}

/// A conversation's agent reported its usage.
export function usage(s) {
  const own = ownSession(s);
  if (own && s.view.state.usage) set(own.b, M.apply(own.b.run, { type: 'usage', task: own.t.id, usage: s.view.state.usage }), { later: true });
}

async function report(b, id, how, why = '') {
  if (b.doing.has('report:' + id)) return;
  b.doing.add('report:' + id);
  try {
    await saved(b);
    const r = await native('orch.report', { root: b.root, task: id }).catch(() => null);
    const t = b.run && M.task(b.run, id);
    if (!t) return;
    if (r && r.found) act(b, { type: 'reported', task: id, said: r.said });
    else act(b, { type: 'silent', task: id, how, why });
  } finally { b.doing.delete('report:' + id); }
}

/// The host saw something nobody here asked about: a report was written, or the tests ended.
export function pushed(e) {
  const b = books.get(e.root);
  if (!b || !b.run || b.run.id !== e.run) return;
  if (e.kind === 'report') {
    // Its agent is still being started here: the report waits until it counts as started.
    const t = M.task(b.run, e.task);
    if (!t) return;
    if (t.status === 'brief' || t.status === 'starting') { b.early.set(e.task, e); return; }
    // Read from a session that is not this attempt's (an earlier attempt's, read late): it is
    // not this attempt's report.
    if (Number.isInteger(e.session) && t.session !== e.session) return;
    act(b, { type: 'reported', task: e.task, said: e.said });
  } else if (e.kind === 'tested') {
    b.doing.delete('test:' + e.task);
    act(b, { type: 'tested', task: e.task, command: e.command, exit: e.exit, seconds: e.seconds });
  }
}

async function check(b, id) {
  b.doing.add('check:' + id);
  try {
    await saved(b);
    const r = await native('orch.check', { root: b.root, task: id }).catch((e) => ({ problem: words(e) }));
    act(b, { type: 'checked', task: id, files: r.files, commits: r.commits, outside: r.outside, compared: r.compared, said: r.late, problem: r.problem });
  } finally { b.doing.delete('check:' + id); pump(b); }
}

async function test(b, id) {
  b.doing.add('test:' + id);
  const run = b.run.id;
  // Whether the task still waits for its tests, in the run it was asked for.
  const still = () => { const t = b.run && b.run.id === run ? M.task(b.run, id) : null; return !!t && t.status === 'testing'; };
  await saved(b);
  if (!still()) { b.doing.delete('test:' + id); return; }
  const w = workspaceOf(b);
  // The tab of this task's last test run, if it is still there with its failure, makes room.
  for (const x of [...sessions.values()]) if (x.testOf === id && x.orchRoot === b.root && x.exited !== null) api.closeSession(x.id);
  const r = w ? await native('orch.test', { root: b.root, task: id, ...api.grid(w) }).catch(() => null) : null;
  if (r && (!still() || !S.workspaces.includes(w))) {
    // The task was stopped, or its run ended, while the tests were being started: they are ended.
    b.doing.delete('test:' + id);
    native('close', { id: r.id }).catch(() => null);
    return;
  }
  if (!r) {
    // Never started: no result, which the rules do not call a failure.
    b.doing.delete('test:' + id);
    if (still()) act(b, { type: 'tested', task: id, command: b.run.testCommand, exit: null, seconds: 0 });
    return;
  }
  api.adoptCommand(w, r, { testOf: id, orchRoot: b.root });
}

/// The sessions the run opened for a task that are still running: its agent's (an earlier
/// attempt's too, if that is still open), and its tests'.
function sessionsOf(b, t) {
  const out = [];
  for (const x of sessions.values()) if (x.orchRoot === b.root && (x.task === t.id || x.testOf === t.id) && x.exited === null && !x.held) out.push(x);
  return out;
}

function stopTask(b, id) {
  const t = M.task(b.run, id);
  if (!t) return;
  for (const s of sessionsOf(b, t)) api.closeSession(s.id);
  b.doing.delete('test:' + id);
  b.manual.delete(id);
  act(b, { type: 'stop', task: id });
}

/// The run is given up: what is open for it is closed, and it is forgotten. Working copies and
/// their branches stay where they are until the person removes them.
function endRun(b) {
  if (!b.run) return;
  for (const t of b.run.tasks) for (const s of sessionsOf(b, t)) api.closeSession(s.id);
  b.doing.clear(); b.manual.clear(); b.said.clear(); b.early.clear();
  set(b, null);
  refresh(b);
}

function refresh(b) {
  const w = workspaceOf(b);
  if (!w) return Promise.resolve();
  return saved(b).then(() => native('orch.get', { cwd: w.root })).then((info) => { if (info && info.root === b.root) { took(b, info); changed(b); } }, () => {});
}

// ---------- the bar ----------

/// The control in the window's bar: where the run stands, in a word or two.
export function barControl(w, onclick) {
  const b = ensure(w);
  const run = b && b.run && b.run.state !== 'draft' ? b.run : null;
  const sum = M.summary(run);
  let text = 'Agents', state = null;
  if (run) {
    if (sum.needs) { text = `${sum.needs} ${sum.needs === 1 ? 'needs' : 'need'} you`; state = 'needs'; }
    else if (sum.working) { text = `${sum.working} working`; state = 'working'; }
    else if (run.state === 'ended') { text = 'Run ended'; state = 'done'; }
    else { text = run.state === 'paused' ? 'Run paused' : sum.stuck ? 'Run waiting' : 'Run going'; state = 'idle'; }
  }
  const el = h('button.toggle.agents', { 'aria-label': run ? `Agents: ${text}, ${sum.done} of ${sum.total} tasks done` : 'Agents', 'aria-haspopup': 'dialog', title: 'Agents', onclick });
  el.append(frag(state ? presence(state) : ico('agents')), h('span.label', {}, text));
  return el;
}

// ---------- the panel ----------

const sel = (options, value, onchange, attrs = {}) => {
  const s = h('select', { ...attrs, onchange: (e) => onchange(e.target.value) });
  for (const [v, text, off] of options) { const o = h('option', { value: v, disabled: off || null }, text); if (v === value) o.selected = true; s.append(o); }
  return h('div.select', {}, s, frag(ico('chevron', 14)));
};
const seg = (label, options, value, onpick) => {
  const el = h('div.seg', { role: 'group', 'aria-label': label });
  for (const [v, text] of options) el.append(h('button', { 'aria-pressed': String(v === value), onclick: () => onpick(v) }, text));
  return el;
};
const switchBtn = (on, text, run, attrs = {}) => h('button.switch', { role: 'switch', 'aria-checked': String(!!on), 'aria-label': text, ...attrs, onclick: () => run(!on) });
const field = (value, attrs, oninput) => { const i = h('input.text-field', { type: 'text', spellcheck: 'false', ...attrs }); i.value = value || ''; i.addEventListener('input', () => oninput(i.value)); return i; };
function area(value, attrs, oninput) {
  const t = h('textarea.notes', { spellcheck: 'false', rows: '2', ...attrs });
  t.value = value || '';
  const fit = () => { t.style.height = 'auto'; t.style.height = Math.min(240, t.scrollHeight + 2) + 'px'; };
  t.addEventListener('input', () => { fit(); oninput(t.value); });
  requestAnimationFrame(fit);
  return t;
}
const fold = (text, body, openNow = false, { onfold, ...attrs } = {}) => {
  body.hidden = !openNow;
  const b = h('button.fold', { 'aria-expanded': String(openNow), ...attrs, onclick: () => { body.hidden = !body.hidden; b.setAttribute('aria-expanded', String(!body.hidden)); if (onfold) onfold(!body.hidden); } }, frag(ico('chevron', 14)), text);
  return b;
};
/// A fold that stays as the person left it while the panel is drawn again.
const kept = (P, key, text, body) => fold(text, body, P.opened.has(key), { 'data-focus': `${key}:fold`, onfold: (on) => { if (on) P.opened.add(key); else P.opened.delete(key); } });

/// One switch for each agent that can be given a task: whether a run may start it. Shown in
/// the Agents panel and in Settings; both change the one setting the host goes by.
export function allowControl(after = () => {}) {
  const box = h('div.allow', { role: 'group', 'aria-label': 'Agents a run may start' });
  for (const a of usable()) {
    const bill = SW.billing(a);
    box.append(h('div.switch-row', {}, h('div.sw-text', {}, h('div', {}, a.name), h('span', {}, `${a.vendor}. ${bill.word}${bill.kind === 'api' ? ': paid per use' : ''}`)),
      switchBtn(named().includes(a.id), `Runs may start ${a.name}`, (on) => { setSetting('orchestration.allowed', on ? [...named(), a.id] : named().filter((x) => x !== a.id)).then(after); }, { 'data-focus': `allow:${a.id}` })));
  }
  if (!box.childNodes.length) box.append(h('div.gd', {}, 'No coding agent that takes a task as its first message was found on this Mac.'));
  return box;
}

/// What an agent wrote, as it is shown where a person decides on it: a character that cannot
/// be seen, or that turns text around, is written out by its number and set apart.
const UNSEEN_TITLE = 'A character that cannot be seen, or that changes the order text is shown in';
const seen = (text) => M.plain(text).parts.map((x) => (typeof x === 'string' ? x : h('span.unseen', { title: UNSEEN_TITLE }, x.code)));

const STATE = { waiting: 'idle', ready: 'idle', brief: 'needs', starting: 'working', working: 'working', checking: 'working', testing: 'working', ask: 'needs', done: 'done', failed: 'idle', stopped: 'idle' };

/// Open the Agents panel for a workspace's project.
export function open(w) {
  // A project that could not be read is asked about again each time the panel is opened.
  if (w.orch === false) w.orch = undefined;
  const first = ensure(w);
  overlays.show('agents', (close) => {
    const p = h('div.panel.handoff.agents-panel', { role: 'dialog', 'aria-label': 'Agents', tabindex: '-1' });
    center(p, 780, 700);
    const body = h('div.hand-scroll');
    const foot = h('div.sw-foot');
    p.append(h('button.ibtn.close', { 'aria-label': 'Close', onclick: close }, frag(ico('close'))), body, foot);
    panel = { w, el: p, book: first || null, body, foot, close, opened: new Set(), asking: null, review: null, note: '', objective: '', draw: () => draw() };
    draw();
    if (first) refresh(first);
    return p;
  }, { onClose: () => { panel = null; } });
}

/// What names a control from one drawing of the panel to the next: its own mark, or else what
/// it says, within its group and its task or working copy.
const CONTROLS = 'button, input, select, textarea, [tabindex]';
function nameOf(el) {
  const mark = el.getAttribute('data-focus');
  if (mark) return `mark:${mark}`;
  const box = el.closest('[data-task], [data-area]');
  const group = el.closest('[role="group"]');
  return [box ? box.getAttribute('data-task') || box.getAttribute('data-area') : '', group ? group.getAttribute('aria-label') || '' : '', el.tagName, el.getAttribute('aria-label') || el.textContent].join('\u0001');
}
function focusOn(P, name) {
  const el = name ? [...P.body.querySelectorAll(CONTROLS), ...P.foot.querySelectorAll(CONTROLS)].find((x) => !x.disabled && nameOf(x) === name) : null;
  if (el) el.focus({ preventScroll: true });
  return !!el;
}

function draw() {
  const P = panel;
  if (!P) return;
  if (!P.book) P.book = P.w.orch || null;
  const b = P.book;
  // The keyboard's place is kept: on the same control where it is still there, else on the panel.
  const at = document.activeElement;
  const inside = !!at && (P.body.contains(at) || P.foot.contains(at));
  const keep = inside ? nameOf(at) : null;
  const top = P.body.scrollTop;
  P.body.textContent = '';
  P.foot.textContent = '';
  if (!b) {
    P.body.append(h('h2', {}, 'Agents'), h('div.gd', { role: 'status' }, P.w.orch === false ? 'The project could not be read. Close this panel and open it again to try once more.' : 'Reading the project…'));
    if (inside) P.el.focus({ preventScroll: true });
    return;
  }
  if (P.review) drawReview(P, b);
  else if (!b.run) drawEmpty(P, b);
  else if (b.run.state === 'draft') drawDraft(P, b);
  else drawRun(P, b);
  P.body.scrollTop = top;
  if (inside && !focusOn(P, keep)) P.el.focus({ preventScroll: true });
}

function where(b) {
  const i = b.info;
  if (i.noAnswer) return 'Git gave no answer about this folder, so it is treated as a plain folder for now: agents work in the folder itself, one at a time.';
  // A repository Okkutsu makes no working copies of (it names programs for its files that Okkutsu does not run).
  if (i.noCopies) return `${i.noCopies} A run here works in the folder itself, one agent at a time, and Okkutsu cannot say what each one changed.`;
  if (!i.git) return 'This folder is not a git repository with a commit, so agents cannot be given working copies of their own. A run here works in the folder itself, one agent at a time, and Okkutsu cannot say what each one changed. Make it a repository (git init, then a first commit) to let agents work side by side.';
  return `A git repository${i.branch ? ` on the branch ${i.branch}` : ''}${i.changes ? `, with ${plural(i.changes, 'uncommitted change', 'uncommitted changes')} that stay as they are` : ''}. An agent that may change files gets a working copy of its own, on a branch of its own, made from the last commit${i.changes ? ': your uncommitted changes are not in it' : ''}. Nothing reaches your folder until you look at the changes and stage them.`;
}

function head(P, b, title, sub) {
  P.body.append(h('h2', {}, title), h('div.sub', {}, sub || shortPath(b.root)));
  if (b.unsaved) P.body.append(h('div.gd', { role: 'alert' }, 'The run could not be written to the disk. It is kept until Okkutsu quits.'));
}

// ----- no run yet -----

function drawEmpty(P, b) {
  head(P, b, 'Agents');
  P.body.append(h('div.gd', {}, where(b)));
  const agents = allowed();
  if (!usable().length) {
    P.body.append(h('div.group', {}, h('div.gt', {}, 'No agent can be given a task here'),
      h('div.gd', {}, 'A run starts each agent with its task as a first message. No coding agent that takes one was found on this Mac.')));
  } else {
    // Which agents a run may start is the person's to say, once: open until one is named.
    const may = h('div.obody');
    may.append(h('div.gd', {}, 'A task goes to its agent as a first message, so what is in it goes to that agent\'s provider. A run starts only the agents you switch on here. The same list is in Settings, under Agents.'),
      allowControl(() => { if (panel === P) P.draw(); }));
    if (!agents.length) P.opened.add('allow');
    P.body.append(h('div.group', {}, kept(P, 'allow', agents.length ? `Agents a run may start: ${agents.map((a) => a.name).join(', ')}` : 'Agents a run may start: none yet', may), may));
    const text = area(P.objective, { 'aria-label': 'What should be done', placeholder: 'What should be done? One or two sentences.', 'data-focus': 'objective', maxlength: '2000' }, (v) => { P.objective = v; });
    const make = (kind) => {
      const said = P.objective.trim();
      // A new run begins with the limits set in Settings; they are changed for the run below.
      const base = M.apply({ ...M.newRun({ root: b.root, name: said.slice(0, 80), git: !!b.info.git }), testCommand: b.info.testCommand || '' },
        { type: 'limits', agents: S.settings['orchestration.agents'], attempts: S.settings['orchestration.attempts'] });
      // The work and its review go to different agents where there are two. Which agent is
      // better at what is not something Okkutsu knows: the person changes these as they see fit.
      const pick = (role) => { const a = role === 'review' && agents.length > 1 ? agents[1] : agents[0]; const c = choiceFor(a); return { agent: a.id, mode: c.mode }; };
      const run = kind === 'chain' ? M.chain(base, said, pick) : M.add(base, { role: 'build', title: said, ...pick('build') });
      P.opened = new Set(kind === 'chain' ? [] : ['T1']);
      set(b, run);
    };
    P.body.append(h('div.group', {}, h('div.gt', {}, 'Start a run'),
      h('div.gd', {}, 'A run is a list of tasks, each given to one agent, with the order they go in and what counts as done. You read it and change it before anything starts.'), text,
      h('div.row2.gap', {}, h('button.pill.primary', { disabled: !agents.length || null, onclick: () => make('chain') }, 'Plan, build, test, review'),
        h('button.pill', { disabled: !agents.length || null, onclick: () => make('one') }, 'One task'),
        agents.length ? null : h('span.why.left', { role: 'status' }, 'Say which agents a run may start first.'))));
  }
  copies(P, b);
  P.foot.append(h('div.grow'), h('div.why', {}, 'Nothing starts until you start it.'));
}

// ----- a run being written -----

function drawDraft(P, b) {
  const run = b.run;
  const agents = allowed();
  const edit = (id, f, redraw = true) => { set(b, M.edit(b.run, id, f), { later: !redraw, quiet: !redraw }); if (!redraw) drawFoot(); };
  head(P, b, 'A new run', `${shortPath(b.root)} · not started`);
  P.body.append(h('div.gd', {}, where(b)));
  const list = h('div.group', {}, h('div.gt', {}, 'Tasks'));
  for (const t of run.tasks) list.append(taskEditor(P, b, t, agents, edit));
  const add = h('button.small-btn', { 'data-focus': 'add', onclick: () => {
    const a = agents[0];
    const next = M.add(b.run, { role: 'other', title: '', agent: a ? a.id : '', mode: a ? choiceFor(a).mode : 'native', needs: b.run.tasks.length ? [b.run.tasks[b.run.tasks.length - 1].id] : [] });
    if (next !== b.run) P.opened.add(next.tasks[next.tasks.length - 1].id);
    set(b, next);
  } }, 'Add a task');
  add.disabled = run.tasks.length >= M.MAX_TASKS;
  list.append(h('div.row2.gap', {}, add, run.tasks.length >= M.MAX_TASKS ? h('span.why.left', {}, `A run holds ${M.MAX_TASKS} tasks at most.`) : null));
  P.body.append(list);

  P.body.append(h('div.group', {}, h('div.gt', {}, 'Tests'),
    h('div.gd', {}, 'Your own command, as you would type it in the project. After a task that asks for it, Okkutsu runs it in that task\'s folder, in a terminal tab of its own, and reads only how it ends: 0 is a pass.'),
    field(run.testCommand, { 'aria-label': 'Test command', placeholder: 'npm test', 'data-focus': 'test', maxlength: '300', class: 'wide mono' }, (v) => { set(b, { ...b.run, testCommand: v }, { later: true, quiet: true }); drawFoot(); })));
  P.body.append(limits(b));

  function drawFoot() {
    P.foot.textContent = '';
    const wrong = M.problems(b.run, S.agentsAll || [], named());
    const go = h('button.pill.primary', { 'data-focus': 'start', onclick: async () => {
      await saved(b);
      if (!act(b, { type: 'start' })) return;
      const first = b.run.tasks.find((t) => t.status === 'brief' && !trusted(b, t));
      if (first) readBrief(b, first.id);
    } }, 'Start run');
    go.disabled = wrong.length > 0;
    P.foot.append(asking(P, 'discard') || h('button.small-btn', { onclick: () => ask(P, 'discard', { text: 'Discard this run? Nothing was started.', ok: 'Discard', run: () => set(b, null) }) }, 'Discard'),
      h('div.grow'), h('div.why', { role: 'status' }, wrong.length ? `${wrong[0]}${wrong.length > 1 ? ` (and ${wrong.length - 1} more)` : ''}` : `${plural(run.tasks.length, 'task', 'tasks')}. The first brief is shown to you before it is sent.`), go);
  }
  drawFoot();
}

function taskEditor(P, b, t, agents, edit) {
  const run = b.run;
  const a = agentOf(t.agent);
  const box = h('div.otask', { 'data-task': t.id });
  const body = h('div.obody');
  const summary = `${M.ROLE_WORDS[t.role]}${a ? ` · ${a.name}` : ' · no agent'}${t.needs.length ? ` · after ${t.needs.join(', ')}` : ''}`;
  box.append(h('div.ohead', {},
    h('span.tid', {}, t.id),
    field(t.title, { 'aria-label': `${t.id}: what is to be done`, placeholder: 'What is to be done', 'data-focus': `${t.id}:title`, maxlength: '200' }, (v) => edit(t.id, { title: v }, false)),
    h('button.ibtn', { 'aria-label': `Remove ${t.id}`, title: 'Remove', onclick: () => { P.opened.delete(t.id); set(b, M.drop(b.run, t.id)); } }, frag(ico('close')))),
  kept(P, t.id, summary, body), body);

  const row = (name, ...els) => h('div.orow2', {}, h('div.k', {}, name), h('div.v', {}, ...els));
  body.append(row('Kind', sel(M.ROLES.map((r) => [r, M.ROLE_WORDS[r]]), t.role, (v) => edit(t.id, v === 'review' ? { role: v, reviews: (run.tasks.find((x) => x.id !== t.id && x.writes) || {}).id || null } : { role: v }), { 'aria-label': `${t.id}: kind of task`, 'data-focus': `${t.id}:role` })));
  // The agent, and how it is started. Only what this Mac has is offered.
  const modes = a ? SW.modes(a).filter((m) => m.ok && SW.takesHandoff(a, m.id)) : [];
  const listed = agents.some((x) => x.id === t.agent);
  const agentRow = [sel([...(listed ? [] : [['', !t.agent ? 'Choose an agent' : `${agentName(t.agent)} (${a && a.installed ? 'not allowed for runs' : 'not found'})`, true]]), ...agents.map((x) => [x.id, x.name])], listed ? t.agent : '',
    (v) => { const x = agentOf(v); edit(t.id, { agent: v, mode: choiceFor(x).mode, model: '', effort: '' }); }, { 'aria-label': `${t.id}: agent`, 'data-focus': `${t.id}:agent` })];
  if (modes.length > 1) agentRow.push(seg(`${t.id}: mode`, modes.map((m) => [m.id, m.name]), t.mode, (v) => edit(t.id, { mode: v, model: '', effort: '' })));
  if (a) {
    const c = SW.controls(a, t.mode);
    const models = c.model ? (a.models || []) : [];
    if (models.length) agentRow.push(sel([['', 'The agent\'s own model'], ...models.map((m) => [m.id, m.name || m.id])], t.model, (v) => edit(t.id, { model: v, effort: '' }), { 'aria-label': `${t.id}: model` }));
    const levels = SW.effortRows(a, t.mode, t.model);
    if (levels.length) agentRow.push(sel([['', 'Its own reasoning level'], ...levels.map((e) => [e.id, e.name])], t.effort, (v) => edit(t.id, { effort: v }), { 'aria-label': `${t.id}: reasoning level` }));
  }
  body.append(row('Agent', ...agentRow));
  if (a) { const bill = SW.billing(a); body.append(row('Billing', h('span.plain', {}, `${a.vendor}. ${bill.word}${bill.kind === 'api' ? ': paid per use. Each of its briefs is shown to you before it is sent.' : mayTrust(a) ? '' : '. Each of its briefs is shown to you before it is sent.'}`))); }

  const others = run.tasks.filter((x) => x.id !== t.id);
  if (others.length) {
    const chips = h('div.chips', { role: 'group', 'aria-label': `${t.id} starts after` });
    for (const o of others) chips.append(h('button.chipname', { 'aria-pressed': String(t.needs.includes(o.id)), title: o.title, onclick: () => edit(t.id, { needs: t.needs.includes(o.id) ? t.needs.filter((n) => n !== o.id) : [...t.needs, o.id] }) }, o.id));
    body.append(row('Starts after', chips));
  }
  if (t.role === 'review') {
    body.append(row('Reviews', sel([...(t.reviews ? [] : [['', 'Choose the task it reviews', true]]), ...others.map((o) => [o.id, `${o.id}: ${o.title.slice(0, 48)}`])], t.reviews || '', (v) => edit(t.id, { reviews: v, needs: [...new Set([...t.needs, v])] }), { 'aria-label': `${t.id}: reviews` }),
      h('span.plain', {}, 'It looks at what git says changed and at the test result, not at what the other agent said. If it asks for changes, that task goes back to its agent.')));
  }
  body.append(row('May change files', switchBtn(t.writes, `${t.id} may change files`, (on) => edit(t.id, { writes: on })),
    h('span.plain', {}, t.writes ? '' : 'It is asked to change nothing. Okkutsu tells you if files changed while it worked.')));
  if (run.git) {
    const own = others.filter((o) => o.area === 'own');
    const options = [...(t.writes ? [['own', 'A working copy of its own']] : [['project', "The project's folder"]]), ...own.map((o) => [`with:${o.id}`, `${o.id}'s working copy`])];
    if (!options.some(([v]) => v === t.area)) options.unshift([t.area, 'Choose where it works', true]);
    body.append(row('Works in', sel(options, t.area, (v) => edit(t.id, { area: v }), { 'aria-label': `${t.id}: works in` })));
  }
  body.append(row('Run the tests after it', switchBtn(t.tests, `Run the tests after ${t.id}`, (on) => edit(t.id, { tests: on })),
    h('span.plain', {}, t.tests ? 'If they fail, the task goes back to its agent with the result.' : '')));
  body.append(row('Requirements', area(t.requirements, { 'aria-label': `${t.id}: requirements`, placeholder: 'What it must and must not do (optional)', 'data-focus': `${t.id}:req`, maxlength: '4000' }, (v) => edit(t.id, { requirements: v }, false))),
    row('Done when', area(t.criteria, { 'aria-label': `${t.id}: done when`, placeholder: 'How to tell it is done (optional)', 'data-focus': `${t.id}:crit`, maxlength: '2000' }, (v) => edit(t.id, { criteria: v }, false))));
  return box;
}

function limits(b) {
  const l = b.run.limits;
  const most = (b.info.limits || {});
  const nums = (to) => Array.from({ length: to }, (_, i) => [i + 1, String(i + 1)]);
  // What was typed is a limit only when it is an amount. Anything else is said not to be one.
  const wrong = h('span.plain.err', { role: 'status' });
  const cost = field(l.cost === null ? '' : String(l.cost), { 'aria-label': 'Pause when the reported cost reaches', placeholder: 'No limit', inputmode: 'decimal', 'data-focus': 'cost', class: 'short' },
    (v) => {
      const text = v.trim().replace(',', '.');
      const n = text === '' ? null : Number(text);
      const bad = n !== null && !(Number.isFinite(n) && n >= 0);
      wrong.textContent = bad ? 'That is not an amount, so there is no cost limit now.' : '';
      set(b, M.apply(b.run, { type: 'limits', cost: bad ? null : n }), { later: true, quiet: true });
    });
  return h('div.group', {}, h('div.gt', {}, 'Limits'),
    h('div.orow2', {}, h('div.k', {}, 'Agents at work at once'), h('div.v', {}, seg('Agents at work at once', nums(most.agents || M.LIMITS.agents.max), l.agents, (v) => act(b, { type: 'limits', agents: v })))),
    h('div.orow2', {}, h('div.k', {}, 'Attempts for a task'), h('div.v', {}, seg('Attempts for a task', nums(most.attempts || M.LIMITS.attempts.max), l.attempts, (v) => act(b, { type: 'limits', attempts: v })),
      h('span.plain', {}, 'A task that fails its tests or its review goes back to its agent with the reason, until its attempts are used. Then it stops and waits for you.'))),
    h('div.orow2', {}, h('div.k', {}, 'Pause at a reported cost of'), h('div.v', {}, cost, wrong,
      h('span.plain', {}, 'Only what an agent reports itself can be counted: a conversation in Unified Mode, where its agent says what it has cost. An agent in its own terminal reports nothing to Okkutsu, so this limit does not see it.'))));
}

// ----- a run under way -----

/// A question asked in place, where the button was: nothing else opens.
/// The keyboard goes to the question (to what is typed, or else to Cancel: never to the
/// button that goes ahead), and back to where it came from when the question is over.
function ask(P, key, q) {
  const at = document.activeElement;
  const from = P.asking && P.asking.key === key ? P.asking.from : at && (P.body.contains(at) || P.foot.contains(at)) ? nameOf(at) : null;
  P.asking = { key, ...q, value: '', from };
  P.draw();
  if (!focusOn(P, `mark:ask:${key}`)) focusOn(P, `mark:ask:${key}:cancel`);
}
function asking(P, key) {
  const q = P.asking;
  if (!q || q.key !== key) return null;
  const over = () => { if (panel === P && !P.asking) { P.draw(); focusOn(P, q.from); } };
  const box = h('div.oask', { role: 'group', 'aria-label': q.text }, h('span', {}, q.text));
  if (q.input) box.append(field(q.value || '', { 'aria-label': q.input, placeholder: q.input, 'data-focus': `ask:${key}`, maxlength: '2000' }, (v) => { q.value = v; }));
  box.append(h('button.small-btn', { 'data-focus': `ask:${key}:cancel`, onclick: () => { P.asking = null; over(); } }, 'Cancel'),
    h('button.small-btn.strong', { 'data-focus': `ask:${key}:ok`, onclick: () => { const v = q.value; P.asking = null; q.run(v); over(); } }, q.ok));
  return box;
}

function drawRun(P, b) {
  const run = b.run;
  const sum = M.summary(run);
  const { waits } = M.schedule(run);
  const stateWord = run.state === 'ended' ? 'Ended' : run.state === 'paused' ? 'Paused: nothing new starts' : sum.stuck ? 'Going, but nothing can go on until you decide' : 'Going';
  head(P, b, run.name || 'Run', `${shortPath(b.root)} · ${stateWord} · ${sum.done} of ${sum.total} done${sum.areas ? ` · ${plural(sum.areas, 'working copy', 'working copies')}` : ''}`);
  const list = h('div.group.olist', { role: 'list', 'aria-label': 'Tasks' });
  for (const t of run.tasks) list.append(taskRow(P, b, t, waits));
  P.body.append(list);
  copies(P, b);

  const more = h('div.obody');
  more.append(limits(b));
  const lines = h('div.olog', { role: 'log', 'aria-label': 'What happened' });
  for (const l of run.log.slice(-40).reverse()) lines.append(h('div', {}, h('span.at', {}, C.when(new Date(l.at).toISOString())), h('span', {}, l.text)));
  more.append(h('div.group', {}, h('div.gt', {}, 'What happened'), lines,
    h('div.gd', {}, b.info.context ? 'Each brief you sent is kept, word for word, in Project context under Handoffs.' : 'Project context is off for this project, so the briefs you sent are not kept.')));
  P.body.append(h('div.group', {}, kept(P, 'more', 'Limits and what happened', more), more));

  const left = [];
  if (run.state === 'going') left.push(h('button.small-btn', { 'data-focus': 'pause', onclick: () => act(b, { type: 'pause' }) }, 'Pause'));
  if (run.state === 'paused') left.push(h('button.small-btn.strong', { 'data-focus': 'pause', onclick: () => act(b, { type: 'resume' }) }, 'Resume'));
  const open = run.tasks.reduce((n, t) => n + sessionsOf(b, t).length, 0);
  left.push(asking(P, 'end') || h('button.small-btn', { 'data-focus': 'end', onclick: () => ask(P, 'end', {
    text: `${run.state === 'ended' ? 'Clear this run?' : 'End this run?'}${open ? ` ${plural(open, 'session it opened is', 'sessions it opened are')} closed.` : ''} Working copies and their branches stay until you remove them.`,
    ok: run.state === 'ended' ? 'Clear' : 'End run', run: () => endRun(b) }) }, run.state === 'ended' ? 'Clear run' : 'End run'));
  const cost = M.spent(run);
  P.foot.append(...left, h('div.grow'), h('div.why', { role: 'status' },
    [sum.working ? `${sum.working} working` : '', sum.needs ? `${sum.needs} ${sum.needs === 1 ? 'needs' : 'need'} you` : '', sum.failed ? `${sum.failed} stopped or failed` : '',
      cost.any ? `reported cost ${cost.amount.toFixed(2)} ${cost.currency}` : ''].filter(Boolean).join(' · ') || (run.state === 'ended' ? 'Every task is done.' : 'Nothing is working.')));
}

function taskRow(P, b, t, waits) {
  const run = b.run;
  const a = agentOf(t.agent);
  const name = a ? a.name : agentName(t.agent);
  const s = alive(t.session);
  const left = run.limits.attempts - t.attempts;
  const row = h('div.otask.live', { role: 'listitem', 'data-task': t.id, 'data-status': t.status });
  const line = M.statusLine(run, t, waits);
  row.append(h('div.ohead', {}, h('span.pres', { html: presence(STATE[t.status] || 'idle') }), h('span.tid', {}, t.id),
    h('div.otext', {}, h('div.ot', {}, t.title), h('div.os', {}, `${M.ROLE_WORDS[t.role]} · ${name}${t.mode === 'unified' ? ' · Unified' : ''} · ${line}`))));

  const key = `task:${t.id}`;
  const acts = h('div.oacts');
  const btn = (text, run2, strong = false) => h(`button.small-btn${strong ? '.strong' : ''}`, { 'data-focus': `${t.id}:${text}`, onclick: run2 }, text);
  const goto = () => { const id = s.id; P.close(); focusSession(id); };
  const q = asking(P, key);
  if (q) acts.append(q);
  else {
    const stop = () => { const open = sessionsOf(b, t); ask(P, key, { text: open.length ? `Stop ${t.id}? ${label(open[0])} is closed, which ends it. What it changed stays where it is.` : `Stop ${t.id}?`, ok: 'Stop', run: () => stopTask(b, t.id) }); };
    const retry = () => ask(P, key, { text: `Try ${t.id} again (${plural(left, 'attempt', 'attempts')} left).`, input: 'A note for its agent (optional)', ok: 'Try again', run: (note) => act(b, { type: 'retry', task: t.id, note: note.trim() }) });
    const done = () => ask(P, key, { text: `Call ${t.id} done yourself? Nothing checked it.`, ok: 'Call it done', run: () => act(b, { type: 'done', task: t.id }) });
    // No attempt left: said, with what can be done about it.
    const most = (b.info.limits || {}).attempts || M.LIMITS.attempts.max;
    const again = () => (left > 0 ? btn('Try again', retry) : h('span.why.left', {}, `All ${plural(run.limits.attempts, 'attempt is', 'attempts are')} used.${run.limits.attempts < most ? ' Raise the limit under Limits, below, to try again.' : ''}`));
    if (t.status === 'brief') {
      if (b.doing.has('send:' + t.id)) acts.append(h('span.why.left', {}, 'Putting its brief together…'));
      else if (run.state !== 'going') acts.append(h('span.why.left', {}, 'Its brief is shown to you when the run goes on.'), btn('Stop', stop));
      else acts.append(btn('Read the brief', () => readBrief(b, t.id), true), btn('Stop', stop));
    } else if (['starting', 'working', 'checking', 'testing'].includes(t.status)) {
      if (s) acts.append(btn('Go to its tab', goto));
      acts.append(btn('Stop', stop));
    } else if (t.status === 'ask') {
      if (s) acts.append(btn('Go to its tab', goto, true));
      if (t.result && t.result.started) acts.append(btn('Check its work', () => act(b, { type: 'decide', task: t.id, as: 'finished' })));
      if (t.role === 'review' && t.reviews && t.result && t.result.started) acts.append(btn('Approve', () => act(b, { type: 'decide', task: t.id, as: 'approve' })),
        btn('Ask for changes', () => ask(P, key, { text: `Send ${t.reviews} back to its agent yourself, in ${t.id}'s place?`, input: `What should change (it goes into ${t.reviews}'s next brief)`, ok: 'Ask for changes', run: (note) => act(b, { type: 'decide', task: t.id, as: 'changes', note: note.trim() }) })));
      acts.append(again(), btn('Call it done', done), btn('Stop', stop));
    } else if (t.status === 'failed' || t.status === 'stopped') {
      acts.append(again(), btn('Call it done', done));
    } else if (t.status === 'done' && s) {
      acts.append(btn('Go to its tab', goto), btn('Close its session', () => { api.closeSession(s.id); }));
    }
  }
  if (acts.childNodes.length) row.append(acts);

  const body = h('div.obody');
  row.append(kept(P, t.id, 'Details', body), body);
  const kv = h('div.kv');
  const put = (k, ...v) => kv.append(h('div.k', {}, k), h('div.v', {}, ...v));
  const areaOf = M.areaOf(run, t);
  const copy = areaOf === 'project' ? null : (b.info.areas || []).find((x) => x.run === run.id && x.task === areaOf);
  put('Works in', areaOf === 'project' ? `${shortPath(b.root)}, the project's own folder${t.writes ? '' : ', asked to change nothing'}` : copy ? `${copy.path}, on the branch ${copy.branch}` : `${areaOf === t.id ? 'A working copy of its own' : `${areaOf}'s working copy`}, made when it starts`);
  if (t.needs.length) put('Starts after', t.needs.join(', '));
  if (t.reviews) put('Reviews', t.reviews);
  put('Attempts', `${t.attempts} of ${run.limits.attempts}`);
  if (t.requirements) put('Requirements', h('span.pre', {}, t.requirements));
  if (t.criteria) put('Done when', h('span.pre', {}, t.criteria));
  if (t.cause) put('Sent back because', t.cause.kind === 'tests' ? `Its tests failed: ${t.cause.command} ended with ${t.cause.exit}.` : t.cause.kind === 'review' ? `${t.cause.by} asked for changes.` : t.cause.said ? h('span.pre', {}, 'You asked: ', seen(t.cause.said)) : 'You asked for another attempt.');
  const r = t.result;
  if (r && r.said) put(`What ${name} reported`, h('span.gd', {}, 'Its own words. Nobody checked them.'), h('pre.sent', { tabindex: '0' }, seen(r.said)));
  if (r && r.files) {
    if (r.compared === false) put('What changed', run.git ? 'Git could not be asked.' : 'Not known: this run works in the folder itself, where Okkutsu does not ask git what one task changed.');
    else if (t.writes) put('What changed', r.files.length ? h('div.changes', {}, ...r.files.slice(0, 12).map((f) => h('div.chg', {}, h('code', {}, `+${f.added ?? '?'} −${f.deleted ?? '?'}`), h('bdi', {}, f.path))), r.files.length > 12 ? h('div.chg.more', {}, `and ${r.files.length - 12} more`) : null) : 'Git says no file changed.');
    // In the project's own folder others work too: what changed there is not said to be its doing.
    if (r.outside && r.outside.length) put(areaOf === 'project' ? "Changed in the project's folder while it worked (by it, by you or by another agent)" : 'Changed, though it was asked to change nothing', `${r.outside.slice(0, 8).join(', ')}${r.outside.length > 8 ? `, and ${r.outside.length - 8} more` : ''}`);
  }
  if (r && r.test) put('Tests', r.test.exit === null ? `${r.test.command}: no result.` : `${r.test.command} ended with ${r.test.exit} after ${plural(r.test.seconds || 0, 'second', 'seconds')}: ${r.test.exit === 0 ? 'passed' : 'failed'}.`);
  if (t.role === 'review' && r && r.verdict && r.verdict !== 'none') put('Verdict', `${r.verdict === 'approve' ? 'Approve' : 'Changes asked for'}${r.decided ? ', given by you' : ''}`);
  const u = r && r.usage;
  put('Usage', u && u.size ? `${name} reports ${u.used.toLocaleString('en-US')} of ${u.size.toLocaleString('en-US')} tokens of context used${u.cost ? `, ${u.cost.amount} ${u.cost.currency} so far` : ''}.`
    : t.mode === 'unified' ? `${name} has reported none.` : `Not available: in its own terminal ${name} reports usage to you, not to Okkutsu. Ask it there.`);
  if (t.past && t.past.length) put('Earlier attempts', h('div.changes', {}, ...t.past.map((x) => h('div.chg', {}, h('code', {}, String(x.attempt)), h('bdi', {}, x.test ? `tests ended with ${x.test.exit}` : x.verdict && x.verdict !== 'none' ? `verdict: ${x.verdict}` : x.status || 'no report')))));
  body.append(kv);
  // A task that has not begun, or stopped, can be given to another agent.
  if (!['brief', 'starting', 'working', 'checking', 'testing', 'done'].includes(t.status)) {
    const agents = allowed();
    body.append(h('div.orow2', {}, h('div.k', {}, 'Give it to'), h('div.v', {}, sel([...(agents.some((x) => x.id === t.agent) ? [] : [['', `${name} (${a && a.installed ? 'not allowed for runs' : 'not found'})`, true]]), ...agents.map((x) => [x.id, x.name])], agents.some((x) => x.id === t.agent) ? t.agent : '',
      (v) => act(b, { type: 'reassign', task: t.id, agent: v, mode: choiceFor(agentOf(v)).mode }), { 'aria-label': `Give ${t.id} to`, 'data-focus': `${t.id}:give` }))));
  }
  return row;
}

// ----- working copies -----

function copies(P, b) {
  const areas = b.info.areas || [];
  if (!areas.length) return;
  const g = h('div.group', {}, h('div.gt', {}, 'Working copies'),
    h('div.gd', {}, 'Each is a folder of its own on a branch of its own. Look at what changed before you bring it into your folder; nothing is committed for you.'));
  for (const a of areas) {
    const key = `area:${a.run}/${a.task}`;
    const inRun = b.run && b.run.id === a.run;
    const state = a.branchGone ? 'its branch is gone' : `${plural(a.commits || 0, 'commit', 'commits')}${a.integrated ? ', staged in your folder' : ''}${a.there ? '' : ', folder removed'}${a.working ? ', an agent is in it' : ''}`;
    const row = h('div.otask.copy', { 'data-area': `${a.run}/${a.task}` }, h('div.ohead', {}, h('span.tid', {}, a.task),
      h('div.otext', {}, h('div.ot', {}, a.branch), h('div.os', {}, `${a.path} · ${inRun ? 'this run' : 'an earlier run'} · ${state}`))));
    const acts = h('div.oacts');
    const q = asking(P, key);
    const removal = async (branch, lose = false, ignored = false) => {
      P.note = '';
      const r = await native('orch.remove', { root: b.root, run: a.run, task: a.task, branch, lose, ignored }).catch((e) => ({ ok: false, why: words(e) }));
      if (r && r.confirm && r.ignored) {
        // What git ignores in the folder is on no branch: it goes with the folder, so it is asked about.
        ask(P, key, { text: `${plural(r.ignored, 'file or folder in it is', 'files or folders in it are')} ignored by git (build output, or a settings file of your own, say). ${r.ignored === 1 ? 'It is' : 'They are'} on no branch, so ${r.ignored === 1 ? 'it goes' : 'they go'} with the folder.`, ok: 'Remove anyway', run: () => removal(branch, lose, true) });
        return;
      }
      if (r && r.confirm) {
        ask(P, key, { text: `Its branch holds ${plural(r.commits, 'commit', 'commits')} changing ${plural(r.files, 'file', 'files')} that ${r.files === 1 ? 'is' : 'are'} not in your folder as staged. Deleting the branch loses ${r.files === 1 ? 'it' : 'them'}.`, ok: 'Delete anyway', run: () => removal(true, true, ignored) });
        return;
      }
      P.note = r && r.ok ? '' : (r && r.why) || 'It could not be removed.';
      await refresh(b);
      if (panel === P) P.draw();
    };
    if (q) acts.append(q);
    else {
      if (!a.branchGone) acts.append(h('button.small-btn', { 'data-focus': `${key}:review`, onclick: () => review(P, b, a) }, 'Review changes'));
      if (a.there) acts.append(h('button.small-btn', { 'data-focus': `${key}:remove`, onclick: () => { P.note = ''; ask(P, key, { text: 'Remove this folder? What is in it is committed to its branch first, and the branch stays.', ok: 'Remove the folder', run: () => removal(false) }); } }, 'Remove the folder'));
      else acts.append(h('button.small-btn', { 'data-focus': `${key}:branch`, onclick: () => removal(true) }, a.branchGone ? 'Forget it' : 'Delete its branch'));
    }
    row.append(acts);
    g.append(row);
  }
  if (P.note) g.append(h('div.gd.err', { role: 'alert' }, P.note));
  P.body.append(g);
}

async function review(P, b, a) {
  P.review = { area: a, data: null, why: '', said: '', sure: false };
  P.draw();
  try { P.review.data = await native('orch.review', { root: b.root, run: a.run, task: a.task }); } catch (e) { P.review.why = words(e); }
  if (panel === P) P.draw();
}

/// How much of a working copy's changes the review sheet shows at most.
const SHOWN = { files: 500, lines: 4000 };

function drawReview(P, b) {
  const v = P.review;
  const d = v.data;
  const back = h('button.small-btn', { 'data-focus': 'back', onclick: () => { P.review = null; refresh(b); P.draw(); } }, 'Back');
  head(P, b, `Changes in ${v.area.task}'s working copy`, d ? `${d.branch}${d.onto ? `, to go into ${d.onto}` : ''}` : v.area.branch);
  if (!d) { P.body.append(h('div.gd', { role: v.why ? 'alert' : 'status' }, v.why || 'Asking git what changed…')); P.foot.append(back, h('div.grow')); return; }
  const fits = d.merge === 'clean' ? 'They fit the commit your folder is on.'
    : d.merge === 'conflicts' ? `They do not fit: ${d.conflicts.slice(0, 8).join(', ')} ${d.conflicts.length === 1 ? 'was' : 'were'} changed both here and on your folder's branch, and git cannot combine them. Okkutsu merges nothing that conflicts. Bring them together yourself, or have an agent do it in the working copy, then look again.`
      : d.merge === 'programs' ? d.why : 'Git could not say whether they fit your folder\'s branch (a git older than 2.38 cannot), so Okkutsu brings nothing in. You can merge the branch yourself.';
  // What is shown is what is there: a character that cannot be seen is written out, and
  // whatever does not fit on the sheet is said, with how to see it.
  const lines = d.tooLarge || !d.count ? [] : d.diff.split('\n');
  const shown = lines.slice(0, SHOWN.lines).map((line) => M.plain(line));
  const hidden = shown.reduce((n, x) => n + x.hidden, 0);
  const marked = (x) => x.parts.map((part) => (typeof part === 'string' ? part : h('span.unseen', { title: UNSEEN_TITLE }, part.code)));
  const cut = lines.length - shown.length;
  const unlisted = Math.max(0, (d.count || 0) - Math.min(SHOWN.files, (d.files || []).length));
  const range = `git diff ${d.base}..${d.tip}`;
  const missing = d.tooLarge ? `The changes are too large to show line by line here. Look at them in your terminal: ${range}`
    : cut > 0 ? `${plural(cut, 'more line is', 'more lines are')} not shown here. Look at all of them in your terminal: ${range}`
      : unlisted ? `${plural(unlisted, 'more file is', 'more files are')} not listed here. See all of them in your terminal: ${range} --stat` : '';
  P.body.append(h('div.group', {}, h('div.gt', {}, d.count ? `${plural(d.count, 'file', 'files')} changed, in ${plural(d.commits, 'commit', 'commits')} on its branch` : 'Nothing changed on its branch'),
    h('div.gd', { 'data-merge': d.merge }, d.count ? fits : 'There is nothing to bring into your folder.'),
    d.integrated ? h('div.gd', {}, 'These changes are already staged in your folder.') : null,
    d.count && missing ? h('div.gd.err', { role: 'status', 'data-missing': 'true' }, missing) : null,
    hidden ? h('div.gd.err', { role: 'status', 'data-hidden': String(hidden) }, `${plural(hidden, 'character in these lines cannot be seen, or changes', 'characters in these lines cannot be seen, or change')} the order text is shown in. Here ${hidden === 1 ? 'it is' : 'they are'} written out by number and set apart, like `, h('span.unseen', {}, 'U+202E'), '. Text that hides how it reads deserves a closer look.') : null,
    d.lfs ? h('div.gd', { 'data-lfs': 'true' }, 'Some of these files are kept with Git LFS. Git holds a short pointer for each, and the pointer is what is staged: Okkutsu downloads nothing. After you commit, git lfs checkout puts the files themselves in your folder.') : null,
    d.ignored ? h('div.gd', {}, `${plural(d.ignored, 'ignored file or folder is', 'ignored files or folders are')} in the copy too (build output, say). They are not part of these changes, and go when the folder is removed.`) : null));
  if (d.count) {
    const files = h('div.changes', { role: 'list', 'aria-label': 'Files changed' });
    for (const f of d.files.slice(0, SHOWN.files)) files.append(h('div.chg', { role: 'listitem' }, h('code', {}, `+${f.added ?? '?'} −${f.deleted ?? '?'}`), h('bdi', {}, f.path)));
    if (unlisted) files.append(h('div.chg.more', {}, `and ${unlisted} more`));
    const pre = h('pre.diff', { tabindex: '0', 'aria-label': 'The changes, line by line' });
    if (d.tooLarge) pre.append(h('span.gap', {}, missing));
    else {
      for (const x of shown) { const line = x.text; pre.append(h(`span${line.startsWith('+') && !line.startsWith('+++') ? '.add' : line.startsWith('-') && !line.startsWith('---') ? '.del' : line.startsWith('@@') || line.startsWith('diff ') ? '.gap' : ''}`, {}, x.hidden ? marked(x) : line || ' ')); }
      if (cut > 0) pre.append(h('span.gap', {}, missing));
    }
    P.body.append(h('div.group', {}, h('div.gt', {}, 'Files'), files), h('div.group', {}, h('div.gt', {}, 'Line by line'), pre));
  }
  const can = d.merge === 'clean' && d.count > 0 && !d.integrated && !!d.seen;
  const go = h('button.pill.primary', { 'data-focus': 'stage', onclick: async () => {
    // Not everything was shown: staging it is asked about once more, in so many words.
    if (missing && !v.sure) { v.sure = true; v.said = 'Not all of these changes are shown above. Press again to stage them all the same.'; P.draw(); return; }
    go.disabled = true;
    const r = await native('orch.integrate', { root: b.root, seen: d.seen }).catch((e) => ({ ok: false, why: words(e) }));
    if (r && r.ok) { v.said = 'Staged in your folder. Nothing was committed: look with git diff --staged, and commit when you are satisfied.'; d.integrated = true; } else v.said = (r && r.why) || 'Nothing was brought in.';
    // What was shown may no longer be what is there: it is asked for again before another try.
    d.seen = null;
    await refresh(b);
    if (panel === P) P.draw();
  } }, `${missing && v.sure && can ? 'Stage anyway' : 'Stage in my folder'}${d.onto ? ` (${d.onto})` : ''}`);
  go.disabled = !can;
  P.foot.append(back, h('div.grow'), h('div.why', { role: 'status' }, v.said || (can ? 'Staged, never committed. Your uncommitted work is not touched: git refuses if it would be.' : '')), go);
}
