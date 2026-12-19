// Okkutsu interface. Runs in the privileged web view and talks to the native host through one
// message handler. It never loads anything from the network (see SECURITY.md).
import { LIGHT, DARK, TERMINAL_THEMES, cssVars } from './tokens.js';
import { ico, kbd, presence, mark, esc, PRESENCE_LABEL } from './icons.js';
import { h, frag, px, Overlays, menu } from './dom.js';
import * as L from './layout.js';
import { capKeys } from './keys.js';
import { TerminalView } from './terminal.js';
import { renderLaunchpad, stopLaunchpad } from './launchpad.js';
import { ask as askBox } from './ask.js';
import { tabName } from './board.js';
import { renderStage, stageChip } from './stageui.js';
import { openPalette } from './palette.js';
import { openSettings } from './settings.js';
import { UnifiedView } from './unified.js';
import { SAVED, takes, pasteTarget, thumb, lookPanel } from './pictures.js';
import { openSwitch, openOptions } from './switch.js';
import { openContinuity, openHandoff } from './continuity.js';
import { billing as billingOf } from './switchmodel.js';
import { sameTree } from './continuitymodel.js';
import * as Orch from './orchestration.js';
import { prepareLeaving, mark as motionMark, forget, easeLayout, easingNow, shiftAppearance, still } from './motion.js';

export const native = (type, p = {}) => window.webkit.messageHandlers.okkutsu.postMessage({ type, ...p });

// ---------- state ----------
export const S = {
  settings: {}, branding: {}, platforms: [], commands: [], agents: [], agentsKnown: [], agentsAll: [], recents: [], resumables: [],
  switch: { favorites: [], recents: [] },
  home: '', a11y: {}, active: true, fullscreen: false, selfTest: false,
  screen: 'launchpad',
  workspaces: [], current: -1,
  stage: { visible: false, state: {}, live: null, dragWidth: null, covered: null, lastSent: '', profiles: { profiles: [], current: 'main', max: 6 } },
  dark: false, find: null,
};
export const sessions = new Map();
const early = new Map();
/// Sessions that have been closed here. Output still on its way to them is dropped.
const gone = new Set();
let nextWs = 1;

export const ws = () => S.workspaces[S.current] || null;
export const focused = () => { const w = ws(); return w ? sessions.get(w.focused) || null : null; };
export const agentName = (id) => (S.agentsKnown.find((a) => a.id === id) || {}).name || id;

/// A session a run started says which task it is for: "T2 · Claude Code", "T2 tests".
export function label(s) {
  if (s.testOf) return `${s.testOf} tests`;
  // A name the person gave the tab comes before the name of what runs in it.
  const name = s.title || plainLabel(s);
  return s.task ? `${s.task} · ${name}` : name;
}

function plainLabel(s) {
  if (s.presence.reporting && s.presence.agent) return s.presence.agent;
  if (s.kind === 'unified') return agentName(s.agent);
  if (s.program) return s.program;
  if (s.exited === null && s.agent && !s.agentDone) return agentName(s.agent);
  return s.shell;
}

// ---------- DOM roots ----------
const root = document.getElementById('app');
const barEl = h('div.bar', { role: 'toolbar', 'aria-label': 'Window' });
const areaEl = h('div.area');
const overlayRoot = h('div.overlays');
root.append(areaEl, barEl, overlayRoot);
prepareLeaving(root);
const live = document.getElementById('live');

export const overlays = new Overlays(overlayRoot, {
  onOpen: () => { coverStage(true); uiState(); },
  // Where a still picture stood in for the Stage's own view, the view comes back once the panel
  // above it has faded, not on top of it. Where none did (the Stage was not docked when the
  // panel opened), nothing is held back, so a Stage that the panel's own command shows arrives
  // as any other does.
  onClose: () => {
    if (still() || !(S.stage.cover && S.stage.cover.asked)) coverStage(false);
    else { layout(); setTimeout(() => { if (!overlays.open) coverStage(false); }, 120); }
    uiState(); refocus();
  },
});

// ---------- appearance ----------
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
darkQuery.addEventListener('change', () => applyAppearance());

export function applyAppearance() {
  const pref = S.settings['appearance.interface'];
  S.dark = pref === 'dark' || (pref === 'system' && darkQuery.matches);
  const t = S.dark ? DARK : LIGHT;
  const term = TERMINAL_THEMES[S.settings[S.dark ? 'appearance.themeDark' : 'appearance.themeLight']] || TERMINAL_THEMES.paper;
  S.termTheme = term;
  const de = document.documentElement;
  if (de.dataset.theme && de.dataset.theme !== t.name) shiftAppearance();
  de.dataset.theme = t.name;
  for (const [k, v] of Object.entries(cssVars(t, term))) de.style.setProperty(k, v);
  de.dataset.textSize = S.settings['appearance.textSize'];
  const m = S.settings['appearance.motion'];
  de.dataset.motion = m === 'reduced' || (m === 'system' && S.a11y.reduceMotion) ? 'reduced' : 'full';
  de.dataset.contrast = S.a11y.increaseContrast ? 'more' : 'normal';
  de.dataset.transparency = S.a11y.reduceTransparency ? 'reduced' : 'normal';
  de.dataset.fullscreen = String(S.fullscreen);
  de.dataset.active = String(S.active);
  for (const s of sessions.values()) s.view.setTheme(term);
}
export const reducedMotion = () => document.documentElement.dataset.motion === 'reduced';

// ---------- settings ----------
export async function setSetting(key, value) {
  const r = await native('settings.set', { key, value });
  if (r && r.settings) applySettings(r.settings);
  return r && r.ok;
}

function applySettings(all) {
  const before = S.settings;
  S.settings = all;
  applyAppearance();
  let remeasure = false;
  for (const s of sessions.values()) remeasure = s.view.apply(all) || remeasure;
  if (remeasure || before['stage.side'] !== all['stage.side'] || before['stage.minColumns'] !== all['stage.minColumns']) layout();
  render();
}

// ---------- rendering ----------
let renderQueued = false;
export function render() {
  if (renderQueued) return;
  renderQueued = true;
  // A timer, not an animation frame: WebKit holds animation frames while the window is covered.
  setTimeout(() => { renderQueued = false; renderNow(); }, 0);
}

function renderNow() {
  if (S.screen === 'launchpad' || !ws()) {
    S.screen = 'launchpad';
    S.laidOut = null;
    barShows = null;
    motionMark(null, 'bar:project', 'launchpad');
    for (const s of sessions.values()) s.sheet.style.display = 'none';
    areaEl.querySelectorAll('.divider, .stage, .stage-grip').forEach((e) => e.remove());
    renderLaunchpad(areaEl, barEl);
    // With no workspace to dock beside, a visible Stage floats.
    sendStageLayout({ mode: S.stage.visible ? 'floating' : 'hidden' });
  } else {
    stopLaunchpad(areaEl);
    renderBar();
    layout();
  }
  uiState();
}

// ---------- top bar ----------
let barShows = null;
function renderBar() {
  const w = ws();
  const W = innerWidth;
  barEl.className = 'bar' + (W < 1100 ? ' compact' : '') + (W < 980 ? ' narrow' : '');
  barEl.innerHTML = '';
  const proj = h('button.project', { 'aria-label': `Project: ${w.name}. Switch project`, 'aria-haspopup': 'menu', onclick: (e) => projectMenu(e.currentTarget) });
  proj.append(frag(mark(18)), h('span.name', {}, w.name), frag(ico('chevron', 14)));
  const tabs = h('div.tabs', { role: 'tablist', 'aria-label': 'Sessions' });
  const visible = new Set(L.leaves(w.tree));
  // A tab that is new to a bar already in sight arrives; the tabs of a project just opened do not.
  const sameBar = barShows === w.id;
  barShows = w.id;
  const els = w.ids.map((id, i) => tabEl(sessions.get(id), i, visible, sameBar));
  els.forEach((e) => tabs.append(e));
  // Another project, or the first after the Launchpad: its name and tabs come in together. The
  // terminals do not: their text is there at once.
  motionMark(proj, 'bar:project', w.id, 'turned');
  motionMark(tabs, 'bar:project', w.id, 'turned');
  const plus = h('button.ibtn', { 'aria-label': 'New session', 'aria-haspopup': 'menu', title: 'New session', onclick: (e) => newSessionMenu(e.currentTarget) });
  plus.append(frag(ico('plus')));
  const right = h('div.right');
  const chip = stageChip();
  if (chip) right.append(chip);
  const agents = Orch.barControl(w, () => command('agents.open'));
  if (agents) right.append(agents);
  const toggle = h('button.toggle', { 'aria-pressed': String(S.stage.visible), 'aria-label': S.stage.visible ? 'Hide the Stage' : 'Show the Stage', onclick: () => command('stage.toggle') });
  toggle.append(frag(ico('stage')), h('span.label', {}, 'Stage'));
  const pal = h('button.palette-btn', { 'aria-label': 'Open the command palette', onclick: () => command('palette') });
  pal.append(frag(ico('search')), h('span.label', {}, 'Commands'), frag(kbd(capKeys(keyFor('palette')))));
  right.append(toggle, pal);
  barEl.append(proj, tabs, plus, h('div.grow'), right);

  // Tabs fold from the right into "N more" when they do not fit. The focused tab and any
  // notice never fold.
  const avail = barEl.clientWidth - parseFloat(getComputedStyle(barEl).paddingLeft) - 12 - proj.offsetWidth - 10 - plus.offsetWidth - 4 - right.offsetWidth - 16;
  const widths = els.map((e) => e.offsetWidth);
  const keep = new Set(w.ids.map((id, i) => (id === w.focused || sessions.get(id).presence.notice ? i : -1)).filter((i) => i >= 0));
  const folded = L.foldTabs(widths, avail, keep);
  if (folded.length) {
    folded.forEach((i) => els[i].remove());
    const ids = folded.map((i) => w.ids[i]);
    const state = L.mostUrgent(ids.map((id) => sessions.get(id).presence.state));
    const more = h('button.more', { 'aria-label': `${ids.length} more sessions`, 'aria-haspopup': 'menu', onclick: (e) => moreMenu(e.currentTarget, ids) });
    more.append(frag(presence(state)), h('span', {}, `${ids.length} more`), frag(ico('chevron', 14)));
    tabs.append(more);
  }
  sendBarRegions();
}

