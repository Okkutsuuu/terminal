// Okkutsu Vision's small shared parts: how a picture that waits to be sent, or was saved for a
// terminal, is shown and described. The pictures themselves are the host's (ImageHost.swift).
// The interface is given a small preview and an id for each, the path text to put where the
// person types, and the full picture when the person asks to look at one. It cannot name a
// file to the host. Every picture it shows was written by the host from plain pixels (D-038).
import { h, frag } from './dom.js';
import { ico } from './icons.js';

/// What a terminal session is told about a picture saved for it. Never "attached": whether the
/// program in the terminal takes the picture is that program's to say.
export const SAVED = 'Saved to a private file. Its path is in the terminal for you to send.';

export function bytes(n) {
  if (!(n >= 0)) return '';
  if (n < 1000) return `${n} bytes`;
  if (n < 999500) return `${Math.round(n / 1000)} KB`;
  return `${(n / 1e6).toFixed(1)} MB`;
}

/// "1280 × 800 · 412 KB · PNG", and where it was made smaller, from what.
export function describe(p) {
  const parts = [`${p.width} × ${p.height}`, bytes(p.bytes), p.kind].filter(Boolean);
  let text = parts.join(' · ');
  if (p.sourceWidth && p.sourceHeight && (p.sourceWidth !== p.width || p.sourceHeight !== p.height)) text += `. Made smaller from ${p.sourceWidth} × ${p.sourceHeight}`;
  return text + '.';
}

/// Whether a session can be given files or a picture now.
export function takes(s) {
  if (!s || s.held) return false;
  return s.kind === 'unified' ? !s.view.input.disabled : s.exited === null;
}

/// What a paste does when the clipboard holds files or a picture (`kind`), not just text: the
/// id of the session that takes them, or null when the paste is an ordinary one.
/// `field` is a text field that has the keyboard; `own` says it is the session's own message.
export function pasteTarget({ kind, session, field, own, overlay }) {
  if (!kind || !session || overlay) return null;
  if (field && !own) return null;
  return takes(session) ? session.id : null;
}

/// One preview: a button that looks at the picture and a small one that removes it.
export function thumb(a, { look, remove }) {
  const x = h('button.x', { 'aria-label': `Remove ${a.name}`, title: 'Remove', onclick: (e) => { e.stopPropagation(); remove(a); } }, frag(ico('close', 12)));
  return h('div.thumb', { role: 'listitem' },
    h('button.pic', { 'aria-label': `Look at ${a.name}`, title: a.name, onclick: () => look(a) }, h('img', { src: a.thumb, alt: a.name })), x);
}

/// The panel that shows one picture large. `info` is the host's answer about it.
export function lookPanel(a, info, { close, remove }) {
  const p = h('div.panel.dialog.look', { role: 'dialog', 'aria-label': a.name, tabindex: '-1' });
  p.append(
    h('div.look-pic', {}, h('img', { src: info.url, alt: a.name })),
    h('h2', {}, a.name),
    h('p', {}, describe(info)),
    h('p', {}, info.file ? 'Kept in a private file until this session ends or you remove it.' : 'Sent with your next message. Until then it stays on this Mac.'),
    h('div.buttons', {}, h('button.pill', { onclick: () => { close(); remove(a); } }, 'Remove'), h('button.pill.primary', { autofocus: true, onclick: close }, 'Done')));
  return p;
}
