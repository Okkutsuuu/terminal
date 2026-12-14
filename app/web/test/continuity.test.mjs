// What the project context panel and the handoff sheet say and allow (continuitymodel.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/continuitymodel.js';

test('the line about the repository says branch, changes and worktree', () => {
  assert.equal(C.gitLine(null), 'This folder is not a git repository.');
  assert.equal(C.gitLine(null, true), 'Git gave no answer about this folder.', 'no answer is not the same as no repository');
  assert.equal(C.gitLine({ branch: 'main', head: 'abc', count: 0 }), 'On the branch main, no uncommitted changes.');
  assert.equal(C.gitLine({ branch: 'fix/x', head: 'abc', count: 1 }), 'On the branch fix/x, 1 uncommitted change.');
  assert.equal(C.gitLine({ branch: null, head: 'abc123', count: 3, truncated: true, worktree: true }),
    'No branch checked out, at the commit abc123, 3 uncommitted changes or more, in a linked worktree.');
  assert.equal(C.gitLine({ branch: null, head: null, count: 2 }), 'No commit yet, 2 uncommitted changes.');
});

test('a handoff does not leave an agent that is working or waiting for an answer', () => {
  assert.equal(C.sourceCheck('working', 'Codex').ok, false);
  assert.match(C.sourceCheck('working', 'Codex').text, /Codex is still working/);
  assert.equal(C.sourceCheck('needs', 'Codex').ok, false);
  assert.match(C.sourceCheck('needs', 'Codex').text, /never answers for you/);
  assert.deepEqual(C.sourceCheck('resting', 'Codex'), { ok: true, text: '' });
  assert.deepEqual(C.sourceCheck('none', 'Codex'), { ok: true, text: '' });
  const unknown = C.sourceCheck('unknown', 'Codex');
  assert.equal(unknown.ok, true, 'a program that does not report is not blocked');
  assert.match(unknown.text, /cannot see whether Codex/);
});

test('before sending: too long and a busy agent stop it, warnings ask once', () => {
  const fine = { text: 'x', length: 1, tooLong: false, secrets: 0, moved: [], state: 'resting' };
  assert.deepEqual(C.sendCheck(fine, 'Codex'), { ok: true, text: '' });
  assert.equal(C.sendCheck(null, 'Codex').stop, true);
  const long = C.sendCheck({ ...fine, tooLong: true, length: 50123 }, 'Codex');
  assert.equal(long.stop, true);
  assert.match(long.text, /50,123 characters/);
  assert.equal(C.sendCheck({ ...fine, state: 'working' }, 'Codex').stop, true);
  assert.equal(C.sendCheck({ ...fine, state: 'needs' }, 'Codex').stop, true);

  const moved = C.sendCheck({ ...fine, moved: ['a.txt', 'b.txt', 'c.txt', 'd.txt', 'e.txt'] }, 'Codex');
  assert.equal(moved.ask, 'moved');
  assert.match(moved.text, /a\.txt, b\.txt, c\.txt, d\.txt and more/);
  const secrets = C.sendCheck({ ...fine, moved: ['a.txt'], secrets: 2 }, 'Codex', { moved: true });
  assert.equal(secrets.ask, 'secrets', 'each warning is asked on its own');
  assert.match(secrets.text, /2 things that look like a secret/);
  assert.match(C.sendCheck({ ...fine, secrets: 1 }, 'Codex').text, /1 thing that looks like a secret/);
  assert.equal(C.sendCheck({ ...fine, moved: ['a.txt'], secrets: 2 }, 'Codex', { moved: true, secrets: true }).ok, true);
  // A warning that was accepted never overrides a stop.
  assert.equal(C.sendCheck({ ...fine, state: 'working', secrets: 1 }, 'Codex', { secrets: true }).stop, true);
});

test('a task mark goes from to do, to in progress, to done, and round', () => {
  assert.equal(C.taskNext('pending'), 'current');
  assert.equal(C.taskNext('current'), 'done');
  assert.equal(C.taskNext('done'), 'pending');
  assert.deepEqual(['pending', 'current', 'done'].map(C.taskWord), ['To do', 'In progress', 'Done']);
});

test('times are said plainly', () => {
  const now = new Date(2026, 11, 14, 16, 0);
  assert.equal(C.when(new Date(2026, 11, 14, 9, 5).toISOString(), now), 'today at 09:05');
  assert.equal(C.when(new Date(2026, 11, 12, 14, 2).toISOString(), now), '12 Dec at 14:02');
  assert.equal(C.when(new Date(2025, 0, 3, 8, 30).toISOString(), now), '3 Jan 2025 at 08:30');
  assert.equal(C.when('not a date', now), '');
});

