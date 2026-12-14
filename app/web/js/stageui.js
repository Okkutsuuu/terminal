// The docked Stage column and the now-playing chip. The media itself is a native web view in its
// own process, placed over the rectangle this module reserves; nothing from the site reaches this
// page except the state the host reports (title, playing, muted, shape).
import { S, native, sendStageLayout, setSetting, layout, command, loadPlatform, openLink, overlays, stageShape, useProfile } from './main.js';
import { h, frag, px, menu } from './dom.js';
import { ico, mark } from './icons.js';
import * as L from './layout.js';
import { fadeAway, easingNow } from './motion.js';

let col = null;   // the column element, reused between renders
let grip = null;

const platformOf = (id) => S.platforms.find((p) => p.id === id);
const APP = () => S.branding.appName || 'Okkutsu';
const profiles = () => (S.stage.profiles && S.stage.profiles.profiles) || [];
const profileNow = () => profiles().find((p) => p.id === S.stage.profiles.current);

/// The site that is showing, as the host names it: a listed platform's name or the site's own
/// address. Never the page's words, and never blank.
const placeName = (st) => st.place || 'Stage';

export function renderStage(area, mode, dock) {
  const st = S.stage.state;
  // A change made in one step eases (main.js, layout): the column comes in from its side and
  // goes with a fade, and the host lets the Stage's own view fade in where it lands.
  const ease = easingNow(area);
  if (mode !== 'docked' || !dock || !dock.docked) {
    if (col) { if (ease) fadeAway(col); else col.remove(); col = null; }
    if (grip) { grip.remove(); grip = null; }
    sendStageLayout(mode === 'floating' ? { mode: 'floating', ...(ease ? { ease: true } : {}) } : { mode: 'hidden' });
    return;
  }
  if (!col || !col.isConnected) {
    col = h(`section.stage${ease ? '.arriving' : ''}`, { 'aria-label': 'Stage' });
    col.style.setProperty('--dx', S.settings['stage.side'] === 'left' ? '-16px' : '16px');
    area.append(col);
  }
  col.innerHTML = '';
  col.style.left = dock.column.x + 'px';
  col.style.top = dock.column.y + 'px';
  col.style.width = dock.column.w + 'px';

  // Platform switcher, float, hide.
  const plat = h('button.platform', { 'aria-label': `Showing ${placeName(st)}. Choose what to watch`, 'aria-haspopup': 'menu', onclick: (e) => platformMenu(e.currentTarget) },
    h('span.name', {}, h('bdi', { dir: 'ltr' }, st.url ? placeName(st) : 'Choose')), frag(ico('chevron', 14)));
  const float = h('button.ibtn', { 'aria-label': 'Float the Stage above other windows', title: 'Float', onclick: () => command('stage.float') }, frag(ico('float')));
  const hide = h('button.ibtn', { 'aria-label': 'Hide the Stage', title: 'Hide', onclick: () => command('stage.toggle') }, frag(ico('hide')));
  // With more than one profile, the one in use is always in sight.
  const who = profiles().length > 1 && profileNow()
    ? h('button.platform.who', { 'aria-label': `Profile ${profileNow().name}. Choose a profile`, 'aria-haspopup': 'menu', title: 'Profile', onclick: (e) => profileMenu(e.currentTarget) },
      frag(ico('person', 14)), h('span', {}, profileNow().name))
    : null;
  col.append(h('div.head', {}, plat, who, h('div.grow', { style: { flex: '1' } }), float, hide));

  // Media: the native view, a still picture of it while an overlay is open, or a message.
  // A note about the page takes its room from the media, so the native view never covers it.
  const m = { ...dock.media };
  const media = h('div.media', { style: { width: m.w + 'px', height: m.h + 'px' } });
  col.append(media);
  const tell = (st.url || st.failed) && !st.signinBlocked ? note(st) : null;
  if (tell) {
    col.append(tell);
    m.h = Math.max(120, m.h - tell.offsetHeight - L.STACK.gap);
    media.style.height = m.h + 'px';
  }
  let nativeShown = false;
  if (!st.url) {
    media.append(emptyState());
  } else if (st.signinBlocked) {
    media.append(signinState(st));
  } else if (S.stage.covered) {
    media.append(h('img.cover', { src: S.stage.covered, alt: '' }));
    nativeShown = true;
  } else {
    media.classList.add('native');
    nativeShown = true;
  }
  sendStageLayout(nativeShown ? { mode: 'docked', rect: [m.x, m.y, m.w, m.h], ...(ease ? { ease: true } : {}) } : { mode: 'hidden' });

  // Title and where it plays.
  if (st.url && !st.signinBlocked) {
    const where = st.playing ? 'Playing in Stage' : (st.loading ? 'Loading' : 'Paused in Stage');
    col.append(h('div.caption', {},
      h('div.title', { title: st.title || '' }, st.title || placeName(st)),
      // The site first: what follows it is the page's own word for who made what plays.
      h('div.src', {}, h('span.by', {}, st.artist ? `${placeName(st)} · ${st.artist}` : placeName(st)), h('span', { style: { flex: '1' } }), frag(ico('window', 14)), h('span', {}, where))));
    col.append(controls(st));
  }

  // The gap between the sheets and the column can be dragged to resize.
  if (!grip || !grip.isConnected) { grip = h('div.stage-grip', { 'aria-hidden': 'true' }); grip.addEventListener('mousedown', dragWidth); area.append(grip); }
  const right = S.settings['stage.side'] !== 'left';
  const sheets = dock.sheets;
  px(grip, { x: right ? sheets.x + sheets.w : dock.column.x + dock.column.w, y: sheets.y, w: L.STAGE_GAP, h: sheets.h });
}

