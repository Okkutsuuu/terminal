// The rules of a run (ORCHESTRATION.md), as plain functions: no host, no page. A run is data;
// `apply` gives back the run after something happened, `schedule` says which tasks may start.
// Nothing here starts anything. What an agent wrote is only ever read by `parseReport`, which
// knows four words.

export const LIMITS = { agents: { min: 1, max: 4, def: 2 }, attempts: { min: 1, max: 5, def: 2 } };
export const ROLES = ['plan', 'build', 'test', 'review', 'repair', 'verify', 'other'];
/// The file a task's agent writes when it stops (the host names it the same way).
export const reportFile = (id) => `OKKUTSU-REPORT-${id}.md`;
export const MAX_TASKS = 12;

/// A task that holds an agent, or is about to.
const HOLDING = ['brief', 'starting', 'working'];
/// A task that is in its working area: nothing else may be there.
const IN_AREA = ['brief', 'starting', 'working', 'checking', 'testing'];
/// A task whose working area nothing else may enter: it is there, or what it left there has
/// not been looked at yet and waits for the person's word.
const KEEPS_AREA = [...IN_AREA, 'ask'];
/// A task that waits for the person.
const NEEDS = ['brief', 'ask'];

export const ROLE_WORDS = {
  plan: 'Plan', build: 'Build', test: 'Write tests', review: 'Review', repair: 'Repair', verify: 'Final check', other: 'Task',
};

const clamp = (n, { min, max, def }) => (Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : def);
const one = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
const many = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').slice(0, max);

export function newRun({ root, name = '', git = true, id = null } = {}) {
  const rid = id || 'r' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0');
  return {
    version: 1, id: rid, root, name: one(name, 80), git: !!git, state: 'draft', created: Date.now(),
    limits: { agents: LIMITS.agents.def, attempts: LIMITS.attempts.def, cost: null },
    askEach: true, trusted: [], testCommand: '', tasks: [], log: [],
  };
}

export function newTask(run, f = {}) {
  let n = 1;
  while (run.tasks.some((t) => t.id === 'T' + n)) n++;
  const role = ROLES.includes(f.role) ? f.role : 'other';
  const writes = f.writes !== undefined ? !!f.writes : !['plan', 'review', 'verify'].includes(role);
  return {
    id: 'T' + n, title: one(f.title, 200), requirements: many(f.requirements, 4000), criteria: many(f.criteria, 2000),
    role, needs: [...(f.needs || [])], agent: f.agent || '', mode: f.mode || 'native', model: f.model || '', effort: f.effort || '',
    writes, area: f.area || (writes ? 'own' : 'project'), tests: !!f.tests, reviews: f.reviews || null,
    status: 'waiting', attempts: 0, why: '', cause: null, result: null, past: [], session: null,
  };
}

/// The built-in order of work, for the person to edit: plan, build, tests, review, final check.
export function chain(run, objective, pick = () => ({})) {
  const out = { ...run, tasks: [] };
  const add = (f) => { const t = newTask(out, { ...f, ...pick(f.role) }); out.tasks.push(t); return t; };
  const what = one(objective, 160) || 'the work';
  const plan = add({ role: 'plan', title: `Plan: ${what}`, criteria: 'A short plan: the steps, the files each step touches, and how to tell it works.' });
  const build = add({ role: 'build', title: `Build: ${what}`, needs: [plan.id], tests: true });
  const tests = add({ role: 'test', title: `Tests for: ${what}`, needs: [build.id], area: `with:${build.id}`, tests: true });
  const review = add({ role: 'review', title: `Review: ${what}`, needs: [tests.id], area: `with:${build.id}`, reviews: build.id });
  add({ role: 'verify', title: `Final check: ${what}`, needs: [review.id], area: `with:${build.id}`, tests: true });
  return out;
}

export const task = (run, id) => run.tasks.find((t) => t.id === id) || null;

/// Changing a run that has not started. Each gives back the run; a run that is under way is not changed.
export function add(run, fields = {}) {
  if (run.state !== 'draft' || run.tasks.length >= MAX_TASKS) return run;
  return { ...run, tasks: [...run.tasks, newTask(run, fields)] };
}

