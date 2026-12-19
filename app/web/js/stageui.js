// The docked Stage column and the now-playing chip. The media itself is a native web view in its
// own process, placed over the rectangle this module reserves; nothing from the site reaches this
// page except the state the host reports (title, playing, muted, shape).
import { S, native, sendStageLayout, setSetting, layout, command, loadPlatform, overlays, stageShape, useProfile, focused, save, render } from './main.js';
import { h, frag, px, menu } from './dom.js';
import { ico, mark, presence } from './icons.js';
import * as L from './layout.js';
import { fadeAway, easingNow } from './motion.js';

let col = null;   // the column element, reused between renders
let grip = null;

// ---------- back, forward, reload and the address ----------
// This row is made once and brought up to date in place: the column around it is drawn again
// with every change of the page's state, and an address being typed must not be lost to that.
const WEB = /^(https?:\/\/)?[^\s/]+\.[^\s]+$/i;
let said = '';   // a sentence about what was typed, until it is closed or typed over
const nav = {
  back: h('button.ibtn', { 'aria-label': 'Back', title: 'Back', onclick: () => native('stage.cmd', { cmd: 'back' }) }, frag(ico('back'))),
  forward: h('button.ibtn', { 'aria-label': 'Forward', title: 'Forward', onclick: () => native('stage.cmd', { cmd: 'forward' }) }, frag(ico('forward'))),
  reload: h('button.ibtn', { 'aria-label': 'Reload this page', title: 'Reload', onclick: () => native('stage.cmd', { cmd: 'reload' }) }, frag(ico('reload'))),
  lead: h('span.lead', { 'aria-hidden': 'true' }),
  input: h('input', { type: 'text', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', 'aria-label': 'Address of the page in the Stage', placeholder: 'Type a web address' }),
  out: h('button.ibtn', { 'aria-label': 'Open this page in your browser', title: 'Open in your browser', onclick: () => native('stage.cmd', { cmd: 'browser' }) }, frag(ico('external'))),
};
nav.field = h('div.addr', {}, nav.input, nav.lead);
nav.row = h('div.hrow.nav', { role: 'group', 'aria-label': 'Page' }, nav.back, nav.forward, nav.reload, nav.field, nav.out);

/// The address as it is shown while it is not being typed: without "https://" and "www.", and
/// with the end of a long site name kept in sight, since that end is what says whose site it is.
export function shownAddress(url) {
  const m = /^https?:\/\/([^/?#]*)(.*)$/i.exec(url || '');
  if (!m) return '';
  let host = m[1].replace(/^www\./i, '');
  if (host.length > 34) host = '\u2026' + host.slice(-33);
  const rest = m[2] === '/' ? '' : m[2];
  return host + rest;
}

const backToSession = () => { nav.input.blur(); const s = focused(); if (s && !overlays.open) s.view.focus(); };

function go() {
  const t = nav.input.value.trim();
  if (!t) return;
  if (!WEB.test(t)) { said = 'That is not a web address. Type one like example.com, or paste one that starts with https://'; render(); return; }
  said = '';
  S.stage.loadedOnce = true;
  native('stage.load', { url: t });
  backToSession();
  render(); save();
}

nav.input.addEventListener('focus', () => { nav.input.value = S.stage.state.url || ''; nav.input.select(); });
nav.input.addEventListener('blur', () => { nav.input.value = shownAddress(S.stage.state.url); });
nav.input.addEventListener('input', () => { if (said) { said = ''; render(); } });
nav.input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); backToSession(); }
});
// A click on the field's glyph or its edge goes to the address.
nav.field.addEventListener('mousedown', (e) => { if (e.target !== nav.input) { e.preventDefault(); nav.input.focus(); } });

function drawNav(st) {
  const page = !!st.url;
  nav.back.disabled = !st.canBack;
  nav.forward.disabled = !st.canForward;
  nav.reload.disabled = !page && !st.failed;
  nav.out.style.display = st.canOpenOutside ? '' : 'none';
  nav.lead.textContent = '';
  if (st.loading) nav.lead.append(frag(presence('working', { size: 14 })));
  if (document.activeElement !== nav.input) nav.input.value = shownAddress(st.url);
}