function controls(st) {
  const row = h('div.controls');
  if (st.quiet) {
    // Quieted for an agent: one play button and the line that says why.
    const what = st.quiet === 'muted' ? 'Muted' : 'Paused';
    row.append(h('button.big', { 'aria-label': st.quiet === 'muted' ? 'Unmute' : 'Play', onclick: () => native('stage.cmd', { cmd: st.quiet === 'muted' ? 'unmute' : 'play' }) },
      frag(ico(st.quiet === 'muted' ? 'muted' : 'play'))));
    row.append(h('div.paused-for', { role: 'status' }, h('b', {}, `${what} for ${st.pausedFor}.`), h('span', {}, `Press ${st.quiet === 'muted' ? 'unmute' : 'play'} when you are done.`)));
    return row;
  }
  if (st.canPause) {
    row.append(h('button.big', { 'aria-label': st.playing ? 'Pause' : 'Play', onclick: () => command('stage.playPause') }, frag(ico(st.playing ? 'pause' : 'play'))));
  }
  if (st.canMute) {
    row.append(h('button.big.plain', { 'aria-label': st.muted ? 'Unmute' : 'Mute', onclick: () => command('stage.mute') }, frag(ico(st.muted ? 'muted' : 'volume'))));
  }
  if (!st.canPause && !st.canMute) {
    const p = platformOf(st.platform);
    row.append(h('div.note', {}, `Use the site's own controls. Pause and mute from ${APP()} are not tested on ${p ? p.name : 'this site'} yet, so Smart Focus can only notify.`));
    return row;
  }
  row.append(h('div', { style: { flex: '1' } }));
  const on = ['pause', 'mute'].includes(S.settings['smartFocus.mode']);
  const sf = h('button.sf', {
    'aria-pressed': String(on), title: on ? `Media ${S.settings['smartFocus.mode'] === 'mute' ? 'mutes' : 'pauses'} when an agent needs you` : 'Media keeps playing when an agent needs you',
    onclick: () => setSetting('smartFocus.mode', on ? 'notify' : (S.settings['smartFocus.lastMediaMode'] || 'pause')),
  });
  sf.append(frag(mark(16)), h('span', {}, on ? 'Smart Focus on' : 'Smart Focus off'));
  row.append(sf);
  return row;
}

/// What the person should know about the page that is showing, one thing at a time: a window
/// the page asked for and did not get, or that the page is also open in their own browser.
function note(st) {
  const shut = h('button.ibtn', { 'aria-label': 'Close this note', onclick: () => native('stage.cmd', { cmd: 'dismiss' }) }, frag(ico('close', 14)));
  if (st.failed) return h('div.tell', { role: 'status' }, h('span', {}, st.failed), shut);
  if (st.windowRefused) {
    return h('div.tell', { role: 'status' },
      h('span', {}, `This page asked for a window of its own. The Stage opens none. To sign in, use the site's email or phone form here${st.canOpenOutside ? ', or open the page in your browser' : ''}.`),
      shut, st.canOpenOutside ? h('button.small-btn', { onclick: () => native('stage.cmd', { cmd: 'browser' }) }, 'Open in your browser') : null);
  }
  if (st.outside) {
    return h('div.tell', { role: 'status' },
      h('span', {}, `Also open in your browser. What plays there is outside ${APP()}: it cannot be paused or muted from here, and Smart Focus cannot quiet it. Signing in there does not sign the Stage in.`),
      shut);
  }
  return null;
}

function emptyState() {
  const list = enabledPlatforms();
  const box = h('div.empty', {}, h('div.lead', {}, 'Choose something to watch'),
    h('div.sub', {}, 'The Stage shows one site at a time, beside the terminal and apart from it.'));
  const row = h('div.row');
  for (const p of list) row.append(h('button.pill', { onclick: () => loadPlatform(p.id) }, p.name));
  row.append(h('button.pill', { onclick: openLink }, 'Open a link'));
  box.append(row);
  return box;
}

