// What the project context panel and the handoff sheet say, as plain functions: no DOM, so the
// wording and the rules can be tested on their own (web/test/continuity.test.mjs).

/// Where a part of a handoff comes from, in words for the person.
export const KIND = {
  checked: 'Read by Okkutsu just now',
  yours: 'Your notes',
  reported: 'Said by an agent. Nobody checked it',
  ask: 'What you ask the new agent to do',
};

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/// One line about the repository as it is now.
export function gitLine(git, noAnswer = false) {
  if (!git) return noAnswer ? 'Git gave no answer about this folder.' : 'This folder is not a git repository.';
  const where = git.branch ? `On the branch ${git.branch}` : git.head ? `No branch checked out, at the commit ${git.head}` : 'No commit yet';
  const changes = git.count ? `${plural(git.count, 'uncommitted change', 'uncommitted changes')}${git.truncated ? ' or more' : ''}` : 'no uncommitted changes';
  return `${where}, ${changes}${git.worktree ? ', in a linked worktree' : ''}.`;
}

/// May a handoff leave from a session in this state? `state` is what the host says the session
/// is doing: 'working', 'needs', 'resting', 'unknown' (its program does not say) or 'none'.
export function sourceCheck(state, name) {
  switch (state) {
    case 'working': return { ok: false, text: `${name} is still working. Hand over when it has finished, or stop it yourself first.` };
    case 'needs': return { ok: false, text: `${name} is waiting for your answer. Answer it first: Okkutsu never answers for you.` };
    case 'unknown': return { ok: true, text: `Okkutsu cannot see whether ${name} is in the middle of something. Make sure it is at rest before you hand over.` };
    default: return { ok: true, text: '' };
  }
}

/// What stands between the person's approval and sending, after the host looked again.
/// `r` is the host's answer to handoff.compose; `agreed` holds the warnings already accepted.
export function sendCheck(r, fromName, agreed = {}) {
  if (!r) return { ok: false, stop: true, text: 'The handoff could not be put together.' };
  if (r.tooLong) return { ok: false, stop: true, text: `The handoff is too long (${r.length.toLocaleString('en-US')} characters). Shorten a part or switch one off.` };
  const src = sourceCheck(r.state, fromName);
  if (!src.ok) return { ok: false, stop: true, text: src.text };
  if (r.moved && r.moved.length && !agreed.moved) {
    return { ok: false, ask: 'moved', text: `Something changed in the folder while you were reading: ${r.moved.slice(0, 4).join(', ')}${r.moved.length > 4 ? ' and more' : ''}. A program may still be writing there.` };
  }
  if (r.recheck === false && !agreed.recheck) {
    return { ok: false, ask: 'recheck', text: 'Git gave no answer this time, so Okkutsu could not check whether the folder changed while you were reading.' };
  }
  if (r.secrets && !agreed.secrets) {
    const where = (r.secretsIn || []).slice(0, 3).map((t) => `“${t}”`).join(', ');
    return { ok: false, ask: 'secrets', text: `The text still holds ${plural(r.secrets, 'thing that looks', 'things that look')} like a secret${where ? `, in ${where}` : ''}.` };
  }
  return { ok: true, text: '' };
}

/// How a handoff ended, as the project's record says it, in words for the person.
export function outcomeLine(x) {
  switch (x.outcome) {
    case 'delivered': return `Delivered: ${x.to} took the message`;
    case 'started': return `${x.to} was started with it as its first message`;
    case 'unconfirmed': return `Sent. ${x.to} had not answered yet when Okkutsu stopped waiting`;
    case 'unseen': return `${x.to} was started with it as its first message, but its program was not seen in its terminal in time`;
    default: return `Not handed over: ${String(x.outcome || 'it did not go through').replace(/[.\s]+$/, '')}`;
  }
}

/// Is one folder the other, or inside it? Two agents in such folders write to the same files.
export function sameTree(a, b) {
  if (!a || !b) return false;
  const x = a.replace(/\/+$/, '') || '/', y = b.replace(/\/+$/, '') || '/';
  return x === y || x === '/' || y === '/' || x.startsWith(y + '/') || y.startsWith(x + '/');
}

/// A task's next state when its mark is pressed.
export const taskNext = (state) => (state === 'pending' ? 'current' : state === 'current' ? 'done' : 'pending');
export const taskWord = (state) => (state === 'done' ? 'Done' : state === 'current' ? 'In progress' : 'To do');

/// "today at 14:02", "12 Dec at 14:02".
export function when(iso, now = new Date()) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const same = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  if (same) return `today at ${time}`;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d.getDate()} ${months[d.getMonth()]}${d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`} at ${time}`;
}

/// How an earlier session can be returned to: its open tab, the agent's own resume, or not at all.
/// `agents` is what the host says about every agent; `open` maps a record's key to an open session.
export function returnTo(session, agents, open = {}) {
  if (open[session.key] !== undefined) return { how: 'tab', id: open[session.key], text: 'Go to its tab' };
  const a = (agents || []).find((x) => x.id === session.agent);
  if (!a || !a.installed) return { how: null, text: `${session.agentName} is not found on this Mac.` };
  if (session.mode === 'unified') {
    if (!a.unified) return { how: null, text: `${session.agentName} is not offered in Unified Mode here.` };
    return session.agentSession ? { how: 'resume', text: 'Return to it' } : { how: null, text: 'It did not give its conversation an id, so it cannot be reopened.' };
  }
  const n = a.native || {};
  if (session.agentSession && n.resumeSession) return { how: 'resume', text: 'Return to it' };
  if (n.resumeLast) return { how: 'last', text: `Continue ${session.agentName}'s last session` };
  return { how: null, text: `${session.agentName} has no way to return to a session.` };
}

/// One line about an earlier session.
export function sessionLine(s, now = new Date()) {
  const parts = [s.mode === 'unified' ? 'Unified Mode' : 'Native Mode'];
  if (s.model) parts.push(s.model);
  parts.push(`started ${when(s.started, now)}`);
  if (s.handedTo) parts.push(`handed over to ${s.handedTo}`);
  return parts.join(', ');
}

/// The steps of a switch, in the order they happen, for the progress list.
export function steps(fromName, toName, mode, brief = false) {
  // A task's brief leaves no agent behind and compares no folder: it starts, is given, and its tab opens.
  if (brief) return steps(fromName, toName, mode).filter(([id]) => ['start', 'send', 'open'].includes(id));
  return [
    ['rest', fromName ? `${fromName} is at rest` : 'No agent to wait for'],
    ['git', 'The state of the folder is recorded'],
    ['start', `Starting ${toName}`],
    ['send', mode === 'unified' ? `Giving ${toName} the handoff, and waiting until it has taken it` : `${toName} starts with the handoff as its first message`],
    ['check', 'Checking the folder again'],
    ['open', `Opening ${toName}'s tab`],
  ];
}
