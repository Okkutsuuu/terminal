'use strict';
// Zero Gravity: shared tokens and components for the Okkutsu prototypes.
// Everything here returns static HTML strings with resolved colours, so the
// light and dark artboards are generated from one description.

const UI = "'Geist', -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', Arial, sans-serif";
const MONO = "'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace";

const LIGHT = {
  name: 'light',
  canvas: '#F7F7F5', surface: '#FFFFFF', raised: '#FFFFFF', sunken: '#EAEAE7',
  text: '#222326', text2: '#62636A', icon: '#717278',
  line: 'rgba(34,35,38,0.09)', line2: 'rgba(34,35,38,0.16)',
  tonal: 'rgba(34,35,38,0.055)', tonal2: 'rgba(34,35,38,0.09)',
  blue: '#A7B7DF', sage: '#A9C9BA', signal: '#3F5BAA', ok: '#2E6B54',
  inv: '#222326', invText: '#F7F7F5', invText2: '#C3C4CA', invTonal: 'rgba(255,255,255,0.14)',
  shadowSheet: '0 1px 2px rgba(34,35,38,0.04)',
  shadowFloat: '0 24px 60px rgba(34,35,38,0.16), 0 3px 10px rgba(34,35,38,0.06)',
  shadowMedia: '0 18px 44px rgba(34,35,38,0.18), 0 2px 8px rgba(34,35,38,0.08)',
  veil: 'rgba(247,247,245,0.66)',
  windowEdge: 'rgba(34,35,38,0.12)',
  canvasRgb: '247,247,245',
  term: {
    name: 'Paper', bg: '#FFFFFF', fg: '#222326', dim: '#62636A', rule: 'rgba(34,35,38,0.22)',
    blue: '#3F5BAA', green: '#2E6B54', red: '#B0443A', yellow: '#8B6418', magenta: '#7A4D9B', cyan: '#2A6C7F',
    add: 'rgba(169,201,186,0.32)', del: 'rgba(176,68,58,0.10)', caret: '#222326', rest: '#FBFBFA',
    // On a light sheet "bright" means more ink, so white and bright white are greys that stay readable.
    ansi: ['#222326', '#B0443A', '#2E6B54', '#8B6418', '#3F5BAA', '#7A4D9B', '#2A6C7F', '#62636A',
      '#717278', '#C63D30', '#1F7A58', '#9A6A00', '#3450C4', '#8E44B8', '#177A92', '#3B3C41'],
    selection: '#DCE2F0', cursorText: '#FFFFFF',
  },
  orbit: {
    cols: [['#A7B7DF', 0.34], ['#8E9FD0', 0.2], ['#A9C9BA', 0.26], ['#86B09C', 0.12], ['#222326', 0.05], ['#C9CAD0', 0.03]],
    alpha: 1,
  },
};

const DARK = {
  name: 'dark',
  canvas: '#18191B', surface: '#222326', raised: '#2B2C30', sunken: '#313237',
  text: '#ECECE9', text2: '#A6A7AE', icon: '#8D8E96',
  line: 'rgba(255,255,255,0.08)', line2: 'rgba(255,255,255,0.15)',
  tonal: 'rgba(255,255,255,0.07)', tonal2: 'rgba(255,255,255,0.11)',
  blue: '#A7B7DF', sage: '#A9C9BA', signal: '#A7B7DF', ok: '#A9C9BA',
  inv: '#ECECE9', invText: '#222326', invText2: '#56575E', invTonal: 'rgba(34,35,38,0.10)',
  shadowSheet: '0 1px 2px rgba(0,0,0,0.25)',
  shadowFloat: '0 28px 70px rgba(0,0,0,0.55), 0 3px 12px rgba(0,0,0,0.35)',
  shadowMedia: '0 20px 50px rgba(0,0,0,0.5), 0 2px 8px rgba(0,0,0,0.3)',
  veil: 'rgba(24,25,27,0.68)',
  windowEdge: 'rgba(255,255,255,0.10)',
  canvasRgb: '24,25,27',
  term: {
    name: 'Graphite', bg: '#222326', fg: '#E4E4E1', dim: '#A0A1A8', rule: 'rgba(255,255,255,0.22)',
    blue: '#A7B7DF', green: '#A9C9BA', red: '#E5A49B', yellow: '#DBC48C', magenta: '#C9B0DE', cyan: '#9FCBD6',
    add: 'rgba(169,201,186,0.12)', del: 'rgba(229,164,155,0.12)', caret: '#E4E4E1', rest: '#1E1F22',
    ansi: ['#18191B', '#E5A49B', '#A9C9BA', '#DBC48C', '#A7B7DF', '#C9B0DE', '#9FCBD6', '#C9CACF',
      '#8D8E96', '#F0B8B0', '#BFDCCD', '#E8D5A4', '#BECBEC', '#D9C5EA', '#B7DCE5', '#F4F4F1'],
    selection: '#454A56', cursorText: '#222326',
  },
  orbit: {
    cols: [['#A7B7DF', 0.34], ['#7F92CB', 0.18], ['#A9C9BA', 0.26], ['#7FAF98', 0.12], ['#ECECE9', 0.07], ['#5A5B63', 0.03]],
    alpha: 0.92,
  },
};