export function edit(run, id, fields) {
  if (run.state !== 'draft') return run;
  const keep = ['title', 'requirements', 'criteria', 'role', 'needs', 'agent', 'mode', 'model', 'effort', 'writes', 'area', 'tests', 'reviews'];
  return { ...run, tasks: run.tasks.map((t) => {
    if (t.id !== id) return t;
    const next = { ...t };
    for (const k of keep) if (k in fields) next[k] = fields[k];
    next.title = one(next.title, 200); next.requirements = many(next.requirements, 4000); next.criteria = many(next.criteria, 2000);
    next.needs = [...new Set(next.needs || [])].filter((n) => n !== id);
    // A role sets what goes with it, unless the same change says otherwise.
    if ('role' in fields && !('writes' in fields)) next.writes = !['plan', 'review', 'verify'].includes(fields.role);
    if (('role' in fields || 'writes' in fields) && !('area' in fields) && run.git) {
      if (next.writes && next.area === 'project') next.area = 'own';
      if (!next.writes && next.area === 'own') next.area = 'project';
    }
    if (next.role !== 'review') next.reviews = null;
    // A review comes after the work it reviews and looks where that work is, unless the same
    // change says otherwise: in the project's own folder there would be nothing of it to see.
    if (next.reviews && ('reviews' in fields || 'role' in fields)) {
      if (!('needs' in fields) && !next.needs.includes(next.reviews)) next.needs = [...next.needs, next.reviews];
      const owner = areaOf(run, task(run, next.reviews));
      if (!('area' in fields) && owner !== 'project' && owner !== id) next.area = `with:${owner}`;
    }
    return next;
  }) };
}

/// Takes a task out, and with it every mention of it in the others.
export function drop(run, id) {
  if (run.state !== 'draft') return run;
  return { ...run, tasks: run.tasks.filter((t) => t.id !== id).map((t) => ({ ...t, needs: t.needs.filter((n) => n !== id),
    reviews: t.reviews === id ? null : t.reviews, area: t.area === `with:${id}` ? (t.writes ? 'own' : 'project') : t.area })) };
}

/// The task whose working copy a task works in, or 'project' for the project's own folder.
export function areaOf(run, t, seen = []) {
  if (!t || !run.git) return 'project';
  if (t.area === 'own') return t.id;
  const m = /^with:(T\d+)$/.exec(t.area || '');
  if (!m || seen.includes(t.id)) return 'project';
  const owner = task(run, m[1]);
  return owner ? areaOf(run, owner, [...seen, t.id]) : 'project';
}

/// Why the run cannot start as it is written. Empty when it can.
/// `allowed`: the ids of the agents the person said a run may start, when that is known.
export function problems(run, agents = null, allowed = null) {
  const out = [];
  if (!run.tasks.length) out.push('Add a task first.');
  if (run.tasks.length > MAX_TASKS) out.push(`A run holds ${MAX_TASKS} tasks at most.`);
  const ids = new Set(run.tasks.map((t) => t.id));
  for (const t of run.tasks) {
    if (!t.title) out.push(`${t.id} has no objective.`);
    if (!t.agent) out.push(`${t.id} has no agent.`);
    else if (agents && !agents.some((a) => a.id === t.agent && a.installed !== false)) out.push(`${t.id}'s agent is not installed on this Mac.`);
    else if (allowed && !allowed.includes(t.agent)) out.push(`${t.id}'s agent is not among the agents you allowed runs to start.`);
    for (const n of t.needs) if (!ids.has(n) || n === t.id) out.push(`${t.id} depends on ${n}, which is not a task of this run.`);
    const m = /^with:(T\d+)$/.exec(t.area || '');
    if (m) {
      const owner = task(run, m[1]);
      if (!owner || areaOf(run, owner) === 'project') out.push(`${t.id} is to work in ${m[1]}'s working copy, but ${m[1]} has none.`);
      else if (!after(run, t, owner.id)) out.push(`${t.id} works in ${m[1]}'s working copy, so it must come after ${m[1]}.`);
    } else if (t.area !== 'own' && t.area !== 'project') out.push(`${t.id} has no working area.`);
    if (t.writes && t.area === 'project' && run.git) out.push(`${t.id} may change files, so it needs a working copy, not the project's folder.`);
    if (t.role === 'review') {
      const target = t.reviews && task(run, t.reviews);
      if (!target) out.push(`${t.id} is a review, but does not say which task it reviews.`);
      else if (!after(run, t, target.id)) out.push(`${t.id} reviews ${target.id}, so it must come after it.`);
    } else if (t.reviews) out.push(`${t.id} is not a review, so it cannot send another task back.`);
    if (t.tests && !run.testCommand) out.push(`${t.id} asks for the tests to be run, but the project has no test command yet.`);
  }
  if (cyclic(run)) out.push('The tasks depend on each other in a circle.');
  return [...new Set(out)];
}

