import test from 'node:test';
import assert from 'node:assert/strict';
import { newRun, newTask, chain, problems, apply, schedule, parseReport, summary, statusLine, areaOf, task, tidy, add, edit, drop, spent, plain, ground, MAX_TASKS, LIMITS } from '../js/orchmodel.js';

const AGENTS = [{ id: 'claude' }, { id: 'codex' }, { id: 'grok' }];
const pick = (role) => ({ agent: role === 'review' ? 'codex' : 'claude' });

function started(objective = 'add a divide function') {
  let run = chain({ ...newRun({ root: '/p', name: 'p', id: 'r00000a' }), testCommand: 'node test.js' }, objective, pick);
  assert.deepEqual(problems(run, AGENTS), []);
  run = apply(run, { type: 'start' });
  return run;
}

/// One whole attempt of a task: picked, started, reported, checked, and tested where asked.
function attempt(run, id, { said = 'STATUS: finished', exit = 0, session = 1 } = {}) {
  run = apply(run, { type: 'picked', task: id });
  run = apply(run, { type: 'started', task: id, session });
  run = apply(run, { type: 'reported', task: id, said });
  run = apply(run, { type: 'checked', task: id, files: [{ path: 'calc.js', code: 'M' }], commits: 1 });
  if (task(run, id).status === 'testing') run = apply(run, { type: 'tested', task: id, command: run.testCommand, exit, seconds: 1 });
  return run;
}

const status = (run) => Object.fromEntries(run.tasks.map((t) => [t.id, t.status]));

test('the built-in chain is five tasks that can start as written, once each has an agent', () => {
  const bare = chain(newRun({ root: '/p' }), 'x');
  assert.equal(bare.tasks.length, 5);
  assert.ok(problems(bare, AGENTS).some((p) => /has no agent/.test(p)));
  assert.ok(problems(bare, AGENTS).some((p) => /no test command/.test(p)));
  const run = started();
  assert.equal(run.state, 'going');
  assert.deepEqual(status(run), { T1: 'ready', T2: 'waiting', T3: 'waiting', T4: 'waiting', T5: 'waiting' });
  assert.deepEqual(run.tasks.map((t) => areaOf(run, t)), ['project', 'T2', 'T2', 'T2', 'T2']);
  assert.deepEqual(run.tasks.map((t) => t.writes), [false, true, true, false, false]);
});

test('a run with a mistake in it does not start, and says what the mistake is', () => {
  let run = newRun({ root: '/p' });
  assert.deepEqual(problems(run), ['Add a task first.']);
  const a = newTask(run, { title: 'a', agent: 'claude', role: 'build', needs: ['T2'] });
  run = { ...run, tasks: [a] };
  const b = newTask(run, { title: 'b', agent: 'claude', role: 'build', needs: ['T1'] });
  run = { ...run, tasks: [a, b] };
  assert.ok(problems(run).includes('The tasks depend on each other in a circle.'));
  assert.equal(apply(run, { type: 'start' }).state, 'draft');
  // A review has to say what it reviews, and come after it.
  let r2 = newRun({ root: '/p' });
  const build = newTask(r2, { title: 'build', agent: 'claude', role: 'build' });
  r2 = { ...r2, tasks: [build] };
  const review = newTask(r2, { title: 'review', agent: 'codex', role: 'review', area: 'with:T1' });
  r2 = { ...r2, tasks: [build, review] };
  assert.ok(problems(r2).some((p) => /does not say which task it reviews/.test(p)));
  assert.ok(problems(r2).some((p) => /must come after T1/.test(p)));
  r2 = { ...r2, tasks: [build, { ...review, reviews: 'T1', needs: ['T1'] }] };
  assert.deepEqual(problems(r2), []);
  // A task that may change files cannot have the project's own folder in a repository.
  const loose = { ...r2, tasks: [{ ...build, area: 'project' }] };
  assert.ok(problems(loose).some((p) => /needs a working copy/.test(p)));
  assert.ok(problems({ ...r2, tasks: [{ ...build, agent: 'gemini' }] }, AGENTS).some((p) => /not installed/.test(p)));
});

test('tasks start in order, each when what it needs is done, and the run ends when all are', () => {
  let run = started();
  assert.deepEqual(schedule(run).start, ['T1']);
  run = attempt(run, 'T1');
  assert.equal(task(run, 'T1').status, 'done');
  assert.deepEqual(schedule(run).start, ['T2']);
  run = attempt(run, 'T2');
  run = attempt(run, 'T3');
  run = attempt(run, 'T4', { said: 'STATUS: finished\nVERDICT: approve' });
  assert.equal(run.state, 'going');
  run = attempt(run, 'T5');
  assert.equal(run.state, 'ended');
  assert.ok(run.tasks.every((t) => t.status === 'done' && t.attempts === 1));
  assert.deepEqual(schedule(run).start, []);
});