// ---------- small utilities ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nb = (s) => esc(s).replace(/ /g, '&#160;');
const r1 = (n) => Math.round(n * 10) / 10;
const r2 = (n) => Math.round(n * 100) / 100;

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- icons (16 px grid, 1.5 px stroke) ----------
const ICONS = {
  chevron: () => '<path d="M4.5 6.5 8 10l3.5-3.5"></path>',
  plus: () => '<path d="M8 3.5v9M3.5 8h9"></path>',
  search: () => '<circle cx="7" cy="7" r="4.25"></circle><path d="M10.2 10.2 13 13"></path>',
  stage: () => '<rect x="2" y="3" width="12" height="10" rx="2.5"></rect><path d="M9.75 3.4v9.2"></path>',
  float: (c) => `<rect x="2" y="3" width="12" height="10" rx="2.5"></rect><rect x="8" y="7.6" width="4" height="3.4" rx="1" fill="${c}" stroke="none"></rect>`,
  dock: () => '<rect x="2" y="3" width="12" height="10" rx="2.5"></rect><path d="M9.75 3.4v9.2M5 8h2.5M6.4 6.6 7.8 8 6.4 9.4"></path>',
  close: () => '<path d="m4.25 4.25 7.5 7.5M11.75 4.25l-7.5 7.5"></path>',
  hide: () => '<path d="M6 4.5 9.5 8 6 11.5"></path><path d="M12.25 3.75v8.5"></path>',
  play: (c) => `<path d="M5.4 3.6v8.8L12.4 8z" fill="${c}" stroke="${c}" stroke-width="1"></path>`,
  pause: (c) => `<rect x="4.2" y="3.5" width="2.6" height="9" rx="0.9" fill="${c}" stroke="none"></rect><rect x="9.2" y="3.5" width="2.6" height="9" rx="0.9" fill="${c}" stroke="none"></rect>`,
  volume: () => '<path d="M2.75 6.4h2.1L8 3.9v8.2L4.85 9.6h-2.1z"></path><path d="M10.4 6.1a2.8 2.8 0 0 1 0 3.8M12.1 4.4a5.2 5.2 0 0 1 0 7.2"></path>',
  folder: () => '<path d="M2.5 5A1.5 1.5 0 0 1 4 3.5h2.3l1.4 1.6H12A1.5 1.5 0 0 1 13.5 6.6v4.9A1.5 1.5 0 0 1 12 13H4a1.5 1.5 0 0 1-1.5-1.5z"></path>',
  sliders: () => '<path d="M2.75 5h5.5M12 5h1.25M2.75 11h1.5M8 11h5.25"></path><circle cx="10" cy="5" r="1.6"></circle><circle cx="6" cy="11" r="1.6"></circle>',
  split: () => '<rect x="2" y="3" width="5" height="10" rx="1.75"></rect><rect x="9" y="3" width="5" height="10" rx="1.75"></rect>',
  external: () => '<path d="M6.5 3.75H4.25a1.5 1.5 0 0 0-1.5 1.5v6.5a1.5 1.5 0 0 0 1.5 1.5h6.5a1.5 1.5 0 0 0 1.5-1.5V9.5"></path><path d="M9.25 2.75h4v4M13.25 2.75 7.75 8.25"></path>',
  prompt: () => '<path d="m3.25 4.75 3.25 3.25-3.25 3.25M8.25 11.25h4.5"></path>',
  check: () => '<path d="m3.5 8.4 2.9 2.9 6.1-6.8"></path>',
  window: () => '<rect x="2" y="3" width="12" height="10" rx="2.5"></rect><path d="M2.3 6.25h11.4"></path>',
  sun: () => '<circle cx="8" cy="8" r="2.6"></circle><path d="M8 2v1.4M8 12.6V14M2 8h1.4M12.6 8H14M3.75 3.75l1 1M11.25 11.25l1 1M12.25 3.75l-1 1M4.75 11.25l-1 1"></path>',
  moon: () => '<path d="M13 9.4A5.4 5.4 0 0 1 6.6 3 5.4 5.4 0 1 0 13 9.4z"></path>',
  more: (c) => `<circle cx="3.6" cy="8" r="1.1" fill="${c}" stroke="none"></circle><circle cx="8" cy="8" r="1.1" fill="${c}" stroke="none"></circle><circle cx="12.4" cy="8" r="1.1" fill="${c}" stroke="none"></circle>`,
  focus: () => '<circle cx="8" cy="8" r="5.25"></circle><circle cx="8" cy="8" r="1.6"></circle>',
};
function ico(name, color, size = 16, sw = 1.5) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" style="flex: none; display: block">${ICONS[name](color)}</svg>`;
}

