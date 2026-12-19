// Icons, key caps, the presence glyph and the brand mark, drawn as in design/prototype/lib.js.
// Colours come from CSS (currentColor), so a change of appearance needs no redraw.

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const ICONS = {
  chevron: '<path d="M4.5 6.5 8 10l3.5-3.5"/>',
  plus: '<path d="M8 3.5v9M3.5 8h9"/>',
  search: '<circle cx="7" cy="7" r="4.25"/><path d="M10.2 10.2 13 13"/>',
  stage: '<rect x="2" y="3" width="12" height="10" rx="2.5"/><path d="M9.75 3.4v9.2"/>',
  float: '<rect x="2" y="3" width="12" height="10" rx="2.5"/><rect x="8" y="7.6" width="4" height="3.4" rx="1" fill="currentColor" stroke="none"/>',
  dock: '<rect x="2" y="3" width="12" height="10" rx="2.5"/><path d="M9.75 3.4v9.2M5 8h2.5M6.4 6.6 7.8 8 6.4 9.4"/>',
  close: '<path d="m4.25 4.25 7.5 7.5M11.75 4.25l-7.5 7.5"/>',
  hide: '<path d="M6 4.5 9.5 8 6 11.5"/><path d="M12.25 3.75v8.5"/>',
  play: '<path d="M5.4 3.6v8.8L12.4 8z" fill="currentColor" stroke-width="1"/>',
  pause: '<rect x="4.2" y="3.5" width="2.6" height="9" rx="0.9" fill="currentColor" stroke="none"/><rect x="9.2" y="3.5" width="2.6" height="9" rx="0.9" fill="currentColor" stroke="none"/>',
  volume: '<path d="M2.75 6.4h2.1L8 3.9v8.2L4.85 9.6h-2.1z"/><path d="M10.4 6.1a2.8 2.8 0 0 1 0 3.8M12.1 4.4a5.2 5.2 0 0 1 0 7.2"/>',
  muted: '<path d="M2.75 6.4h2.1L8 3.9v8.2L4.85 9.6h-2.1z"/><path d="m10.5 6.2 3.2 3.6M13.7 6.2l-3.2 3.6"/>',
  folder: '<path d="M2.5 5A1.5 1.5 0 0 1 4 3.5h2.3l1.4 1.6H12A1.5 1.5 0 0 1 13.5 6.6v4.9A1.5 1.5 0 0 1 12 13H4a1.5 1.5 0 0 1-1.5-1.5z"/>',
  sliders: '<path d="M2.75 5h5.5M12 5h1.25M2.75 11h1.5M8 11h5.25"/><circle cx="10" cy="5" r="1.6"/><circle cx="6" cy="11" r="1.6"/>',
  split: '<rect x="2" y="3" width="5" height="10" rx="1.75"/><rect x="9" y="3" width="5" height="10" rx="1.75"/>',
  splitDown: '<rect x="3" y="2" width="10" height="5" rx="1.75"/><rect x="3" y="9" width="10" height="5" rx="1.75"/>',
  external: '<path d="M6.5 3.75H4.25a1.5 1.5 0 0 0-1.5 1.5v6.5a1.5 1.5 0 0 0 1.5 1.5h6.5a1.5 1.5 0 0 0 1.5-1.5V9.5"/><path d="M9.25 2.75h4v4M13.25 2.75 7.75 8.25"/>',
  prompt: '<path d="m3.25 4.75 3.25 3.25-3.25 3.25M8.25 11.25h4.5"/>',
  check: '<path d="m3.5 8.4 2.9 2.9 6.1-6.8"/>',
  window: '<rect x="2" y="3" width="12" height="10" rx="2.5"/><path d="M2.3 6.25h11.4"/>',
  sun: '<circle cx="8" cy="8" r="2.6"/><path d="M8 2v1.4M8 12.6V14M2 8h1.4M12.6 8H14M3.75 3.75l1 1M11.25 11.25l1 1M12.25 3.75l-1 1M4.75 11.25l-1 1"/>',
  moon: '<path d="M13 9.4A5.4 5.4 0 0 1 6.6 3 5.4 5.4 0 1 0 13 9.4z"/>',
  more: '<circle cx="3.6" cy="8" r="1.1" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="1.1" fill="currentColor" stroke="none"/><circle cx="12.4" cy="8" r="1.1" fill="currentColor" stroke="none"/>',
  focus: '<circle cx="8" cy="8" r="5.25"/><circle cx="8" cy="8" r="1.6"/>',
  back: '<path d="M12.5 8h-9M7 4.5 3.5 8 7 11.5"/>',
  forward: '<path d="M3.5 8h9M9 4.5 12.5 8 9 11.5"/>',
  reload: '<path d="M12.6 8a4.6 4.6 0 1 1-1.35-3.25M12.75 2.9v2.6h-2.6"/>',
  up: '<path d="M8 12.5v-9M4.5 7 8 3.5 11.5 7"/>',
  down: '<path d="M8 3.5v9M4.5 9 8 12.5 11.5 9"/>',
  clear: '<path d="M3 4.5h10M3 8h6M3 11.5h4"/>',
  restart: '<path d="M3.5 8a4.5 4.5 0 1 0 1.3-3.2M3.5 3v2.4h2.4"/>',
  swap: '<path d="M3 5.25h9.5M10.25 3l2.25 2.25L10.25 7.5M13 10.75H3.5M5.75 8.5 3.5 10.75 5.75 13"/>',
  attach: '<path d="M12.4 7.6 8.1 11.9a2.9 2.9 0 0 1-4.1-4.1l4.6-4.6a1.95 1.95 0 0 1 2.75 2.75L6.8 10.5a1 1 0 0 1-1.4-1.4l3.9-3.9"/>',
  send: '<path d="M8 12.5v-9M4.25 7.25 8 3.5l3.75 3.75"/>',
  stop: '<rect x="4.5" y="4.5" width="7" height="7" rx="1.75" fill="currentColor" stroke="none"/>',
  file: '<path d="M4.5 2.5h4.25l3.25 3.25v6.75a1 1 0 0 1-1 1H4.5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z"/><path d="M8.75 2.75V6H12"/>',
  edit: '<path d="M10.5 3.2a1.55 1.55 0 0 1 2.3 2.1l-6.9 7.2-3.1.8.7-3.1z"/>',
  globe: '<circle cx="8" cy="8" r="5.25"/><path d="M2.9 8h10.2M8 2.75c1.5 1.4 2.3 3.2 2.3 5.25s-.8 3.85-2.3 5.25C6.5 11.85 5.7 10.05 5.7 8S6.5 4.15 8 2.75z"/>',
  person: '<circle cx="8" cy="5.6" r="2.4"/><path d="M3.4 13c.5-2.3 2.3-3.6 4.6-3.6s4.1 1.3 4.6 3.6"/>',
  agents: '<circle cx="8" cy="4.4" r="1.9"/><circle cx="3.9" cy="11.2" r="1.9"/><circle cx="12.1" cy="11.2" r="1.9"/>',
  star: '<path d="m8 2.7 1.55 3.25 3.55.5-2.6 2.45.65 3.5L8 10.7l-3.15 1.7.65-3.5L2.9 6.45l3.55-.5z"/>',
  starOn: '<path d="m8 2.7 1.55 3.25 3.55.5-2.6 2.45.65 3.5L8 10.7l-3.15 1.7.65-3.5L2.9 6.45l3.55-.5z" fill="currentColor"/>',
};