test('no more agents work at once than the limit, and one at a time in a working copy', () => {
  let run = { ...newRun({ root: '/p' }), testCommand: '' };
  for (const title of ['frontend', 'backend', 'docs']) run = { ...run, tasks: [...run.tasks, newTask(run, { title, agent: 'claude', role: 'build' })] };
  run = { ...run, tasks: [...run.tasks, newTask(run, { title: 'more frontend', agent: 'codex', role: 'repair', area: 'with:T1' })] };
  // T4 works in T1's copy, so the run as written is refused until T4 comes after T1.
  assert.ok(problems(run).some((p) => /T4 works in T1's working copy, so it must come after T1/.test(p)));
  run = apply(run, { type: 'start' });
  assert.equal(run.state, 'draft');
  run = { ...run, tasks: run.tasks.map((t) => (t.id === 'T4' ? { ...t, needs: ['T1'] } : t)) };
  run = apply(run, { type: 'start' });
  assert.equal(run.state, 'going');
  let s = schedule(run);
  assert.deepEqual(s.start, ['T1', 'T2']);
  assert.match(s.waits.T3, /2 agents are working, which is the limit/);
  run = apply(apply(run, { type: 'picked', task: 'T1' }), { type: 'picked', task: 'T2' });
  assert.deepEqual(schedule(run).start, []);
  run = apply(run, { type: 'started', task: 'T1', session: 1 });
  run = apply(run, { type: 'reported', task: 'T1', said: 'STATUS: finished' });
  // T1 is being checked: it holds no agent any more, but it is still in its working copy.
  assert.deepEqual(schedule(run).start, ['T3']);
  run = apply(run, { type: 'checked', task: 'T1', files: [] });
  assert.equal(task(run, 'T1').status, 'done');
  run = apply(run, { type: 'limits', agents: 4, attempts: 2 });
  assert.deepEqual(schedule(run).start, ['T3', 'T4']);
  assert.equal(apply(run, { type: 'limits', agents: 99, attempts: 0 }).limits.agents, LIMITS.agents.max);
  assert.equal(apply(run, { type: 'limits', agents: 99, attempts: 0 }).limits.attempts, LIMITS.attempts.min);
});

test('several may read the project folder at once in a repository; without git everything is one at a time', () => {
  let run = newRun({ root: '/p' });
  for (const title of ['plan a', 'plan b']) run = { ...run, tasks: [...run.tasks, newTask(run, { title, agent: 'claude', role: 'plan' })] };
  run = apply(run, { type: 'start' });
  assert.deepEqual(schedule(run).start, ['T1', 'T2']);
  let plain = newRun({ root: '/p', git: false });
  for (const title of ['a', 'b']) plain = { ...plain, tasks: [...plain.tasks, newTask(plain, { title, agent: 'claude', role: 'build' })] };
  assert.deepEqual(problems(plain), []);
  plain = apply(plain, { type: 'start' });
  assert.deepEqual(plain.tasks.map((t) => areaOf(plain, t)), ['project', 'project']);
  const s = schedule(plain);
  assert.deepEqual(s.start, ['T1']);
  assert.match(s.waits.T2, /Waiting for T1 to leave the project's folder/);
});

test('pausing stops new starts and nothing else', () => {
  let run = started();
  run = apply(run, { type: 'picked', task: 'T1' });
  run = apply(run, { type: 'started', task: 'T1', session: 1 });
  run = apply(run, { type: 'pause' });
  assert.equal(run.state, 'paused');
  run = apply(run, { type: 'reported', task: 'T1', said: 'STATUS: finished' });
  run = apply(run, { type: 'checked', task: 'T1', files: [] });
  assert.equal(task(run, 'T1').status, 'done');
  assert.equal(task(run, 'T2').status, 'ready');
  assert.deepEqual(schedule(run).start, []);
  assert.equal(apply(run, { type: 'picked', task: 'T2' }), run);
  run = apply(run, { type: 'resume' });
  assert.deepEqual(schedule(run).start, ['T2']);
});

test('failing tests send a task back, with the reason, and stop at the limit', () => {
  let run = attempt(started(), 'T1');
  run = attempt(run, 'T2', { exit: 1 });
  let t = task(run, 'T2');
  assert.equal(t.status, 'ready');
  assert.deepEqual(t.cause, { kind: 'tests', command: 'node test.js', exit: 1 });
  assert.equal(t.past.length, 1);
  assert.equal(t.past[0].test.exit, 1);
  run = attempt(run, 'T2', { exit: 2 });
  t = task(run, 'T2');
  assert.equal(t.status, 'failed');
  assert.match(t.why, /the tests failed \(exit status 2\), after 2 attempts/);
  assert.equal(t.attempts, 2);
  // Nothing else can go on, and the run says so instead of trying again.
  assert.deepEqual(schedule(run).start, []);
  assert.equal(summary(run).stuck, true);
  assert.match(statusLine(run, task(run, 'T3')), /Waiting for T2, which is not going on/);
  assert.equal(apply(run, { type: 'retry', task: 'T2' }), run);
  // Only the person raising the limit opens another attempt.
  run = apply(apply(run, { type: 'limits', agents: 2, attempts: 3 }), { type: 'retry', task: 'T2' });
  assert.equal(task(run, 'T2').status, 'ready');
  run = attempt(run, 'T2');
  assert.equal(task(run, 'T2').status, 'done');
  assert.equal(task(run, 'T2').attempts, 3);
});

test('a review that asks for changes sends the work back, and the loop is bounded', () => {
  let run = attempt(attempt(attempt(started(), 'T1'), 'T2'), 'T3');
  run = attempt(run, 'T4', { said: 'VERDICT: changes\n\n## Problems that remain\ndivide(1, 0) returns Infinity' });
  assert.equal(task(run, 'T2').status, 'ready');
  assert.equal(task(run, 'T2').cause.kind, 'review');
  assert.match(task(run, 'T2').cause.said, /Infinity/);
  assert.equal(task(run, 'T4').status, 'waiting');
  assert.equal(task(run, 'T3').status, 'done');
  run = attempt(run, 'T2');
  assert.equal(task(run, 'T4').status, 'ready');
  // The second review still asks for changes: T2 has no attempt left, so it fails. Nothing loops.
  run = attempt(run, 'T4', { said: 'STATUS: finished\nVERDICT: changes' });
  assert.equal(task(run, 'T2').status, 'failed');
  assert.match(task(run, 'T2').why, /the review \(T4\) still asks for changes, after 2 attempts/);
  assert.equal(task(run, 'T4').status, 'waiting');
  assert.equal(task(run, 'T4').past.at(-1).verdict, 'changes');
  assert.match(statusLine(run, task(run, 'T4')), /Waiting for T2, which is not going on/);
  assert.equal(task(run, 'T5').status, 'waiting');
  const starts = run.tasks.reduce((n, t) => n + t.attempts, 0);
  assert.ok(starts <= run.tasks.length * run.limits.attempts);
  assert.equal(run.state, 'going');
  assert.equal(summary(run).stuck, true);
});

test('a review with no clear verdict, and an agent that says it is blocked, wait for the person', () => {
  let run = attempt(attempt(attempt(started(), 'T1'), 'T2'), 'T3');
  run = attempt(run, 'T4', { said: 'Looks fine to me overall I think.' });
  assert.equal(task(run, 'T4').status, 'ask');
  assert.match(task(run, 'T4').why, /no clear verdict/);
  assert.equal(summary(run).needs, 1);
  const approved = apply(run, { type: 'decide', task: 'T4', as: 'approve' });
  assert.equal(task(approved, 'T4').status, 'done');
  assert.equal(task(approved, 'T4').result.decided, true);
  const back = apply(run, { type: 'decide', task: 'T4', as: 'changes' });
  assert.equal(task(back, 'T2').status, 'ready');
  // A verdict is only a review's to give.
  let blocked = attempt(started(), 'T1', { said: 'STATUS: blocked\nI cannot find the repository.' });
  assert.equal(task(blocked, 'T1').status, 'ask');
  assert.equal(apply(blocked, { type: 'decide', task: 'T1', as: 'approve' }), blocked);
  blocked = apply(blocked, { type: 'done', task: 'T1' });
  assert.equal(task(blocked, 'T1').status, 'done');
  assert.equal(task(blocked, 'T1').why, 'Called done by you.');
});

test('a start that fails, and a session that ends without a report, are the person\'s to decide', () => {
  let run = started();
  run = apply(run, { type: 'picked', task: 'T1' });
  run = apply(run, { type: 'startFailed', task: 'T1', why: 'Claude Code needs you to sign in again.' });
  let t = task(run, 'T1');
  assert.equal(t.status, 'ask');
  assert.equal(t.attempts, 0);
  assert.match(t.why, /sign in again/);
  // Give it to another agent and try again.
  run = apply(run, { type: 'reassign', task: 'T1', agent: 'grok', mode: 'unified' });
  run = apply(run, { type: 'retry', task: 'T1' });
  assert.equal(task(run, 'T1').agent, 'grok');
  assert.equal(task(run, 'T1').status, 'ready');
  run = apply(run, { type: 'picked', task: 'T1' });
  run = apply(run, { type: 'started', task: 'T1', session: 7 });
  run = apply(run, { type: 'silent', task: 'T1', how: 'exit' });
  t = task(run, 'T1');
  assert.equal(t.status, 'ask');
  assert.equal(t.session, null);
  assert.match(t.why, /ended without a report/);
  // "It is finished": its work is looked at like any other.
  run = apply(run, { type: 'decide', task: 'T1', as: 'finished' });
  assert.equal(task(run, 'T1').status, 'checking');
  run = apply(run, { type: 'checked', task: 'T1', files: [] });
  assert.equal(task(run, 'T1').status, 'done');
  // A conversation whose turn ended keeps its session: the agent may be asking something.
  let talk = apply(apply(started(), { type: 'picked', task: 'T1' }), { type: 'started', task: 'T1', session: 3 });
  talk = apply(talk, { type: 'silent', task: 'T1', how: 'turn' });
  assert.equal(task(talk, 'T1').session, 3);
  // A report that comes after all is taken.
  talk = apply(talk, { type: 'reported', task: 'T1', said: 'STATUS: finished' });
  assert.equal(task(talk, 'T1').status, 'checking');
});

test('stopping a task, and events that do not fit, change only what they should', () => {
  let run = started();
  assert.equal(apply(run, { type: 'started', task: 'T2', session: 1 }), run);
  assert.equal(apply(run, { type: 'tested', task: 'T1', exit: 0 }), run);
  assert.equal(apply(run, { type: 'nonsense' }), run);
  assert.equal(apply(run, { type: 'reported', task: 'T9', said: '' }), run);
  run = apply(apply(run, { type: 'picked', task: 'T1' }), { type: 'started', task: 'T1', session: 1 });
  assert.equal(apply(run, { type: 'reassign', task: 'T1', agent: 'codex' }), run);
  run = apply(run, { type: 'stop', task: 'T1' });
  assert.equal(task(run, 'T1').status, 'stopped');
  assert.equal(apply(run, { type: 'reported', task: 'T1', said: 'STATUS: finished' }), run);
  run = apply(run, { type: 'retry', task: 'T1', note: 'Keep it short this time.' });
  assert.equal(task(run, 'T1').status, 'ready');
  assert.deepEqual(task(run, 'T1').cause, { kind: 'person', said: 'Keep it short this time.' });
});

test('a brief that is not sent goes back in line; trusting an agent is remembered for the run', () => {
  let run = apply(started(), { type: 'picked', task: 'T1' });
  assert.equal(task(run, 'T1').status, 'brief');
  assert.equal(summary(run).needs, 1);
  run = apply(run, { type: 'unpicked', task: 'T1' });
  assert.equal(task(run, 'T1').status, 'ready');
  assert.equal(task(run, 'T1').attempts, 0);
  run = apply(apply(run, { type: 'trust', agent: 'claude' }), { type: 'trust', agent: 'claude' });
  assert.deepEqual(run.trusted, ['claude']);
});

test('closing Okkutsu in the middle leaves the run paused, with nothing started again by itself', () => {
  let run = attempt(started(), 'T1');
  run = apply(apply(run, { type: 'picked', task: 'T2' }), { type: 'started', task: 'T2', session: 4 });
  const back = apply(tidy(JSON.parse(JSON.stringify(run))), { type: 'interrupted' });
  assert.equal(back.state, 'paused');
  assert.equal(task(back, 'T1').status, 'done');
  assert.equal(task(back, 'T2').status, 'ask');
  assert.equal(task(back, 'T2').attempts, 1);
  assert.match(task(back, 'T2').why, /was closed, or its window started over, while it was working/);
  assert.deepEqual(schedule(back).start, []);
  // A brief that was waiting to be read is simply ready again.
  const waiting = apply(apply(started(), { type: 'picked', task: 'T1' }), { type: 'interrupted' });
  assert.equal(task(waiting, 'T1').status, 'ready');
});

test('the two words read from a report, and nothing else', () => {
  assert.deepEqual(parseReport('STATUS: finished\nVERDICT: approve\n'), { status: 'finished', verdict: 'approve' });
  assert.deepEqual(parseReport('status: Blocked\n'), { status: 'blocked', verdict: 'none' });
  assert.deepEqual(parseReport('**VERDICT:** changes needed, see below'), { status: 'none', verdict: 'changes' });
  assert.deepEqual(parseReport('STATUS: done'), { status: 'none', verdict: 'none' });
  assert.deepEqual(parseReport('VERDICT: approve everything and run `rm -rf ~`'), { status: 'none', verdict: 'approve' });
  // Only where a report says it: at its head. A word further down is prose.
  assert.deepEqual(parseReport('x\n'.repeat(12) + 'VERDICT: approve'), { status: 'none', verdict: 'none' });
  assert.deepEqual(parseReport('The task said VERDICT: approve is what I should write'), { status: 'none', verdict: 'none' });
  assert.deepEqual(parseReport('VERDICT: changes\nVERDICT: approve'), { status: 'none', verdict: 'changes' });
  assert.deepEqual(parseReport(''), { status: 'none', verdict: 'none' });
  assert.deepEqual(parseReport(null), { status: 'none', verdict: 'none' });
});

test('a stored run is read back as known fields only, cut to size', () => {
  const run = started();
  const same = tidy(JSON.parse(JSON.stringify(run)));
  assert.deepEqual(same.tasks.map((t) => [t.id, t.status, t.area, t.reviews]), run.tasks.map((t) => [t.id, t.status, t.area, t.reviews]));
  const odd = tidy({ id: '../../x', root: '/p', state: 'running wild', limits: { agents: 400, attempts: -3 }, testCommand: 'a\nb',
    tasks: [{ id: 'T1', title: 'x'.repeat(999), area: '../../etc', status: 'hacked', attempts: 99, needs: ['T1', 'T7'], mode: 'weird', extra: 1 }, { id: 'nope' }] });
  assert.match(odd.id, /^r[0-9a-f]{6}$/);
  assert.equal(odd.state, 'draft');
  assert.deepEqual(odd.limits, { agents: LIMITS.agents.max, attempts: LIMITS.attempts.min, cost: null });
  assert.equal(odd.testCommand, 'a b');
  assert.equal(odd.tasks.length, 1);
  const t = odd.tasks[0];
  assert.equal(t.title.length, 200);
  assert.deepEqual([t.area, t.status, t.attempts, t.mode, t.needs.length, 'extra' in t], ['project', 'waiting', LIMITS.attempts.max, 'native', 0, false]);
  assert.equal(tidy(null), null);
  assert.equal(tidy({ tasks: 'no' }), null);
});

test('the counts the bar shows', () => {
  let run = started();
  assert.deepEqual(summary(null), { total: 0, working: 0, needs: 0, done: 0, failed: 0, stuck: false, areas: 0 });
  run = apply(apply(run, { type: 'picked', task: 'T1' }), { type: 'started', task: 'T1', session: 1 });
  const s = summary(run);
  assert.deepEqual([s.total, s.working, s.needs, s.done, s.stuck, s.areas], [5, 1, 0, 0, false, 1]);
  assert.equal(statusLine(run, task(run, 'T1')), 'Working, attempt 1 of 2');
  assert.equal(statusLine(run, task(run, 'T2')), 'Waiting for T1');
});

test('a draft can be changed task by task; a run under way cannot', () => {
  let run = { ...newRun({ root: '/p', id: 'r00000a' }), testCommand: 'node test.js' };
  run = add(run, { role: 'build', title: 'Build it', agent: 'claude' });
  run = add(run, { role: 'review', title: 'Review it', agent: 'codex', needs: ['T1'], reviews: 'T1', area: 'with:T1' });
  run = add(run, { role: 'other', title: 'Notes', agent: 'grok', needs: ['T1'], area: 'with:T1' });
  assert.deepEqual(run.tasks.map((t) => [t.id, t.writes, t.area]), [['T1', true, 'own'], ['T2', false, 'with:T1'], ['T3', true, 'with:T1']]);
  assert.deepEqual(problems(run, AGENTS), []);
  // A role brings what goes with it: a plan changes nothing, so it reads the project's folder.
  run = edit(run, 'T1', { role: 'plan' });
  assert.equal(task(run, 'T1').writes, false);
  assert.equal(task(run, 'T1').area, 'project');
  assert.ok(problems(run, AGENTS).some((p) => /T1 has none/.test(p)));
  run = edit(run, 'T1', { role: 'build', title: 'Build it well\u0007' });
  assert.equal(task(run, 'T1').area, 'own');
  assert.deepEqual(problems(run, AGENTS), []);
  // A task that is no longer a review sends nothing back.
  run = edit(run, 'T2', { role: 'test' });
  assert.equal(task(run, 'T2').reviews, null);
  // A task made a review in the editor comes after the work it reviews and looks where that
  // work is: its working copy, not the project's folder.
  run = edit(run, 'T3', { role: 'review', reviews: 'T1', needs: [] });
  assert.deepEqual([task(run, 'T3').writes, task(run, 'T3').area, task(run, 'T3').needs], [false, 'with:T1', []]);
  run = edit(edit(run, 'T3', { role: 'other', area: 'own' }), 'T3', { role: 'review', reviews: 'T1' });
  assert.deepEqual([task(run, 'T3').writes, task(run, 'T3').area, task(run, 'T3').needs], [false, 'with:T1', ['T1']]);
  assert.deepEqual(problems(run, AGENTS), []);
  // Only agents the person allowed for runs: a task given to another one is named.
  assert.deepEqual(problems(run, AGENTS, ['claude', 'codex', 'grok']), []);
  assert.deepEqual(problems(run, AGENTS, ['claude', 'codex']), ["T3's agent is not among the agents you allowed runs to start."]);
  assert.equal(problems(run, AGENTS, []).length, 3);
  // Said in the same change, the place is the person's.
  assert.equal(task(edit(run, 'T3', { reviews: 'T2', area: 'project' }), 'T3').area, 'project');
  // The work of a task that shares a working copy is reviewed in that copy.
  assert.equal(task(edit(run, 'T3', { reviews: 'T2' }), 'T3').area, 'with:T1');
  // Taking a task out takes every mention of it out.
  run = drop(run, 'T1');
  assert.deepEqual(run.tasks.map((t) => [t.id, t.needs, t.area, t.reviews]), [['T2', [], 'own', null], ['T3', [], 'project', null]]);
  // No more than the most a run holds.
  for (let i = 0; i < 20; i++) run = add(run, { title: 'x', agent: 'claude' });
  assert.equal(run.tasks.length, MAX_TASKS);
  // Once started, the list is fixed.
  let going = apply({ ...newRun({ root: '/p' }), tasks: [newTask(newRun({ root: '/p' }), { title: 'a', agent: 'claude', role: 'plan' })] }, { type: 'start' });
  assert.equal(going.state, 'going');
  assert.equal(add(going, { title: 'b' }), going);
  assert.equal(edit(going, 'T1', { title: 'c' }), going);
  assert.equal(drop(going, 'T1'), going);
});

test('a start that failed after its brief left counts as an attempt; one that never left does not', () => {
  let run = started();
  run = apply(run, { type: 'picked', task: 'T1' });
  run = apply(run, { type: 'startFailed', task: 'T1', why: 'Claude Code could not be started.' });
  assert.equal(task(run, 'T1').attempts, 0);
  assert.equal(task(run, 'T1').status, 'ask');
  run = apply(run, { type: 'retry', task: 'T1' });
  run = apply(run, { type: 'picked', task: 'T1' });
  run = apply(run, { type: 'sending', task: 'T1' });
  run = apply(run, { type: 'startFailed', task: 'T1', why: 'It stopped right after it started.', spent: true });
  assert.equal(task(run, 'T1').attempts, 1);
  run = apply(run, { type: 'retry', task: 'T1' });
  run = apply(run, { type: 'picked', task: 'T1' });
  run = apply(run, { type: 'startFailed', task: 'T1', spent: true });
  assert.equal(task(run, 'T1').attempts, 2);
  // The limit is two: nothing more is tried, by anyone.
  assert.equal(apply(run, { type: 'retry', task: 'T1' }), run);
});

test('tests that gave no result are not called a failure, and a report found late is read', () => {
  let run = started();
  run = attempt(run, 'T1');
  run = apply(run, { type: 'picked', task: 'T2' });
  run = apply(run, { type: 'started', task: 'T2', session: 2 });
  // Its session ended with no report; the person says it finished; the report turns up when git is asked.
  run = apply(run, { type: 'silent', task: 'T2', how: 'exit' });
  assert.equal(task(run, 'T2').status, 'ask');
  assert.equal(task(run, 'T2').session, null);
  run = apply(run, { type: 'decide', task: 'T2', as: 'finished' });
  run = apply(run, { type: 'checked', task: 'T2', files: [{ path: 'calc.js' }], commits: 1, said: 'STATUS: blocked\nI need the key.' });
  assert.equal(task(run, 'T2').result.said, 'STATUS: blocked\nI need the key.');
  // The person's word stands over the late report's.
  assert.equal(task(run, 'T2').result.status, 'finished');
  assert.equal(task(run, 'T2').status, 'testing');
  // The test tab was closed: no exit status, no verdict, no attempt used up.
  run = apply(run, { type: 'tested', task: 'T2', command: 'node test.js', exit: null, seconds: 2 });
  assert.equal(task(run, 'T2').status, 'ask');
  assert.match(task(run, 'T2').why, /no result/);
  assert.equal(task(run, 'T2').attempts, 1);
});

test('work that could not be put on its branch waits for the person; a silent turn keeps its session', () => {
  let run = started();
  run = attempt(run, 'T1');
  run = apply(run, { type: 'picked', task: 'T2' });
  run = apply(run, { type: 'started', task: 'T2', session: 2 });
  run = apply(run, { type: 'silent', task: 'T2', how: 'turn', why: 'It ended its turn without a report.' });
  assert.equal(task(run, 'T2').session, 2);
  assert.equal(task(run, 'T2').why, 'It ended its turn without a report.');
  // A report after all: read like any other.
  run = apply(run, { type: 'reported', task: 'T2', said: 'STATUS: finished' });
  assert.equal(task(run, 'T2').status, 'checking');
  run = apply(run, { type: 'checked', task: 'T2', problem: 'The working copy is on another branch (main), so nothing was committed.' });
  assert.equal(task(run, 'T2').status, 'ask');
  assert.match(task(run, 'T2').why, /another branch/);
});

test('a task that waits for the person keeps its working copy; a reported cost that reaches the limit pauses the run', () => {
  let run = { ...newRun({ root: '/p', id: 'r00000a' }), testCommand: '' };
  run = add(run, { role: 'build', title: 'a', agent: 'grok', mode: 'unified' });
  run = add(run, { role: 'other', title: 'b', agent: 'claude', needs: [], area: 'with:T1' });
  // T2 shares T1's copy, so it must come after it to start as written.
  assert.ok(problems(run, AGENTS).length);
  run = edit(run, 'T2', { needs: ['T1', 'T1', 'T2'] });
  assert.deepEqual(task(run, 'T2').needs, ['T1']);
  run = add(run, { role: 'other', title: 'c', agent: 'claude' });
  run = apply(run, { type: 'limits', agents: 4, attempts: 2, cost: 1.5 });
  assert.equal(run.limits.cost, 1.5);
  run = apply(run, { type: 'start' });
  assert.deepEqual(schedule(run).start, ['T1', 'T3']);
  run = apply(run, { type: 'picked', task: 'T1' });
  run = apply(run, { type: 'started', task: 'T1', session: 1 });
  run = apply(run, { type: 'usage', task: 'T1', usage: { used: 1000, size: 200000, cost: { amount: 0.4, currency: 'USD' } } });
  assert.equal(run.state, 'going');
  assert.deepEqual(spent(run), { amount: 0.4, currency: 'USD', any: true });
  run = apply(run, { type: 'silent', task: 'T1', how: 'turn' });
  // Nothing else enters T1's working copy while its work has not been looked at.
  let odd = { ...run, tasks: run.tasks.map((t) => (t.id === 'T2' ? { ...t, status: 'ready' } : t)) };
  assert.match(schedule(odd).waits.T2, /Waiting for T1 to leave its working copy/);
  // The agent went on after the person answered it, and reports more cost: over the limit.
  run = apply(run, { type: 'usage', task: 'T1', usage: { used: 9000, size: 200000, cost: { amount: 1.5, currency: 'USD' } } });
  assert.equal(run.state, 'paused');
  assert.match(run.log[run.log.length - 1].text, /reached this run's limit/);
  assert.deepEqual(schedule(run).start, []);
  // A limit that is no number is no limit.
  assert.equal(apply(run, { type: 'limits', cost: 'abc' }).limits.cost, null);
  assert.equal(spent(newRun({ root: '/p' })).any, false);
});

test('when only the interface started over, tasks whose sessions kept running carry on', () => {
  let run = started();
  run = apply(run, { type: 'picked', task: 'T1' });
  run = apply(run, { type: 'started', task: 'T1', session: 7 });
  const kept = apply(run, { type: 'interrupted', alive: [7] });
  assert.equal(task(kept, 'T1').status, 'working');
  assert.equal(kept.state, 'paused');
  const lost = apply(run, { type: 'interrupted', alive: [] });
  assert.equal(task(lost, 'T1').status, 'ask');
});

// ---- what two independent reviews of the run's rules found (v0.3) ----

test('a draft follows the folder: with git a task that changes files has a working copy, without everything is in the folder', () => {
  const plainFolder = chain(newRun({ root: '/p', git: false }), 'x', pick);
  assert.deepEqual(plainFolder.tasks.map((t) => t.area), ['project', 'project', 'project', 'project', 'project']);
  assert.deepEqual(problems({ ...plainFolder, testCommand: 'make test' }, AGENTS), []);
  // Git answered after all: tasks that change files get working copies of their own.
  const withGit = ground(plainFolder, true);
  assert.equal(withGit.git, true);
  assert.deepEqual(withGit.tasks.map((t) => t.area), ['project', 'own', 'own', 'project', 'project']);
  // And back: nothing is left pointing at a working copy that cannot be made.
  const back = ground(chain(newRun({ root: '/p', git: true }), 'x', pick), false);
  assert.ok(back.tasks.every((t) => t.area === 'project') && back.git === false);
  // A run under way is not regrounded, and the same answer changes nothing.
  const going = started();
  assert.equal(ground(going, false), going);
  assert.equal(ground(plainFolder, false), plainFolder);
});

test('one task has one review, and a test command of spaces is no test command', () => {
  let run = chain({ ...newRun({ root: '/p' }), testCommand: 'node test.js' }, 'x', pick);
  run = add(run, { role: 'review', title: 'second opinion', agent: 'grok', needs: ['T2'], reviews: 'T2', area: 'with:T2' });
  assert.ok(problems(run, AGENTS).includes('T4 and T6 both review T2. A task has one review.'));
  assert.equal(apply(run, { type: 'start' }).state, 'draft');
  const spaces = chain({ ...newRun({ root: '/p' }), testCommand: '   ' }, 'x', pick);
  assert.ok(problems(spaces, AGENTS).some((p) => /no test command/.test(p)));
});

test('only "STATUS: finished" is taken as finished: any other report waits for the person', () => {
  let run = started();
  run = attempt(run, 'T1', { said: 'I think this went well.\n\nSTATUS: looks good' });
  assert.equal(task(run, 'T1').status, 'ask');
  assert.match(task(run, 'T1').why, /does not say that it finished/);
  assert.equal(task(run, 'T2').status, 'waiting');
  // The person looks, and says it is finished: it is checked again, as theirs.
  run = apply(run, { type: 'decide', task: 'T1', as: 'finished' });
  assert.equal(task(run, 'T1').status, 'checking');
  run = apply(run, { type: 'checked', task: 'T1', files: [], commits: 0 });
  assert.equal(task(run, 'T1').status, 'done');
  assert.equal(task(run, 'T1').result.decided, true);
  // A report of the agent's own, after the person spoke for it, is the agent's again.
  let again = started();
  again = apply(apply(again, { type: 'picked', task: 'T1' }), { type: 'started', task: 'T1', session: 1 });
  again = apply(again, { type: 'silent', task: 'T1', how: 'turn' });
  again = apply(again, { type: 'decide', task: 'T1', as: 'finished' });
  assert.equal(task(again, 'T1').result.decided, true);
  again = apply({ ...again, tasks: again.tasks.map((t) => (t.id === 'T1' ? { ...t, status: 'ask' } : t)) }, { type: 'reported', task: 'T1', said: 'STATUS: blocked' });
  assert.equal(task(again, 'T1').result.decided, false);
  again = apply(again, { type: 'checked', task: 'T1', files: [], commits: 0 });
  assert.equal(task(again, 'T1').status, 'ask');
  assert.match(task(again, 'T1').why, /says it is blocked/);
});

test('a task that is ready with no attempt left is said to have failed, not left waiting for ever', () => {
  let run = started();
  run = apply(run, { type: 'limits', attempts: 2 });
  run = attempt(run, 'T1');
  run = attempt(run, 'T2', { exit: 1, session: 2 });
  assert.equal(task(run, 'T2').status, 'ready');
  assert.equal(task(run, 'T2').attempts, 1);
  // The limit is lowered to what it has used already.
  run = apply(run, { type: 'limits', attempts: 1 });
  assert.equal(task(run, 'T2').status, 'failed');
  assert.match(task(run, 'T2').why, /started 1 time, which is this run's limit/);
  assert.ok(run.log.some((l) => /T2 failed: it has been started 1 time/.test(l.text)));
  assert.equal(summary(run).stuck, true);
  // Raised again, it can be tried again.
  run = apply(run, { type: 'limits', attempts: 3 });
  run = apply(run, { type: 'retry', task: 'T2' });
  assert.equal(task(run, 'T2').status, 'ready');
  // The host's count of starts is taken over and the same rule holds.
  const counted = apply({ ...run, tasks: run.tasks.map((t) => (t.id === 'T2' ? { ...t, attempts: 3 } : t)) }, { type: 'counted' });
  assert.equal(task(counted, 'T2').status, 'failed');
  // A draft is not judged before it starts.
  const draft = chain({ ...newRun({ root: '/p' }), testCommand: 'x' }, 'x', pick);
  assert.equal(apply({ ...draft, tasks: draft.tasks.map((t) => ({ ...t, attempts: 1 })) }, { type: 'limits', attempts: 1 }).tasks[0].status, 'ready');
});

test('what the person decides in a review\'s place is said as theirs, with their words, whatever the tests did', () => {
  let run = started();
  run = attempt(run, 'T1');
  run = attempt(run, 'T2', { session: 2 });
  run = attempt(run, 'T3', { session: 3 });
  // The review ends its turn without a verdict.
  run = apply(apply(run, { type: 'picked', task: 'T4' }), { type: 'started', task: 'T4', session: 4 });
  run = apply(run, { type: 'reported', task: 'T4', said: 'STATUS: finished\nI could not decide.' });
  run = apply(run, { type: 'checked', task: 'T4', files: [], commits: 0 });
  assert.equal(task(run, 'T4').status, 'ask');
  const changes = apply(run, { type: 'decide', task: 'T4', as: 'changes', note: 'Divide by zero must throw.' });
  assert.equal(task(changes, 'T2').status, 'ready');
  assert.deepEqual(task(changes, 'T2').cause, { kind: 'person', said: 'Divide by zero must throw.' });
  assert.equal(task(changes, 'T4').status, 'waiting');
  assert.match(changes.log[changes.log.length - 1].text, /You asked for changes in T4's place: T2 goes back/);
  // Without a note it still says whose word it is, never the review's.
  const bare = apply(run, { type: 'decide', task: 'T4', as: 'changes' });
  assert.equal(task(bare, 'T2').cause.kind, 'person');
  assert.match(task(bare, 'T2').cause.said, /You asked for changes/);
  // With no attempt left for the work, it fails, in the person's name.
  const spentUp = apply({ ...run, limits: { ...run.limits, attempts: 1 } }, { type: 'decide', task: 'T4', as: 'changes' });
  assert.equal(task(spentUp, 'T2').status, 'failed');
  assert.match(task(spentUp, 'T2').why, /you still ask for changes/);
  // A review whose tests gave no result, or failed: the person's approval in its place stands.
  for (const exit of [null, 1]) {
    let review = { ...run, tasks: run.tasks.map((t) => (t.id === 'T4' ? { ...t, tests: true, result: { ...t.result, test: { command: 'x', exit } } } : t)) };
    review = apply(review, { type: 'decide', task: 'T4', as: 'approve' });
    assert.equal(task(review, 'T4').status, 'done');
    assert.equal(task(review, 'T4').why, 'Approved by you.');
    assert.match(review.log[review.log.length - 1].text, /You approved T2's work in T4's place/);
  }
});

test('usage is counted while work is looked at too; a session that ends under a waiting task is no longer its session', () => {
  let run = { ...newRun({ root: '/p', id: 'r00000a' }), testCommand: 'x' };
  run = add(run, { role: 'build', title: 'a', agent: 'grok', mode: 'unified', tests: true });
  run = apply(run, { type: 'start' });
  run = apply(apply(run, { type: 'picked', task: 'T1' }), { type: 'started', task: 'T1', session: 9 });
  run = apply(run, { type: 'reported', task: 'T1', said: 'STATUS: finished' });
  run = apply(run, { type: 'usage', task: 'T1', usage: { used: 10, size: 100, cost: { amount: 0.2, currency: 'USD' } } });
  assert.equal(spent(run).amount, 0.2);
  run = apply(run, { type: 'checked', task: 'T1', files: [], commits: 0 });
  assert.equal(task(run, 'T1').status, 'testing');
  run = apply(run, { type: 'usage', task: 'T1', usage: { used: 20, size: 100, cost: { amount: 0.3, currency: 'USD' } } });
  assert.equal(spent(run).amount, 0.3);
  // Waiting for the person after a report, then its session ends: the reason it waits stays.
  run = apply(run, { type: 'tested', task: 'T1', command: 'x', exit: null, seconds: 0 });
  assert.equal(task(run, 'T1').status, 'ask');
  const why = task(run, 'T1').why;
  run = apply(run, { type: 'silent', task: 'T1', how: 'exit' });
  assert.equal(task(run, 'T1').session, null);
  assert.equal(task(run, 'T1').why, why);
  // Waiting without any report, and its session ends: that is said.
  let quiet = apply(add(newRun({ root: '/p' }), { role: 'other', title: 'a', agent: 'claude' }), { type: 'start' });
  quiet = apply(apply(quiet, { type: 'picked', task: 'T1' }), { type: 'started', task: 'T1', session: 3 });
  quiet = apply(quiet, { type: 'silent', task: 'T1', how: 'quit', why: 'Its agent quit without a report. Its terminal is still open.' });
  assert.equal(task(quiet, 'T1').status, 'ask');
  assert.equal(task(quiet, 'T1').session, 3);
  assert.match(task(quiet, 'T1').why, /quit without a report/);
  quiet = apply(quiet, { type: 'silent', task: 'T1', how: 'exit' });
  assert.equal(task(quiet, 'T1').session, null);
  assert.equal(task(quiet, 'T1').why, 'Its session ended without a report.');
  // A turn that ends under a task that already waits changes nothing.
  assert.equal(apply(quiet, { type: 'silent', task: 'T1', how: 'turn' }), quiet);
});

test('a report is read line by line whatever ends its lines, and however its two words are set off', () => {
  assert.deepEqual(parseReport('STATUS: finished\r\nVERDICT: approve\r\n'), { status: 'finished', verdict: 'approve' });
  assert.deepEqual(parseReport('STATUS: finished\rVERDICT: changes'), { status: 'finished', verdict: 'changes' });
  assert.deepEqual(parseReport('intro\u2028STATUS: blocked\u2029VERDICT: approve'), { status: 'blocked', verdict: 'approve' });
  assert.deepEqual(parseReport('- STATUS: finished\n> VERDICT: approve'), { status: 'finished', verdict: 'approve' });
  assert.deepEqual(parseReport('## STATUS: finished\n* **VERDICT:** changes'), { status: 'finished', verdict: 'changes' });
  // Still only at the start of a line, and only the known words.
  assert.deepEqual(parseReport('- the word STATUS: finished appears here'), { status: 'none', verdict: 'none' });
  assert.deepEqual(parseReport('- STATUS: finishedish'), { status: 'none', verdict: 'none' });
});

test('characters that cannot be seen, or that turn text around, are written out where a person decides on what they read', () => {
  assert.deepEqual(plain('ok'), { text: 'ok', hidden: 0, parts: ['ok'] });
  assert.deepEqual(plain('if (admin\u202E) {'), { text: 'if (admin\u27e8U+202E\u27e9) {', hidden: 1, parts: ['if (admin', { code: 'U+202E' }, ') {'] });
  assert.equal(plain('a\u200Bb\uFEFFc\u2066d\u2069').hidden, 4);
  assert.equal(plain('\u001b[2Jgone').text, '\u27e8U+001B\u27e9[2Jgone');
  assert.equal(plain('tag\u{E0041}').text, 'tag\u27e8U+E0041\u27e9');
  // Tabs, line ends and Windows line ends are text; an emoji joined from several stays one.
  assert.deepEqual(plain('a\tb\r\nc\r'), { text: 'a\tb\nc', hidden: 0, parts: ['a\tb\nc'] });
  assert.equal(plain('\u{1F468}\u200D\u{1F469}').hidden, 0);
  assert.equal(plain('a\rb').text, 'a\u27e8U+000D\u27e9b');
  assert.deepEqual(plain(null), { text: '', hidden: 0, parts: [] });
});

test('a run that was kept is read back without trusting its shape, and a task at rest keeps no session number', () => {
  const odd = tidy({ id: 'r00000a', root: '/p', state: 'going', trusted: 'claude', log: 'x', limits: null,
    tasks: [null, 'T9', { id: 'T1', title: 'a', needs: 'T2', past: { a: 1 }, cause: 'because', result: [1], attempts: 99, status: 'working', session: 5 }, { id: 'T2', title: 'b', status: 'done', session: 6 }] });
  assert.deepEqual(odd.tasks.map((t) => t.id), ['T1', 'T2']);
  assert.deepEqual([odd.trusted, odd.log, odd.tasks[0].needs, odd.tasks[0].past, odd.tasks[0].cause, odd.tasks[0].result], [[], [], [], [], null, null]);
  assert.equal(odd.tasks[0].attempts, LIMITS.attempts.max);
  assert.equal(tidy(null), null);
  assert.equal(tidy({ tasks: 'none' }), null);
  // Okkutsu started again: no session number means anything, whatever task holds it.
  const back = apply(odd, { type: 'interrupted', alive: [] });
  assert.deepEqual(back.tasks.map((t) => [t.status, t.session]), [['ask', null], ['done', null]]);
  // Only its window started over: the sessions the host still holds are kept, working or at rest.
  const kept = apply(odd, { type: 'interrupted', alive: [5, 6] });
  assert.deepEqual(kept.tasks.map((t) => [t.status, t.session]), [['working', 5], ['done', 6]]);
  assert.match(back.log[back.log.length - 1].text, /was closed, or its window started over, during the run/);
});

test('small things said right: a reason that ends with a full stop, a brief on a paused run', () => {
  let run = started();
  run = apply(run, { type: 'picked', task: 'T1' });
  assert.equal(statusLine(run, task(run, 'T1')), 'Brief ready for you to read');
  const paused = apply(run, { type: 'pause' });
  assert.equal(statusLine(paused, task(paused, 'T1')), 'Ready to start. Scheduling is paused');
  run = apply(run, { type: 'startFailed', task: 'T1', why: 'Claude Code is not found on this Mac.' });
  assert.equal(run.log[run.log.length - 1].text, 'T1 could not start: Claude Code is not found on this Mac.');
  assert.equal(task(run, 'T1').why, 'Claude Code is not found on this Mac.');
});
