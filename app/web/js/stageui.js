// The docked Stage column and the now-playing chip. The media itself is a native web view in its
// own process, placed over the rectangle this module reserves; nothing from the site reaches this
// page except the state the host reports (title, playing, muted, shape).
import { S, native, sendStageLayout, setSetting, layout, command, loadPlatform, openLink, overlays, stageShape } from './main.js';
import { h, frag, px, menu } from './dom.js';
import { ico, mark } from './icons.js';
import * as L from './layout.js';

let col = null;   // the column element, reused between renders
let grip = null;

const platformOf = (id) => S.platforms.find((p) => p.id === id);

function placeName(st) {
  const p = platformOf(st.platform);
  if (p) return p.name;
  try { return new URL(st.url).hostname.replace(/^www\./, ''); } catch (e) { return 'Stage'; }
}

export function renderStage(area, mode, dock) {
  const st = S.stage.state;
  if (mode !== 'docked' || !dock || !dock.docked) {
    if (col) { col.remove(); col = null; }
    if (grip) { grip.remove(); grip = null; }
    sendStageLayout({ mode: mode === 'floating' ? 'floating' : 'hidden' });
    return;
  }
  if (!col || !col.isConnected) { col = h('section.stage', { 'aria-label': 'Stage' }); area.append(col); }
  col.innerHTML = '';
  col.style.left = dock.column.x + 'px';
  col.style.top = dock.column.y + 'px';
  col.style.width = dock.column.w + 'px';

  // Platform switcher, float, hide.
  const plat = h('button.platform', { 'aria-label': `Showing ${placeName(st)}. Choose what to watch`, 'aria-haspopup': 'menu', onclick: (e) => platformMenu(e.currentTarget) },
    st.url ? placeName(st) : 'Choose', frag(ico('chevron', 14)));
  const float = h('button.ibtn', { 'aria-label': 'Float the Stage above other windows', title: 'Float', onclick: () => command('stage.float') }, frag(ico('float')));
  const hide = h('button.ibtn', { 'aria-label': 'Hide the Stage', title: 'Hide', onclick: () => command('stage.toggle') }, frag(ico('hide')));
  col.append(h('div.head', {}, plat, h('div.grow', { style: { flex: '1' } }), float, hide));

  // Media: the native view, a still picture of it while an overlay is open, or a message.
  const m = dock.media;
  const media = h('div.media', { style: { width: m.w + 'px', height: m.h + 'px' } });
  col.append(media);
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
  sendStageLayout(nativeShown ? { mode: 'docked', rect: [m.x, m.y, m.w, m.h] } : { mode: 'hidden' });

  // Title and where it plays.
  if (st.url && !st.signinBlocked) {
    const where = st.playing ? 'Playing in Stage' : (st.loading ? 'Loading' : 'Paused in Stage');
    col.append(h('div.caption', {},
      h('div.title', { title: st.title || '' }, st.title || placeName(st)),
      h('div.src', {}, h('span.by', {}, st.artist || placeName(st)), h('span', { style: { flex: '1' } }), frag(ico('window', 14)), h('span', {}, where))));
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
    row.append(h('div.note', {}, `Use the site's own controls. Pause and mute from ${S.branding.appName || 'Okkutsu'} are not tested on ${p ? p.name : 'this site'} yet, so Smart Focus can only notify.`));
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
    h('div.sub', {}, `Google refuses sign-in inside apps like this one, and ${S.branding.appName || 'Okkutsu'} does not work around it. You can keep watching signed out, or open the site in your browser.`));
  box.append(h('div.row', {},
    h('button.pill.primary', { onclick: () => native('stage.cmd', { cmd: 'signedOut' }) }, 'Keep watching signed out'),
    h('button.pill', { onclick: () => native('stage.cmd', { cmd: 'browser' }) }, frag(ico('external')), 'Open in browser')));
  return box;
}

const enabledPlatforms = () => (S.settings['stage.platforms'] || []).map(platformOf).filter(Boolean);

function platformMenu(el) {
  const st = S.stage.state;
  const items = [{ head: 'Watch in the Stage' }];
  for (const p of enabledPlatforms()) items.push({ label: p.name, lead: st.platform === p.id ? ico('check') : '', run: () => loadPlatform(p.id) });
  items.push({ sep: true }, { label: 'Open a link', lead: ico('external'), run: openLink });
  if (st.url) items.push({ label: 'Open in browser', lead: ico('window'), run: () => native('stage.cmd', { cmd: 'browser' }) });
  const r = el.getBoundingClientRect();
  overlays.show('menu', (close) => menu(items, close), { at: { x: r.left, y: r.bottom + 6, above: r.top }, menu: true });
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