function tabEl(s, i, visible, sameBar = false) {
  const w = ws();
  const p = s.presence;
  const name = label(s);
  const keys = i < 9 ? capKeys(keyFor('session.goto' + (i + 1))) : [];
  if (p.notice) {
    const el = h('button.tab.notice', { role: 'tab', 'aria-selected': String(s.id === w.focused), 'aria-label': `${name} needs you. ${p.reason}`, onclick: () => focusSession(s.id, true) });
    el.append(frag(presence('needs', { color: 'var(--inv-text)' })), h('span', {}, `${name} needs you`), h('span.reason', {}, p.reason), frag(kbd(keys, true)));
    motionMark(el, `tab:${s.id}:new`, 1, 'new', { first: sameBar });
    motionMark(el, `tab:${s.id}:as`, 'notice', 'turned');
    motionMark(el.querySelector('.presence'), `tab:${s.id}:state`, 'needs', 'turned');
    return el;
  }
  const mode = s.id === w.focused ? 'focused' : visible.has(s.id) ? 'visible' : 'hidden';
  const state = s.exited !== null ? 'idle' : p.state;
  const el = h(`button.tab.${mode}${s.exited !== null ? '.exited' : ''}`, {
    role: 'tab', 'aria-selected': String(mode === 'focused'),
    'aria-label': `${name}, ${s.exited !== null ? 'ended' : PRESENCE_LABEL[state]}`,
    title: keys.length ? `${name}` : null,
    onclick: () => focusSession(s.id),
    ondblclick: () => renameSession(s),
  });
  el.append(frag(presence(state)), h('span', {}, name));
  // What changed since this tab was last drawn shows it: a new tab, the tab now in front, and
  // an agent's state turning (working, waiting, done).
  motionMark(el, `tab:${s.id}:new`, 1, 'new', { first: sameBar });
  motionMark(el, `tab:${s.id}:as`, mode, 'turned');
  motionMark(el.querySelector('.presence'), `tab:${s.id}:state`, state, 'turned');
  return el;
}

export function sendBarRegions() {
  // Where each control will stand, not where it is drawn at this moment: a tab that is still
  // arriving is drawn a little smaller and lower, and the host would keep that for its clicks.
  const bar = barEl.getBoundingClientRect();
  const rects = [...barEl.querySelectorAll('button')].map((b) => {
    let x = 0, y = 0, e = b;
    for (; e && e !== barEl; e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop; }
    return e === barEl ? [bar.x + x, bar.y + y, b.offsetWidth, b.offsetHeight] : [x, y, b.offsetWidth, b.offsetHeight];
  });
  native('bar', { rects });
}

export function keyFor(id) {
  const custom = S.settings.shortcuts || {};
  if (id in custom) return custom[id];
  return (S.commands.find((c) => c.id === id) || {}).key || '';
}

// ---------- workspace layout ----------
export function stageMode() {
  if (!S.stage.visible) return 'hidden';
  return S.settings['stage.preferredMode'] === 'floating' ? 'floating' : 'docked';
}

export function stageShape() {
  return S.stage.state.shape || ((S.platforms.find((p) => p.id === S.stage.state.platform) || {}).shape) || 'landscape';
}

function cellEstimate() {
  const v = focused() && focused().view;
  if (v && v.cell) return v.cell;
  const fs = S.settings['terminal.fontSize'] || 14;
  return { w: fs * 0.6, h: Math.round(fs * (S.settings['terminal.lineHeight'] || 1.57)) };
}

/// Where everything goes in the workspace, for the current window size.
export function computeLayout(tree) {
  const W = innerWidth, H = innerHeight;
  const w = ws();
  const t = tree || (w && w.tree);
  let sheetsRect = L.fullSheets(W, H), dock = null, mode = stageMode();
  if (mode === 'docked') {
    const shape = stageShape();
    const width = S.stage.dragWidth || S.settings[shape === 'vertical' ? 'stage.widthVertical' : 'stage.widthLandscape'];
    dock = L.stageLayout({ W, H, side: S.settings['stage.side'], width, shape, minCols: S.settings['stage.minColumns'], tree: t, cell: cellEstimate() });
    if (dock.docked) sheetsRect = dock.sheets; else mode = 'floating';
  }
  return { mode, dock, sheetsRect, tiles: L.layoutTree(t, sheetsRect) };
}

export function layout() {
  const w = ws();
  if (!w || S.screen !== 'workspace') return;
  const { mode, dock, tiles } = computeLayout();
  S.stage.live = { mode, dock };
  // A change made in one step (the Stage shown, hidden, docked or floated, its shape or side
  // changing, a split opening or closing) eases. A drag, a window being resized and another
  // project do not: those follow directly.
  const was = S.laidOut;
  const now = { ws: w.id, size: `${innerWidth}x${innerHeight}`, what: `${mode}|${mode === 'docked' ? stageShape() + S.settings['stage.side'] : ''}|${tiles.sheets.length}` };
  S.laidOut = now;
  if (was && was.ws === now.ws && was.size === now.size && was.what !== now.what) easeLayout(areaEl);
  const shown = new Set();
  const single = tiles.sheets.length === 1;
  // Among several sheets, the one that takes the keys is marked (css, `several`).
  areaEl.classList.toggle('several', !single);
  for (const t of tiles.sheets) {
    const s = sessions.get(t.id);
    if (!s) continue;
    shown.add(t.id);
    // A sheet that is new to the window is uncovered from its own corner with the layout it
    // opens in: downwards when it opens under another, to the right otherwise.
    if (!s.sheet.parentNode && easingNow(areaEl)) {
      const under = tiles.sheets.some((o) => o !== t && o.x === t.x && o.y < t.y);
      s.sheet.classList.add('fresh');
      s.sheet.classList.toggle('down', under);
      setTimeout(() => s.sheet.classList.remove('fresh', 'down'), 300);
    }
    if (!s.sheet.parentNode) areaEl.append(s.sheet);
    s.sheet.style.display = '';
    const resting = !single && t.id !== w.focused;
    s.sheet.classList.toggle('rest', resting);
    s.view.setResting(resting);
    // Its text never travels: a sheet whose corner moves goes there at once (css, `jump`).
    s.sheet.classList.toggle('jump', !!s.at && (s.at.x !== t.x || s.at.y !== t.y));
    s.at = { x: t.x, y: t.y };
    px(s.sheet, t);
    if (!s.view.opened) s.view.open();
    s.view.fit(t.w, t.h);
  }
  for (const s of sessions.values()) if (!shown.has(s.id)) s.sheet.style.display = 'none';
  S.tiles = tiles.sheets;
  areaEl.querySelectorAll('.divider').forEach((e) => e.remove());
  for (const d of tiles.dividers) areaEl.append(dividerEl(d));
  renderStage(areaEl, mode, dock);
  // A Stage that docks while an overlay is already open goes under it as a still picture too.
  if (overlays.open && S.stage.cover && !S.stage.cover.asked && mode === 'docked') coverStage(true);
}

function dividerEl(d) {
  const el = h(`div.divider.${d.dir}`, { 'aria-hidden': 'true' });
  px(el, d);
  el.addEventListener('dblclick', () => { const w = ws(); w.tree = L.evenAt(w.tree, d.path); layout(); save(); });
  el.addEventListener('mousedown', (e) => {
    e.preventDefault();
    const w = ws();
    const move = (ev) => {
      const r = d.parent;
      const ratio = d.dir === 'row' ? (ev.clientX - r.x) / r.w : (ev.clientY - r.y) / r.h;
      w.tree = L.setRatioAt(w.tree, d.path, ratio);
      layout();
    };
    const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); save(); };
    addEventListener('mousemove', move);
    addEventListener('mouseup', up);
  });
  return el;
}

addEventListener('resize', () => {
  if (S.screen === 'workspace') { renderBar(); layout(); } else render();
});

// ---------- the Stage's native view ----------
export function sendStageLayout(msg) {
  // `ease` is how to get there, not where: the same place is not sent again for it.
  const key = JSON.stringify({ ...msg, ease: undefined });
  if (key === S.stage.lastSent) return;
  S.stage.lastSent = key;
  native('stage.layout', msg);
}

// The host is always told, so a floating Stage that docks while an overlay is open stays under it.
async function coverStage(on) {
  // A panel opened while the last one is still fading finds the view covered already: the
  // picture taken then is kept if the host has no new one.
  const had = S.stage.covered;
  S.stage.cover = on ? { asked: !!S.stage.live && S.stage.live.mode === 'docked' } : null;
  const r = await native('stage.cover', { on });
  S.stage.covered = on && S.stage.cover ? ((r && r.snapshot) || had || null) : null;
  layout();
}

// ---------- sessions ----------
/// An agent's own interface has this terminal: its program is in front, or it has just been
/// started here and nothing else has been seen in front yet.
export function agentInFront(s) {
  if (s.kind !== 'terminal' || s.exited !== null) return false;
  if (s.program) return S.agentsKnown.some((a) => a.name === s.program);
  return !!(s.presence.reporting || (s.agent && !s.agentDone));
}

/// A session is a terminal (a shell, or an agent's own terminal interface: Native Mode) or a
/// Unified conversation. Both sit on a sheet and answer to the same calls.
function makeSession(id, wsId, { agent = null, shell = 'zsh', kind = 'terminal' } = {}) {
  const talk = kind === 'unified';
  const s = {
    id, ws: wsId, agent, shell, kind, program: null, exited: null, agentDone: false, agentSession: null, choice: null,
    presence: { state: 'idle', notice: false, reason: '', cause: '', agent: '', reporting: false },
    sheet: h(`div.sheet${talk ? '.talk' : ''}`, { role: 'group', 'aria-label': talk ? `Conversation with ${agentName(agent)}` : 'Terminal' }),
  };
  if (talk) {
    s.view = new UnifiedView({
      id, name: agentName(agent), native,
      onTouch: (click) => touched(s, click),
      onLink: (url) => native('openURL', { url }),
      // The conversation's own live options where it has any; the Switch otherwise.
      onOptions: () => ((s.view.state.options || []).length ? openOptions(s, { onSwitch: () => command('switch.open') }) : command('switch.open')),
      onNative: () => newSession({ agent }),
      onSignIn: () => signIn(agent),
      onAttach: () => choosePictures(s),
      onInspect: (a) => lookAt(s, a),
      shorten: (p) => (s.cwd && p.startsWith(s.cwd + '/') ? p.slice(s.cwd.length + 1) : shortPath(p)),
      caution: () => { const o = busyHere(s.cwd, s); return o ? `${label(o)} is working in this folder too. ${TOGETHER}` : ''; },
    });
  } else {
    s.view = new TerminalView({
      id, settings: S.settings, theme: S.termTheme, screenReader: S.a11y.voiceOver,
      onInput: (d, binary) => native('input', { id, data: d, binary }),
      onResize: (cols, rows) => native('resize', { id, cols, rows }),
      onTouch: (click) => touched(s, click),
      onLink: (url) => native('openURL', { url }),
      softReturn: () => agentInFront(s),
    });
    s.view.apply(S.settings);
  }
  s.sheet.append(s.view.el);
  sessions.set(id, s);
  const buffered = early.get(id);
  if (buffered) { buffered.forEach(([d, n]) => s.view.write(d, n ? () => ack(id, n) : undefined)); early.delete(id); }
  return s;
}