// ---------- key caps (drawn glyphs, so they look the same on every machine) ----------
const KEYG = {
  cmd: '<path d="M4.4 4.4h3.2v3.2H4.4zM4.4 4.4V3.2a1.2 1.2 0 1 0-1.2 1.2zM7.6 4.4V3.2a1.2 1.2 0 1 1 1.2 1.2zM7.6 7.6v1.2a1.2 1.2 0 1 0 1.2-1.2zM4.4 7.6v1.2a1.2 1.2 0 1 1-1.2-1.2z"></path>',
  shift: '<path d="M6 1.9 1.9 6.3h2.2v3.6h3.8V6.3h2.2z"></path>',
  return: '<path d="M9.8 2.6v3.6a1.6 1.6 0 0 1-1.6 1.6H2.6M4.8 5.5 2.4 7.8l2.4 2.3"></path>',
  up: '<path d="M6 10V2.4M3 5.2l3-3 3 3"></path>',
  down: '<path d="M6 2v7.6M3 6.8l3 3 3-3"></path>',
};
function keyGlyph(k, color) {
  if (KEYG[k]) return `<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="${color}" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round" style="flex: none; display: block">${KEYG[k]}</svg>`;
  return `<span>${esc(k)}</span>`;
}
// variant: 'plain' (on canvas or surface), 'inv' (on an ink capsule)
function kbd(t, keys, variant = 'plain') {
  const color = variant === 'inv' ? t.invText : t.text2;
  const bg = variant === 'inv' ? t.invTonal : (t.name === 'light' ? t.surface : t.sunken);
  const edge = variant === 'inv' ? 'none' : `inset 0 0 0 1px ${t.line2}`;
  return `<span style="display: inline-flex; align-items: center; justify-content: center; gap: 2px; height: 20px; min-width: 20px; box-sizing: border-box; padding: 0 5px; border-radius: 6px; background: ${bg}; box-shadow: ${edge}; color: ${color}; font-size: 12px; line-height: 20px; font-weight: 500; flex: none">${keys.map((k) => keyGlyph(k, color)).join('')}</span>`;
}

