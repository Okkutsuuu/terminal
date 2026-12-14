// Small DOM helpers and the overlay manager: palette, Settings, menus and dialogs appear one at a
// time over a veil, and focus returns to where it was when they close.
import { fadeAway } from './motion.js';

/// h('button.row.sel', { onclick, 'aria-label': 'x' }, child, 'text', ...)
export function h(sel, props, ...children) {
  const [tag, ...classes] = sel.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'class') el.className += ' ' + v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/// Parse a trusted HTML snippet (icons, key caps) into nodes.
export function frag(html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  return t.content;
}

export function px(el, r) {
  Object.assign(el.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
}

export class Overlays {
  constructor(root, { onOpen, onClose }) {
    this.root = root;
    this.current = null;
    this.onOpen = onOpen;
    this.onClose = onClose;
    document.addEventListener('keydown', (e) => this.key(e), true);
  }

  get open() { return !!this.current; }
  get kind() { return this.current && this.current.kind; }

  /// build(close) returns the panel element. Options: kind, onClose, at (menus: {x, y, align}).
  show(kind, build, opts = {}) {
    this.close(true);
    const returnFocus = document.activeElement;
    const veil = document.createElement('div');
    veil.className = 'veil';
    veil.setAttribute('aria-hidden', 'true');
    veil.addEventListener('mousedown', (e) => { e.preventDefault(); this.close(); });
    const panel = build(() => this.close());
    panel.addEventListener('mousedown', (e) => e.stopPropagation());
    this.root.append(veil, panel);
    if (opts.at) this.place(panel, opts.at);
    this.current = { kind, veil, panel, returnFocus, onClose: opts.onClose, menu: !!opts.menu };
    this.onOpen(kind);
    const first = panel.querySelector('[autofocus]') || (opts.menu ? panel.querySelector('.row:not([aria-disabled="true"])') : null);
    (first || panel).focus({ preventScroll: true });
    return panel;
  }

  place(panel, at) {
    const W = innerWidth, H = innerHeight;
    // Its size as it will stand: while it arrives it is drawn a little smaller.
    const r = { width: panel.offsetWidth, height: panel.offsetHeight };
    let x = at.align === 'right' ? at.x - r.width : at.x;
    let y = at.y;
    x = Math.max(8, Math.min(x, W - r.width - 8));
    if (y + r.height > H - 8) y = Math.max(8, (at.above ?? at.y) - r.height - 8);
    panel.style.left = x + 'px';
    panel.style.top = y + 'px';
    // It grows out of the corner it hangs from.
    panel.style.transformOrigin = `${at.align === 'right' ? 'right' : 'left'} ${y < at.y ? 'bottom' : 'top'}`;
  }

  close(replacing = false) {
    const c = this.current;
    if (!c) return;
    this.current = null;
    // It is out of the page at once. Unless another overlay takes its place, it fades where it
    // stood (motion.js), out of reach of keys, pointer and scripts.
    if (replacing) { c.veil.remove(); c.panel.remove(); } else fadeAway(c.veil, c.panel);
    if (c.onClose) c.onClose();
    if (!replacing) {
      this.onClose(c.kind);
      if (c.returnFocus && document.contains(c.returnFocus)) c.returnFocus.focus({ preventScroll: true });
    }
  }

  key(e) {
    const c = this.current;
    if (!c) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); return; }
    if (c.menu && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const rows = [...c.panel.querySelectorAll('.row:not([aria-disabled="true"])')];
      if (!rows.length) return;
      const i = rows.indexOf(document.activeElement);
      const n = e.key === 'ArrowDown' ? (i + 1) % rows.length : (i <= 0 ? rows.length - 1 : i - 1);
      rows[n].focus();
      e.preventDefault();
    }
  }
}

/// A menu of rows: [{ head }, { sep }, { label, detail, lead (html), keys (html), run, disabled }]
export function menu(items, close) {
  const el = h('div.menu', { role: 'menu', tabindex: '-1' });
  for (const it of items) {
    if (it.head) { el.append(h('div.head', {}, it.head)); continue; }
    if (it.sep) { el.append(h('div.sep', { role: 'separator' })); continue; }
    const row = h('button.row', {
      role: 'menuitem', 'aria-disabled': it.disabled ? 'true' : null,
      onclick: () => { if (it.disabled) return; close(); it.run(); },
    });
    row.append(h('span.lead', { html: it.lead || '' }), h('span.label', {}, it.label));
    if (it.detail) row.append(h('span.detail', {}, it.detail));
    if (it.keys) row.append(frag(it.keys));
    el.append(row);
  }
  return el;
}