/// Draw a conversation as the host holds it. Changes that arrive meanwhile wait in the view.
function loadConversation(s) {
  return native('unified.snapshot', { id: s.id }).then((snap) => {
    if (sessions.get(s.id) !== s) return;
    if (snap && snap.cwd) s.cwd = snap.cwd;
    s.view.load(snap || {});
  }, () => {});
}

// ---------- pictures (Okkutsu Vision) ----------
// A picture reaches a session three ways: a paste, a drop, or the "Attach an image" command.
// Each time the host does the work (ImageHost.swift) and answers with
// { added: [{ id, name, thumb }], text, notes }: previews of what it now holds for the session,
// text to put where the person types (a path), and sentences about anything left out.

/// Put the host's answer where it belongs. A conversation gets previews in its message; a
/// terminal gets the path as a paste, never the picture, and a strip that says what was saved.
function gave(s, r) {
  if (!r || !sessions.has(s.id)) return;
  const added = r.added || [], notes = (r.notes || []).join(' ');
  // The answer can come a while after the paste or drop. What it brings goes to the session it
  // was asked for; the keyboard is only brought there if that session still has it.
  const front = S.screen === 'workspace' && focused() === s && !overlays.open;
  if (r.text) s.view.paste(r.text, front);
  if (s.kind === 'unified') {
    if (added.length) s.view.addAttachments(added, front);
    s.view.note(notes);
  } else if (added.length || notes) {
    s.saved = [...(s.saved || []), ...added];
    s.savedNote = notes;
    s.savedHidden = false;
    drawSaved(s);
  }
  if (notes) live.textContent = notes; else if (added.length && s.kind !== 'unified') live.textContent = SAVED;
  if (r.text || added.length) touched(s);
}

/// The strip on a terminal's sheet: the pictures saved for it, each to look at or remove.
function drawSaved(s) {
  if (s.savedEl) { s.savedEl.remove(); s.savedEl = null; }
  const list = s.saved || [];
  if (s.savedHidden || (!list.length && !s.savedNote)) return;
  const row = h('div.tray', { role: 'list', 'aria-label': 'Images saved for this session' });
  for (const a of list) row.append(thumb(a, { look: (p) => lookAt(s, p), remove: (p) => removePicture(s, p) }));
  const hide = h('button.ibtn', { 'aria-label': 'Hide', title: 'Hide', onclick: () => { s.savedHidden = true; drawSaved(s); s.view.focus(); } }, frag(ico('close')));
  const say = [list.length ? SAVED : '', s.savedNote || ''].filter(Boolean).join(' ');
  s.savedEl = h('div.saved', { role: 'group', 'aria-label': 'Images' }, list.length ? row : null, h('div.say', { role: 'status' }, say), hide);
  s.sheet.append(s.savedEl);
}

function removePicture(s, a) {
  if (s.kind === 'unified') { s.view.removeAttachment(a.id); return; }
  native('images.remove', { attachment: a.id });
  s.saved = (s.saved || []).filter((x) => x.id !== a.id);
  // The file is gone; a path already in the terminal is the person's to take out.
  s.savedNote = `${s.saved.length ? 'One file was removed.' : 'The file was removed.'} If its path is still in the terminal, take it out before you send.`;
  drawSaved(s);
}

async function lookAt(s, a) {
  const info = await native('images.inspect', { attachment: a.id });
  if (!info || !info.url) return;
  overlays.show('dialog', (close) => {
    const p = lookPanel(a, info, { close, remove: (x) => removePicture(s, x) });
    center(p, 640, 72);
    return p;
  });
}

async function choosePictures(s) {
  if (!takes(s)) return;
  gave(s, await native('images.choose', { id: s.id }));
}

/// The pictures the host still holds for a session, after the interface started over.
async function heldPictures(s) {
  const r = await native('images.list', { id: s.id });
  if (!r || !r.list || !r.list.length || !sessions.has(s.id)) return;
  if (s.kind === 'unified') s.view.setAttachments(r.list);
  else { s.saved = r.list; drawSaved(s); }
}

// Files dragged over the window. A dropped file never opens in the window, wherever it lands.
// The files themselves are read by the host, from the drop itself: nothing here sees a path.
const carriesFiles = (e) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
const sheetUnder = (e) => {
  const el = e.target instanceof Element ? e.target.closest('.sheet') : null;
  if (!el || overlays.open) return null;
  for (const s of sessions.values()) if (s.sheet === el) return takes(s) ? s : null;
  return null;
};
let dropMark = null, dropTimer = 0;
function markDrop(s) {
  clearTimeout(dropTimer);
  if (dropMark && dropMark !== s) dropMark.sheet.classList.remove('drop');
  dropMark = s;
  if (!s) return;
  s.sheet.classList.add('drop');
  // Drags that leave the window do not always say so.
  dropTimer = setTimeout(() => markDrop(null), 900);
}
document.addEventListener('dragover', (e) => {
  if (!carriesFiles(e)) return;
  e.preventDefault();
  const s = sheetUnder(e);
  e.dataTransfer.dropEffect = s ? 'copy' : 'none';
  markDrop(s);
});
document.addEventListener('drop', async (e) => {
  if (!carriesFiles(e)) return;
  e.preventDefault();
  const s = sheetUnder(e);
  markDrop(null);
  if (!s) return;
  if (ws() && ws().ids.includes(s.id) && ws().focused !== s.id) focusSession(s.id);
  gave(s, await native('images.drop', { id: s.id }));
});

/// Take up a session that kept running while the interface started over.
function adopt(w, l) {
  const s = makeSession(l.id, w.id, { agent: l.agent || null, shell: l.shell, kind: l.kind === 'unified' ? 'unified' : 'terminal' });
  if (l.presence) s.presence = l.presence;
  s.program = l.program || null;
  s.agentSession = l.agentSession || null;
  // The grid the program is drawing for, so its replayed output lands where it was.
  if (s.kind === 'terminal' && l.cols > 1 && l.rows > 0) s.view.term.resize(l.cols, l.rows);
  w.ids.push(l.id);
  return s;
}

/// A command the host started in a terminal of its own (a run's tests): it gets a tab, and
/// takes nobody's place on screen.
function adoptCommand(w, r, marks = {}) {
  const s = makeSession(r.id, w.id, { shell: r.shell });
  Object.assign(s, marks, { cwd: r.cwd });
  w.ids.push(s.id);
  if (!w.tree) { w.tree = L.leaf(s.id); w.focused = s.id; }
  if (w === ws() && S.screen === 'workspace') { if (L.leaves(w.tree).includes(s.id)) renderNow(); else renderBar(); }
  save();
  return s;
}

/// The person clicked in a session or typed into it.
function touched(s, click) {
  const w = ws();
  if (click && w && w.focused !== s.id && w.ids.includes(s.id)) focusSession(s.id);
  const p = s.presence;
  if (p.notice || p.state === 'done' || p.cause === 'bell' || p.cause === 'notification') native('touch', { id: s.id });
}

/// A grid size for a session about to start in a tree, so it starts at the right size.
function estimateGrid(tree, id) {
  const { tiles } = computeLayout(tree);
  const t = tiles.sheets.find((x) => x.id === id) || tiles.sheets[0] || { w: 800, h: 600 };
  const g = L.sheetGrid(t.w, t.h, cellEstimate());
  return { cols: g.cols, rows: g.rows };
}

/// Start a session in a workspace. With no agent it is a shell. With an agent, `mode` says how:
/// 'native' runs the agent's own terminal interface, 'unified' opens a conversation. `model`
/// and `effort` are what was chosen in the Switch ('' leaves the choice to the agent).
/// `signIn` runs an agent's own sign-in command in a terminal instead. `asleep` brings a
/// conversation back without starting its agent.
/// `handoff` is the token of a handoff the person approved: the host starts the agent with
/// that text as its first message. The text itself never passes through here. `ask` is what the
/// person typed in the Launchpad's composer: their own words, as the agent's first message.
async function spawn(w, { cwd, agent = null, mode = 'native', model = '', effort = '', resume = false, resumeSession = null, handoff = null,
  ask = null, project = false, signIn = null, asleep = false, quiet = false, hold = false, place, onError = null }) {
  let s;
  try {
    if (agent && mode === 'unified') {
      const r = await native('unified.open', { agent, cwd, model, effort, project, asleep, resume: resumeSession });
      s = makeSession(r.id, w.id, { agent, shell: r.shell, kind: 'unified' });
      s.agentSession = resumeSession;
      s.cwd = r.cwd || cwd;
    } else {
      const tmp = -(Date.now());
      const grid = estimateGrid(place(w.tree, tmp), tmp);
      const size = { cwd, cols: grid.cols, rows: grid.rows };
      const r = signIn ? await native('agent.signIn', { ...size, agent: signIn })
        : await native('spawn', { ...size, agent, resume, project, model, effort, resumeSession, handoff: handoff || undefined, ask: ask || undefined });
      s = makeSession(r.id, w.id, { agent, shell: r.shell });
      s.agentSession = r.agentSession || null;
      s.cwd = r.cwd || cwd;
      s.signIn = signIn;
      // A choice the agent has no way to take is said, not dropped in silence.
      s.dropped = r.dropped || [];
      const left = s.dropped.filter((x) => x !== 'prompt');
      if (left.length) live.textContent = `${agentName(agent)} was started without your choice of ${left.join(' and ')}: it has no option for it.`;
    }
  } catch (e) {
    const why = String(e && e.message ? e.message : e).replace(/^Error:\s*/, '');
    if (onError) onError(why);
    if (!quiet) notice(why);
    return null;
  }
  if (agent) s.choice = { mode: mode === 'unified' ? 'unified' : 'native', model, effort };
  if (s.kind === 'unified') loadConversation(s);
  // A held session runs out of sight: it has no tab until `attachHeld` gives it one.
  if (hold) { s.held = true; return s; }
  w.ids.push(s.id);
  w.tree = place(w.tree, s.id);
  w.focused = s.id;
  return s;
}

