// The Launchpad's board and composer, apart from their drawing, and the terminal's colours as
// the engine is told them.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../js/board.js';
import { TERMINAL_THEMES, xtermTheme, clear } from '../js/tokens.js';

const s = (over = {}) => ({ agent: null, held: false, exited: null, presence: { state: 'idle', notice: false, reason: '' }, ...over });
const world = () => {
  const all = new Map([
    [1, s({ agent: 'claude', name: 'Claude Code', presence: { state: 'working', notice: false, reason: '' } })],
    [2, s({ name: 'zsh' })],
    [3, s({ agent: 'codex', name: 'Codex', presence: { state: 'needs', notice: true, reason: 'Wants to run a command' } })],
    [4, s({ agent: 'claude', name: 'Claude Code', exited: 0 })],
    [5, s({ agent: 'grok', name: 'Grok Build', held: true })],
  ]);
  return {
    workspaces: [{ name: 'api', ids: [1, 2] }, { name: 'web', ids: [3, 4, 5, 6] }],
    session: (id) => all.get(id), label: (x) => x.name,
    resumables: [
      { agent: 'claude', name: 'Claude Code', project: 'notes', path: '/p/notes', title: 'Tidy the notes.  ', stoppedAt: 5 },
      { agent: 'opencode', name: 'OpenCode', project: 'old', path: '/p/old', title: '', stoppedAt: 4 },
    ],
    canResume: (id) => id !== 'opencode',
  };
};

test('the board lists open sessions and resumable ones, the one that waits first', () => {
  const rows = B.boardRows(world());
  assert.deepEqual(rows.map((r) => [r.kind, r.name, r.project]), [
    ['needs', 'Codex', 'web'], ['working', 'Claude Code', 'api'], ['open', 'zsh', 'api'], ['stopped', 'Claude Code', 'notes'],
  ]);
  assert.equal(rows[0].detail, 'Wants to run a command');
  assert.equal(rows[3].detail, 'Tidy the notes', 'a title loses its last full stop: the row ends the sentence itself');
  assert.equal(rows[3].resumable.path, '/p/notes');
  assert.ok(rows.every((r) => r.key), 'every row can be found again after a drawing');
  assert.equal(new Set(rows.map((r) => r.key)).size, rows.length);
});

test('a session that ended, one held out of sight and an agent that cannot resume are not listed', () => {
  const rows = B.boardRows(world());
  assert.ok(!rows.some((r) => r.id === 4 || r.id === 5 || r.id === 6));
  assert.ok(!rows.some((r) => r.name === 'OpenCode'));
});

test('the tabs count what they show', () => {
  const rows = B.boardRows(world());
  assert.deepEqual(B.boardCounts(rows), { all: 4, needs: 1, active: 3, stopped: 1 });
  for (const t of B.TABS) assert.equal(B.boardFilter(rows, t.id).length, B.boardCounts(rows)[t.id]);
  assert.equal(B.boardFilter(rows, 'no such tab').length, 4);
  assert.ok(B.TABS.every((t) => t.none.length > 0), 'an empty tab says so');
});

test('the headline names what most deserves an eye', () => {
  const w = world();
  assert.equal(B.headline(B.boardRows(w)), 'Codex needs you.');
  w.session(1).presence = { state: 'needs', notice: false, reason: '' };
  assert.equal(B.headline(B.boardRows(w)), 'Two sessions need you.');
  w.session(1).presence = { state: 'working' }; w.session(3).presence = { state: 'idle' };
  assert.equal(B.headline(B.boardRows(w)), 'Claude Code is at work.');
  w.session(3).presence = { state: 'working' };
  assert.equal(B.headline(B.boardRows(w)), 'Two sessions at work.');
  w.session(1).presence = { state: 'idle' }; w.session(3).presence = { state: 'done' };
  assert.equal(B.headline(B.boardRows(w)), 'Pick up where you left off.');
  assert.equal(B.headline([], { history: true }), 'Pick up where you left off.');
  assert.equal(B.headline([]), 'What are we building?');
});

test('a first message is the words typed and the paths attached, and nothing else', () => {
  assert.equal(B.composed('  fix the build \n'), 'fix the build');
  assert.equal(B.composed('look at these', ['/a/one.png', '/b/two words.txt']), 'look at these\n\n/a/one.png\n/b/two words.txt');
  assert.equal(B.askRefusal(''), '');
  assert.equal(B.askRefusal('fix it'), '');
  assert.match(B.askRefusal('  --dangerously-skip-permissions'), /dash/);
  assert.match(B.askRefusal('x'.repeat(B.ASK_MAX + 1)), /too long/);
});

test('the engine is told the terminal background as a real colour with no opacity', () => {
  // With black named instead, the engine blends dim text with black and answers a program
  // that asks for the background colour (OSC 11) with black: a block behind every dim cell.
  for (const t of Object.values(TERMINAL_THEMES)) {
    const x = xtermTheme(t);
    assert.equal(x.background, t.bg + '00', t.id);
    assert.notEqual(x.background, '#00000000');
    assert.equal(xtermTheme(t, true).background, t.rest + '00', `${t.id}, at rest`);
    assert.match(t.bg, /^#[0-9A-Fa-f]{6}$/);
    assert.match(t.rest, /^#[0-9A-Fa-f]{6}$/);
  }
  assert.equal(clear('#0A0F1F'), '#0A0F1F00');
  assert.throws(() => clear('#000'));
  assert.throws(() => clear('rgba(0,0,0,0)'));
});

test('the themes: Paper and Ink for the two appearances, with Midnight and Graphite to choose', () => {
  assert.deepEqual(Object.keys(TERMINAL_THEMES), ['paper', 'ink', 'midnight', 'graphite']);
  for (const t of Object.values(TERMINAL_THEMES)) assert.equal(TERMINAL_THEMES[t.id], t);
});

test('a tab keeps the name the person gave it as one line of what can be seen', () => {
  assert.equal(B.tabName('  api   server  '), 'api server');
  assert.equal(B.tabName('one\ntwo\tthree'), 'one two three');
  // Characters that are read but not seen, and ones that turn the text round, are not kept.
  assert.equal(B.tabName('safe\u202Eexe\u200B\u0007'), 'safe exe');
  assert.equal(B.tabName(''), '');
  assert.equal(B.tabName(null), '');
  assert.equal(B.tabName('\u200B \u2028'), '');
  assert.equal([...B.tabName('x'.repeat(80))].length, B.NAME_MAX);
  // A character of two code units is never cut in half.
  const long = B.tabName('\u{1F600}'.repeat(60));
  assert.equal([...long].length, B.NAME_MAX);
  assert.ok(!/[\uD800-\uDBFF]$/.test(long));
});