// ---------- the orbit mark and presence glyph ----------
// One shape carries the brand and every session's state:
// idle = a ring, working = a satellite travelling the ring,
// finished = the ring with a centre, needs you = a full disc.
function presence(t, state, o = {}) {
  const size = o.size || 16;
  const ring = o.ring || t.icon;
  let inner = '';
  if (state === 'idle') {
    inner = `<circle cx="8" cy="8" r="5.25" stroke="${ring}" stroke-width="1.5"></circle>`;
  } else if (state === 'working') {
    const c = o.color || t.signal;
    inner = `<circle cx="8" cy="8" r="5.25" stroke="${t.line2}" stroke-width="1.5"></circle><g class="zg-m" style="transform-origin: 8px 8px; animation: zg-spin 2.2s linear infinite"><path d="M8 2.75A5.25 5.25 0 0 1 12.93 9.8" stroke="${c}" stroke-width="1.75" stroke-linecap="round"></path><circle cx="12.93" cy="9.8" r="1.7" fill="${c}"></circle></g>`;
  } else if (state === 'done') {
    const c = o.color || t.ok;
    inner = `<circle cx="8" cy="8" r="5.25" stroke="${c}" stroke-width="1.5"></circle><circle cx="8" cy="8" r="2" fill="${c}"></circle>`;
  } else if (state === 'needs') {
    const c = o.color || t.text;
    inner = `<circle cx="8" cy="8" r="5.75" fill="${c}"></circle>`;
  }
  const label = { idle: 'Idle', working: 'Working', done: 'Finished', needs: 'Needs you' }[state];
  return `<svg role="img" aria-label="${label}" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" style="flex: none; display: block">${inner}</svg>`;
}
// The brand mark: a ring with a gap where its satellite sits.
function mark(color, size = 18, accent) {
  const r = 5.6, a0 = -42 * Math.PI / 180, gap = 30 * Math.PI / 180;
  const p = (ang) => [r2(8 + r * Math.cos(ang)), r2(8 + r * Math.sin(ang))];
  const [sx, sy] = p(a0 + gap), [ex, ey] = p(a0 - gap);
  const [dx, dy] = p(a0);
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" style="flex: none; display: block"><path d="M${sx} ${sy}A${r} ${r} 0 1 1 ${ex} ${ey}" stroke="${color}" stroke-width="1.6" stroke-linecap="round"></path><circle cx="${dx}" cy="${dy}" r="1.9" fill="${accent || color}"></circle></svg>`;
}

// ---------- page skeleton ----------
// 'plain' writes a page any browser opens: the window is centred on a backdrop and scaled
// down to fit a smaller viewport, and its motion runs. 'canvas' wraps the same window as a
// design-canvas artboard, which is the form the review canvas takes.
let FORMAT = 'plain';
const setFormat = (f) => { FORMAT = f; };
const FONTS = 'https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=JetBrains+Mono:wght@400;500;700&display=swap';

