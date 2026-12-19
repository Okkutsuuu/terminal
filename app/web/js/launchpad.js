// The Launchpad: the window before a workspace is open, and the page a person returns to between
// projects. Everything on it does something: a composer that starts an agent with what is
// typed, a board of the sessions that are open or stopped, the projects last opened, and the
// agents found on this Mac, as a rail along the foot of the page.
//
// It is set like a page of print (DESIGN.md 21): the words on the left half, a figure in a round
// window on the right half, and the rail across both.
import { S, sessions, command, openWorkspace, resume, keyFor, shortPath, overlays, sendBarRegions, native, reducedMotion, label, focusSession, render } from './main.js';
import { still } from './motion.js';
import { LIGHT, DARK } from './tokens.js';
import { h, frag, menu } from './dom.js';
import { ico, kbd, presence, mark } from './icons.js';
import { capKeys } from './keys.js';
import { OrbitView, orbitPoint } from './orbit.js';
import { BAR } from './layout.js';
import { ask } from './ask.js';
import { boardRows, boardFilter, boardCounts, headline, count, TABS } from './board.js';

// Each agent's place on the disc: how far from its centre and how far round. The grains gather
// there while the pointer or the keyboard is on the agent, and a ripple leaves it when picked.
const SEATS = { claude: [264, 208], codex: [300, 318], opencode: [226, 78] };
const SPARE = [[302, 150], [188, 262], [320, 28]];

export const orbit = new OrbitView();

// What is still arriving. The Launchpad is drawn again whenever something on it changes (an
// agent is found, a project opens elsewhere), so each thing remembers when it came and a later
// drawing carries on from there instead of starting it over or cutting it short.
let cameAt = 0;
const came = new Map();   // agent id -> when its pill came
let going = 0;
const pointer = { x: -1, y: -1 };
const ARRIVE_MS = 700, POP_MS = 600, LEAVE_MS = 200;

export function ago(ms) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'Just now';
  const m = Math.round(s / 60);
  if (m < 60) return m === 1 ? 'A minute ago' : `${m} minutes ago`;
  const hr = Math.round(m / 60);
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  if (ms >= d0.getTime()) return hr === 1 ? 'An hour ago' : `${hr} hours ago`;
  const days = Math.ceil((d0.getTime() - ms) / 86400000);
  if (days <= 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 14) return 'Last week';
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

// The board's tab the person last chose. It is kept while the window is.
let boardTab = 'all';
const STATE_WORD = { needs: 'Needs you', working: 'Working', open: 'Open' };
const ROW = 52;
// Where each agent's place is on the page, as last drawn.
const seats = new Map();

/// The Launchpad goes. What takes its place is already there and already takes the keys and the
/// pointer: the Launchpad only fades above it, with the orbit opening out, and is then removed.
export function stopLaunchpad(area) {
  cameAt = 0;
  const lp = area.querySelector('.launchpad:not(.leaving)');
  if (!lp) return;
  // Asked of the page as it is now, not of the orbit: a narrow window has no orbit to ask.
  if (still()) { orbit.rest(); lp.remove(); return; }
  lp.classList.remove('arriving');
  lp.classList.add('leaving');
  lp.inert = true;
  lp.setAttribute('aria-hidden', 'true');
  orbit.leave();
  clearTimeout(going);
  going = setTimeout(() => { orbit.rest(); lp.remove(); }, LEAVE_MS);
}

/// What an agent's open sessions are doing, for its pill: the state that most needs an eye.
function agentState(id) {
  let n = 0, state = 'done';
  for (const w of S.workspaces) for (const sid of w.ids) {
    const s = sessions.get(sid);
    if (!s || s.agent !== id || s.held || s.exited !== null || s.agentDone) continue;
    n += 1;
    const p = s.presence;
    if (p.notice || p.state === 'needs') state = 'needs';
    else if (p.state === 'working' && state !== 'needs') state = 'working';
  }
  return { n, state };
}

