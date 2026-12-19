// The Launchpad's composer: the person writes what they want, picks an agent and a folder, and
// the agent starts there with those words as its first message (D-055). The words are the
// person's own; Okkutsu adds none and starts nothing until return or the button is pressed.
//
// The Launchpad is drawn again whenever something on it changes. The composer is one element
// that lives through that, so what is typed in it, and the caret, are never lost to a drawing.
import { S, native, overlays, shortPath, askAgent } from './main.js';
import { h, frag, menu } from './dom.js';
import { ico, kbd, presence } from './icons.js';
import { initial, effortName } from './switchmodel.js';
import { composed, askRefusal, ASK_MAX } from './board.js';

const MAX_FILES = 12;
const st = { agent: null, path: null, files: [], busy: false, said: '' };

const input = h('textarea', { rows: '1', spellcheck: 'true', maxlength: String(ASK_MAX), placeholder: 'Ask anything, or describe a task', 'aria-label': 'What to start an agent with' });
const files = h('div.lpa-files', { role: 'list', 'aria-label': 'Attached files' });
const row = h('div.lpa-row');
const el = h('div.lp-ask', { role: 'group', 'aria-label': 'Start an agent with a message' }, files, input, row);

/// What return does when nothing is typed: the board's first row, if it has one.
let onEmpty = null;

const base = (p) => (p === S.home ? 'Home' : p.split('/').filter(Boolean).pop() || p);

/// The agent the composer starts: the one picked here, else the one last started, else the first found.
function agent() {
  const here = (id) => S.agents.find((a) => a.id === id);
  const last = ((S.switch && S.switch.recents) || []).map((r) => r.agent).find(here);
  return here(st.agent) || here(last) || S.agents[0] || null;
}

/// The folder it starts in: the one picked here, else the project last opened, else home.
const folder = () => st.path || (S.recents[0] && S.recents[0].path) || S.home;

/// The mode, model and reasoning level it starts with: the last ones chosen for this agent in
/// the Switch, made valid for what the agent offers now.
export function choiceFor(id) {
  const all = S.agentsAll.find((a) => a.id === id);
  const c = all && all.installed ? initial([all], (S.switch && S.switch.recents) || [], id) : null;
  return c && c.mode ? c : { agent: id, mode: 'native', model: '', effort: '' };
}

/// Whether an agent can be given a first message as it would be started now.
function takes(id) {
  const all = S.agentsAll.find((a) => a.id === id);
  if (!all) return true;
  return choiceFor(id).mode === 'unified' || !!(all.native && all.native.prompt);
}

const summary = (c) => [c.mode === 'unified' ? 'Unified' : '', c.model, effortName(c.effort)].filter(Boolean).join(' · ');

function grow() {
  // One line of 30 points to begin with, six at most, and 11 under them for the rule.
  input.style.height = 'auto';
  input.style.height = Math.min(191, Math.max(41, input.scrollHeight + 1)) + 'px';
}

function refusal() {
  const a = agent();
  if (!S.agentsChecked) return 'Looking for coding agents on this Mac…';
  if (!a) return 'No coding agent found on this Mac.';
  if (!takes(a.id)) return `${a.name} has no place for a first message. Start it from its name at the foot of the page instead.`;
  return askRefusal(composed(input.value, st.files));
}

async function go() {
  if (st.busy) return;
  if (!input.value.trim()) { if (onEmpty) onEmpty(); return; }
  const a = agent();
  if (!a || refusal()) { draw(); return; }
  st.busy = true; st.said = '';
  draw();
  let sent = false;
  try { sent = await askAgent({ agent: a.id, path: folder(), text: composed(input.value, st.files), choice: choiceFor(a.id) }); } catch (e) { sent = false; }
  st.busy = false;
  // What was sent is gone from here. What was not is still here, word for word.
  if (sent) { input.value = ''; st.files = []; grow(); } else st.said = 'Not sent. Your message is still here.';
  draw();
}

function agentMenu(btn) {
  const items = [{ head: 'Start with' }];
  for (const a of S.agents) {
    const ok = takes(a.id);
    items.push({ label: a.name, detail: ok ? summary(choiceFor(a.id)) : 'Takes no first message', lead: presence('done', { color: 'var(--signal)' }), disabled: !ok,
      run: () => { st.agent = a.id; draw(); input.focus({ preventScroll: true }); } });
  }
  const r = btn.getBoundingClientRect();
  overlays.show('menu', (close) => menu(items, close), { at: { x: r.left, y: r.bottom + 6, above: r.top }, menu: true });
}