function page({ title, t, body, w = 1440, h = 900, radius = 12 }) {
  const focus = t.signal;
  const rules = `a { color: inherit; text-decoration: none; }
button { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; text-align: left; cursor: pointer; white-space: nowrap; }
button:focus-visible, a:focus-visible { outline: 2px solid ${focus}; outline-offset: 2px; }
@keyframes zg-spin { to { transform: rotate(360deg); } }
@keyframes zg-blink { 0% { opacity: 1; } 50% { opacity: 0; } 100% { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .zg-m { animation: none !important; } }`;
  const win = (cls) => `<div${cls} style="width: ${w}px; height: ${h}px; position: relative; overflow: hidden; box-sizing: border-box; border-radius: ${radius}px; background: ${t.canvas}; color: ${t.text}; font-family: ${UI}; font-size: 14px; line-height: 20px; font-weight: 400">
${body}
<div aria-hidden="true" style="position: absolute; inset: 0; border-radius: ${radius}px; box-shadow: inset 0 0 0 1px ${t.windowEdge}; pointer-events: none"></div>
</div>`;
  if (FORMAT === 'plain') {
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="stylesheet" href="${FONTS}">
<style>
html { background: ${t.name === 'light' ? '#DEDEDA' : '#0F1011'}; }
body { margin: 0; overflow: hidden; -webkit-font-smoothing: antialiased; }
.zg-fit { position: fixed; left: 0; top: 0; width: ${w}px; height: ${h}px; transform-origin: 0 0; }
/* Where scripts are off, engines that can divide lengths still shrink the window to fit. */
@supports (transform: scale(calc(100vw / 1px))) { .zg-fit { transform: scale(min(1, calc(100vw / ${w}px), calc(100vh / ${h}px))); } }
.zg-window { box-shadow: 0 30px 80px rgba(0,0,0,${t.name === 'light' ? '0.16' : '0.5'}); }
${rules}
</style>
</head>
<body>
<div class="zg-fit">
${win(' class="zg-window"')}
</div>
<script>
// Centre the window, and scale it down to fit a smaller viewport. It is never scaled up.
(function () {
  var box = document.querySelector('.zg-fit'), W = ${w}, H = ${h};
  function fit() {
    var s = Math.min(1, innerWidth / W, innerHeight / H);
    var x = Math.round((innerWidth - W * s) / 2), y = Math.round((innerHeight - H * s) / 2);
    box.style.transform = 'translate(' + x + 'px, ' + y + 'px)' + (s < 1 ? ' scale(' + s + ')' : '');
  }
  addEventListener('resize', fit);
  fit();
})();
</script>
</body>
</html>
`;
  }
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="stylesheet" href="${FONTS}">
<style>
body { margin: 0; -webkit-font-smoothing: antialiased; }
${rules}
</style>
</helmet>
${win('')}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${w},"height":${h}}}'>
class Component extends DCLogic {
  renderVals() {
    return {};
  }
}
</script>
</body>
</html>
`;
}

// ---------- window chrome ----------
function lights() {
  return `<div aria-hidden="true" style="display: flex; gap: 8px; margin-right: 18px; flex: none">${['#FF5F57', '#FEBC2E', '#28C840'].map((c) => `<span style="width: 12px; height: 12px; border-radius: 50%; background: ${c}; box-shadow: inset 0 0 0 0.5px rgba(0,0,0,0.16)"></span>`).join('')}</div>`;
}

function projectButton(t, name) {
  return `<button aria-label="Project: ${esc(name)}. Switch project" style="height: 32px; padding: 0 8px 0 8px; border-radius: 10px; display: flex; align-items: center; gap: 8px; flex: none">${mark(t.text, 18, t.signal)}<span style="font-size: 14px; font-weight: 500">${esc(name)}</span>${ico('chevron', t.icon, 14)}</button>`;
}

// mode: focused | visible | hidden | notice
function tab(t, s) {
  const base = 'height: 32px; border-radius: 10px; display: flex; align-items: center; gap: 8px; flex: none; font-size: 13.5px;';
  if (s.mode === 'notice') {
    return `<button style="${base} padding: 0 6px 0 10px; background: ${t.inv}; color: ${t.invText}; font-weight: 500">${presence(t, 'needs', { color: t.invText })}<span>${esc(s.label)} needs you</span><span style="color: ${t.invText2}; font-weight: 400">${esc(s.reason)}</span>${kbd(t, s.keys, 'inv')}</button>`;
  }
  const look = {
    focused: `padding: 0 12px 0 10px; background: ${t.surface}; box-shadow: 0 0 0 1px ${t.line}, ${t.shadowSheet}; color: ${t.text}; font-weight: 500`,
    visible: `padding: 0 12px 0 10px; background: ${t.tonal}; color: ${t.text}; font-weight: 400`,
    hidden: `padding: 0 12px 0 10px; color: ${t.text2}; font-weight: 400`,
  }[s.mode];
  return `<button style="${base} ${look}">${presence(t, s.state)}<span>${esc(s.label)}</span></button>`;
}

function iconButton(t, name, label, o = {}) {
  const sz = o.size || 32;
  return `<button aria-label="${esc(label)}" style="width: ${sz}px; height: ${sz}px; border-radius: ${o.round ? '50%' : '10px'}; display: flex; align-items: center; justify-content: center; flex: none;${o.bg ? ` background: ${o.bg};` : ''}">${ico(name, o.color || t.icon, o.icon || 16)}</button>`;
}

function stageToggle(t, open) {
  return `<button aria-pressed="${open ? 'true' : 'false'}" style="height: 32px; padding: 0 12px 0 10px; border-radius: 10px; display: flex; align-items: center; gap: 8px; flex: none; font-size: 13.5px; color: ${t.text};${open ? ` background: ${t.tonal2};` : ''}">${ico('stage', open ? t.text : t.icon)}<span>Stage</span></button>`;
}

function paletteButton(t) {
  return `<button aria-label="Open the command palette" style="height: 32px; padding: 0 8px; border-radius: 10px; display: flex; align-items: center; gap: 8px; flex: none">${ico('search', t.icon)}${kbd(t, ['shift', 'cmd', 'P'])}</button>`;
}

function topbar(t, o) {
  const left = o.launchpad
    ? ''
    : `${projectButton(t, o.project)}<div style="display: flex; align-items: center; gap: 4px; margin-left: 10px">${o.tabs.map((s) => tab(t, s)).join('')}${iconButton(t, 'plus', 'New session')}</div>`;
  return `<div style="position: absolute; left: 0; top: 0; right: 0; height: 52px; box-sizing: border-box; display: flex; align-items: center; padding: 0 12px 0 20px">${lights()}${left}<div style="flex: 1"></div><div style="display: flex; align-items: center; gap: 4px">${(o.right || []).join('')}</div></div>`;
}

// ---------- terminal ----------
const CELL = 22; // line height of the 14 px terminal face
function seg(t, s) {
  if (typeof s === 'string') return nb(s);
  const [text, k] = s;
  const c = t.term;
  const st = {
    dim: `color: ${c.dim}`, bold: 'font-weight: 700', blue: `color: ${c.blue}`, green: `color: ${c.green}`,
    red: `color: ${c.red}`, yellow: `color: ${c.yellow}`, magenta: `color: ${c.magenta}`, cyan: `color: ${c.cyan}`,
    redb: `color: ${c.red}; font-weight: 700`, greenb: `color: ${c.green}; font-weight: 700`,
  }[k];
  return `<span style="${st}">${nb(text)}</span>`;
}
// The canvas drops a text node that holds nothing but spaces, so a gap between two
// coloured runs is folded into the run that follows it, where it leads real text.
function fold(segs) {
  const out = [];
  let lead = '';
  for (const s of segs) {
    if (typeof s === 'string' && s.trim() === '') { lead += s; continue; }
    out.push(lead ? (typeof s === 'string' ? lead + s : [lead + s[0], s[1]]) : s);
    lead = '';
  }
  return out;
}
function ln(t, indent, ...segs) {
  return `<div style="height: ${CELL}px; white-space: nowrap; padding-left: ${indent}ch">${fold(segs).map((s) => seg(t, s)).join('')}</div>`;
}
function lnBg(t, kind, indent, ...segs) {
  const bg = kind === 'add' ? t.term.add : t.term.del;
  return `<div style="height: ${CELL}px; white-space: nowrap; margin: 0 -8px; padding: 0 8px 0 calc(8px + ${indent}ch); border-radius: 4px; background: ${bg}">${fold(segs).map((s) => seg(t, s)).join('')}</div>`;
}
const blank = () => `<div style="height: ${CELL}px"></div>`;
function wrapText(text, width) {
  const out = []; let cur = '';
  for (const w of text.split(' ')) {
    if (cur && (cur.length + 1 + w.length) > width) { out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) out.push(cur);
  return out;
}
// bullet paragraph: first line carries the bullet, the rest hang under the text
function para(t, cols, bullet, text, kind) {
  const lines = wrapText(text, cols - 2);
  return lines.map((l, i) => (i === 0 ? ln(t, 0, bullet, ' ', kind ? [l, kind] : l) : ln(t, 2, kind ? [l, kind] : l))).join('');
}
function caret(t, focused = true) {
  return focused
    ? `<span class="zg-m" style="display: inline-block; width: 1ch; height: 18px; background: ${t.term.caret}; border-radius: 1px; animation: zg-blink 1.2s steps(1) infinite"></span>`
    : `<span style="display: inline-block; width: 1ch; height: 18px; box-sizing: border-box; border: 1px solid ${t.term.dim}; border-radius: 1px"></span>`;
}
function inputBox(t, o = {}) {
  return `<div style="margin: 11px 0; height: 44px; box-sizing: border-box; border: 1px solid ${t.term.rule}; border-radius: 8px; display: flex; align-items: center; padding: 0 1ch"><span style="color: ${t.term.dim}">&gt;</span><span style="display: inline-block; width: 1ch"></span>${o.placeholder ? `<span style="color: ${t.term.dim}">${nb(o.placeholder)}</span>` : caret(t, o.focused !== false)}</div>`;
}

// Side padding is 24 px. When a sheet cannot hold 80 columns at that padding the padding
// gives way first, down to 12 px, so the column count never rises as a sheet narrows and two
// sheets side by side on a 1440 px window keep 80 columns each.
const CW = 8.4; // advance of JetBrains Mono at 14 px; a real grid rounds this to device pixels
const padX = (sheetW) => Math.max(12, Math.min(24, Math.floor((sheetW - 80 * CW) / 2)));
function sheet(t, o) {
  // rest: an unfocused split settles into the canvas (no lift) and keeps full text contrast.
  // bottom: the view is scrolled to the end, as a live terminal is; only whole rows show.
  const y = o.y == null ? 52 : o.y, h = o.h == null ? 840 : o.h;
  const rows = Math.floor((h - 40) / CELL);
  const padTop = h - 20 - rows * CELL;
  const bg = o.rest ? t.term.rest : t.term.bg;
  const lift = o.rest ? `0 0 0 1px ${t.line}` : `0 0 0 1px ${t.line}, ${t.shadowSheet}`;
  return `<div style="position: absolute; left: ${o.x}px; top: ${y}px; width: ${o.w}px; height: ${h}px; box-sizing: border-box; background: ${bg}; border-radius: 14px; box-shadow: ${lift}; padding: ${padTop}px ${padX(o.w)}px 20px; overflow: hidden"><div style="height: ${rows * CELL}px; overflow: hidden; font-family: ${MONO}; font-size: 14px; line-height: ${CELL}px; color: ${t.term.fg}; display: flex; flex-direction: column; justify-content: ${o.bottom ? 'flex-end' : 'flex-start'}">${o.inner}</div></div>`;
}
const colsFor = (sheetW) => Math.floor((sheetW - 2 * padX(sheetW)) / CW + 1e-6);
const rowsFor = (sheetH) => Math.floor((sheetH - 40) / CELL);

// Claude Code session. variant: 'working' | 'permission'
function claudeBody(t, cols, variant, o = {}) {
  const b = (k) => ['●', k];
  let h = '';
  h += para(t, cols, ['>', 'dim'], 'The retry test for the webhook queue is flaky on CI. Find out why and fix it.');
  h += blank();
  h += para(t, cols, '●', 'I\'ll run the test a few times to reproduce it, then read the retry path.');
  h += blank();
  h += ln(t, 0, b('green'), ' ', ['Bash', 'bold'], '(pnpm vitest run src/queue/retry.test.ts)');
  h += ln(t, 2, ['└ ', 'dim'], ['PASS', 'greenb'], ['  retries with backoff', 'dim']);
  h += ln(t, 4, ['FAIL', 'redb'], ['  gives up after max attempts', 'dim']);
  h += ln(t, 4, ['Tests  ', 'dim'], ['1 failed', 'red'], [', 5 passed (6)', 'dim']);
  h += blank();
  h += ln(t, 0, b('green'), ' ', ['Read', 'bold'], '(src/queue/retry.ts)');
  h += ln(t, 2, ['└ Read 142 lines', 'dim']);
  h += blank();
  h += para(t, cols, '●', 'The failure is a race. scheduleRetry() reads attempt before the previous timer callback has written it back, so two quick failures can both see attempt 2. I\'ll increment before scheduling.');
  h += blank();
  h += ln(t, 0, b('green'), ' ', ['Update', 'bold'], '(src/queue/retry.ts)');
  h += ln(t, 2, ['└ Updated with 3 additions and 1 removal', 'dim']);
  h += lnBg(t, 'del', 4, ['41 ', 'dim'], ['-', 'red'], '   const delay = backoff(job.attempt);');
  h += lnBg(t, 'add', 4, ['41 ', 'dim'], ['+', 'green'], '   job.attempt += 1;');
  h += lnBg(t, 'add', 4, ['42 ', 'dim'], ['+', 'green'], '   const delay = backoff(job.attempt);');
  h += lnBg(t, 'add', 4, ['43 ', 'dim'], ['+', 'green'], '   await store.save(job);');
  h += blank();
  if (variant === 'working') {
    h += ln(t, 0, b('blue'), ' ', ['Bash', 'bold'], '(pnpm vitest run src/queue/retry.test.ts)');
    h += ln(t, 2, ['└ Running…', 'dim']);
    h += blank();
    h += ln(t, 0, ['*', 'blue'], ' Running the tests again… ', ['(18s, esc to interrupt)', 'dim']);
    h += inputBox(t, { focused: o.focused !== false });
    h += ln(t, 2, ['? for shortcuts', 'dim']);
  } else {
    // Claude Code's own permission prompt, drawn by Claude Code inside the terminal.
    h += ln(t, 0, b('blue'), ' ', ['Bash', 'bold'], '(pnpm vitest run src/queue/retry.test.ts)');
    h += `<div style="margin: 11px 0; box-sizing: border-box; border: 1px solid ${t.term.rule}; border-radius: 8px; padding: 0 1ch; display: flex; flex-direction: column">`;
    h += `<div style="height: 11px"></div>`;
    h += ln(t, 0, ['Bash command', 'bold']);
    h += blank();
    h += ln(t, 2, 'pnpm vitest run src/queue/retry.test.ts');
    h += ln(t, 2, ['Run the retry tests again', 'dim']);
    h += blank();
    h += ln(t, 0, 'Do you want to proceed?');
    h += ln(t, 0, ['> 1. Yes', 'blue']);
    h += para(t, cols - 4, ' ', '2. Yes, and don\'t ask again for pnpm vitest commands in this project').replace(/padding-left: 0ch/, 'padding-left: 0ch');
    h += ln(t, 2, '3. No, and tell Claude what to do differently ', ['(esc)', 'dim']);
    h += `<div style="height: 11px"></div>`;
    h += `</div>`;
  }
  return h;
}

// Codex session, finished and waiting for the next instruction.
function codexBody(t, cols, o = {}) {
  let h = '';
  h += para(t, cols, ['>', 'dim'], 'Add a --json flag to the export command and cover it with a test.');
  h += blank();
  h += para(t, cols, '•', 'I\'ll look at how the export command builds its output first.');
  h += blank();
  h += ln(t, 0, ['•', 'green'], ' ', ['Explored', 'bold']);
  h += ln(t, 2, ['└ Read src/cli/export.ts', 'dim']);
  h += ln(t, 4, ['Search "format" in src/cli', 'dim']);
  h += blank();
  h += ln(t, 0, ['•', 'green'], ' ', ['Edited', 'bold'], ' src/cli/export.ts ', ['(+18 -2)', 'dim']);
  h += lnBg(t, 'add', 4, ['24 ', 'dim'], ['+', 'green'], '   .option("--json", "print one object per record")');
  h += lnBg(t, 'del', 4, ['61 ', 'dim'], ['-', 'red'], '   printTable(records);');
  h += lnBg(t, 'add', 4, ['61 ', 'dim'], ['+', 'green'], '   if (opts.json) printJson(records);');
  h += lnBg(t, 'add', 4, ['62 ', 'dim'], ['+', 'green'], '   else printTable(records);');
  h += blank();
  h += ln(t, 0, ['•', 'green'], ' ', ['Ran', 'bold'], ' pnpm vitest run src/cli/export.test.ts');
  h += ln(t, 2, ['└ Tests  ', 'dim'], ['4 passed', 'green'], [' (4)', 'dim']);
  h += blank();
  h += para(t, cols, '•', 'Added --json to export. It prints one object per record and skips the table header. The new test covers both modes.');
  h += blank();
  h += inputBox(t, { focused: o.focused === true, placeholder: o.focused === true ? null : 'Ask Codex to do anything' });
  return h;
}

module.exports = {
  UI, MONO, LIGHT, DARK, esc, nb, r1, r2, rng, ico, kbd, presence, mark, page, setFormat, lights, topbar, tab, iconButton,
  stageToggle, paletteButton, projectButton, sheet, colsFor, rowsFor, claudeBody, codexBody, ln, lnBg, blank, para, inputBox, caret, CELL,
};
