// A small Markdown reader for what agents write in Unified Mode. An agent's words are untrusted:
// they are turned into a short list of plain blocks (parse), and those are drawn with DOM calls
// only (render), never as HTML. A link never navigates; it asks the host to open the person's
// browser, and only for http and https.

const FENCE = /^ {0,3}(```+|~~~+)\s*([\w+#.-]*)\s*$/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const BULLET = /^(\s*)([-*+])\s+(.*)$/;
const NUMBER = /^(\s*)(\d{1,9})[.)]\s+(.*)$/;
const RULE = /^ {0,3}([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^ {0,3}>\s?(.*)$/;
const TABLE = /^\s*\|.*\|\s*$/;

export const safeURL = (u) => /^https?:\/\/[^\s<>"']+$/i.test(u) && u.length <= 2000;

/// Text → blocks:
/// { t: 'p' | 'quote', inl } · { t: 'h', level, inl } · { t: 'code', lang, text } ·
/// { t: 'list', ordered, start, items: [{ level, inl }] } · { t: 'rule' } · { t: 'pre', text }
export function parse(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let para = [];
  const flush = () => { if (para.length) { out.push({ t: 'p', inl: inline(para.join('\n')) }); para = []; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m = FENCE.exec(line);
    if (m) {
      flush();
      const close = m[1][0];
      const body = [];
      i++;
      // A block still being written has no closing line yet: everything so far is its text.
      while (i < lines.length && !(new RegExp(`^ {0,3}${close === '`' ? '`' : '~'}{${m[1].length},}\\s*$`)).test(lines[i])) body.push(lines[i++]);
      out.push({ t: 'code', lang: m[2] || '', text: body.join('\n') });
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    if ((m = HEADING.exec(line))) { flush(); out.push({ t: 'h', level: m[1].length, inl: inline(m[2]) }); continue; }
    if (RULE.test(line)) { flush(); out.push({ t: 'rule' }); continue; }
    if ((m = QUOTE.exec(line))) {
      flush();
      const body = [m[1]];
      while (i + 1 < lines.length && (m = QUOTE.exec(lines[i + 1]))) { body.push(m[1]); i++; }
      out.push({ t: 'quote', inl: inline(body.join('\n')) });
      continue;
    }
    if (TABLE.test(line) && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1])) {
      // A table is kept as written, in the fixed-width face, so its columns still line up.
      flush();
      const body = [line];
      while (i + 1 < lines.length && TABLE.test(lines[i + 1])) body.push(lines[++i]);
      out.push({ t: 'pre', text: body.join('\n') });
      continue;
    }
    const b = BULLET.exec(line), n = b ? null : NUMBER.exec(line);
    if (b || n) {
      flush();
      const ordered = !!n;
      const list = { t: 'list', ordered, start: n ? Number(n[2]) : 1, items: [] };
      const base = (b || n)[1].length;
      let cur = null;
      for (; i < lines.length; i++) {
        const l = lines[i];
        const bb = BULLET.exec(l), nn = bb ? null : NUMBER.exec(l);
        const mm = bb || nn;
        if (mm) {
          cur = { level: Math.min(3, Math.max(0, Math.floor((mm[1].length - base) / 2))), text: mm[3] };
          list.items.push(cur);
        } else if (l.trim() && /^\s+/.test(l) && cur) {
          cur.text += '\n' + l.trim();   // a wrapped line of the same item
        } else break;
      }
      i--;
      for (const it of list.items) { it.inl = inline(it.text); delete it.text; }
      out.push(list);
      continue;
    }
    para.push(line);
  }
  flush();
  return out;
}

/// Inline text → pieces: strings, { t: 'code', text }, { t: 'b' | 'i', inl }, { t: 'a', text, url }.
/// A marker that is never closed stays as the characters it is.
export function inline(text) {
  const out = [];
  let buf = '';
  const push = (x) => { if (buf) { out.push(buf); buf = ''; } if (x) out.push(x); };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '\\' && i + 1 < text.length && /[\\`*_[\]()#+\-.!>~|]/.test(text[i + 1])) { buf += text[i + 1]; i += 2; continue; }
    if (c === '`') {
      let n = 1;
      while (text[i + n] === '`') n++;
      const end = text.indexOf('`'.repeat(n), i + n);
      if (end > 0) { push({ t: 'code', text: text.slice(i + n, end).replace(/^ (.+) $/, '$1') }); i = end + n; continue; }
      buf += '`'.repeat(n); i += n; continue;
    }
    if ((c === '*' || c === '_') && text[i + 1] === c) {
      const end = text.indexOf(c + c, i + 2);
      if (end > i + 2 && !/\s/.test(text[i + 2])) { push({ t: 'b', inl: inline(text.slice(i + 2, end)) }); i = end + 2; continue; }
    }
    if (c === '*' || (c === '_' && (i === 0 || /[\s([{'"]/.test(text[i - 1])))) {
      let end = text.indexOf(c, i + 1);
      while (end > 0 && text[end + 1] === c) end = text.indexOf(c, end + 2);   // skip a ** inside
      const inner = end > i + 1 ? text.slice(i + 1, end) : '';
      const closes = inner && !/^\s|\s$/.test(inner) && !inner.includes('\n\n') && (c === '*' || end + 1 >= text.length || !/\w/.test(text[end + 1]));
      if (closes) { push({ t: 'i', inl: inline(inner) }); i = end + 1; continue; }
    }
    if (c === '[') {
      const m = /^\[([^\]\n]{1,300})\]\(([^)\s]{1,2000})\)/.exec(text.slice(i, i + 2400));
      if (m && safeURL(m[2])) { push({ t: 'a', text: m[1], url: m[2] }); i += m[0].length; continue; }
    }
    if (c === 'h' && (i === 0 || /[\s(<]/.test(text[i - 1]))) {
      const m = /^https?:\/\/[^\s<>"'`]+/.exec(text.slice(i, i + 2000));
      if (m) {
        const url = m[0].replace(/[.,;:!?)\]]+$/, '');
        if (safeURL(url)) { push({ t: 'a', text: url, url }); i += url.length; continue; }
      }
    }
    buf += c;
    i++;
  }
  push(null);
  return out;
}

function drawInline(parent, inl, onLink) {
  for (const x of inl) {
    if (typeof x === 'string') { parent.append(document.createTextNode(x)); continue; }
    if (x.t === 'code') { const e = document.createElement('code'); e.textContent = x.text; parent.append(e); continue; }
    if (x.t === 'b' || x.t === 'i') { const e = document.createElement(x.t === 'b' ? 'strong' : 'em'); drawInline(e, x.inl, onLink); parent.append(e); continue; }
    if (x.t === 'a') {
      // Not an anchor: nothing an agent writes can make this window go anywhere.
      const e = document.createElement('span');
      e.className = 'link';
      e.setAttribute('role', 'link');
      e.setAttribute('tabindex', '0');
      e.title = x.url;
      e.textContent = x.text;
      const go = (ev) => { ev.preventDefault(); if (onLink) onLink(x.url); };
      e.addEventListener('click', go);
      e.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') go(ev); });
      parent.append(e);
    }
  }
}

/// Blocks → nodes. `onLink(url)` is called when the person activates a link.
export function render(blocks, { onLink } = {}) {
  const f = document.createDocumentFragment();
  for (const b of blocks) {
    let e;
    if (b.t === 'p' || b.t === 'quote') { e = document.createElement(b.t === 'p' ? 'p' : 'blockquote'); drawInline(e, b.inl, onLink); }
    else if (b.t === 'h') { e = document.createElement('h' + Math.min(4, b.level + 2)); drawInline(e, b.inl, onLink); }
    else if (b.t === 'code' || b.t === 'pre') { e = document.createElement('pre'); if (b.lang) e.dataset.lang = b.lang; e.textContent = b.text; }
    else if (b.t === 'rule') e = document.createElement('hr');
    else if (b.t === 'list') {
      e = document.createElement(b.ordered ? 'ol' : 'ul');
      if (b.ordered && b.start !== 1) e.setAttribute('start', String(b.start));
      for (const it of b.items) {
        const li = document.createElement('li');
        if (it.level) li.style.marginLeft = it.level * 18 + 'px';
        drawInline(li, it.inl, onLink);
        e.append(li);
      }
    }
    if (e) f.append(e);
  }
  return f;
}