export function ico(name, size = 16, cls = '') {
  return `<svg aria-hidden="true" class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
}

// Key caps use drawn glyphs, so they look the same on every Mac.
const KEYG = {
  cmd: '<path d="M4.4 4.4h3.2v3.2H4.4zM4.4 4.4V3.2a1.2 1.2 0 1 0-1.2 1.2zM7.6 4.4V3.2a1.2 1.2 0 1 1 1.2 1.2zM7.6 7.6v1.2a1.2 1.2 0 1 0 1.2-1.2zM4.4 7.6v1.2a1.2 1.2 0 1 1-1.2-1.2z"/>',
  shift: '<path d="M6 1.9 1.9 6.3h2.2v3.6h3.8V6.3h2.2z"/>',
  return: '<path d="M9.8 2.6v3.6a1.6 1.6 0 0 1-1.6 1.6H2.6M4.8 5.5 2.4 7.8l2.4 2.3"/>',
  up: '<path d="M6 10V2.4M3 5.2l3-3 3 3"/>',
  down: '<path d="M6 2v7.6M3 6.8l3 3 3-3"/>',
  left: '<path d="M10 6H2.4M5.2 3l-3 3 3 3"/>',
  right: '<path d="M2 6h7.6M6.8 3l3 3-3 3"/>',
  alt: '<path d="M1.8 3h2.6l3.4 6.2h2.4M7.4 3h2.8"/>',
  ctrl: '<path d="M3 6.4 6 3.4l3 3"/>',
};
const KEYNAMES = { escape: 'esc', delete: 'delete', tab: 'tab', space: 'space', pageup: 'page up', pagedown: 'page down', home: 'home', end: 'end' };

export function keyGlyph(k) {
  if (KEYG[k]) return `<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round">${KEYG[k]}</svg>`;
  return `<span>${esc(KEYNAMES[k] || (k.length === 1 ? k.toUpperCase() : k))}</span>`;
}