/// Whether `t` depends, directly or through others, on the task `id`.
function after(run, t, id, seen = []) {
  if (seen.includes(t.id)) return false;
  return t.needs.some((n) => n === id || (task(run, n) && after(run, task(run, n), id, [...seen, t.id])));
}

function cyclic(run) {
  return run.tasks.some((t) => after(run, t, t.id));
}

const log = (run, text, at = Date.now()) => [...run.log, { at, text: one(text, 300) }].slice(-200);

/// Tasks that wait become ready once everything they need is done. A run whose tasks are all
/// done has ended.
function settle(run) {
  const done = (id) => { const t = task(run, id); return !!t && t.status === 'done'; };
  // A review also waits for the task it reviews, however many tasks lie between the two.
  const open = (t) => t.needs.every(done) && (!t.reviews || done(t.reviews));
  const tasks = run.tasks.map((t) => (t.status === 'waiting' && open(t) ? { ...t, status: 'ready' }
    : t.status === 'ready' && !open(t) ? { ...t, status: 'waiting' } : t));
  let state = run.state, entries = run.log;
  if ((state === 'going' || state === 'paused') && tasks.length && tasks.every((t) => t.status === 'done')) {
    state = 'ended';
    entries = log(run, 'Every task is done. The run has ended.');
  }
  return { ...run, tasks, state, log: entries };
}

const change = (run, id, f) => ({ ...run, tasks: run.tasks.map((t) => (t.id === id ? { ...t, ...f(t) } : t)) });

/// A task goes back for another attempt, or fails when it has none left.
function again(run, id, cause, why) {
  const t = task(run, id);
  if (t.attempts < run.limits.attempts) {
    return { ...change(run, id, (x) => ({ status: 'ready', cause, why: '', past: keep(x), result: null, session: null })),
      log: log(run, `${id} goes back for another attempt: ${why}.`) };
  }
  const said = `${why}, after ${t.attempts} ${t.attempts === 1 ? 'attempt' : 'attempts'}`;
  return { ...change(run, id, () => ({ status: 'failed', why: said, session: null })), log: log(run, `${id} failed: ${said}.`) };
}

const keep = (t) => (t.result ? [...t.past, { attempt: t.attempts, ...t.result }].slice(-5) : t.past);

/// What a finished attempt amounts to, once its evidence is in.
function conclude(run, id) {
  const t = task(run, id);
  const r = t.result || {};
  if (r.status === 'blocked') {
    return { ...change(run, id, () => ({ status: 'ask', why: 'The agent says it is blocked.' })), log: log(run, `${id}: the agent says it is blocked.`) };
  }
  if (t.tests && r.test && !Number.isInteger(r.test.exit)) {
    // Ended from outside, or never started: there is no result, so it is not called a failure.
    return { ...change(run, id, () => ({ status: 'ask', why: 'The tests did not run to their end, so there is no result.' })), log: log(run, `${id}: the tests gave no result.`) };
  }
  if (t.tests && r.test && r.test.exit !== 0) {
    return again(run, id, { kind: 'tests', command: r.test.command, exit: r.test.exit }, `the tests failed (exit status ${r.test.exit})`);
  }
  if (t.role === 'review' && t.reviews) {
    if (r.verdict === 'approve') {
      // A verdict the person gave in the review's place is said as theirs.
      return { ...change(run, id, () => ({ status: 'done', why: r.decided ? 'Approved by you.' : '' })), log: log(run, r.decided ? `You approved ${t.reviews}'s work in ${id}'s place.` : `${id} approved ${t.reviews}'s work.`) };
    }
    if (r.verdict === 'changes') return sendBack(run, t);
    return { ...change(run, id, () => ({ status: 'ask', why: 'The review gave no clear verdict.' })), log: log(run, `${id} gave no clear verdict.`) };
  }
  return { ...change(run, id, () => ({ status: 'done', why: '' })), log: log(run, `${id} is done.`) };
}

