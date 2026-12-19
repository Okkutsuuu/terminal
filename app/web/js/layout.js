// Layout rules from DESIGN.md section 6, as pure functions so they can be tested without a window.

export const BAR = 52;          // top bar height
export const INSET = 0;         // sheets from the window edge: they fill the window under the bar
export const GAP = 1;           // between sheets: the hairline that divides them
export const STAGE_GAP = 20;    // sheet to Stage column; the hairline between them is at the sheet's edge
export const STAGE_EDGE = 20;   // Stage column to the window edge
// The Stage's column, top to bottom: its head (two rows of 32: what is showing, then back,
// forward, reload and the address), the media, the caption and the controls. It stands on the
// page itself, this far under the bar and above the window's foot.
export const STAGE_PAD = 16;
export const STACK = { head: 72, gap: 12, caption: 44, controls: 40, top: BAR + STAGE_PAD, bottom: INSET + STAGE_PAD };
export const MEDIA_MIN = { landscape: { w: 400, h: 225 }, vertical: { w: 270, h: 360 } };

/// Padding and grid for a sheet. Side padding is 24 and gives way to 12 when the sheet cannot
/// hold 80 columns, so the column count never rises as a sheet narrows. 20 below, whole rows,
/// the rest above.
export function sheetGrid(w, h, cell) {
  const padX = Math.max(12, Math.min(24, Math.floor((w - 80 * cell.w) / 2)));
  const cols = Math.max(2, Math.floor((w - 2 * padX) / cell.w + 1e-6));
  const rows = Math.max(1, Math.floor((h - 40) / cell.h));
  const padTop = Math.max(0, h - 20 - rows * cell.h);
  return { padX, padTop, padBottom: 20, cols, rows };
}

/// The narrowest sheet that holds `cols` columns at the smallest padding.
export const sheetWidthFor = (cols, cell) => Math.ceil(cols * cell.w + 24);

// ---------- split tree: leaf {t:'leaf', id} or split {t:'split', dir:'row'|'col', a, b, ratio} ----------

export const leaf = (id) => ({ t: 'leaf', id });
export const split = (dir, a, b, ratio = 0.5) => ({ t: 'split', dir, a, b, ratio });

export function leaves(n) {
  if (!n) return [];
  return n.t === 'leaf' ? [n.id] : [...leaves(n.a), ...leaves(n.b)];
}

export function splitLeaf(n, target, id, dir) {
  if (!n) return leaf(id);
  if (n.t === 'leaf') return n.id === target ? split(dir, n, leaf(id)) : n;
  return { ...n, a: splitLeaf(n.a, target, id, dir), b: splitLeaf(n.b, target, id, dir) };
}

export function removeLeaf(n, id) {
  if (!n) return null;
  if (n.t === 'leaf') return n.id === id ? null : n;
  const a = removeLeaf(n.a, id), b = removeLeaf(n.b, id);
  if (!a) return b;
  if (!b) return a;
  return { ...n, a, b };
}

export function replaceLeaf(n, old, id) {
  if (!n) return n;
  if (n.t === 'leaf') return n.id === old ? leaf(id) : n;
  return { ...n, a: replaceLeaf(n.a, old, id), b: replaceLeaf(n.b, old, id) };
}

export function nodeAt(n, path) {
  return path.reduce((m, k) => (m && m.t === 'split' ? m[k] : null), n);
}

export function updateAt(n, path, fn) {
  if (!path.length) return fn(n);
  const [k, ...rest] = path;
  return { ...n, [k]: updateAt(n[k], rest, fn) };
}

export const setRatioAt = (n, path, ratio) => updateAt(n, path, (m) => ({ ...m, ratio: Math.min(0.9, Math.max(0.1, ratio)) }));
export const evenAt = (n, path) => updateAt(n, path, (m) => ({ ...m, ratio: 0.5 }));

/// Rectangles for every sheet, and the gaps between them (which can be dragged).
export function layoutTree(n, r, gap = GAP, path = [], out = { sheets: [], dividers: [] }) {
  if (!n) return out;
  if (n.t === 'leaf') { out.sheets.push({ id: n.id, x: r.x, y: r.y, w: r.w, h: r.h }); return out; }
  if (n.dir === 'row') {
    const aw = Math.round((r.w - gap) * n.ratio);
    layoutTree(n.a, { x: r.x, y: r.y, w: aw, h: r.h }, gap, [...path, 'a'], out);
    layoutTree(n.b, { x: r.x + aw + gap, y: r.y, w: r.w - aw - gap, h: r.h }, gap, [...path, 'b'], out);
    out.dividers.push({ path, dir: 'row', x: r.x + aw, y: r.y, w: gap, h: r.h, parent: r });
  } else {
    const ah = Math.round((r.h - gap) * n.ratio);
    layoutTree(n.a, { x: r.x, y: r.y, w: r.w, h: ah }, gap, [...path, 'a'], out);
    layoutTree(n.b, { x: r.x, y: r.y + ah + gap, w: r.w, h: r.h - ah - gap }, gap, [...path, 'b'], out);
    out.dividers.push({ path, dir: 'col', x: r.x, y: r.y + ah, w: r.w, h: gap, parent: r });
  }
  return out;
}