/// Give a held session its tab, in the focused session's place on screen.
function attachHeld(w, s, { focus = true } = {}) {
  if (!s || !s.held || !sessions.has(s.id)) return;
  if (!S.workspaces.includes(w)) { dropHeld(s); return; }
  s.held = false;
  w.ids.push(s.id);
  if (focus || !w.tree) {
    w.tree = placeReplace(w)(w.tree, s.id);
    w.focused = s.id;
    if (w === ws()) { renderNow(); focusSession(s.id); }
  } else if (w === ws()) renderBar();
  save();
}

/// End a held session that is not wanted after all. Only that session's own program is ended.
function dropHeld(s) {
  if (!s || !s.held || !sessions.has(s.id)) return;
  if (s.exited !== null) { removeSession(s.id); return; }
  s.closing = true;
  native('close', { id: s.id });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/// Waits until `test` gives something, `alive` says no ('cancelled'), or time is up ('timeout').
async function until(test, ms, alive = () => true) {
  const end = Date.now() + ms;
  for (;;) {
    const v = test();
    if (v) return v;
    if (!alive()) return 'cancelled';
    if (Date.now() > end) return 'timeout';
    await sleep(80);
  }
}

const placeReplace = (w) => (tree, id) => (!tree ? L.leaf(id) : L.replaceLeaf(tree, w.focused, id));

/// Open a folder as a workspace. `start` says what its first session is (see `spawn`); without
/// it, `agent` and `resume` start that agent's own terminal interface, or a shell.
export async function openWorkspace(path, { agent = null, resume = false, project = true, start = null } = {}) {
  start = start || { agent, resume };
  const existing = S.workspaces.findIndex((x) => x.root === path);
  if (existing >= 0) {
    switchWorkspace(existing);
    return start.agent || start.signIn ? newSession({ ...start, dir: path }) : sessions.get(ws().focused) || null;
  }
  const name = path === S.home ? 'Home' : path.split('/').filter(Boolean).pop() || path;
  const w = { id: nextWs++, root: path, name, ids: [], tree: null, focused: null };
  S.workspaces.push(w);
  S.current = S.workspaces.length - 1;
  S.screen = 'workspace';
  const s = await spawn(w, { cwd: path, ...start, project, place: (t, id) => L.leaf(id) });
  if (!s) { S.workspaces.splice(S.workspaces.indexOf(w), 1); S.current = S.workspaces.length - 1; render(); return null; }
  if (project) refreshHistory();
  renderNow();
  focusSession(s.id);
  save();
  return s;
}

export function switchWorkspace(i) {
  if (!S.workspaces[i]) return;
  S.current = i;
  S.screen = 'workspace';
  renderNow();
  const w = ws();
  if (w.focused) focusSession(w.focused);
  save();
}

/// A new session in this workspace, in the folder the focused session is in. It takes the
/// focused session's place on screen; that session stays open in its tab.
async function newSession({ dir, ...start } = {}) {
  const w = ws();
  if (!w) return null;
  const cwd = dir || (w.focused && (await native('info', { id: w.focused })).cwd) || w.root;
  const s = await spawn(w, { cwd, ...start, place: placeReplace(w) });
  if (!s) return null;
  renderNow();
  focusSession(s.id);
  save();
  return s;
}

// ---------- the Switch ----------
/// Open the Switch. `prefer` is the agent to show first; `dir` the folder to start in.
function openSwitcher({ prefer = null, dir = null } = {}) {
  const from = S.screen === 'workspace' ? focused() : null;
  openSwitch({
    // A handoff is offered in a workspace. It starts switched on when an agent is being left.
    from, prefer: prefer || (from && from.agent) || null, canHandoff: !!from, handoff: !!(from && from.agent && from.exited === null),
    busy: () => { const o = from ? busyHere(dir || from.cwd || ws().root) : null; return o ? `${label(o)} is working in this folder now. ${TOGETHER}` : ''; },
    onStart: (choice, { handoff } = {}) => (handoff ? handover(choice, { from, dir }) : startAgent(choice, { dir })),
    onSignIn: (agent) => signIn(agent),
  });
}

/// Waits for a promise, but not for ever: 'timeout' after `ms`. A promise that fails gives null.
const within = (promise, ms) => Promise.race([promise.catch(() => null), sleep(ms).then(() => 'timeout')]);

/// Switching agents with a handoff, as one transaction (CONTINUITY.md). The person reads and
/// approves the text first; the host keeps it and gives it to the new agent by its token. The
/// new agent is started out of sight, and the workspace changes only once it has the text. If
/// the switch fails before that, the workspace is as it was. Once the text has left, the new
/// agent's session is never ended behind the person's back: it gets a tab, whatever happened.
/// The session being left is never touched.
async function handover(choice, { from = null, dir = null } = {}) {
  const w = ws();
  const a = (S.agentsAll || []).find((x) => x.id === choice.agent);
  if (!w || !a) return;
  const src = from && from.agent && from.exited === null && sessions.has(from.id) ? from : null;
  const fromName = src ? agentName(src.agent) : null;
  const cwd = dir || (from && sessions.has(from.id) && (await native('info', { id: from.id })).cwd) || w.root;
  const sheet = openHandoff({
    agent: a, choice, cwd, from: src, fromName,
    onPlain: () => startAgent(choice, { dir: cwd }),
    onSignIn: () => signIn(a.id),
    onApprove: async (token) => {
      const r = await runHandover(w, choice, cwd, token, sheet);
      const s = r.session || null;
      sheet.step('check', 'now');
      // The record is asked for, not waited on for ever: a folder that is slow to read does
      // not hold the new agent's tab back.
      const rec = await within(native('handoff.done', { token, result: r.result, error: r.error || '', session: s ? s.id : undefined, to: a.name,
        provider: a.vendor, billing: billingOf(a).word, mode: choice.mode, fromName: fromName || undefined }), 15000);
      const checked = rec && rec !== 'timeout' ? rec : null;
      sheet.step('check', 'done');
      if (r.handed) {
        sheet.step('open', 'done');
        attachHeld(w, s);
        sheet.close();
        const stay = fromName ? ` ${fromName} stays open in its tab.` : '';
        const said = r.result === 'delivered' ? `${a.name} has the handoff.${stay}`
          : r.result === 'started' ? `${a.name} was started with the handoff as its first message.${stay}`
            : r.result === 'unseen' ? `${a.name} was started with the handoff, but Okkutsu has not seen its program in its terminal yet. Its tab is open: have a look.`
              : `The handoff was sent, but ${a.name} has not answered yet. Its tab is open: have a look.`;
        // After approval the new agent is at work, so a change may well be its own.
        const changed = checked && checked.changed && checked.changed.length
          ? ` These changed in the folder after you approved the handoff: ${checked.changed.slice(0, 4).join(', ')}. ${a.name} may have changed them itself.` : '';
        // Quietly when all is well. Anything short of that is worth a pause.
        if (changed || r.result === 'unseen' || r.result === 'unconfirmed') notice(said + changed); else live.textContent = said;
        native('switch.used', { agent: choice.agent, mode: choice.mode, model: choice.model || '', effort: choice.effort || '' })
          .then((u) => { if (u && u.switch) S.switch = u.switch; }, () => {});
        return;
      }
      // Nothing was handed over. What was started is ended again, unless it is a terminal
      // that says why it stopped.
      const terminal = !!(s && r.terminal && s.exited === null);
      if (r.result === 'stopped' || !sheet.alive()) {
        if (terminal && r.result !== 'stopped') { attachHeld(w, s, { focus: false }); notice(`${a.name} did not start. Its terminal is in a new tab.`); } else dropHeld(s);
        sheet.close();
        if (r.result === 'stopped') live.textContent = 'The switch was stopped. Nothing was sent.';
        return;
      }
      sheet.fail(r, { show: terminal ? () => attachHeld(w, s) : null, drop: () => dropHeld(s) });
    },
  });
}

/// Start the chosen agent out of sight and have the host give it the approved text. Says how
/// it ended: `result` is 'delivered' (a conversation: the agent took the message), 'started'
/// (its own terminal interface: started with it as its first message), 'unconfirmed' (sent,
/// no answer yet), 'unseen' (started with it, its program not seen yet), 'stopped' (by the
/// person, before anything was sent) or 'failed'. `handed` is true when the agent has the text.
async function runHandover(w, choice, cwd, token, sheet) {
  const name = agentName(choice.agent);
  // Why the host would not start it, in the host's own words (a run's limit, a folder that is gone).
  let refused = '';
  const start = { cwd, agent: choice.agent, mode: choice.mode, model: choice.model || '', effort: choice.effort || '', hold: true, quiet: true, place: placeReplace(w),
    onError: (why) => { refused = why; } };
  const stopped = (s) => ({ result: 'stopped', session: s || null, error: 'The switch was stopped before anything was sent.' });
  sheet.step('start', 'now');
  if (choice.mode === 'unified') {
    const s = await spawn(w, start);
    if (!s) return { result: 'failed', error: refused || `${name} could not be started.` };
    const phase = await until(() => { const p = s.view.state && s.view.state.phase; return p && p !== 'starting' ? p : null; }, 90000, () => !sheet.stopped());
    if (phase === 'cancelled') return stopped(s);
    if (phase !== 'ready') {
      const st = s.view.state || {};
      return { result: 'failed', session: s, signIn: phase === 'signIn',
        error: phase === 'signIn' ? `${name} needs you to sign in again.` : phase === 'timeout' ? `${name} did not become ready in time.`
          : [st.problem, st.detail].filter(Boolean).join(' ') || `${name} could not start.` };
    }
    sheet.step('start', 'done');
    // The last look before the text leaves.
    if (sheet.stopped()) return stopped(s);
    sheet.step('send', 'now');
    sheet.sending(true);
    // The host answers when the agent has taken the message, or refused it: not when it was written.
    let answer = null;
    native('unified.prompt', { id: s.id, handoff: token }).then((v) => { answer = v || { ok: false, sent: false }; }, () => { answer = { ok: false, sent: false }; });
    const r = await until(() => answer, 120000, () => !sheet.stopped());
    if (r === 'timeout' || r === 'cancelled') return { result: 'unconfirmed', handed: true, spent: true, session: s };
    if (!r.ok) {
      // `spent`: the text left this process for the agent, whatever the agent then made of it.
      return { result: 'failed', session: s, signIn: !!r.signIn, spent: r.sent !== false,
        error: r.sent === false ? (r.why || `${name} could not be given the handoff.`) : r.signIn ? `${name} says its sign-in is no longer valid, and did not take the handoff.` : `${name} did not take the handoff.` };
    }
    sheet.step('send', 'done');
    return { result: 'delivered', handed: true, spent: true, session: s };
  }
  // Native Mode: the agent is started with the text as its first message, so the text leaves
  // the moment it starts. It counts as up when its program is in front in its terminal, or
  // reports, and is still there a moment later.
  if (sheet.stopped()) return stopped(null);
  sheet.sending(false);
  const s = await spawn(w, { ...start, handoff: token });
  if (!s) return { result: 'failed', error: refused || `${name} could not be started.` };
  // Never called handed over when the agent was started without the text.
  if ((s.dropped || []).includes('prompt')) {
    return { result: 'failed', session: s, terminal: true, spent: true, error: `${name} was started without the handoff: a first message cannot be passed to it through your shell.` };
  }
  const up = () => s.exited === null && !!(s.program || s.presence.reporting);
  const seen = await until(() => (s.exited !== null ? 'ended' : up() ? 'up' : null), 12000);
  if (seen === 'up') {
    await sleep(1500);
    if (!up()) return { result: 'failed', session: s, terminal: true, spent: true, error: `${name} stopped right after it started.` };
    sheet.step('start', 'done');
    sheet.step('send', 'done');
    return { result: 'started', handed: true, spent: true, session: s };
  }
  if (s.exited !== null) return { result: 'failed', session: s, spent: true, error: `${name}'s terminal ended as it started.` };
  // Its terminal is running, but its program has not been seen in front. It was started with
  // the text, so it is not ended and not called failed: it gets its tab, and the person looks.
  return { result: 'unseen', handed: true, spent: true, session: s };
}

// What a run needs from here (orchestration.js): starting an agent with an approved text, giving
// a session its tab, and ending one the person asked to end.
Orch.init({
  runHandover, attachHeld, dropHeld, adoptCommand, signIn: (agent) => signIn(agent),
  notice: (text) => notice(text), say: (text) => { live.textContent = text; },
  renderBar: () => { if (S.screen === 'workspace' && ws()) renderBar(); },
  closeSession: (id) => { const s = sessions.get(id); if (!s) return; if (s.exited !== null) { removeSession(id); return; } s.closing = true; native('close', { id }); },
  grid: (w) => estimateGrid(w.tree, w.focused),
});

/// Return to an earlier agent session through the agent's own resume.
function returnToSession(rec, how) {
  const start = { agent: rec.agent, mode: rec.mode === 'unified' ? 'unified' : 'native', dir: rec.folder };
  return how === 'last' ? newSession({ ...start, resume: true }) : newSession({ ...start, resumeSession: rec.agentSession });
}

function openContext() {
  const s = S.screen === 'workspace' ? focused() : null;
  const w = ws();
  if (!s || !w) return;
  openContinuity({ id: s.id, cwd: w.root, onFocus: (id) => focusSession(id), onReturn: returnToSession });
}

/// Start what was chosen in the Switch: in this workspace, or from the Launchpad in a folder
/// the person picks. A choice that started is remembered for next time.
async function startAgent(choice, { dir = null } = {}) {
  const start = { agent: choice.agent, mode: choice.mode, model: choice.model || '', effort: choice.effort || '' };
  let s = null;
  if (S.screen === 'workspace' && ws()) s = await newSession({ ...start, dir });
  else {
    const path = dir || ((await native('project.choose')) || {}).path;
    if (path) s = await openWorkspace(path, { start });
  }
  if (!s) return null;
  const r = await native('switch.used', start);
  if (r && r.switch) S.switch = r.switch;
  return s;
}

/// The Launchpad's composer: start the agent the person picked, in the folder they picked, with
/// what they typed as its first message (D-055). The answer is true once the words are with the
/// agent, or on their way where it says when it is ready; false when they are still only here.
export async function askAgent({ agent, path, text, choice }) {
  const name = agentName(agent);
  const start = { agent, mode: choice.mode === 'unified' ? 'unified' : 'native', model: choice.model || '', effort: choice.effort || '' };
  const talk = start.mode === 'unified';
  // An agent's own terminal interface is started with the words. A conversation is opened
  // first and given them when its agent is ready, as if the person had typed them there.
  const s = await openWorkspace(path, { project: path !== S.home, start: talk ? start : { ...start, ask: text } });
  if (!s) return false;
  native('switch.used', start).then((r) => { if (r && r.switch) S.switch = r.switch; }, () => {});
  if (talk) { s.view.begin(text); return true; }
  if ((s.dropped || []).includes('prompt')) {
    notice(`${name} was started without your message: a first message could not be passed to it. Your message is still on the Launchpad.`);
    return false;
  }
  return true;
}

/// An agent's own sign-in, in a terminal of its own. Okkutsu types nothing into it.
async function signIn(agent) {
  if (S.screen === 'workspace' && ws()) return newSession({ signIn: agent });
  return openWorkspace(S.home, { project: false, start: { signIn: agent } });
}

async function splitFocused(dir) {
  const w = ws();
  if (!w || !w.focused) return;
  const cwd = (await native('info', { id: w.focused })).cwd || w.root;
  const target = w.focused;
  const s = await spawn(w, { cwd, place: (t, id) => L.splitLeaf(t, target, id, dir) });
  if (!s) return;
  renderNow();
  focusSession(s.id);
  save();
}

export function focusSession(id, viaNotice = false) {
  const wi = S.workspaces.findIndex((x) => x.ids.includes(id));
  if (wi < 0) return;
  if (wi !== S.current || S.screen !== 'workspace') { S.current = wi; S.screen = 'workspace'; renderNow(); }
  const w = ws();
  if (!L.leaves(w.tree).includes(id)) w.tree = L.replaceLeaf(w.tree, w.focused, id);
  w.focused = id;
  renderBar();
  layout();
  const s = sessions.get(id);
  if (!overlays.open) s.view.focus();
  native('focus', { id });
  if (viaNotice) live.textContent = '';
  uiState();
  save();
}

function refocus() {
  const s = focused();
  if (s && S.screen === 'workspace' && !S.find) s.view.focus();
}

async function requestClose(id) {
  const s = sessions.get(id);
  if (!s) return;
  if (s.exited !== null) { removeSession(id); return; }
  const info = await native('info', { id });
  if (info.running && S.settings['general.confirmClose']) {
    const what = info.program || label(s);
    confirmDialog({
      title: `Close ${what}?`,
      text: `${what} is still running in this session. Closing the session ends it.`,
      ok: 'Close', run: () => { s.closing = true; native('close', { id }); },
    });
  } else { s.closing = true; native('close', { id }); }
}

function removeSession(id) {
  const s = sessions.get(id);
  if (!s) return;
  sessions.delete(id);
  gone.add(id);
  forget(`tab:${id}:`);
  s.view.dispose();
  s.sheet.remove();
  const w = S.workspaces.find((x) => x.id === s.ws);
  if (!w) { render(); return; }
  const idx = w.ids.indexOf(id);
  w.ids = w.ids.filter((x) => x !== id);
  const wasVisible = L.leaves(w.tree).includes(id);
  if (wasVisible) {
    const hidden = w.ids.filter((x) => !L.leaves(w.tree).includes(x));
    w.tree = L.leaves(w.tree).length > 1 ? L.removeLeaf(w.tree, id) : (hidden.length ? L.replaceLeaf(w.tree, id, hidden[0]) : null);
  }
  if (!w.ids.length) { removeWorkspace(w); return; }
  if (w.focused === id) w.focused = L.leaves(w.tree)[0] ?? w.ids[Math.max(0, idx - 1)];
  if (w === ws()) { renderNow(); focusSession(w.focused); }
  save();
}

function removeWorkspace(w) {
  const i = S.workspaces.indexOf(w);
  if (i < 0) return;
  S.workspaces.splice(i, 1);
  if (!S.workspaces.length) { S.current = -1; S.screen = 'launchpad'; refreshHistory(); }
  else if (S.current >= S.workspaces.length || i === S.current) S.current = Math.max(0, Math.min(i, S.workspaces.length - 1));
  else if (i < S.current) S.current--;
  native('focus', { id: null });
  render();
  if (S.screen === 'workspace' && ws().focused) setTimeout(() => focusSession(ws().focused), 0);
  save();
}

async function closeWorkspace() {
  const w = ws();
  if (!w) return;
  const infos = await Promise.all(w.ids.map((id) => native('info', { id })));
  const running = infos.filter((x) => x.running).length;
  const go = () => {
    // A run's task whose session goes with the workspace is told now: once the workspace is
    // gone, nothing here hears that session end.
    for (const id of w.ids) { const s = sessions.get(id); if (s) { s.closing = true; native('close', { id }); if (s.task) Orch.sessionExited(s); } }
    for (const id of [...w.ids]) { const s = sessions.get(id); if (s) { sessions.delete(id); gone.add(id); forget(`tab:${id}:`); s.view.dispose(); s.sheet.remove(); } }
    w.ids = [];
    removeWorkspace(w);
  };
  if (running && S.settings['general.confirmClose']) {
    confirmDialog({
      title: `Close ${w.name}?`,
      text: running === 1 ? 'A session is still running something. Closing the workspace ends it.' : `${running} sessions are still running something. Closing the workspace ends them.`,
      ok: 'Close', run: go,
    });
  } else go();
}

function cycle(step) {
  const w = ws();
  if (!w || w.ids.length < 2) return;
  const i = w.ids.indexOf(w.focused);
  focusSession(w.ids[(i + step + w.ids.length) % w.ids.length]);
}

function moveFocus(dir) {
  const w = ws();
  if (!w || !S.tiles) return;
  const n = L.neighbor(S.tiles, w.focused, dir);
  if (n !== null) focusSession(n);
}

export function needsYou() {
  for (const w of S.workspaces) for (const id of w.ids) { const s = sessions.get(id); if (s && s.presence.notice) return s; }
  for (const w of S.workspaces) for (const id of w.ids) { const s = sessions.get(id); if (s && s.presence.state === 'needs') return s; }
  return null;
}

/// Two agents at work in one folder can overwrite each other's changes. Okkutsu stops neither:
/// it says so, once, when the second one starts working. (Version 0.3 gives each its own
/// working folder.)
function together(s) {
  if (!s.agent || !s.cwd || s.held) return;
  const other = busyHere(s.cwd, s);
  if (!other) { s.saidTogether = null; return; }
  if (s.saidTogether === other.id) return;
  s.saidTogether = other.id;
  live.textContent = `${label(s)} and ${label(other)} are both working in ${shortPath(s.cwd)}. ${TOGETHER}`;
}

const TOGETHER = 'Two agents in one folder can overwrite each other\'s changes.';

/// Another agent session at work in a folder, if there is one. Where the person is about to
/// put a second agent to work there, they are told first (the Switch, a conversation's message).
function busyHere(cwd, except = null) {
  if (!cwd) return null;
  for (const o of sessions.values()) {
    // The same folder, or one inside the other: both write to the same files.
    if (o === except || !o.agent || o.held || o.exited !== null || !sameTree(o.cwd, cwd)) continue;
    if (o.kind === 'unified' ? o.view.state.phase === 'working' : o.presence.state === 'working') return o;
  }
  return null;
}

// ---------- menus and dialogs ----------
function anchor(el, align = 'left') {
  const r = el.getBoundingClientRect();
  return { x: align === 'right' ? r.right : r.left, y: r.bottom + 6, above: r.top, align };
}

export function newSessionItems(dirFn) {
  const items = [{ head: 'Start a new session' }, {
    label: 'Shell', detail: S.shellName || 'zsh', lead: ico('prompt'), keys: kbd(capKeys(keyFor('session.new'))),
    run: () => newSession({ dir: dirFn && dirFn() }),
  }];
  for (const a of S.agents) items.push({ label: a.name, lead: presence('idle'), run: () => newSession({ agent: a.id, dir: dirFn && dirFn() }) });
  if (!S.agents.length) items.push({ label: 'No coding agents found on this Mac', disabled: true });
  items.push({ sep: true }, {
    label: 'Choose agent, mode and model', lead: ico('swap'), keys: kbd(capKeys(keyFor('switch.open'))),
    run: () => command('switch.open', { dir: dirFn && dirFn() }),
  });
  return items;
}

function newSessionMenu(el) {
  const at = el ? anchor(el) : { x: innerWidth / 2 - 140, y: 64 };
  overlays.show('menu', (close) => menu(newSessionItems(), close), { at, menu: true });
}

function projectMenu(el) {
  const items = [];
  if (S.workspaces.length) items.push({ head: 'Open workspaces' });
  S.workspaces.forEach((w, i) => items.push({ label: w.name, detail: shortPath(w.root), lead: i === S.current ? ico('check') : '', run: () => switchWorkspace(i) }));
  const others = S.recents.filter((r) => !S.workspaces.some((w) => w.root === r.path)).slice(0, 6);
  if (others.length) { items.push({ sep: true }, { head: 'Recent projects' }); }
  others.forEach((r) => items.push({ label: r.name, detail: shortPath(r.path), lead: ico('folder'), run: () => openWorkspace(r.path) }));
  items.push({ sep: true },
    { label: 'Open folder', lead: ico('folder'), keys: kbd(capKeys(keyFor('workspace.open'))), run: () => command('workspace.open') },
    { label: 'New workspace', lead: ico('plus'), keys: kbd(capKeys(keyFor('workspace.new'))), run: () => command('workspace.new') },
    { label: 'Close workspace', lead: ico('close'), keys: kbd(capKeys(keyFor('workspace.close'))), run: () => command('workspace.close') },
    { label: 'Show the Launchpad', lead: mark(12), run: () => command('workspace.launchpad') });
  overlays.show('menu', (close) => menu(items, close), { at: anchor(el), menu: true });
}

function moreMenu(el, ids) {
  const items = ids.map((id) => {
    const s = sessions.get(id);
    return { label: s.presence.notice ? `${label(s)} needs you` : label(s), detail: s.presence.notice ? s.presence.reason : '', lead: presence(s.presence.state), run: () => focusSession(id) };
  });
  overlays.show('menu', (close) => menu(items, close), { at: anchor(el), menu: true });
}

export function confirmDialog({ title, text, ok, run, cancel = 'Cancel' }) {
  overlays.show('dialog', (close) => {
    const p = h('div.panel.dialog', { role: 'alertdialog', 'aria-label': title, tabindex: '-1' });
    const okBtn = h('button.pill.primary', { autofocus: true, onclick: () => { close(); run(); } }, ok);
    p.append(h('h2', {}, title), h('p', {}, text), h('div.buttons', {}, h('button.pill', { onclick: close }, cancel), okBtn));
    center(p, 460);
    return p;
  });
}

export function promptDialog({ title, text, placeholder, value = '', ok, run }) {
  overlays.show('dialog', (close) => {
    const p = h('div.panel.dialog', { role: 'dialog', 'aria-label': title, tabindex: '-1' });
    const err = h('div.error', { role: 'status' });
    const input = h('input', { type: 'text', placeholder, autofocus: true, spellcheck: 'false', 'aria-label': title });
    input.value = value;
    const submit = () => { const msg = run(input.value); if (msg) err.textContent = msg; else close(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    p.append(h('h2', {}, title), h('p', {}, text), input, err, h('div.buttons', {}, h('button.pill', { onclick: close }, 'Cancel'), h('button.pill.primary', { onclick: submit }, ok)));
    center(p, 460);
    return p;
  });
}

/// The person's own name for a tab. It is theirs and stays in Okkutsu: no agent or program is
/// told it. An empty name gives the tab back to the name of what runs in it.
function renameSession(s) {
  if (!s || s.testOf) return;
  promptDialog({
    title: 'Rename session', text: `Shown on its tab in place of "${plainLabel(s)}". Leave it empty to go back to that.`,
    placeholder: plainLabel(s), value: s.title || '', ok: 'Rename',
    run: (v) => { s.title = tabName(v); renderBar(); uiState(); save(); return ''; },
  });
}

export function center(p, w, top = 124) {
  p.style.width = w + 'px';
  p.style.left = Math.max(8, Math.round((innerWidth - w) / 2)) + 'px';
  p.style.top = Math.min(top, Math.max(60, innerHeight * 0.14)) + 'px';
}

function notice(text) {
  overlays.show('dialog', (close) => {
    const p = h('div.panel.dialog', { role: 'alertdialog', tabindex: '-1' });
    p.append(h('p', { style: { color: 'var(--text)' } }, text), h('div.buttons', {}, h('button.pill.primary', { autofocus: true, onclick: close }, 'OK')));
    center(p, 420);
    return p;
  });
}

/// A floating Stage has no room for the notes the docked one shows beside the page. Its bar
/// says each in a word or two; the main window says it in full, once, when it starts to apply.
function floatingNote(before, st) {
  if (!S.stage.live || S.stage.live.mode !== 'floating' || overlays.open || before.view !== st.view) return;
  const app = S.branding.appName || 'Okkutsu';
  if (st.signinBlocked && !before.signinBlocked) {
    notice(`${st.place || 'This site'} does not allow signing in inside the Stage. Google refuses sign-in inside apps like this one, and ${app} does not work around it. Dock the Stage to keep watching signed out, or to open the site in your browser.`);
  } else if (st.failed && st.failed !== before.failed) {
    notice(st.failed);
  } else if (st.windowRefused && !before.windowRefused) {
    notice('The page in the Stage asked for a window of its own. The Stage opens none. To sign in, use the site\'s email or phone form in the Stage, or choose "Open the Stage page in your browser" in the Stage menu.');
  } else if (st.outside && !before.outside) {
    notice(`The page is now also open in your browser. What plays there is outside ${app}: it cannot be paused or muted from here, and Smart Focus cannot quiet it. Signing in there does not sign the Stage in.`);
  }
}

export const shortPath = (p) => (p && S.home && p.startsWith(S.home) ? '~' + p.slice(S.home.length) : p);

// ---------- find in the terminal ----------
function openFind() {
  const s = focused();
  if (!s || s.kind !== 'terminal') return;
  if (S.find) { S.find.input.focus(); S.find.input.select(); return; }
  const input = h('input', { type: 'text', placeholder: 'Find', spellcheck: 'false', 'aria-label': 'Find in the terminal' });
  const count = h('span.count', { 'aria-live': 'polite' });
  const opts = { decorations: { matchOverviewRuler: '#A7B7DF', activeMatchColorOverviewRuler: '#3F5BAA', matchBackground: '#DCE2F0', activeMatchBackground: '#A7B7DF' } };
  const go = (back) => { if (!input.value) return; back ? s.view.search.findPrevious(input.value, opts) : s.view.search.findNext(input.value, opts); };
  const close = () => { s.view.search.clearDecorations(); bar.remove(); S.find = null; sub.dispose(); s.view.focus(); };
  const sub = s.view.search.onDidChangeResults((r) => { count.textContent = r.resultCount ? `${r.resultIndex + 1} of ${r.resultCount}` : (input.value ? 'No matches' : ''); });
  input.addEventListener('input', () => { s.view.search.findNext(input.value, { ...opts, incremental: true }); if (!input.value) { s.view.search.clearDecorations(); count.textContent = ''; } });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); go(e.shiftKey); }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
  const prev = h('button.ibtn', { 'aria-label': 'Previous match', onclick: () => go(true) }); prev.append(frag(ico('up')));
  const next = h('button.ibtn', { 'aria-label': 'Next match', onclick: () => go(false) }); next.append(frag(ico('down')));
  const x = h('button.ibtn', { 'aria-label': 'Close find', onclick: close }); x.append(frag(ico('close')));
  const bar = h('div.find', { role: 'search' }, frag(ico('search')), input, count, prev, next, x);
  s.sheet.append(bar);
  S.find = { input, close };
  input.focus();
}

// ---------- the Stage ----------
export function toggleStage(show = !S.stage.visible) {
  S.stage.visible = show;
  if (show && !S.stage.state.loaded && !S.stage.loadedOnce) {
    const first = (S.settings['stage.platforms'] || [])[0];
    if (first) { native('stage.load', { platform: first }); S.stage.loadedOnce = true; }
  }
  render();
  save();
}

export function floatStage() {
  const floating = (S.stage.live && S.stage.live.mode === 'floating') || stageMode() === 'floating';
  S.stage.visible = true;
  setSetting('stage.preferredMode', floating ? 'docked' : 'floating').then(() => {
    if (!floating) return;
    // Measured now, with the new setting: the last layout still has the Stage floating.
    const { dock } = computeLayout();
    if (dock && !dock.docked) {
      // Docking was asked for, but the terminal would fall under its minimum width.
      const min = S.settings['stage.minColumns'];
      if (min > 0) notice(`The Stage stays floating: docked, it would leave the terminal with fewer than ${min} columns. Make the window wider, or change the minimum in Settings, Stage.`);
    }
  });
}

export function loadPlatform(id) {
  S.stage.visible = true;
  S.stage.loadedOnce = true;
  native('stage.load', { platform: id });
  render();
  save();
}

/// The host's list of Stage profiles, taken from its answer to any profile message. Another
/// profile is another web view: a still picture of the old one is not shown in its place.
export function stageProfiles(r) {
  if (!r || !Array.isArray(r.profiles)) return r;
  const before = S.stage.profiles.current;
  S.stage.profiles = { profiles: r.profiles, current: r.current, max: r.max || 6 };
  if (before !== r.current) S.stage.covered = null;
  if (S.screen === 'workspace') render();
  return r;
}

export async function useProfile(id) {
  if (id === S.stage.profiles.current) return;
  stageProfiles(await native('stage.profile.use', { id }));
}

export function openLink() {
  promptDialog({
    title: 'Open a link in the Stage', text: `Paste the address of a page to watch. It plays inside ${S.branding.appName || 'Okkutsu'}, apart from the terminal.`,
    placeholder: 'https://', ok: 'Open',
    run: (v) => {
      const t = v.trim();
      if (!/^(https?:\/\/)?[^\s/]+\.[^\s]+$/i.test(t)) return 'That is not a web address. Paste one that starts with https://';
      S.stage.visible = true; S.stage.loadedOnce = true;
      native('stage.load', { url: t });
      render(); save();
      return null;
    },
  });
}

// ---------- commands ----------
export function command(id, args) {
  const w = ws();
  const inWs = S.screen === 'workspace' && w;
  if (id.startsWith('session.goto')) {
    const n = Number(id.slice(12)) - 1;
    if (inWs) { if (w.ids[n] !== undefined) focusSession(w.ids[n]); }
    // On the Launchpad the same keys open the recent projects, as their cards say.
    else if (S.screen === 'launchpad' && !overlays.open && S.lpRecents && S.lpRecents[n]) openWorkspace(S.lpRecents[n].path);
    return;
  }
  switch (id) {
    case 'palette': if (overlays.kind === 'palette') overlays.close(); else openPalette(); break;
    case 'settings': openSettings(args && args.section); break;
    case 'session.new': if (inWs) newSessionMenu(barEl.querySelector('.ibtn[aria-label="New session"]')); else command('workspace.new'); break;
    case 'session.newShell': if (inWs) newSession(); break;
    case 'session.newAgent': if (inWs) newSession({ agent: args.agent }); break;
    case 'session.rename': if (inWs && w.focused !== null) renameSession(sessions.get(w.focused)); break;
    case 'session.close': if (inWs && w.focused !== null) requestClose(w.focused); break;
    case 'session.next': cycle(1); break;
    case 'session.prev': cycle(-1); break;
    case 'session.needsYou': { const s = needsYou(); if (s) focusSession(s.id, true); break; }
    case 'session.splitRight': splitFocused('row'); break;
    case 'session.splitDown': splitFocused('col'); break;
    case 'session.focusLeft': moveFocus('left'); break;
    case 'session.focusRight': moveFocus('right'); break;
    case 'session.focusUp': moveFocus('up'); break;
    case 'session.focusDown': moveFocus('down'); break;
    case 'session.focus': focusSession(args.id); break;
    case 'session.attachImage': if (inWs && focused()) choosePictures(focused()); break;
    case 'terminal.find': if (inWs) openFind(); break;
    case 'terminal.clear': if (focused()) focused().view.clear(); break;
    case 'switch.open': openSwitcher(args || {}); break;
    case 'continuity.open': if (inWs) openContext(); break;
    case 'agents.open': if (inWs) { if (overlays.kind === 'agents') overlays.close(); else Orch.open(w); } break;
    case 'terminal.bigger': setSetting('terminal.fontSize', Math.min(32, S.settings['terminal.fontSize'] + 1)); break;
    case 'terminal.smaller': setSetting('terminal.fontSize', Math.max(9, S.settings['terminal.fontSize'] - 1)); break;
    case 'terminal.actualSize': setSetting('terminal.fontSize', 14); break;
    case 'stage.toggle': toggleStage(); break;
    case 'stage.float': floatStage(); break;
    case 'stage.playPause': native('stage.cmd', { cmd: S.stage.state.playing ? 'pause' : 'play' }); break;
    case 'stage.mute': native('stage.cmd', { cmd: S.stage.state.muted ? 'unmute' : 'mute' }); break;
    case 'stage.openLink': openLink(); break;
    case 'stage.openInBrowser': native('stage.cmd', { cmd: 'browser' }); break;
    case 'stage.platform': loadPlatform(args.id); break;
    case 'workspace.new': openWorkspace(S.home, { project: false }); break;
    case 'workspace.open': native('project.choose').then((r) => { if (r && r.path) openWorkspace(r.path); }); break;
    case 'workspace.openPath': openWorkspace(args.path); break;
    case 'workspace.switch': switchWorkspace(args.index); break;
    case 'workspace.close': if (inWs) closeWorkspace(); break;
    case 'workspace.launchpad': S.screen = 'launchpad'; native('focus', { id: null }); refreshHistory(); render(); break;
    case 'workspace.resume': resume(args); break;
    case 'agent.start': openWorkspace(args.path, { agent: args.agent }); break;
    case 'appearance.toggle': setSetting('appearance.interface', S.dark ? 'light' : 'dark'); break;
    default: break;
  }
}

export function resume(r) {
  if (!S.agents.some((a) => a.id === r.agent)) { notice(`${r.name} is no longer found on this Mac.`); return; }
  openWorkspace(r.path, { agent: r.agent, resume: true });
}

export async function refreshHistory() {
  const r = await native('history');
  if (r) { S.recents = r.recents; S.resumables = r.resumables; }
  if (S.screen === 'launchpad') render();
}

// ---------- keeping the native side informed ----------
let uiTimer = null;
function uiState() {
  clearTimeout(uiTimer);
  uiTimer = setTimeout(() => {
    const w = ws();
    const names = {};
    for (const s of sessions.values()) names[s.id] = label(s);
    native('ui-state', {
      screen: S.screen, overlay: overlays.open, sessionCount: w && S.screen === 'workspace' ? w.ids.length : 0,
      needsYou: !!needsYou(), stageVisible: S.stage.visible, stageMode: S.stage.live ? S.stage.live.mode : stageMode(),
      focusedKind: S.screen === 'workspace' && focused() ? focused().kind : '',
      names, title: S.screen === 'workspace' && w ? w.name : (S.branding.appName || 'Okkutsu'),
    });
  }, 30);
}

let saveTimer = null;
export function save() {
  if (!S.persist) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const data = {
      current: S.current,
      workspaces: S.workspaces.map((w) => ({
        root: w.root, name: w.name, tree: w.tree, focused: w.focused,
        // The host adds each session's folder, and a conversation's own id, when it stores this.
        sessions: w.ids.map((id) => { const s = sessions.get(id); return { id, agent: s && s.agent, kind: s && s.kind === 'unified' ? 'unified' : undefined, title: (s && s.title) || undefined }; }),
      })),
      // The address is kept with the profile it was open in: it is only opened again there.
      stage: { visible: S.stage.visible, url: S.stage.state.url || '', profile: S.stage.profiles.current },
    };
    native('workspaces', { json: JSON.stringify(data) });
  }, 400);
}