/// A review asked for changes: the task it reviewed is tried again, and the review after it.
function sendBack(run, review) {
  const target = task(run, review.reviews);
  const said = (review.result && review.result.said) || '';
  if (!target) return change(run, review.id, () => ({ status: 'ask', why: 'The task it reviews is no longer in the run.' }));
  if (target.attempts >= run.limits.attempts) {
    // No attempt is left: the work fails, and the review waits for it like everything after it.
    const why = `the review (${review.id}) still asks for changes, after ${target.attempts} ${target.attempts === 1 ? 'attempt' : 'attempts'}`;
    let out = change(run, target.id, () => ({ status: 'failed', why, session: null }));
    out = change(out, review.id, (x) => ({ status: 'waiting', why: '', past: keep(x), result: null, session: null }));
    return { ...out, log: log(out, `${target.id} failed: ${why}.`) };
  }
  let out = change(run, target.id, (x) => ({ status: 'ready', cause: { kind: 'review', by: review.id, said }, why: '', past: keep(x), result: null, session: null }));
  // The review runs again after it. Tasks between the two are not done again: what they made
  // is still in the working copy, and the project's tests run with the new attempt.
  out = change(out, review.id, (x) => ({ status: 'waiting', why: '', past: keep(x), result: null, session: null }));
  return { ...out, log: log(out, `${review.id} asks for changes: ${target.id} goes back for another attempt.`) };
}