/// Width the tree needs for every sheet to hold `leafW`.
export function minWidth(n, leafW, gap = GAP) {
  if (!n) return 0;
  if (n.t === 'leaf') return leafW;
  const a = minWidth(n.a, leafW, gap), b = minWidth(n.b, leafW, gap);
  return n.dir === 'row' ? a + gap + b : Math.max(a, b);
}

/// The sheet next to `fromId` in a direction, by geometry.
export function neighbor(sheets, fromId, dir) {
  const s = sheets.find((x) => x.id === fromId);
  if (!s) return null;
  const cx = s.x + s.w / 2, cy = s.y + s.h / 2;
  let best = null, bestD = Infinity;
  for (const o of sheets) {
    if (o.id === fromId) continue;
    const ox = o.x + o.w / 2, oy = o.y + o.h / 2;
    const ok = { left: o.x + o.w <= s.x + 1, right: o.x >= s.x + s.w - 1, up: o.y + o.h <= s.y + 1, down: o.y >= s.y + s.h - 1 }[dir];
    if (!ok) continue;
    const d = Math.hypot(ox - cx, oy - cy);
    if (d < bestD) { bestD = d; best = o.id; }
  }
  return best;
}

// ---------- the Stage ----------

/// Where the sheets and the docked Stage go, or that the Stage has to float.
/// The 80-column rule: Okkutsu never takes space for itself that would leave a sheet with fewer
/// than `minCols` columns (0 turns the rule off). The media keeps at least its minimum size.
export function stageLayout({ W, H, side = 'right', width, shape = 'landscape', minCols = 80, tree, cell }) {
  const min = MEDIA_MIN[shape] || MEDIA_MIN.landscape;
  const mediaH = H - STACK.top - STACK.bottom - STACK.head - STACK.caption - STACK.controls - 3 * STACK.gap;
  const need = minCols > 0 ? minWidth(tree || leaf(0), sheetWidthFor(minCols, cell)) : 240;
  const maxW = Math.min(Math.floor(W / 2), W - INSET - STAGE_GAP - STAGE_EDGE - need);
  const w = Math.max(min.w, Math.min(width, maxW));
  if (w > maxW || mediaH < min.h) return { docked: false, maxW };
  const colX = side === 'right' ? W - STAGE_EDGE - w : STAGE_EDGE;
  const sheets = side === 'right'
    ? { x: INSET, y: BAR, w: colX - STAGE_GAP - INSET, h: H - BAR - INSET }
    : { x: colX + w + STAGE_GAP, y: BAR, w: W - INSET - (colX + w + STAGE_GAP), h: H - BAR - INSET };
  const top = STACK.top;
  const media = { x: colX, y: top + STACK.head + STACK.gap, w, h: mediaH };
  return { docked: true, width: w, maxW, minW: min.w, sheets, column: { x: colX, y: top, w, h: H - top - STACK.bottom }, media };
}

export const fullSheets = (W, H) => ({ x: INSET, y: BAR, w: W - 2 * INSET, h: H - BAR - INSET });

// ---------- tabs ----------

/// Which tabs fold into "N more", from the right. Kept tabs (the focused one and any notice)
/// never fold. Returns the indices that fold.
export function foldTabs(widths, available, keep, moreW = 96, gap = 4) {
  const total = (list) => list.reduce((s, i) => s + widths[i] + gap, 0);
  let shown = widths.map((_, i) => i);
  if (total(shown) <= available) return [];
  const folded = [];
  for (let i = widths.length - 1; i >= 0 && total(shown) + moreW > available; i--) {
    if (keep.has(i)) continue;
    shown = shown.filter((x) => x !== i);
    folded.unshift(i);
  }
  return folded;
}

/// The most urgent state among folded sessions: needs you, finished, working, idle.
export function mostUrgent(states) {
  for (const s of ['needs', 'done', 'working']) if (states.includes(s)) return s;
  return 'idle';
}