export function renderLaunchpad(area, bar) {
  const W = innerWidth, H = innerHeight;
  const t = S.dark ? DARK : LIGHT;
  const wide = W >= 1180;
  const short = H < 860;

  // Top bar: window controls (system), and on the right the palette and Settings, in words.
  bar.className = 'bar plain';
  bar.innerHTML = '';
  const pal = h('button.palette-btn', { 'aria-label': 'Open the command palette', onclick: () => command('palette') }, h('span.label', {}, 'Commands'), frag(kbd(capKeys(keyFor('palette')))));
  const set = h('button.bword', { 'aria-label': 'Settings', onclick: () => command('settings') }, 'Settings');
  bar.append(h('div.grow'), h('div.right', {}, pal, set));

  clearTimeout(going);
  // The page is made anew. Whatever had the keyboard on the old one has it on the new one.
  const before = area.querySelector('.launchpad:not(.leaving)');
  const held = before && before.contains(document.activeElement) ? (ask.focused() ? 'ask' : (document.activeElement.dataset || {}).k || '') : '';
  const scrolled = before ? before.scrollTop : 0;
  area.querySelectorAll('.launchpad').forEach((e) => e.remove());
  // It moves only while this window is in front, and not at all under reduced motion.
  const moving = S.active && !reducedMotion();
  const now = performance.now();
  const fresh = !cameAt;
  if (fresh) { cameAt = now; came.clear(); }
  const arriving = moving && now - cameAt < ARRIVE_MS;
  const lp = h(`div.launchpad${wide ? '.wide' : ''}${short ? '.short' : ''}${arriving ? '.arriving' : ''}`, { role: 'main', 'aria-label': 'Launchpad' });
  if (arriving) lp.style.setProperty('--since', `${Math.round(cameAt - now)}ms`);
  area.append(lp);

  // The page's measures: a margin, two halves and the gutter between them.
  const margin = Math.max(28, Math.min(48, Math.round(W * 0.034))), gutter = 24;
  const half = Math.floor((W - 2 * margin - gutter) / 2);
  const top = BAR + (short ? 14 : 28);
  const colW = wide ? Math.min(half, 660) : Math.min(640, W - 2 * margin);
  const left = wide ? margin : Math.round((W - colW) / 2);

  const agents = S.agents;
  const canResume = new Set(agents.filter((a) => a.canResume).map((a) => a.id));
  const rows = boardRows({ workspaces: S.workspaces, session: (id) => sessions.get(id), label, resumables: S.resumables, canResume: (id) => canResume.has(id) });
  const recents = S.recents.slice(0, 4);
  S.lpRecents = recents;
  const r = (rows.find((x) => x.kind === 'stopped') || {}).resumable || null;
  S.lpResume = r;

  // The left half: the name, the headline, the composer and the board.
  const colEl = h('div.lp-col');
  colEl.style.left = left + 'px';
  colEl.style.width = colW + 'px';
  const headEl = h('div.lp-head', {},
    h('div.lp-brand', {}, frag(mark(28)), h('span.word', {}, S.branding.appName || 'Okkutsu')),
    h('h1', {}, headline(rows, { history: recents.length > 0 })),
    h('p.lp-tag', {}, S.branding.tagline || ''));

  // What return does when nothing is typed: the board's first row.
  const act = (x) => (x.kind === 'stopped' ? resume(x.resumable) : focusSession(x.id, x.kind === 'needs'));
  const first = rows[0] && (rows[0].kind === 'needs' || rows[0].kind === 'stopped') ? rows[0] : null;
  S.lpEnter = first ? () => act(first) : null;

  // The board: every session that is open, and every one that stopped and can be resumed.
  const counts = boardCounts(rows);
  if (!TABS.some((x) => x.id === boardTab)) boardTab = 'all';
  const tabs = h('div.btabs', { role: 'tablist', 'aria-label': 'Sessions' });
  for (const tab of TABS) {
    tabs.append(h(`button.btab${tab.id === boardTab ? '.on' : ''}${tab.id === 'needs' && counts.needs ? '.attn' : ''}`, { role: 'tab', 'data-k': `tab:${tab.id}`, 'aria-selected': String(tab.id === boardTab),
      'aria-label': `${tab.name}, ${counts[tab.id]}`, onclick: () => { boardTab = tab.id; render(); } }, h('span', {}, tab.name), h('span.n', {}, String(counts[tab.id]))));
  }
  const shown = boardFilter(rows, boardTab);
  const list = h('div.brows', { role: 'list', 'aria-label': `Sessions: ${TABS.find((x) => x.id === boardTab).name}` });
  for (const x of shown) {
    const glyph = x.kind === 'needs' ? presence('needs', { color: 'var(--attn)' }) : x.kind === 'working' ? presence('working') : x.kind === 'open' ? presence('idle') : presence('done', { color: 'var(--icon)' });
    const does = x.kind === 'stopped' ? 'Resume' : x.kind === 'needs' ? 'Answer' : 'Go to';
    const row = h(`button.brow.${x.kind}${x === first ? '.first' : ''}`, { 'data-k': x.key, 'aria-label': `${does} ${x.name} in ${x.project}${x.detail ? '. ' + x.detail : ''}`, onclick: () => act(x) },
      frag(glyph),
      h('span.who', {}, h('span.name', {}, x.name), h('span.proj', {}, x.project)),
      h('span.what', { title: x.detail || null }, x.detail),
      h('span.when', {}, x.kind === 'stopped' ? ago(x.at) : STATE_WORD[x.kind]),
      h('span.do', {}, does, x === first ? frag(kbd(['return'])) : null));
    list.append(h('div.item', { role: 'listitem' }, row));
  }
  if (!shown.length) list.append(h('div.bnone', {}, TABS.find((x) => x.id === boardTab).none));
  const workEl = h('div.lp-work', {}, ask.mount(S.lpEnter),
    h('div.board', {}, h('div.bhead', {}, h('span.lp-label', { id: 'lp-sessions' }, 'Sessions'), tabs), list));
  colEl.append(headEl, workEl);

  // The projects last opened, two abreast, each under its own hairline.
  let cards = null;
  if (recents.length) {
    cards = h('div.projects', { role: 'list', 'aria-labelledby': 'lp-recents' });
    recents.forEach((p, i) => {
      const keys = capKeys(keyFor('session.goto' + (i + 1)));
      cards.append(h('div.item', { role: 'listitem' }, h('button.pcard', { 'data-k': `p:${p.path}`, 'aria-label': `Open ${p.name}, ${shortPath(p.path)}`, onclick: () => openWorkspace(p.path) },
        h('span.name', {}, p.name), h('span.keys', {}, frag(kbd(keys))),
        h('span.where', {}, shortPath(p.path)), h('span.when', {}, ago(p.openedAt)))));
    });
  }
  const projects = cards ? h('div.lp-projects', {}, h('div.lp-label', { id: 'lp-recents' }, 'Recent projects'), cards) : null;
  const actions = h('div.lp-actions', {},
    h('button.lk.q', { 'data-k': 'new', onclick: () => command('workspace.new') }, 'New workspace', frag(kbd(capKeys(keyFor('workspace.new'))))),
    h('button.lk.q', { 'data-k': 'open', onclick: () => command('workspace.open') }, 'Open folder', frag(kbd(capKeys(keyFor('workspace.open'))))));

  // The rail: one place for each agent found. It says what the agent's open sessions are
  // doing, in words under its name and as the line above it: at work, waiting on the person.
  const sats = [];
  let spare = 0;
  seats.clear();
  for (const a of agents) {
    seats.set(a.id, SEATS[a.id] || SPARE[spare++ % SPARE.length]);
    const live = agentState(a.id);
    const says = live.state === 'needs' ? 'needs you' : live.state === 'working' ? 'working' : '';
    const pill = h(`button.sat${live.n ? '.live.' + live.state : ''}`, { 'data-k': `sat:${a.id}`, 'data-agent': a.id,
      'data-st': live.n ? `${live.n} open${says ? ' · ' + says : ''}` : 'Start',
      'aria-label': `Start ${a.name}${live.n ? `. ${live.n} open${says ? ', ' + says : ''}` : ''}`, 'aria-haspopup': 'menu',
      onclick: (e) => { pick(e.currentTarget); agentMenu(e.currentTarget, a); } },
    h('i.prog'), h('span', {}, a.name));
    // The grains gather at the agent under the pointer, or the one the keyboard is on.
    pill.addEventListener('pointerenter', () => hold(pill));
    pill.addEventListener('pointerleave', () => { if (!pill.matches(':focus-visible')) orbit.well(null); });
    pill.addEventListener('focus', () => { if (pill.matches(':focus-visible')) hold(pill); });
    pill.addEventListener('blur', () => { if (!pill.matches(':hover')) orbit.well(null); });
    if (moving) {
      if (!came.has(a.id)) came.set(a.id, now);
      if (now - came.get(a.id) < POP_MS) {
        pill.classList.add('pop');
        pill.style.setProperty('--i', String(sats.length));
        pill.style.setProperty('--since', `${Math.round(came.get(a.id) - now)}ms`);
      }
    }
    sats.push(pill);
  }
  const rail = sats.length ? h('div.lp-rail', { role: 'group', 'aria-label': 'Start an agent' }, ...sats) : null;
  if (rail) rail.style.setProperty('--n', String(Math.max(wide ? 3 : 2, Math.min(6, sats.length))));
  const underText = !S.agentsChecked ? '' : agents.length === 0
    ? 'No coding agents on this Mac. A plain shell works too.'
    : agents.length === 1 ? 'One agent on this Mac' : `${count(agents.length)} agents on this Mac`;

  lp.append(colEl);
  let c = null;
  if (!wide) {
    // Too narrow for two halves: one column, and the page scrolls. No figure.
    orbit.rest();
    if (projects) colEl.append(projects);
    colEl.append(actions);
    if (rail) colEl.append(rail);
    if (underText) colEl.append(h('div.lp-none', { role: 'status' }, underText));
    colEl.style.top = top + 'px';
    list.style.maxHeight = 4 * ROW + 'px';
    lp.style.overflowY = 'auto';
  } else {
    // The rail lies along the foot of the page. Above it on the right: the figure in its round
    // window, its caption, and the projects. The window is as large as the page leaves room for.
    const railH = rail ? 64 : 0, foot = 20;
    const railTop = H - foot - railH;
    const floor = railTop - (rail ? 28 : 0);
    const capH = 52;
    const side = h('div.lp-side');
    side.style.width = half + 'px';
    side.append(h('div.lp-cap', {}, h('div.under-orbit', { role: 'status' }, underText), actions));
    if (projects) side.append(projects);
    lp.append(side);
    const sideH = side.offsetHeight || capH;
    const D = Math.round(Math.max(220, Math.min(half, 560, floor - top - sideH - 8)));
    c = { cx: W - margin - D / 2, cy: top + D / 2, R: D / 2 };
    side.style.left = W - margin - D + 'px';
    side.style.width = D + 'px';
    side.style.top = top + D + 8 + 'px';
    const ring = h('div.lp-ring', { 'aria-hidden': 'true' });
    Object.assign(ring.style, { left: c.cx - c.R + 'px', top: c.cy - c.R + 'px', width: D + 'px', height: D + 'px' });
    lp.append(orbit.canvas, ring);
    // In Low Power Mode it keeps turning at its calm pace and answers nothing.
    const answering = moving && !S.a11y.lowPower;
    orbit.show({ palette: t.orbit, name: t.name, W, H, c, moving, arrive: fresh, answering });
    if (answering) {
      lp.addEventListener('pointermove', (e) => { pointer.x = e.clientX; pointer.y = e.clientY; orbit.pointer(e.clientX, e.clientY); }, { passive: true });
      lp.addEventListener('pointerleave', () => { pointer.x = pointer.y = -1; orbit.pointerOut(); });
    }
    // The left half: the headline at the top, the composer and the board at the foot, and the
    // board as many rows deep as there is room for. What is left over stands between them.
    colEl.style.top = top + 'px';
    const room = floor - top;
    list.style.height = 2 * ROW + 'px';
    const fixed = colEl.offsetHeight;
    const deep = Math.max(2, Math.min(6, 2 + Math.floor((room - fixed - 24) / ROW)));
    list.style.height = deep * ROW + 'px';
    const tall = fixed + (deep - 2) * ROW;
    if (tall < room) colEl.style.height = Math.min(room, tall + 150) + 'px';
    const end = Math.max(top + Math.max(tall, D + 8 + sideH), floor);
    if (rail) {
      rail.style.left = margin + 'px';
      rail.style.width = W - 2 * margin + 'px';
      rail.style.top = end + (rail ? 28 : 0) + 'px';
      lp.append(rail);
    }
    // A page too short for all of it scrolls; the foot keeps its margin.
    const whole = end + (rail ? 28 + railH : 0) + foot;
    lp.style.overflowY = whole > H ? 'auto' : 'hidden';
    if (whole > H) { const pad = h('div.lp-end'); pad.style.top = whole - 1 + 'px'; lp.append(pad); }
  }

  // The keyboard starts in the composer, and returns to whatever had it before this drawing.
  ask.settle(held === 'ask' || (fresh && !held));
  if (held && held !== 'ask') { const again = [...lp.querySelectorAll('[data-k]')].find((e) => e.dataset.k === held); if (again) again.focus({ preventScroll: true }); }
  if (scrolled) lp.scrollTop = scrolled;
  if (arriving) [headEl, workEl, ...(projects ? [projects] : [])].forEach((el, i) => el.style.setProperty('--i', String(i)));
  // Each agent's place on the disc, on the page as it is now.
  for (const [id, [rad, deg]] of seats) seats.set(id, c ? orbitPoint(c, rad, deg) : null);
  // The rail was made anew: the grains hold on to the agent the pointer is still on, if any.
  const under = wide && moving && pointer.x >= 0 ? document.elementFromPoint(pointer.x, pointer.y) : null;
  const pill = under && under.closest ? under.closest('.launchpad:not(.leaving) .sat') : null;
  if (pill) hold(pill); else orbit.well(null);
  sendBarRegions();
}