/// The run after something happened. Unknown or out-of-place events change nothing.
export function apply(run, e) {
  const t = e.task ? task(run, e.task) : null;
  const on = (...statuses) => t && statuses.includes(t.status);
  let out = run;
  switch (e.type) {
    case 'start':
      if (run.state !== 'draft' || problems(run).length) return run;
      out = { ...run, state: 'going', log: log(run, 'The run was started.') };
      break;
    case 'pause':
      if (run.state !== 'going') return run;
      out = { ...run, state: 'paused', log: log(run, e.why || 'Scheduling was paused. Agents that are working carry on.') };
      break;
    case 'resume':
      if (run.state !== 'paused') return run;
      out = { ...run, state: 'going', log: log(run, 'Scheduling goes on.') };
      break;
    case 'limits':
      out = { ...run, limits: { agents: clamp(e.agents, { ...LIMITS.agents, def: run.limits.agents }), attempts: clamp(e.attempts, { ...LIMITS.attempts, def: run.limits.attempts }),
        cost: 'cost' in e ? amount(e.cost) : run.limits.cost } };
      break;
    case 'picked':
      if (!on('ready') || run.state !== 'going') return run;
      out = change(run, t.id, () => ({ status: 'brief', why: '' }));
      break;
    case 'unpicked':
      // The brief was not sent after all: back in line.
      if (!on('brief', 'starting')) return run;
      out = change(run, t.id, () => ({ status: 'ready' }));
      break;
    case 'sending':
      if (!on('brief')) return run;
      out = change(run, t.id, () => ({ status: 'starting' }));
      break;
    case 'trust':
      // "Do not ask again for this agent in this run."
      out = { ...run, trusted: [...new Set([...(run.trusted || []), e.agent])] };
      break;
    case 'started':
      if (!on('brief', 'starting')) return run;
      out = { ...change(run, t.id, (x) => ({ status: 'working', attempts: x.attempts + 1, session: e.session, cause: null, why: '',
        result: { started: e.at || Date.now() } })), log: log(run, `${t.id} started: attempt ${t.attempts + 1} of ${run.limits.attempts}.`) };
      break;
    case 'startFailed':
      // `spent`: a session was started with the brief before it failed, so the start counts.
      if (!on('brief', 'starting')) return run;
      out = { ...change(run, t.id, (x) => ({ status: 'ask', why: one(e.why, 300) || 'Its agent could not be started.', session: null, attempts: x.attempts + (e.spent ? 1 : 0) })),
        log: log(run, `${t.id} could not start: ${one(e.why, 200) || 'its agent could not be started'}.`) };
      break;
    case 'usage': {
      // What a conversation's agent reports about itself. A cost that reaches the run's limit
      // pauses scheduling; nothing that is working is ended.
      if (!on('working', 'ask')) return run;
      const u = e.usage || {};
      const cost = u.cost && Number.isFinite(Number(u.cost.amount)) ? { amount: Number(u.cost.amount), currency: one(u.cost.currency, 8) } : null;
      out = change(run, t.id, (x) => ({ result: { ...x.result, usage: { used: Number(u.used) || 0, size: Number(u.size) || 0, cost } } }));
      if (out.state === 'going' && out.limits.cost !== null && spent(out).amount >= out.limits.cost) {
        out = { ...out, state: 'paused', log: log(out, `The cost the agents report has reached this run's limit (${out.limits.cost}). Scheduling is paused.`) };
      }
      break;
    }
    case 'reported': {
      if (!on('working', 'ask')) return run;
      const read = parseReport(e.said || '');
      out = change(run, t.id, (x) => ({ status: 'checking', why: '',
        result: { ...x.result, said: many(e.said, 8000), status: read.status, verdict: read.verdict, ended: e.at || Date.now() } }));
      break;
    }
    case 'silent':
      // Its session ended, or its turn did, and there is no report: the person says what that means.
      if (!on('working')) return run;
      out = { ...change(run, t.id, (x) => ({ status: 'ask', session: e.how === 'exit' ? null : x.session,
        why: one(e.why, 300) || (e.how === 'exit' ? 'Its session ended without a report.' : 'It stopped without a report. It may be waiting for you in its conversation.') })),
        log: log(run, `${t.id} stopped without a report.`) };
      break;
    case 'checked': {
      if (!on('checking')) return run;
      // A report that was found only now (written late) is read like any other.
      const late = e.said && !(t.result && t.result.said) ? parseReport(e.said) : null;
      out = change(run, t.id, (x) => ({ result: { ...x.result, files: (e.files || []).slice(0, 200), commits: e.commits || 0, outside: (e.outside || []).slice(0, 50), compared: e.compared !== false,
        ...(late ? { said: many(e.said, 8000), verdict: late.verdict, status: x.result && x.result.decided ? x.result.status : late.status } : {}) } }));
      if (e.problem) {
        // Its work could not be put on its branch (the copy is on another branch, say): nothing is assumed.
        out = { ...change(out, t.id, () => ({ status: 'ask', why: one(e.problem, 300) })), log: log(out, `${t.id}: ${one(e.problem, 200)}`) };
      } else if (t.tests && run.testCommand) out = change(out, t.id, () => ({ status: 'testing' }));
      else out = conclude(out, t.id);
      break;
    }
    case 'tested':
      if (!on('testing')) return run;
      out = change(run, t.id, (x) => ({ result: { ...x.result, test: { command: one(e.command, 300), exit: Number.isInteger(e.exit) ? e.exit : null, seconds: e.seconds, at: e.at || Date.now() } } }));
      out = conclude(out, t.id);
      break;
    case 'decide':
      // The person's word on a task that waits for them.
      if (!on('ask')) return run;
      if (e.as === 'finished') {
        // Only work that was begun can be looked at.
        if (!(t.result && t.result.started)) return run;
        out = change(run, t.id, (x) => ({ status: 'checking', why: '', result: { ...(x.result || {}), status: 'finished', decided: true, ended: Date.now() } }));
      } else if (e.as === 'approve' || e.as === 'changes') {
        if (t.role !== 'review') return run;
        out = conclude(change(run, t.id, (x) => ({ result: { ...(x.result || {}), verdict: e.as, status: 'finished', decided: true } })), t.id);
      } else return run;
      break;
    case 'retry':
      if (!on('ask', 'failed', 'stopped')) return run;
      if (t.attempts >= run.limits.attempts) return run;
      out = { ...change(run, t.id, (x) => ({ status: 'waiting', why: '', past: keep(x), result: null, session: null, cause: e.note ? { kind: 'person', said: many(e.note, 2000) } : x.cause })),
        log: log(run, `${t.id} will be tried again.`) };
      break;
    case 'done':
      // The person calls it done themselves. Said as theirs, never as checked.
      if (!on('ask', 'failed', 'stopped')) return run;
      out = { ...change(run, t.id, (x) => ({ status: 'done', why: 'Called done by you.', result: { ...(x.result || {}), decided: true } })), log: log(run, `${t.id} was called done by you.`) };
      break;
    case 'stop':
      if (!t || ['done', 'failed', 'stopped'].includes(t.status)) return run;
      out = { ...change(run, t.id, () => ({ status: 'stopped', why: 'Stopped by you.', session: null })), log: log(run, `${t.id} was stopped.`) };
      break;
    case 'reassign':
      if (!t || IN_AREA.includes(t.status) || t.status === 'done') return run;
      out = { ...change(run, t.id, () => ({ agent: e.agent, mode: e.mode || 'native', model: e.model || '', effort: e.effort || '' })),
        log: log(run, `${t.id} was given to another agent.`) };
      break;
    case 'interrupted':
      // Okkutsu was closed in the middle of the run. Nothing is started again by itself.
      // `alive`: sessions that kept running (only the interface started over). Their tasks carry on.
      out = { ...run, state: run.state === 'going' ? 'paused' : run.state, tasks: run.tasks.map((x) => (
        x.status === 'working' && (e.alive || []).includes(x.session) ? x
        : HOLDING.includes(x.status) ? { ...x, status: x.status === 'working' ? 'ask' : 'ready', session: null, why: x.status === 'working' ? 'Okkutsu was closed while it was working. Its working copy is as it left it.' : '' }
          : x.status === 'checking' || x.status === 'testing' ? { ...x, status: 'ask', session: null, why: 'Okkutsu was closed before its work was checked.' } : x)) };
      if (out.state !== run.state) out = { ...out, log: log(out, 'Okkutsu was closed during the run. It is paused: nothing starts until you say so.') };
      break;
    default:
      return run;
  }
  return settle(out);
}