function folderMenu(btn) {
  const pick = (p) => { st.path = p; draw(); input.focus({ preventScroll: true }); };
  const items = [{ head: 'Start in' }];
  S.recents.slice(0, 5).forEach((p) => items.push({ label: p.name, detail: shortPath(p.path), lead: ico('folder'), run: () => pick(p.path) }));
  if (S.recents.length) items.push({ sep: true });
  items.push(
    { label: 'Choose a folder', lead: ico('folder'), run: () => native('project.choose').then((x) => { if (x && x.path) pick(x.path); }) },
    { label: 'Home folder', detail: '~', lead: ico('folder'), run: () => pick(S.home) });
  const r = btn.getBoundingClientRect();
  overlays.show('menu', (close) => menu(items, close), { at: { x: r.left, y: r.bottom + 6, above: r.top }, menu: true });
}

/// Files and folders, chosen in the system's own panel. Their paths go after the message; the
/// agent reads them itself, with its own permissions. Okkutsu opens none of them.
async function attach() {
  const r = await native('files.choose').catch(() => null);
  for (const p of (r && r.paths) || []) if (!st.files.includes(p) && st.files.length < MAX_FILES) st.files.push(p);
  draw();
  input.focus({ preventScroll: true });
}

function draw() {
  const a = agent();
  const why = refusal();
  const typed = !!input.value.trim();
  files.textContent = '';
  files.style.display = st.files.length ? '' : 'none';
  for (const p of st.files) {
    files.append(h('span.lpa-file', { role: 'listitem', title: shortPath(p) }, h('span', {}, p.split('/').filter(Boolean).pop() || p),
      h('button', { 'aria-label': `Remove ${shortPath(p)}`, onclick: () => { st.files = st.files.filter((x) => x !== p); draw(); input.focus({ preventScroll: true }); } }, frag(ico('close', 12)))));
  }
  row.textContent = '';
  const where = folder();
  // The row under the words, in words: who starts, where, what goes with it, and the start.
  row.append(
    h('button.lpa-chip', { 'aria-haspopup': 'menu', 'aria-label': a ? `Agent: ${a.name}. Change` : 'No coding agent found', disabled: !a || null, onclick: (e) => agentMenu(e.currentTarget) },
      h('span', {}, a ? a.name : 'No agent'), frag(ico('chevron', 14))),
    h('button.lpa-chip', { 'aria-haspopup': 'menu', 'aria-label': `Folder: ${shortPath(where)}. Change`, title: shortPath(where), onclick: (e) => folderMenu(e.currentTarget) },
      h('span.pre', {}, 'in'), h('span', {}, base(where)), frag(ico('chevron', 14))),
    h('button.lpa-btn', { 'aria-label': 'Attach files or folders', title: 'Attach files or folders', disabled: !a || st.files.length >= MAX_FILES || null, onclick: attach }, 'Attach'),
    h('span.grow'),
    h('span.lpa-note', { role: 'status' }, st.busy ? `Starting ${a ? a.name : ''}…` : typed || !a ? why || st.said : st.said));
  const ok = !!a && typed && !why && !st.busy;
  row.append(h('button.lpa-send', { 'aria-label': a ? `Start ${a.name} in ${base(where)} with this message` : 'Start', title: 'Start (return)', disabled: !ok || null, onclick: go }, 'Start', frag(kbd(['return']))));
  el.classList.toggle('typed', typed);
  el.classList.toggle('busy', st.busy);
}

input.addEventListener('input', () => { st.said = ''; grow(); draw(); });
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && !e.isComposing) { e.preventDefault(); go(); }
});
// A click anywhere on it that is not a control goes to the words.
el.addEventListener('mousedown', (e) => { if (!e.target.closest('button, textarea')) { e.preventDefault(); input.focus({ preventScroll: true }); } });

export const ask = {
  el, input,
  /// The composer, brought up to date, to be put in the page. `empty` is what return does on nothing typed.
  mount(empty) { onEmpty = empty || null; draw(); return el; },
  /// After it is in the page: its height, and the keyboard if it had it or is to have it.
  settle(focus) { grow(); if (focus && !overlays.open && document.activeElement !== input) input.focus({ preventScroll: true }); },
  get typed() { return !!input.value.trim(); },
  focused: () => document.activeElement === input,
  /// For the checks: start over, as a new window would.
  reset() { Object.assign(st, { agent: null, path: null, files: [], busy: false, said: '' }); input.value = ''; },
};
