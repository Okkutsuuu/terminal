// The Launchpad: the window before a workspace is open. Everything on it does something.
import { S, command, openWorkspace, resume, keyFor, shortPath, overlays, sendBarRegions, native } from './main.js';
import { LIGHT, DARK } from './tokens.js';
import { h, frag, menu } from './dom.js';
import { ico, kbd, presence, mark } from './icons.js';
import { capKeys } from './keys.js';

// Eleven rings of short dashes on a tilted disc, each turning at its own pace (DESIGN.md 12).
const ORBIT = { a0: 150, step: 38, rings: 11, tilt: -16, squash: 0.42 };
// Where each agent's pill sits on the orbit: radius and angle, from the approved prototype.
const SEATS = { claude: [264, 208], codex: [340, 318], opencode: [226, 78] };
const SPARE = [[302, 150], [188, 262], [378, 28]];

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r1 = (n) => Math.round(n * 10) / 10;
const r2 = (n) => Math.round(n * 100) / 100;

function orbitPoint(c, a, deg) {
  const th = deg * Math.PI / 180, tl = ORBIT.tilt * Math.PI / 180;
  const x = a * Math.cos(th), y = a * Math.sin(th) * ORBIT.squash;
  return [c.cx + x * Math.cos(tl) - y * Math.sin(tl), c.cy + x * Math.sin(tl) + y * Math.cos(tl)];
}

let orbitCache = { key: '', svg: '' };
function orbitSVG(t, c, W, H) {
  const key = `${t.name}|${W}|${H}|${c.cx}|${c.cy}`;
  if (orbitCache.key === key) return orbitCache.svg;
  const rand = rng(11);
  const cols = t.orbit.cols;
  let rings = '';
  for (let k = 0; k < ORBIT.rings; k++) {
    const a = ORBIT.a0 + k * ORBIT.step;
    const n = Math.round(2 * Math.PI * a / 16);
    const buckets = new Map();
    for (let i = 0; i < n; i++) {
      if (rand() < 0.16) continue;
      const th = (i + rand() * 0.8) / n * 2 * Math.PI;
      const rr = a + (rand() - 0.5) * 16;
      let u = rand(), ci = cols.length - 1, acc = 0;
      for (let j = 0; j < cols.length; j++) { acc += cols[j][1]; if (u <= acc) { ci = j; break; } }
      const speck = ci >= 4;
      const len = speck ? 0.01 : 3 + rand() * 9;
      const sw = speck ? (rand() < 0.5 ? 2 : 3) : (rand() < 0.55 ? 2.2 : 3.1);
      const d = len / (2 * rr);
      const p = (ang) => `${r1(rr * Math.cos(ang))} ${r1(rr * Math.sin(ang))}`;
      const bk = `${ci}|${sw}`;
      buckets.set(bk, (buckets.get(bk) || '') + `M${p(th - d)}L${p(th + d)}`);
    }
    const fade = 1 - k * 0.05;
    let paths = '';
    for (const [bk, d] of buckets) {
      const [ci, sw] = bk.split('|');
      const op = r2((Number(ci) >= 4 ? 0.55 : 0.95) * fade * t.orbit.alpha);
      paths += `<path d="${d}" stroke="${cols[ci][0]}" stroke-width="${sw}" stroke-linecap="round" vector-effect="non-scaling-stroke" opacity="${op}"/>`;
    }
    // The motion advances ten times a second, not at the display's rate, to keep its cost low.
    const T = Math.round(170 * Math.pow(a / ORBIT.a0, 1.5));
    rings += `<g class="ring" style="animation-duration:${T}s;animation-timing-function:steps(${T * 10})">${paths}</g>`;
  }
  const f = { x0: c.cx - 458, x1: c.cx - 152, y1: c.cy + 70, top: 0.62 };
  const svg = `<svg class="orbit" aria-hidden="true" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none">
<defs><linearGradient id="lp-fx" gradientUnits="userSpaceOnUse" x1="${f.x0}" y1="0" x2="${f.x1}" y2="0"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#FFF"/></linearGradient>
<linearGradient id="lp-fy" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${f.y1}"><stop offset="0" stop-color="#000" stop-opacity="${f.top}"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>
<mask id="lp-fade" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="url(#lp-fx)"/><rect width="${W}" height="${H}" fill="url(#lp-fy)"/></mask></defs>
<g mask="url(#lp-fade)"><g transform="translate(${c.cx} ${c.cy}) rotate(${ORBIT.tilt}) scale(1 ${ORBIT.squash})">${rings}</g></g></svg>`;
  orbitCache = { key, svg };
  return svg;
}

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

export function stopLaunchpad(area) {
  const lp = area.querySelector('.launchpad');
  if (lp) lp.remove();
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

  let lp = area.querySelector('.launchpad');
  if (lp) lp.remove();
  lp = h(`div.launchpad${short ? '.short' : ''}`, { role: 'main', 'aria-label': 'Launchpad' });
  area.append(lp);

  // The orbit, with one pill per detected agent.
  const c = { cx: Math.round(W - 388), cy: Math.round(H * 452 / 900) };
  if (wide) lp.append(frag(orbitSVG(t, c, W, H)));
  const agents = S.agents;
  const sats = [];
  let spare = 0;
  for (const a of agents) {
    const [rad, deg] = SEATS[a.id] || SPARE[spare++ % SPARE.length];
    const pill = h('button.sat', { 'aria-label': `Start ${a.name}`, 'aria-haspopup': 'menu', onclick: (e) => agentMenu(e.currentTarget, a) },
      frag(presence('done', { color: 'var(--signal)' })), h('span', {}, a.name));
    if (wide) {
      const [x, y] = orbitPoint(c, rad, deg);
      pill.style.left = Math.round(x - 19) + 'px';
      pill.style.top = Math.round(y - 18) + 'px';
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
  sendBarRegions();
}

function agentMenu(el, agent) {
  const items = [{ head: `Start ${agent.name} in` }];
  S.recents.slice(0, 5).forEach((p, i) => items.push({ label: p.name, detail: shortPath(p.path), lead: ico('folder'), run: () => command('agent.start', { agent: agent.id, path: p.path }) }));
  if (S.recents.length) items.push({ sep: true });
  items.push(
    { label: 'Choose a folder', lead: ico('folder'), run: () => native('project.choose').then((r) => { if (r && r.path) command('agent.start', { agent: agent.id, path: r.path }); }) },
    { label: 'Home folder', detail: '~', lead: ico('folder'), run: () => openWorkspace(S.home, { agent: agent.id, project: false }) });
  const r = el.getBoundingClientRect();
  overlays.show('menu', (close) => menu(items, close), { at: { x: r.left, y: r.bottom + 6, above: r.top }, menu: true });
}