/// Which ready tasks may start now, in order, and why the others wait.
export function schedule(run) {
  const start = [], waits = {};
  if (run.state !== 'going') return { start, waits };
  let free = run.limits.agents - run.tasks.filter((t) => HOLDING.includes(t.status)).length;
  const taken = new Map();
  for (const t of run.tasks) if (KEEPS_AREA.includes(t.status)) taken.set(areaOf(run, t), [...(taken.get(areaOf(run, t)) || []), t]);
  for (const t of run.tasks) {
    if (t.status !== 'ready') continue;
    if (t.attempts >= run.limits.attempts) { waits[t.id] = 'It has used all its attempts.'; continue; }
    const area = areaOf(run, t);
    const there = taken.get(area) || [];
    // The project's own folder can be read by several at once in a repository; nothing else is shared.
    const shared = area === 'project' && run.git && !t.writes && there.every((x) => !x.writes);
    if (there.length && !shared) { waits[t.id] = `Waiting for ${there[0].id} to leave ${area === 'project' ? "the project's folder" : 'its working copy'}.`; continue; }
    if (free <= 0) { waits[t.id] = `Waiting: ${run.limits.agents} ${run.limits.agents === 1 ? 'agent is' : 'agents are'} working, which is the limit.`; continue; }
    free--;
    taken.set(area, [...there, t]);
    start.push(t.id);
  }
  return { start, waits };
}

const amount = (n) => (n === null || n === undefined || n === '' || !Number.isFinite(Number(n)) || Number(n) < 0 ? null : Number(n));

/// What the run's agents have reported as cost, added up: this attempt's and earlier ones'.
/// Only a conversation's agent reports one, and not all do: it is what was reported, no more.
export function spent(run) {
  let total = 0, currency = '', any = false;
  for (const t of run.tasks) {
    for (const r of [...(t.past || []), t.result]) {
      const c = r && r.usage && r.usage.cost;
      if (!c || !Number.isFinite(c.amount)) continue;
      total += c.amount; currency = c.currency || currency; any = true;
    }
  }
  return { amount: total, currency, any };
}

/// The two words Okkutsu reads from a report. Anything else is "none", and goes to the person.
export function parseReport(text) {
  const out = { status: 'none', verdict: 'none' };
  const lines = String(text || '').split(/\r?\n/).slice(0, 12);
  for (const line of lines) {
    const m = /^\s*(?:\*\*)?(STATUS|VERDICT)(?:\*\*)?\s*:\s*(?:\*\*)?\s*([A-Za-z]+)/i.exec(line);
    if (!m) continue;
    const word = m[2].toLowerCase();
    if (m[1].toUpperCase() === 'STATUS' && out.status === 'none' && (word === 'finished' || word === 'blocked')) out.status = word;
    if (m[1].toUpperCase() === 'VERDICT' && out.verdict === 'none' && (word === 'approve' || word === 'changes')) out.verdict = word;
  }
  return out;
}