const seat = (pill) => seats.get(pill.dataset.agent) || null;
function hold(pill) { const at = seat(pill); if (at) orbit.well(...at); }
/// An agent was picked: a ripple leaves its place across the figure.
function pick(pill) { const at = seat(pill); if (at) orbit.ripple(...at); }

function agentMenu(el, agent) {
  const items = [{ head: `Start ${agent.name} in` }];
  S.recents.slice(0, 5).forEach((p, i) => items.push({ label: p.name, detail: shortPath(p.path), lead: ico('folder'), run: () => command('agent.start', { agent: agent.id, path: p.path }) }));
  if (S.recents.length) items.push({ sep: true });
  items.push(
    { label: 'Choose a folder', lead: ico('folder'), run: () => native('project.choose').then((r) => { if (r && r.path) command('agent.start', { agent: agent.id, path: r.path }); }) },
    { label: 'Home folder', detail: '~', lead: ico('folder'), run: () => openWorkspace(S.home, { agent: agent.id, project: false }) },
    { sep: true },
    { label: 'Choose mode and model', lead: ico('swap'), keys: kbd(capKeys(keyFor('switch.open'))), run: () => command('switch.open', { prefer: agent.id }) });
  const r = el.getBoundingClientRect();
  overlays.show('menu', (close) => menu(items, close), { at: { x: r.left, y: r.bottom + 6, above: r.top }, menu: true });
}