/// Bring back the last workspaces: each session as a shell in the folder it was in. Agents are
/// not restarted on their own; the Launchpad and the palette offer to resume them. A Unified
/// conversation comes back asleep: its tab is there, and its agent starts when the person asks.
///
/// `live` is not empty when only the interface started over (its process died) and the sessions
/// kept running in the host. Then nothing is started: each running session is taken up again
/// where it was, and its recent output is drawn again.
async function restore(json, live = []) {
  let data = null;
  try { data = JSON.parse(json); } catch (e) { data = null; }
  if (!data || !Array.isArray(data.workspaces)) data = { workspaces: [] };
  if (!data.workspaces.length && !live.length) return false;
  const running = new Map(live.map((l) => [l.id, l]));
  for (const saved of data.workspaces) {
    const w = { id: nextWs++, root: saved.root, name: saved.name, ids: [], tree: null, focused: null };
    S.workspaces.push(w);
    S.current = S.workspaces.length - 1;
    S.screen = 'workspace';
    const map = new Map();
    let tree = saved.tree;
    for (const ss of saved.sessions || []) {
      let s = null;
      if (live.length) {
        if (running.has(ss.id)) { s = adopt(w, running.get(ss.id)); running.delete(ss.id); }
      } else {
        const at = { cwd: ss.cwd || saved.root, place: (t, id) => t || L.leaf(id) };
        if (ss.kind === 'unified' && ss.agent) s = await spawn(w, { ...at, agent: ss.agent, mode: 'unified', asleep: true, resumeSession: ss.agentSession || null, quiet: true });
        if (!s) s = await spawn(w, at);
      }
      if (!s) continue;
      s.title = tabName(ss.title);
      map.set(ss.id, s.id);
    }
    const remap = (n) => (!n ? null : n.t === 'leaf' ? (map.has(n.id) ? L.leaf(map.get(n.id)) : null) : (() => {
      const a = remap(n.a), b = remap(n.b);
      return a && b ? { ...n, a, b } : a || b;
    })());
    w.tree = remap(tree) || (w.ids.length ? L.leaf(w.ids[0]) : null);
    w.focused = map.get(saved.focused) ?? L.leaves(w.tree)[0] ?? null;
    if (!w.ids.length) S.workspaces.pop();
  }
  if (running.size) {
    // Running sessions the saved layout does not know (started a moment before): kept as tabs.
    let w = S.workspaces[S.workspaces.length - 1];
    if (!w) { w = { id: nextWs++, root: S.home, name: 'Home', ids: [], tree: null, focused: null }; S.workspaces.push(w); }
    for (const l of running.values()) adopt(w, l);
    if (!w.tree) w.tree = L.leaf(w.ids[0]);
    if (w.focused === null) w.focused = L.leaves(w.tree)[0];
  }
  if (!S.workspaces.length) { S.screen = 'launchpad'; S.current = -1; return false; }
  S.screen = 'workspace';
  S.current = Math.min(Math.max(0, data.current || 0), S.workspaces.length - 1);
  if (data.stage && data.stage.url) {
    S.stage.loadedOnce = true;
    // The Stage lives in the host: after an interface restart it is still showing its page.
    // An address is opened again only in the profile it was open in: under another account
    // it could show that account something of the first one's.
    const same = (data.stage.profile || 'main') === S.stage.profiles.current;
    if (same && (!live.length || !S.stage.state.loaded)) native('stage.load', { url: data.stage.url, hold: true });
    S.stage.visible = !!data.stage.visible;
  }
  renderNow();
  focusSession(ws().focused);
  for (const l of live) {
    const s = sessions.get(l.id);
    if (!s) continue;
    heldPictures(s);
    if (s.kind === 'unified') { loadConversation(s); continue; }
    const r = await native('attach', { id: l.id });
    if (r && r.text) s.view.write(r.text); else if (r && r.binary) s.view.write(decode(r.binary));
  }
  return true;
}