/// A key cap for a list of keys: ['shift', 'cmd', 'p']. `inv` sits on an ink capsule.
export function kbd(keys, inv = false) {
  if (!keys || !keys.length) return '';
  const label = keys.map((k) => ({ cmd: 'Command', shift: 'Shift', alt: 'Option', ctrl: 'Control', return: 'Return' }[k] || k)).join(' ');
  return `<span class="kbd${inv ? ' inv' : ''}" aria-label="${esc(label)}">${keys.map(keyGlyph).join('')}</span>`;
}

// One shape carries the brand and every session's state: idle = a ring, working = a satellite
// travelling the ring, finished = the ring with a centre, needs you = a full disc.
export const PRESENCE_LABEL = { idle: 'idle', working: 'working', done: 'finished', needs: 'needs you' };

export function presence(state, o = {}) {
  const size = o.size || 16;
  let inner = '';
  if (state === 'working') {
    // Glyphs are drawn again whenever their bar is. The arc takes up its turn where the clock
    // says it is, so a new drawing carries on from the last instead of starting over.
    const turn = Math.round(performance.now() % 2200);
    const c = o.color || 'var(--signal)';
    const svg = (cls, body) => `<svg${cls} width="${size}" height="${size}" viewBox="0 0 16 16" fill="none">${body}</svg>`;
    // The arc is a layer of its own that only turns, so the compositor can turn it: nothing is
    // painted again while it does (measured: a turning group inside one drawing cost a sixth
    // of a core).
    return `<span aria-hidden="true" class="presence work" style="width:${size}px;height:${size}px">`
      + svg('', '<circle cx="8" cy="8" r="5.25" stroke="var(--line2)" stroke-width="1.5"/>')
      + `<span class="spin" style="animation-delay:-${turn}ms">`
      + svg('', `<path d="M8 2.75A5.25 5.25 0 0 1 12.93 9.8" stroke="${c}" stroke-width="1.75" stroke-linecap="round"/><circle cx="12.93" cy="9.8" r="1.7" fill="${c}"/>`)
      + '</span></span>';
  } else if (state === 'done') {
    const c = o.color || 'var(--ok)';
    inner = `<circle cx="8" cy="8" r="5.25" stroke="${c}" stroke-width="1.5"/><circle cx="8" cy="8" r="2" fill="${c}"/>`;
  } else if (state === 'needs') {
    inner = `<circle cx="8" cy="8" r="5.75" fill="${o.color || 'currentColor'}"/>`;
  } else {
    inner = `<circle cx="8" cy="8" r="5.25" stroke="${o.color || 'var(--icon)'}" stroke-width="1.5"/>`;
  }
  return `<svg aria-hidden="true" class="presence" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none">${inner}</svg>`;
}