test('an earlier session is returned to by its tab, by the agent\'s resume, or not at all', () => {
  const agents = [
    { id: 'claude', installed: true, unified: false, native: { resumeSession: true, resumeLast: true } },
    { id: 'codex', installed: true, unified: false, native: { resumeLast: true } },
    { id: 'grok', installed: true, unified: true, native: {} },
    { id: 'gone', installed: false, native: {} },
  ];
  const s = (o) => ({ key: 'k1', agentName: 'The agent', mode: 'native', ...o });
  assert.deepEqual(C.returnTo(s({ agent: 'claude', agentSession: 'abc' }), agents, { k1: 7 }), { how: 'tab', id: 7, text: 'Go to its tab' });
  assert.equal(C.returnTo(s({ agent: 'claude', agentSession: 'abc' }), agents).how, 'resume');
  assert.equal(C.returnTo(s({ agent: 'claude' }), agents).how, 'last', 'without an id, the agent\'s last session');
  assert.equal(C.returnTo(s({ agent: 'codex', agentSession: 'abc' }), agents).how, 'last', 'an agent with no resume by id');
  assert.equal(C.returnTo(s({ agent: 'grok', mode: 'unified', agentSession: 'abc' }), agents).how, 'resume');
  assert.equal(C.returnTo(s({ agent: 'grok', mode: 'unified' }), agents).how, null);
  assert.equal(C.returnTo(s({ agent: 'grok', mode: 'native', agentSession: 'abc' }), agents).how, null, 'no resume at all is said, not offered');
  assert.equal(C.returnTo(s({ agent: 'claude', mode: 'unified', agentSession: 'abc' }), agents).how, null);
  assert.match(C.returnTo(s({ agent: 'gone' }), agents).text, /not found on this Mac/);
  assert.match(C.returnTo(s({ agent: 'never-heard-of' }), agents).text, /not found on this Mac/);
});

test('the line about a session and the steps of a switch', () => {
  const now = new Date(2026, 11, 14, 16, 0);
  assert.equal(C.sessionLine({ mode: 'unified', model: 'grok-build', started: new Date(2026, 11, 14, 15, 1).toISOString(), handedTo: 'Claude Code' }, now),
    'Unified Mode, grok-build, started today at 15:01, handed over to Claude Code');
  assert.equal(C.sessionLine({ mode: 'native', model: '', started: new Date(2026, 11, 14, 15, 1).toISOString() }, now), 'Native Mode, started today at 15:01');
  const u = C.steps('Codex', 'Grok Build', 'unified');
  assert.deepEqual(u.map((x) => x[0]), ['rest', 'git', 'start', 'send', 'check', 'open']);
  assert.equal(u[3][1], 'Giving Grok Build the handoff, and waiting until it has taken it');
  assert.equal(C.steps(null, 'Claude Code', 'native')[0][1], 'No agent to wait for');
  assert.match(C.steps(null, 'Claude Code', 'native')[3][1], /starts with the handoff as its first message/);
});

test('a folder that could not be checked again, and where a secret sits, are said before sending', () => {
  const fine = { tooLong: false, length: 900, state: 'resting', moved: [], secrets: 0, recheck: true };
  const again = C.sendCheck({ ...fine, recheck: false }, 'Codex');
  assert.equal(again.ask, 'recheck');
  assert.match(again.text, /Git gave no answer this time/);
  assert.equal(C.sendCheck({ ...fine, recheck: false }, 'Codex', { recheck: true }).ok, true);
  assert.match(C.sendCheck({ ...fine, secrets: 2, secretsIn: ['Decisions', 'Tasks'] }, 'Codex').text, /2 things that look like a secret, in “Decisions”, “Tasks”\./);
  assert.match(C.sendCheck({ ...fine, secrets: 1, secretsIn: [] }, 'Codex').text, /1 thing that looks like a secret\.$/);
});

test('how a handoff ended is said as it was: taken, started, unanswered, unseen, or not handed over', () => {
  assert.equal(C.outcomeLine({ outcome: 'delivered', to: 'Grok Build' }), 'Delivered: Grok Build took the message');
  assert.equal(C.outcomeLine({ outcome: 'started', to: 'Claude Code' }), 'Claude Code was started with it as its first message');
  assert.match(C.outcomeLine({ outcome: 'unconfirmed', to: 'Grok Build' }), /^Sent\. Grok Build had not answered yet/);
  assert.match(C.outcomeLine({ outcome: 'unseen', to: 'Codex' }), /its program was not seen/);
  assert.equal(C.outcomeLine({ outcome: 'Grok Build stopped while starting.', to: 'Grok Build' }), 'Not handed over: Grok Build stopped while starting');
  assert.equal(C.outcomeLine({ outcome: '', to: 'Codex' }), 'Not handed over: it did not go through');
  // A Native Mode agent is never said to have "taken" a message nobody saw it take.
  assert.doesNotMatch(C.outcomeLine({ outcome: 'started', to: 'Claude Code' }), /Delivered|took/);
});

test('two folders share files when one is the other or lies inside it', () => {
  assert.equal(C.sameTree('/Users/you/api', '/Users/you/api'), true);
  assert.equal(C.sameTree('/Users/you/api', '/Users/you/api/src'), true);
  assert.equal(C.sameTree('/Users/you/api/src/deep', '/Users/you/api'), true);
  assert.equal(C.sameTree('/Users/you/api/', '/Users/you/api'), true);
  assert.equal(C.sameTree('/Users/you/api', '/Users/you/api-two'), false, 'a longer name is another folder');
  assert.equal(C.sameTree('/Users/you/api', '/Users/you/web'), false);
  assert.equal(C.sameTree('', '/Users/you/api'), false);
  assert.equal(C.sameTree(null, null), false);
});

test('every kind of part has words for where it comes from', () => {
  for (const kind of ['checked', 'yours', 'reported', 'ask']) assert.ok(C.KIND[kind] && C.KIND[kind].length > 5, kind);
});