/// Put the keyboard in the address field (the palette's "Open a link", the empty Stage).
export function typeAddress() { nav.input.focus(); }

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
  // Everything but the row with the address is made anew; that row stays where it is.
  if (nav.row.parentElement && nav.row.parentElement.parentElement !== col) nav.row.remove();
  for (const c of [...col.children]) if (!c.contains(nav.row)) c.remove();
  col.style.left = dock.column.x + 'px';
  col.style.top = dock.column.y + 'px';
  col.style.width = dock.column.w + 'px';

  // Platform switcher, float, hide.
  const plat = h('button.platform', { 'aria-label': `Showing ${placeName(st)}. Choose what to watch`, 'aria-haspopup': 'menu', onclick: (e) => platformMenu(e.currentTarget) },
    h('span.name', {}, h('bdi', { dir: 'ltr' }, st.url ? placeName(st) : 'Choose')), frag(ico('chevron', 14)));
  const float = h('button.sword', { 'aria-label': 'Float the Stage above other windows', onclick: () => command('stage.float') }, 'Float');
  const hide = h('button.sword', { 'aria-label': 'Hide the Stage', onclick: () => command('stage.toggle') }, 'Hide');
  // With more than one profile, the one in use is always in sight.
  const who = profiles().length > 1 && profileNow()
    ? h('button.platform.who', { 'aria-label': `Profile ${profileNow().name}. Choose a profile`, 'aria-haspopup': 'menu', title: 'Profile', onclick: (e) => profileMenu(e.currentTarget) },
      h('span', {}, profileNow().name), frag(ico('chevron', 14)))
    : null;
  let head = nav.row.parentElement;
  if (!head) { head = h('div.head'); head.append(nav.row); col.prepend(head); }
  for (const c of [...head.children]) if (c !== nav.row) c.remove();
  head.prepend(h('div.hrow', {}, plat, who, h('div.grow', { style: { flex: '1' } }), float, hide));
  drawNav(st);

  // Media: the native view, a still picture of it while an overlay is open, or a message.
  // A note about the page takes its room from the media, so the native view never covers it.
  const m = { ...dock.media };
  const media = h('div.media', { style: { width: m.w + 'px', height: m.h + 'px' } });
  col.append(media);
  const tell = said ? typedNote() : (st.url || st.failed) && !st.signinBlocked ? note(st) : null;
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
      h('div.src', {}, h('span.by', {}, st.artist ? `${placeName(st)} · ${st.artist}` : placeName(st)), h('span', { style: { flex: '1' } }), h('span.at', {}, where))));
    col.append(controls(st));
  }

  // The gap between the sheets and the column can be dragged to resize.
  if (!grip || !grip.isConnected) { grip = h('div.stage-grip', { 'aria-hidden': 'true' }); grip.addEventListener('mousedown', dragWidth); area.append(grip); }
  const right = S.settings['stage.side'] !== 'left';
  const sheets = dock.sheets;
  grip.classList.toggle('left', !right);
  px(grip, { x: right ? sheets.x + sheets.w : dock.column.x + dock.column.w, y: sheets.y, w: L.STAGE_GAP, h: sheets.h });
}

function controls(st) {
  const row = h('div.controls');
  if (st.quiet) {
    // Quieted for an agent: one play button and the line that says why.
    const what = st.quiet === 'muted' ? 'Muted' : 'Paused';
    row.append(h('button.big', { 'aria-label': st.quiet === 'muted' ? 'Unmute' : 'Play', onclick: () => native('stage.cmd', { cmd: st.quiet === 'muted' ? 'unmute' : 'play' }) },
      st.quiet === 'muted' ? 'Unmute' : 'Play'));
    row.append(h('div.paused-for', { role: 'status' }, h('b', {}, `${what} for ${st.pausedFor}.`), h('span', {}, `Press ${st.quiet === 'muted' ? 'unmute' : 'play'} when you are done.`)));
    return row;
  }
  if (st.canPause) {
    row.append(h('button.big', { 'aria-label': st.playing ? 'Pause' : 'Play', onclick: () => command('stage.playPause') }, st.playing ? 'Pause' : 'Play'));
  }
  if (st.canMute) {
    row.append(h('button.big.plain', { 'aria-label': st.muted ? 'Unmute' : 'Mute', onclick: () => command('stage.mute') }, st.muted ? 'Unmute' : 'Mute'));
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

/// What was typed in the address field could not be an address.
function typedNote() {
  return h('div.tell', { role: 'status' }, h('span', {}, said),
    h('button.ibtn', { 'aria-label': 'Close this note', onclick: () => { said = ''; render(); } }, frag(ico('close', 14))));
}

function emptyState() {
  const list = enabledPlatforms();
  const box = h('div.empty', {}, h('div.lead', {}, 'Nothing is showing'),
    h('div.sub', {}, 'Pick a site, or type an address above. The Stage shows one page at a time, beside the terminal and apart from it.'));
  const row = h('div.row');
  for (const p of list) row.append(h('button.pill', { onclick: () => loadPlatform(p.id) }, p.name));
  row.append(h('button.pill', { onclick: () => typeAddress() }, 'Type an address'));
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
    st.canOpenOutside ? h('button.pill', { onclick: () => native('stage.cmd', { cmd: 'browser' }) }, 'Open in your browser') : null));
  return box;
}

const enabledPlatforms = () => (S.settings['stage.platforms'] || []).map(platformOf).filter(Boolean);

function platformMenu(el) {
  const st = S.stage.state;
  const items = [{ head: 'Watch in the Stage' }];
  for (const p of enabledPlatforms()) items.push({ label: p.name, lead: st.platform === p.id ? ico('check') : '', run: () => loadPlatform(p.id) });
  items.push({ sep: true }, { label: 'Type an address', lead: ico('globe'), run: typeAddress });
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