/// Counts for the bar and the panel's first line.
export function summary(run) {
  if (!run) return { total: 0, working: 0, needs: 0, done: 0, failed: 0, stuck: false, areas: 0 };
  const count = (...s) => run.tasks.filter((t) => s.includes(t.status)).length;
  const working = count('starting', 'working', 'checking', 'testing');
  const needs = count(...NEEDS);
  const moving = working + needs + (run.state === 'going' ? schedule(run).start.length : 0);
  return {
    total: run.tasks.length, working, needs, done: count('done'), failed: count('failed', 'stopped'),
    // Going, with nothing able to go on: the run says what it waits for.
    stuck: run.state === 'going' && moving === 0 && count('done') < run.tasks.length,
    areas: new Set(run.tasks.map((t) => areaOf(run, t)).filter((a) => a !== 'project')).size,
  };
}

/// One line on where a task stands, for its row.
export function statusLine(run, t, waits = {}) {
  const n = `attempt ${t.attempts} of ${run.limits.attempts}`;
  switch (t.status) {
    case 'waiting': {
      const open = [...new Set([...t.needs, ...(t.reviews ? [t.reviews] : [])])].filter((id) => (task(run, id) || {}).status !== 'done');
      const bad = open.filter((id) => ['failed', 'stopped'].includes((task(run, id) || {}).status));
      return bad.length ? `Waiting for ${bad.join(', ')}, which ${bad.length === 1 ? 'is' : 'are'} not going on` : `Waiting for ${open.join(', ')}`;
    }
    case 'ready': return run.state === 'going' ? (waits[t.id] || 'Ready') : run.state === 'paused' ? 'Ready. Scheduling is paused' : 'Ready';
    case 'brief': return 'Brief ready for you to read';
    case 'starting': return 'Starting';
    case 'working': return `Working, ${n}`;
    case 'checking': return 'Looking at what changed';
    case 'testing': return 'Running the tests';
    case 'ask': return t.why || 'Waiting for you';
    case 'done': return t.why || (t.attempts > 1 ? `Done, in ${t.attempts} attempts` : 'Done');
    case 'failed': return `Failed: ${t.why}`;
    case 'stopped': return t.why || 'Stopped';
    default: return t.status;
  }
}

/// A run as it is kept: only known fields, cut to size. Used before saving and after loading.
export function tidy(run) {
  if (!run || typeof run !== 'object' || !Array.isArray(run.tasks)) return null;
  const states = ['draft', 'going', 'paused', 'ended'];
  const statuses = ['waiting', 'ready', 'brief', 'starting', 'working', 'checking', 'testing', 'ask', 'done', 'failed', 'stopped'];
  const ids = run.tasks.map((t) => String(t.id)).filter((id) => /^T\d{1,3}$/.test(id));
  return {
    version: 1, id: /^r[0-9a-f]{6}$/.test(run.id) ? run.id : newRun({}).id, root: String(run.root || ''), name: one(run.name, 80), git: !!run.git,
    state: states.includes(run.state) ? run.state : 'draft', created: Number(run.created) || Date.now(),
    limits: { agents: clamp(run.limits && run.limits.agents, LIMITS.agents), attempts: clamp(run.limits && run.limits.attempts, LIMITS.attempts), cost: amount(run.limits && run.limits.cost) },
    askEach: run.askEach !== false, trusted: (run.trusted || []).map((a) => one(a, 40)).slice(0, 12), testCommand: one(run.testCommand, 300),
    tasks: run.tasks.filter((t) => ids.includes(String(t.id))).slice(0, MAX_TASKS).map((t) => ({
      id: t.id, title: one(t.title, 200), requirements: many(t.requirements, 4000), criteria: many(t.criteria, 2000),
      role: ROLES.includes(t.role) ? t.role : 'other', needs: (t.needs || []).filter((n) => ids.includes(n) && n !== t.id),
      agent: one(t.agent, 40), mode: t.mode === 'unified' ? 'unified' : 'native', model: one(t.model, 80), effort: one(t.effort, 40),
      writes: !!t.writes, area: /^(own|project|with:T\d{1,3})$/.test(t.area) ? t.area : 'project', tests: !!t.tests,
      reviews: ids.includes(t.reviews) ? t.reviews : null, status: statuses.includes(t.status) ? t.status : 'waiting',
      attempts: Math.max(0, Math.min(LIMITS.attempts.max, Number(t.attempts) || 0)), why: one(t.why, 300), cause: t.cause || null,
      result: t.result || null, past: (t.past || []).slice(-5), session: Number.isInteger(t.session) ? t.session : null,
    })),
    log: (run.log || []).slice(-200).map((l) => ({ at: Number(l.at) || 0, text: one(l.text, 300) })),
  };
}