function signinState(st) {
  const name = placeName(st);
  const box = h('div.empty', {}, h('div.lead', {}, `${name} does not allow signing in here`),
    h('div.sub', {}, `Google refuses sign-in inside apps like this one, and ${APP()} does not work around it. You can keep watching signed out${st.canOpenOutside ? ', or open the site in your browser' : ''}.`));
  if (st.outside) box.append(h('div.sub', { role: 'status' }, `Opened in your browser. Signing in there does not sign the Stage in: the Stage keeps its own sign-ins, apart from your browser.`));
  box.append(h('div.row', {},
    h('button.pill.primary', { onclick: () => native('stage.cmd', { cmd: 'signedOut' }) }, 'Keep watching signed out'),
    st.canOpenOutside ? h('button.pill', { onclick: () => native('stage.cmd', { cmd: 'browser' }) }, frag(ico('external')), 'Open in your browser') : null));
  return box;
}

const enabledPlatforms = () => (S.settings['stage.platforms'] || []).map(platformOf).filter(Boolean);

function platformMenu(el) {
  const st = S.stage.state;
  const items = [{ head: 'Watch in the Stage' }];
  for (const p of enabledPlatforms()) items.push({ label: p.name, lead: st.platform === p.id ? ico('check') : '', run: () => loadPlatform(p.id) });
  items.push({ sep: true }, { label: 'Open a link', lead: ico('external'), run: openLink });
  if (st.canOpenOutside) items.push({ label: 'Open in your browser', detail: `outside ${APP()}`, lead: ico('window'), run: () => native('stage.cmd', { cmd: 'browser' }) });
  items.push({ sep: true }, ...profileItems());
  const r = el.getBoundingClientRect();
  overlays.show('menu', (close) => menu(items, close), { at: { x: r.left, y: r.bottom + 6, above: r.top }, menu: true });
}

/// Profiles: each keeps its own sign-ins. With one profile there is nothing to choose, only
/// the way to add another.
function profileItems() {
  const list = profiles();
  const items = [];
  if (list.length > 1) {
    items.push({ head: 'Profile' });
    for (const p of list) items.push({ label: p.name, lead: S.stage.profiles.current === p.id ? ico('check') : '', run: () => useProfile(p.id) });
  }
  items.push({ label: list.length > 1 ? 'Manage profiles' : 'Add a profile for another account', lead: ico('person'), run: () => command('settings', { section: 'stage' }) });
  return items;
}

function profileMenu(el) {
  const r = el.getBoundingClientRect();
  overlays.show('menu', (close) => menu(profileItems(), close), { at: { x: r.left, y: r.bottom + 6, above: r.top }, menu: true });
}

function dragWidth(e) {
  e.preventDefault();
  const right = S.settings['stage.side'] !== 'left';
  const live = S.stage.live;
  if (!live || !live.dock) return;
  const start = e.clientX, w0 = live.dock.width;
  const move = (ev) => {
    const dx = ev.clientX - start;
    S.stage.dragWidth = Math.max(live.dock.minW, w0 + (right ? -dx : dx));
    layout();
  };
  const up = () => {
    removeEventListener('mousemove', move);
    removeEventListener('mouseup', up);
    const w = S.stage.live && S.stage.live.dock && S.stage.live.dock.width;
    S.stage.dragWidth = null;
    if (w) setSetting(stageShape() === 'vertical' ? 'stage.widthVertical' : 'stage.widthLandscape', Math.round(w));
  };
  addEventListener('mousemove', move);
  addEventListener('mouseup', up);
}

/// The top bar's handle for sound that plays where it cannot be seen: the Stage is hidden, or
/// another window covers this one's Stage. It pauses (where pause is tested) and says where.
export function stageChip() {
  const st = S.stage.state;
  if (S.stage.visible || !st.url || !st.playing || st.muted) return null;
  const chip = h('div.chip', { role: 'group', 'aria-label': `Now playing in the Stage: ${st.title || placeName(st)}` });
  if (st.canPause) chip.append(h('button.pp', { 'aria-label': 'Pause', onclick: () => command('stage.playPause') }, frag(ico('pause', 14))));
  else chip.append(h('button.pp', { 'aria-label': 'Show the Stage', onclick: () => command('stage.toggle') }, frag(ico('stage', 14))));
  chip.append(h('button.title', { onclick: () => command('stage.toggle'), title: 'Show the Stage' }, st.title || placeName(st)), h('span.where', {}, 'in Stage'));
  return chip;
}
