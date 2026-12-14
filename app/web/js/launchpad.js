// The Launchpad: the window before a workspace is open. Everything on it does something.
import { S, command, openWorkspace, resume, keyFor, shortPath, overlays, sendBarRegions, native, reducedMotion } from './main.js';
import { still } from './motion.js';
import { LIGHT, DARK } from './tokens.js';
import { h, frag, menu } from './dom.js';
import { ico, kbd, presence, mark } from './icons.js';
import { capKeys } from './keys.js';
import { ORBIT, OrbitView } from './orbit.js';

// Where each agent's pill sits on the orbit: radius and angle, from the approved prototype.
const SEATS = { claude: [264, 208], codex: [340, 318], opencode: [226, 78] };
const SPARE = [[302, 150], [188, 262], [378, 28]];

function orbitPoint(c, a, deg) {
  const th = deg * Math.PI / 180, tl = ORBIT.tilt * Math.PI / 180;
  const x = a * Math.cos(th), y = a * Math.sin(th) * ORBIT.squash;
  return [c.cx + x * Math.cos(tl) - y * Math.sin(tl), c.cy + x * Math.sin(tl) + y * Math.cos(tl)];
}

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

const NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];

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

export function renderLaunchpad(area, bar) {
  const W = innerWidth, H = innerHeight;
  const t = S.dark ? DARK : LIGHT;
  const wide = W >= 1180;
  const short = H < 780;

  // Top bar: window controls (system), and on the right the palette and Settings.
  bar.className = 'bar';
  bar.innerHTML = '';
  const pal = h('button.palette-btn', { 'aria-label': 'Open the command palette', onclick: () => command('palette') }, frag(ico('search')), frag(kbd(capKeys(keyFor('palette')))));
  const set = h('button.ibtn', { 'aria-label': 'Settings', title: 'Settings', onclick: () => command('settings') }, frag(ico('sliders')));
  bar.append(h('div.grow'), h('div.right', {}, pal, set));

  clearTimeout(going);
  area.querySelectorAll('.launchpad').forEach((e) => e.remove());
  // It moves only while this window is in front, and not at all under reduced motion.
  const moving = S.active && !reducedMotion();
  const now = performance.now();
  const fresh = !cameAt;
  if (fresh) { cameAt = now; came.clear(); }
  const arriving = moving && now - cameAt < ARRIVE_MS;
  const lp = h(`div.launchpad${short ? '.short' : ''}${arriving ? '.arriving' : ''}`, { role: 'main', 'aria-label': 'Launchpad' });
  if (arriving) lp.style.setProperty('--since', `${Math.round(cameAt - now)}ms`);
  area.append(lp);

  // The orbit, with one pill per detected agent.
  const c = { cx: Math.round(W - 388), cy: Math.round(H * 452 / 900) };
  if (wide) {
    lp.append(orbit.canvas);
    // In Low Power Mode it keeps turning at its calm pace and answers nothing.
    const answering = moving && !S.a11y.lowPower;
    orbit.show({ palette: t.orbit, name: t.name, W, H, c, moving, arrive: fresh, answering });
    if (answering) {
      lp.addEventListener('pointermove', (e) => { pointer.x = e.clientX; pointer.y = e.clientY; orbit.pointer(e.clientX, e.clientY); }, { passive: true });
      lp.addEventListener('pointerleave', () => { pointer.x = pointer.y = -1; orbit.pointerOut(); });
    }
  } else orbit.rest();
  const agents = S.agents;
  const sats = [];
  let spare = 0;
  for (const a of agents) {
    const [rad, deg] = SEATS[a.id] || SPARE[spare++ % SPARE.length];
    const pill = h('button.sat', { 'aria-label': `Start ${a.name}`, 'aria-haspopup': 'menu', onclick: (e) => { pick(e.currentTarget); agentMenu(e.currentTarget, a); } },
      frag(presence('done', { color: 'var(--signal)' })), h('span', {}, a.name));
    if (wide) {
      const [x, y] = orbitPoint(c, rad, deg);
      pill.style.left = Math.round(x - 19) + 'px';
      pill.style.top = Math.round(y - 18) + 'px';
      // The dashes gather at the agent under the pointer, or the one the keyboard is on.
      pill.addEventListener('pointerenter', () => hold(pill));
      pill.addEventListener('pointerleave', () => { if (!pill.matches(':focus-visible')) orbit.well(null); });
      pill.addEventListener('focus', () => { if (pill.matches(':focus-visible')) hold(pill); });
      pill.addEventListener('blur', () => { if (!pill.matches(':hover')) orbit.well(null); });
    }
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
  const underText = !S.agentsChecked ? '' : agents.length === 0
    ? 'No coding agents found on this Mac. A plain shell works too.'
    : agents.length === 1 ? 'One agent found on this Mac. Pick it to start.' : `${NUM[agents.length] || agents.length} agents found on this Mac. Pick one to start.`;
  if (wide) {
    sats.forEach((p) => lp.append(p));
    const under = h('div.under-orbit', { role: 'status' }, underText);
    under.style.left = c.cx - 180 + 'px';
    under.style.top = Math.min(H - 48, c.cy + 300) + 'px';
    lp.append(under);
  }

  // The column: brand, headline, resume, recent projects, actions.
  const colEl = h('div.lp-col');
  const colW = Math.min(544, W - 2 * 64);
  const left = wide ? Math.max(64, Math.min(96, Math.round(W * 0.067))) : Math.round((W - colW) / 2);
  colEl.style.left = left + 'px';
  colEl.style.width = colW + 'px';
  colEl.append(
    h('div.lp-brand', {}, frag(mark(30)), h('span.word', {}, S.branding.appName || 'Okkutsu')),
    h('div.lp-tag', {}, S.branding.tagline || ''),
    h('h1', {}, h('span', {}, 'Pick up where'), h('span', {}, 'you left off.')));

  const canResume = new Set(agents.filter((a) => a.canResume).map((a) => a.id));
  const r = S.resumables.find((x) => canResume.has(x.agent));
  S.lpResume = r || null;
  if (r) {
    const line2 = `${r.title ? r.title.replace(/[.\s]+$/, '') + '. ' : ''}Stopped ${ago(r.stoppedAt).toLowerCase()}.`;
    colEl.append(h('div.resume', { role: 'group', 'aria-label': 'Resume' },
      frag(presence('idle', { size: 18 })),
      h('div.txt', {}, h('span.t1', {}, `${r.name} in ${r.project}`), h('span.t2', { title: line2 }, line2)),
      h('button.pill.primary.tall.keys', { 'aria-label': `Resume ${r.name} in ${r.project}`, onclick: () => resume(r) }, 'Resume', frag(kbd(['return'], true)))));
  }

  const recents = S.recents.slice(0, 4);
  S.lpRecents = recents;
  if (recents.length) {
    colEl.append(h('div.lp-label', { id: 'lp-recents' }, 'Recent projects'));
    const list = h('div.recents', { role: 'list', 'aria-labelledby': 'lp-recents' });
    recents.forEach((p, i) => {
      list.append(h('div.item', { role: 'listitem' }, h('button', { 'aria-label': `Open ${p.name}, ${shortPath(p.path)}. Key ${i + 1}`, onclick: () => openWorkspace(p.path) },
        frag(kbd([String(i + 1)])), h('span.name', {}, p.name), h('span.where', {}, shortPath(p.path)), h('span.when', {}, ago(p.openedAt)))));
    });
    colEl.append(list);
  } else if (!r) {
    colEl.append(h('div.lp-none', {}, 'Projects you open show up here. Open a folder to start one.'));
  }

  colEl.append(h('div.lp-actions', {},
    h('button.pill.icon.keys', { onclick: () => command('workspace.new') }, frag(ico('plus')), 'New workspace', frag(kbd(capKeys(keyFor('workspace.new'))))),
    h('button.pill.icon.keys', { onclick: () => command('workspace.open') }, frag(ico('folder')), 'Open folder', frag(kbd(capKeys(keyFor('workspace.open')))))));

  if (!wide) {
    // Too narrow for the orbit: the agents sit in a row under the actions.
    if (sats.length) colEl.append(h('div.lp-label', {}, 'Start an agent'), h('div.lp-actions.lp-agents', {}, ...sats));
    if (underText) colEl.append(h('div.lp-none', { role: 'status' }, underText));
  }
  lp.append(colEl);

  // A little above the middle, never under the bar; the page scrolls if the window is short.
  const colH = colEl.offsetHeight;
  colEl.style.top = Math.max(76, Math.min(116, Math.round((H - colH) / 2 - 24))) + 'px';
  lp.style.overflowY = colH + 96 > H ? 'auto' : 'hidden';
  if (arriving) [...colEl.children].forEach((el, i) => el.style.setProperty('--i', String(i)));
  // The pills were made anew: the dashes hold on to the one the pointer is still on, if any.
  const under = wide && moving && pointer.x >= 0 ? document.elementFromPoint(pointer.x, pointer.y) : null;
  const pill = under && under.closest ? under.closest('.launchpad:not(.leaving) .sat') : null;
  if (pill) hold(pill); else orbit.well(null);
  sendBarRegions();
}

const middle = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
function hold(pill) { orbit.well(...middle(pill)); }
/// An agent was picked: a ripple leaves its pill across the orbit.
function pick(pill) { if (pill.style.left) orbit.ripple(...middle(pill)); }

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
