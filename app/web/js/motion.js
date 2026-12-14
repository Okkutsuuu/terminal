// Orbital Motion outside the orbit (DESIGN.md 12): the few helpers that let things arrive, change
// and leave. The rules they keep: nothing waits for an animation (what arrives is usable from its
// first frame, what leaves is out of reach at once), a later drawing of the same thing carries
// its animation on instead of starting it over, and under reduced motion none of it happens.

/// Motion is off under reduced motion and while the window is not in front.
export const still = () => { const d = document.documentElement.dataset; return d.motion === 'reduced' || d.active === 'false'; };

// ---------- leaving ----------
// What was closed fades for a moment in a place no script, key or pointer can reach: a closed
// tree of its own, with the same style sheet. A panel that is going must never be found by
// `querySelector`, focused, or pressed, and its buttons still have their handlers.
let ghosts = null, styled = false;

export function prepareLeaving(parent) {
  const host = document.createElement('div');
  host.className = 'ghosts';
  host.setAttribute('aria-hidden', 'true');
  host.inert = true;
  const tree = host.attachShadow({ mode: 'closed' });
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('../css/app.css', import.meta.url).href;
  link.addEventListener('load', () => { styled = true; });
  // Rules that hang on the document's own attributes (theme, transparency) cannot see them
  // from in here: this element carries a copy, made as each thing leaves.
  ghosts = document.createElement('div');
  ghosts.className = 'ghost-root';
  tree.append(link, ghosts);
  parent.append(host);
}

/// How many things are on their way out, for the tests.
export const leavingNow = () => (ghosts ? ghosts.querySelectorAll('.leaving').length : 0);

/// Take `els` out of the page now and let them fade where they stood.
export function fadeAway(...els) {
  for (const el of els) {
    if (!el || !el.isConnected) continue;
    if (!ghosts || !styled || still()) { el.remove(); continue; }
    // Moving a node forgets how far it was scrolled; put that back so it does not jump.
    const scrolled = [];
    for (const n of [el, ...el.querySelectorAll('*')]) if (n.scrollTop > 0) scrolled.push([n, n.scrollTop]);
    Object.assign(ghosts.dataset, document.documentElement.dataset);
    ghosts.append(el);
    for (const [n, y] of scrolled) n.scrollTop = y;
    el.classList.add('leaving');
    const gone = () => el.remove();
    el.addEventListener('animationend', (e) => { if (e.target === el) gone(); });
    setTimeout(gone, 400);
  }
}

// ---------- arriving and changing ----------
// The bar, the Stage column and most panels are drawn again from nothing whenever their state
// changes, so an element cannot know by itself that it is new or that it changed. This remembers
// what was last drawn under a key and when that became so.
const seen = new Map();

/// `el` shows `value` under `key`. If that became so less than `ms` ago, it gets class `cls` and
/// `--since-<cls>`, a negative delay that carries its animation on from where it was. The first
/// drawing of a key counts as a change only with `first`. With no element the value is only
/// remembered, for the drawing that comes after it.
export function mark(el, key, value, cls, { first = false, ms = 400 } = {}) {
  const now = performance.now();
  let m = seen.get(key);
  if (!m) { m = { value, at: first ? now : -1e12 }; seen.set(key, m); }
  else if (m.value !== value) { m.value = value; m.at = now; }
  const since = now - m.at;
  if (!el || since >= ms || still()) return false;
  el.classList.add(cls);
  el.style.setProperty(`--since-${cls}`, `${-Math.round(since)}ms`);
  return true;
}

/// Forget every key that starts with `prefix`: what it stood for is gone.
export function forget(prefix) {
  for (const k of seen.keys()) if (k.startsWith(prefix)) seen.delete(k);
}

// ---------- layout ----------
let easing = 0;
/// The next change of layout is one step, not a drag: the sheets and the Stage ease to it.
export function easeLayout(area) {
  if (still()) return;
  area.classList.add('easing');
  clearTimeout(easing);
  easing = setTimeout(() => area.classList.remove('easing'), 280);
}
export const easingNow = (area) => area.classList.contains('easing');

// ---------- appearance ----------
let shifting = 0;
/// Light to dark or back: the window's own colours cross over instead of cutting. Terminal text
/// is left out; it changes at once.
export function shiftAppearance() {
  if (still()) return;
  document.documentElement.dataset.shift = 'on';
  clearTimeout(shifting);
  shifting = setTimeout(() => { delete document.documentElement.dataset.shift; }, 240);
}