// ---------- callbacks from the native host ----------
const decode = (b64) => Uint8Array.fromBase64 ? Uint8Array.fromBase64(b64) : Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

window.okk = {
  /// `counts` is how many bytes of each session's output this call carries. The host is told
  /// when they have been drawn, and reads each session no faster than that.
  output(texts, binaries, counts) {
    for (const [k, n] of Object.entries(counts)) {
      const id = Number(k);
      if (k in texts) write(id, texts[k], n);
      else if (k in binaries) write(id, decode(binaries[k]), n);
      else ack(id, n);
    }
  },
  exit(id, code) {
    const s = sessions.get(id);
    if (!s) return;
    s.exited = code;
    Orch.sessionExited(s);
    // The host removed the pictures it had saved for this session when the session ended.
    if (s.saved || s.savedNote) { s.saved = []; s.savedNote = ''; drawSaved(s); }
    // A sign-in that ended may have changed what the agent says about itself.
    if (s.signIn) native('agents.refresh');
    if (code === 0 || s.closing) { removeSession(id); return; }
    s.view.write(`\r\n\x1b[2mThe session ended with code ${code}. Close it to remove it.\x1b[0m\r\n`);
    if (ws() && ws().ids.includes(id)) renderBar();
  },
  presence(id, p) {
    const s = sessions.get(id);
    if (!s) return;
    const was = s.presence;
    s.presence = p;
    if (s.agent && !p.reporting && was.reporting) s.agentDone = true;
    if (p.notice && !was.notice) {
      // Announced once, politely.
      live.textContent = `${label(s)} needs you. ${p.reason}.`;
    }
    if (S.screen === 'workspace' && ws() && ws().ids.includes(id)) renderBar(); else if (S.screen === 'launchpad') render();
    if (p.state === 'working' && was.state !== 'working') together(s);
    // A task's agent ended its turn: its report is looked for.
    if (s.task && was.state === 'working' && (p.state === 'idle' || p.state === 'done')) Orch.sessionRested(s);
    if (S.handoffRefresh) S.handoffRefresh();
    uiState();
  },
  /// A conversation's agent gave it an id of its own.
  agentSession(id, sid) { const s = sessions.get(id); if (s) s.agentSession = sid; },
  program(id, name) {
    const s = sessions.get(id);
    if (!s) return;
    const quit = !!(s.agent && s.program && !name);
    if (quit) s.agentDone = true;
    s.program = name;
    // A task's agent left its terminal, and the shell is back: it will write no report now.
    if (quit && s.task) Orch.agentQuit(s);
    if (S.screen === 'workspace' && ws() && ws().ids.includes(id)) renderBar();
    uiState();
  },
  command(id, args) { command(id, args || {}); },
  stage(st) {
    const before = S.stage.state;
    S.stage.state = st;
    // Another web view (another profile, or one signed out): a still picture of the last one
    // is not shown in its place.
    if (before.view !== st.view) S.stage.covered = null;
    if (before.shape !== st.shape || before.loaded !== st.loaded || before.signinBlocked !== st.signinBlocked) layout();
    if (S.screen === 'workspace') { renderBar(); renderStage(areaEl, S.stage.live ? S.stage.live.mode : 'hidden', S.stage.live && S.stage.live.dock); }
    if (before.url !== st.url) save();
    floatingNote(before, st);
    uiState();
  },
  /// `all` is every agent Okkutsu knows, found here or not, with what each says about itself.
  agents(list, all) {
    S.agents = list; S.agentsChecked = true;
    if (all) S.agentsAll = all;
    if (S.switchRefresh) S.switchRefresh();
    if (S.screen === 'launchpad') render();
  },
  /// Changes to Unified conversations, each with its number in that conversation.
  unified(list) {
    for (const { id, seq, e } of list) {
      const s = sessions.get(id);
      if (!s || s.kind !== 'unified') continue;
      const before = s.view.state.phase;
      s.view.event(seq, e);
      if (!s.task) continue;
      if (e && e.op === 'usage') Orch.usage(s);
      // Its turn is over, or its agent stopped in the middle of one: its report is looked for.
      if (before === 'working' && s.view.state.phase !== 'working') Orch.sessionRested(s);
    }
    if (S.handoffRefresh && list.some((x) => x.e && x.e.op === 'state')) S.handoffRefresh();
  },
  /// Something happened to a run's task that nobody here asked about: its agent wrote its
  /// report, or its tests ended.
  orch(e) { Orch.pushed(e || {}); },
  settings(all) { applySettings(all); },
  a11y(f) {
    S.a11y = f;
    applyAppearance();
    for (const s of sessions.values()) s.view.setScreenReader(f.voiceOver);
    // The orbit follows reduced motion and Low Power Mode from its next drawing.
    if (S.screen === 'launchpad') render();
  },
  window(w) {
    S.active = w.active; S.fullscreen = w.fullscreen;
    applyAppearance();
    if (w.active && S.screen === 'workspace' && ws()) native('focus', { id: ws().focused });
    if (S.screen === 'workspace') sendBarRegions(); else render();
  },
  /// `kind` says the clipboard holds more than text: 'files' or 'picture'. A session takes
  /// those from the host: this answers { session } and the host sends them on (`pictures`).
  edit(op, text, kind) {
    const a = document.activeElement;
    const field = a && ((a.tagName === 'INPUT' && a.type === 'text') || a.tagName === 'TEXTAREA') && !a.classList.contains('xterm-helper-textarea');
    const s = S.screen === 'workspace' ? focused() : null;
    if (op === 'paste') {
      const to = pasteTarget({ kind, session: s, field: !!field, own: !!(field && s && s.kind === 'unified' && a === s.view.input), overlay: overlays.open });
      if (to !== null) return { session: to };
    }
    if (field) {
      const sel = a.value.slice(a.selectionStart, a.selectionEnd);
      // With nothing selected in the field, copy takes what is selected in the conversation.
      if (op === 'copy') return sel || (s && s.view.hasSelection() ? s.view.selection() : sel);
      if (op === 'cut') { a.setRangeText('', a.selectionStart, a.selectionEnd, 'end'); a.dispatchEvent(new Event('input', { bubbles: true })); return sel; }
      if (op === 'paste') { a.setRangeText(text || '', a.selectionStart, a.selectionEnd, 'end'); a.dispatchEvent(new Event('input', { bubbles: true })); return null; }
      if (op === 'selectAll') { a.select(); return null; }
    }
    if (!s) return null;
    if (op === 'copy' || op === 'cut') return s.view.hasSelection() ? s.view.selection() : null;
    if (op === 'paste' && text) { s.view.paste(text); touched(s); }
    if (op === 'selectAll') s.view.selectAll();
    return null;
  },
  /// What the host made of the files or the picture a paste gave a session.
  pictures(id, r) { const s = sessions.get(id); if (s) gave(s, r); },
};