// The brand mark: the sleeping cat from design/brand/Okkutsu-Final. Its toolbar drawing, with
// wider eye and paw spacing, is for widths up to 32 px; the full drawing above that. Colours
// come from --cat-* so the dark appearance gets the package's dark variant.
const CAT_FILLS = ['--cat-blue', '--cat-mint', '--cat-yellow', '--cat-orange', '--cat-body', '--cat-eye'];
const CAT = {
  toolbar: { box: [65, 237, 532, 334], d: [
    'M88.8 506.6C80.7 488.9 76.7 469.6 76.7 449.6C76.7 340.8 177.9 248.4 288.2 248.4C353.8 248.4 412.6 278.7 452.8 327.5L443 357L164 529L103 526Z',
    'M107.5 539.5Q96.8 523.8 88.8 506.6C86.3 384 183 285.7 301.7 285.7C355.8 285.7 401.9 306.1 441.4 338.6L411 395L149 543Z',
    'M117.5 534V524C117.5 411.4 207.8 324.4 314 324.4C355.8 324.4 393.9 337.2 425.5 359.1L398 420L173 536Z',
    'M153.1 523.5C163.1 439.3 234.5 371.8 320 371.8C349.7 371.8 377.3 379.8 402.9 394.2L383 459L195 539Z',
    'M107.5 539.5C111.8 525.3 128.6 517.3 152.9 519L205.6 522.8C220.6 463 266 423.6 321.2 423.6C337.6 423.6 354.6 427 373.2 434.8C400 370 443 329 479 279L512 357L578 319L573 408C597 440 596 481 564 515C541 507 512 508 481 524C459 504 401 502 350 527C395 520 430 522 449 530C469 539 466 569.2 442 569.2H163.3C138.7 569.2 116.4 559.2 107.5 539.5ZM478 569.2C484 561 486 550 483 543C504 529 535 525 555 530C580 537 577 569.2 547.1 569.2Z',
    'M450 453C442 439 461 427 471 439C482 453 499 459 518 452C536 446 545 472 527 479C502 489 466 481 450 453Z',
  ] },
  full: { box: [69, 245, 525, 328], d: [
    'M88.8 506.6C80.7 488.9 76.7 469.6 76.7 449.6C76.7 340.8 177.9 248.4 288.2 248.4C353.8 248.4 412.6 278.7 452.8 327.5L443 357L164 529L103 526Z',
    'M107.5 539.5Q96.8 523.8 88.8 506.6C86.3 384 183 285.7 301.7 285.7C355.8 285.7 401.9 306.1 441.4 338.6L411 395L149 543Z',
    'M117.5 534V524C117.5 411.4 207.8 324.4 314 324.4C355.8 324.4 393.9 337.2 425.5 359.1L398 420L173 536Z',
    'M153.1 523.5C163.1 439.3 234.5 371.8 320 371.8C349.7 371.8 377.3 379.8 402.9 394.2L383 459L195 539Z',
    'M107.5 539.5C111.8 525.3 128.6 517.3 152.9 519L205.6 522.8C220.6 463 266 423.6 321.2 423.6C337.6 423.6 354.6 427 373.2 434.8C402 372.5 441.1 332.8 479.8 286.8L510.7 362L572.8 325.6L569.5 409.3C593 438 592.7 477.7 561 510.6C539.3 500.8 509.9 506 485.4 524.5C470.7 505.7 402.2 498 346.5 521.8C386.3 509.9 438.3 512.7 466.1 522.2C493 531.7 486.6 569.2 459.1 569.2H163.3C138.7 569.2 116.4 559.2 107.5 539.5ZM482.7 569.2C493.7 558.6 495.2 541.7 488.5 529.5C510.6 513.7 544.7 509.5 561 522C582.3 538.2 573.3 569.2 547.1 569.2Z',
    'M466 455.2C461.1 448.1 471.5 442.1 476 448.7C484.4 461.3 501.8 468 517.3 463C525.7 460.3 529 472.7 520.9 475.5C500.3 482.6 476.9 473.4 466 455.2Z',
  ] },
};

/// `height` in points; the width follows the drawing.
export function mark(height = 18) {
  const toolbarW = Math.round(height * CAT.toolbar.box[2] / CAT.toolbar.box[3]);
  const art = toolbarW <= 32 ? CAT.toolbar : CAT.full;
  const w = Math.round(height * art.box[2] / art.box[3]);
  const paths = art.d.map((d, i) => `<path fill="var(${CAT_FILLS[i]})" d="${d}"/>`).join('');
  return `<svg aria-hidden="true" class="mark" width="${w}" height="${height}" viewBox="${art.box.join(' ')}">${paths}</svg>`;
}
