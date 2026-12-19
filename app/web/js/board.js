// The Launchpad's session board, apart from its drawing: which sessions it lists, in what
// order, how they are counted, and what the page says at its top. Nothing here touches the
// page, so it is tested without a window (test/board.test.mjs).

const ORDER = { needs: 0, working: 1, open: 2, stopped: 3 };
const NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
export const count = (n) => NUM[n] || String(n);

/// One row per session that is open now, in any workspace, then one per agent session that
/// stopped and can be resumed. A row's `kind`:
///   needs    it waits on the person (the agent asked, or a notice is up)
///   working  it is at work
///   open     it is open and at rest
///   stopped  its agent ended; the agent's own resume brings it back
/// Rows come in that order, each kind in the order it was given. `session(id)` gives a session,
/// `label(s)` its name, `canResume(agent)` whether that agent is here and can resume.
export function boardRows({ workspaces = [], session, label, resumables = [], canResume = () => true }) {
  const rows = [];
  for (const w of workspaces) {
    for (const id of w.ids) {
      const s = session(id);
      // A session a run holds out of sight has no tab yet; one that ended is only a record.
      if (!s || s.held || s.exited !== null) continue;
      const p = s.presence || {};
      const kind = p.notice || p.state === 'needs' ? 'needs' : p.state === 'working' ? 'working' : 'open';
      rows.push({ kind, key: `s${id}`, id, name: label(s), project: w.name, detail: kind === 'needs' ? p.reason || '' : '', agent: !!s.agent });
    }
  }
  for (const r of resumables) {
    if (!canResume(r.agent)) continue;
    rows.push({ kind: 'stopped', key: `r${r.agent}:${r.path}`, name: r.name, project: r.project, detail: (r.title || '').replace(/[.\s]+$/, ''), at: r.stoppedAt, resumable: r, agent: true });
  }
  return rows.map((r, i) => [r, i]).sort((a, b) => ORDER[a[0].kind] - ORDER[b[0].kind] || a[1] - b[1]).map((x) => x[0]);
}

export const TABS = [
  { id: 'all', name: 'All', none: 'Sessions you start show up here: at work, waiting on you, and stopped.' },
  { id: 'needs', name: 'Needs you', none: 'Nothing is waiting on you.' },
  { id: 'active', name: 'Open', none: 'No session is open.' },
  { id: 'stopped', name: 'Stopped', none: 'No stopped session to resume.' },
];

const IN = {
  all: () => true,
  needs: (r) => r.kind === 'needs',
  active: (r) => r.kind !== 'stopped',
  stopped: (r) => r.kind === 'stopped',
};

export const boardFilter = (rows, tab) => rows.filter(IN[tab] || IN.all);
export const boardCounts = (rows) => Object.fromEntries(TABS.map((t) => [t.id, rows.filter(IN[t.id]).length]));

/// The page's one large line. It says what most deserves the person's eye: who is waiting on
/// them, else who is at work, else that there is something to return to.
export function headline(rows, { history = false } = {}) {
  const needs = rows.filter((r) => r.kind === 'needs');
  if (needs.length === 1) return `${needs[0].name} needs you.`;
  if (needs.length > 1) return `${count(needs.length)} sessions need you.`;
  const working = rows.filter((r) => r.kind === 'working');
  if (working.length === 1) return `${working[0].name} is at work.`;
  if (working.length > 1) return `${count(working.length)} sessions at work.`;
  if (history || rows.length) return 'Pick up where you left off.';
  return 'What are we building?';
}

/// The words the person typed, with the files they attached named after them, one path a line.
/// Nothing else is added: what an agent is started with is what the person can see.
export function composed(text, files = []) {
  const t = String(text || '').trim();
  return files.length ? `${t}\n\n${files.join('\n')}` : t;
}

/// Why these words cannot be an agent's first message, or ''. The host has the same rules
/// (AgentCatalog.typedFirstMessage, nativeArguments): this only says so before the start.
export function askRefusal(text) {
  const t = String(text || '').trim();
  if (!t) return '';
  if (t.startsWith('-')) return 'A first message cannot start with a dash: the agent would read it as one of its options.';
  if (t.length > ASK_MAX) return 'That is too long for a first message. Start the agent and paste it there.';
  return '';
}

export const ASK_MAX = 32000;

/// The person's own name for a tab, as it is kept: one line of what can be seen, at most
/// `NAME_MAX` characters. '' gives the tab back to the name of what runs in it.
export const NAME_MAX = 40;
export function tabName(text) {
  const seen = String(text || '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return [...seen].slice(0, NAME_MAX).join('').trim();
}