function write(id, data, n) {
  const s = sessions.get(id);
  if (s) s.view.write(data, n ? () => ack(id, n) : undefined);
  else if (gone.has(id)) ack(id, n);
  // Output can arrive before the reply that says its session started. It is held, unacknowledged,
  // so the host stops reading that session if this goes on.
  else { if (!early.has(id)) early.set(id, []); early.get(id).push([data, n]); }
}

// Drawn output is acknowledged to the host once per turn, not once per chunk.
const acks = new Map();
function ack(id, n) {
  if (!n) return;
  if (!acks.size) queueMicrotask(() => { for (const [i, c] of acks) native('ack', { id: i, n: c }); acks.clear(); });
  acks.set(id, (acks.get(id) || 0) + n);
}

// Plain keys on the Launchpad. Return, with nothing typed, does what the board's first row
// does: goes to the session that waits on the person, or resumes the one last stopped. Any
// other key that types goes to the composer, wherever on the page the keyboard was.
document.addEventListener('keydown', (e) => {
  if (S.screen !== 'launchpad' || overlays.open || e.metaKey || e.ctrlKey || e.altKey) return;
  const a = document.activeElement;
  if (a && (a.tagName === 'BUTTON' || a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return;
  if (e.key === 'Enter') { if (S.lpEnter) { e.preventDefault(); S.lpEnter(); } return; }
  if (e.key.length === 1 && e.key !== ' ' && !e.isComposing) askBox.input.focus({ preventScroll: true });
});

// ---------- boot ----------
(async function boot() {
  const b = await native('boot');
  Object.assign(S, {
    settings: b.settings, branding: b.branding, platforms: b.platforms, commands: b.commands, agents: b.agents,
    agentsKnown: b.agentsKnown, agentsAll: b.agentsAll || [], switch: b.switch || S.switch, recents: b.recents, resumables: b.resumables, home: b.home, loginShell: b.loginShell, a11y: b.a11y,
    active: b.active, fullscreen: b.fullscreen, selfTest: b.selfTest, persist: b.persist, agentsChecked: b.agentsDetected,
  });
  S.stage.state = b.stage || {};
  if (b.stageProfiles && Array.isArray(b.stageProfiles.profiles)) S.stage.profiles = { profiles: b.stageProfiles.profiles, current: b.stageProfiles.current, max: b.stageProfiles.max || 6 };
  applyAppearance();
  // The terminal font is measured once it is loaded, so the grid is right the first time.
  await Promise.all(['400 14px "JetBrains Mono"', '700 14px "JetBrains Mono"', '400 14px "Hanken Grotesk"', '470 44px "Hanken Grotesk"', '400 12px "Fragment Mono"'].map((f) => document.fonts.load(f).catch(() => null)));
  let restored = false;
  const live = b.live || [];
  if (b.launch === 'restore' && (b.workspaces || live.length)) restored = await restore(b.workspaces, live);
  if (!restored && b.launch === 'fresh') { await openWorkspace(S.home, { project: false }); restored = true; }
  if (!restored) { S.screen = 'launchpad'; renderNow(); }
  if (S.selfTest) import('./selftest.js').then((m) => m.run({ S, sessions, command, native, focused, ws, label, computeLayout, overlays, setSetting, needsYou, startAgent, stageProfiles }));
})();
