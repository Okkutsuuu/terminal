// A Unified Mode conversation, drawn on a sheet. The conversation itself lives in the host
// (UnifiedSession.swift): this draws its items and sends the person's own words and answers.
// Nothing here answers an agent for the person, and nothing an agent writes is treated as HTML.
import { h, frag } from './dom.js';
import { ico, kbd } from './icons.js';
import { parse, render } from './markdown.js';
import { thumb } from './pictures.js';

const TOOL_ICON = { read: 'file', search: 'search', edit: 'edit', delete: 'edit', move: 'edit', execute: 'prompt', fetch: 'globe', think: 'focus' };
const STATUS = { pending: 'Waiting', in_progress: 'Running', completed: 'Done', failed: 'Did not finish' };
/// The kinds of answer the protocol knows. A button says which it is, for the self-test to read.
const KINDS = ['allow_once', 'allow_always', 'reject_once', 'reject_always'];
const ASK = { edit: 'wants to change a file', delete: 'wants to delete a file', move: 'wants to move a file', execute: 'wants to run a command',
  fetch: 'wants to open a web page', read: 'wants to read files', search: 'wants to search files' };

/// What the person sees for the model and reasoning level of a conversation: "grok-4.7 · High".
export function optionSummary(options) {
  const pick = (cat) => (options || []).find((o) => o.category === cat && o.type === 'select');
  const name = (o) => o && ((o.choices || []).find((c) => c.value === o.value) || {}).name;
  return [name(pick('model')), name(pick('thought_level'))].filter(Boolean).join(' · ');
}

export class UnifiedView {
  /// `shorten(path)` gives a path as it is shown: inside the project, from the project's folder.
  /// `caution()` gives a sentence when sending now deserves a second thought, or ''.
  /// `onAttach()` asks for pictures to be chosen; `onInspect(a)` shows one that waits to be sent.
  constructor({ id, name, native, onTouch, onLink, onOptions, onSignIn, onNative, onAttach, onInspect, shorten, caution }) {
    Object.assign(this, { id, name, native, onTouch, onLink, onOptions, onSignIn, onNative, onAttach: onAttach || (() => {}), onInspect: onInspect || (() => {}),
      shorten: shorten || ((p) => p), caution: caution || (() => '') });
    this.kind = 'unified';
    this.opened = true;
    this.cell = null;
    this.state = { phase: 'starting', options: [], images: false };
    this.items = new Map();
    this.early = [];
    this.loaded = false;
    this.seq = 0;
    // Pictures given to this conversation: [{ id, name, thumb, file? }]. The host holds the pictures
    // themselves. One marked `file` is not sent as an image: its path is in the message as text.
    this.pending = [];
    this.dirty = new Set();

    this.col = h('div.conv-col', { role: 'log', 'aria-label': `Conversation with ${name}`, 'aria-live': 'off' });
    this.status = h('div.conv-status', { role: 'status' });
    this.scroll = h('div.conv-scroll', { tabindex: '-1' }, this.col, this.status);
    this.input = h('textarea', { rows: '1', spellcheck: 'true', 'aria-label': `Message ${name}` });
    this.tray = h('div.tray', { role: 'list', 'aria-label': 'Images to send' });
    this.optionsBtn = h('button.opt', { 'aria-haspopup': 'dialog', onclick: () => this.onOptions(this) });
    this.attachBtn = h('button.cword', { 'aria-label': 'Attach an image', title: 'Attach an image', onclick: () => this.onAttach() }, 'Attach');
    this.sendBtn = h('button.send', { onclick: () => (this.state.phase === 'working' ? this.stop() : this.send()) });
    this.cautionEl = h('div.caution', { role: 'status' });
    this.noteEl = h('div.caution', { role: 'status' });
    this.composer = h('div.composer', {}, this.cautionEl, this.noteEl, this.tray, this.input, h('div.crow', {}, this.optionsBtn, this.attachBtn, h('div.grow'), this.sendBtn));
    this.el = h('div.conv', {}, this.scroll, h('div.conv-foot', {}, this.composer));

    this.input.addEventListener('input', () => this.grow());
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.send(); }
      else if (e.key === 'Escape' && this.state.phase === 'working') { e.preventDefault(); e.stopPropagation(); this.stop(); }
    });
    this.el.addEventListener('mousedown', () => this.onTouch(true));
    this.input.addEventListener('focus', () => this.onTouch(false));
    // Typing while reading further up goes to the message, as it would in a terminal.
    this.scroll.addEventListener('keydown', (e) => {
      if (e.target === this.scroll && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey && !this.input.disabled) this.input.focus({ preventScroll: true });
    });
    this.drawState();
  }

  // ----- what a session's view answers to, like a terminal's -----
  open() {}
  fit() { this.grow(); }
  focus() { if (!this.input.disabled) this.input.focus({ preventScroll: true }); else this.scroll.focus({ preventScroll: true }); }
  blur() { this.input.blur(); }
  apply() { return false; }
  setTheme() {}
  setResting() {}
  setScreenReader() {}
  write() {}
  clear() {}
  hasSelection() { const s = getSelection(); return !!s && !s.isCollapsed && this.el.contains(s.anchorNode); }
  selection() { return this.hasSelection() ? String(getSelection()) : ''; }
  selectAll() { const r = document.createRange(); r.selectNodeContents(this.col); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
  /// `focus` is false for text that arrives later than it was asked for (a picture's path, once
  /// the picture is opened): the keyboard stays wherever the person has taken it since.
  paste(text, focus = true) { this.input.setRangeText(text, this.input.selectionStart, this.input.selectionEnd, 'end'); this.grow(); if (focus) this.input.focus(); }
  dispose() { clearTimeout(this.timer); this.el.remove(); }
  /// Words the person wrote before this conversation was open (the Launchpad's composer). They
  /// wait where a message is typed and are sent once the agent is ready, as if return had been
  /// pressed then. If the agent does not get ready, they stay there, unsent, for the person.
  begin(text) { this.input.value = text; this.first = true; this.grow(); this.drawFoot(); }

  // ----- from the host -----

  /// The whole conversation, as the host holds it.
  load(snap) {
    this.reset();
    this.loaded = true;
    this.seq = snap.seq || 0;
    this.state = snap.state || this.state;
    for (const item of snap.items || []) this.put(item);
    const held = this.early;
    this.early = [];
    for (const [seq, e] of held) this.event(seq, e);
    this.drawState();
    this.toEnd(true);
  }

  /// One change. Changes that arrive before the conversation has been loaded wait for it.
  event(seq, e) {
    if (!this.loaded) { this.early.push([seq, e]); return; }
    if (seq <= this.seq) return;
    this.seq = seq;
    const stick = this.atEnd();
    switch (e.op) {
      case 'reset': this.reset(); break;
      case 'state': this.state = e.state; this.drawState(); this.changed(); break;
      case 'item': this.put(e.item); break;
      case 'text': {
        const it = this.items.get(e.id);
        if (it) { it.data.text = (it.data.text || '') + e.add; this.later(e.id); }
        break;
      }
      case 'options': this.state.options = e.options; this.drawFoot(); this.changed(); break;
      case 'usage': this.state.usage = e.usage; this.changed(); break;
      default: break;
    }
    if (stick) this.toEnd();
  }

  /// Tells whoever is showing this conversation's options (the picker) that they changed.
  changed() { if (this.onOptionsChanged) this.onOptionsChanged(); }

  reset() {
    this.items.clear();
    this.col.textContent = '';
    this.dirty.clear();
  }

  // ----- drawing -----
  atEnd() { const s = this.scroll; return s.scrollHeight - s.scrollTop - s.clientHeight < 48; }
  toEnd(now) { const go = () => { this.scroll.scrollTop = this.scroll.scrollHeight; }; if (now) go(); else requestAnimationFrame(go); setTimeout(go, 0); }

  /// A reply that streams in is drawn again at most twenty times a second.
  later(id) {
    this.dirty.add(id);
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const stick = this.atEnd();
      for (const d of this.dirty) { const it = this.items.get(d); if (it) this.draw(it); }
      this.dirty.clear();
      if (stick) this.toEnd(true);
    }, 50);
  }

  put(data) {
    let it = this.items.get(data.id);
    if (!it) {
      it = { data, el: h(`div.item.${data.kind}`, { 'data-id': data.id }) };
      this.items.set(data.id, it);
      this.col.append(it.el);
    } else it.data = data;
    this.draw(it);
  }

  draw(it) {
    const d = it.data, el = it.el;
    el.textContent = '';
    switch (d.kind) {
      case 'user': {
        if (d.images && d.images.length) {
          const row = h('div.sent-images', {});
          for (const im of d.images) row.append(im.thumb ? h('img', { src: im.thumb, alt: im.name || 'Image' }) : h('span.chipname', {}, im.name || 'Image'));
          el.append(row);
          const word = d.sent === 'yes' ? `${this.name} received ${d.images.length === 1 ? 'the image' : `${d.images.length} images`}.`
            : d.sent === 'no' ? 'Not sent.' : d.sent === 'unknown' ? `${this.name} stopped before it answered. Whether it took this is not known.` : 'Sending…';
          el.append(h('div.sent-note', {}, word));
        }
        if (d.text) el.append(h('div.bubble', {}, d.text));
        break;
      }
      case 'agent': el.append(render(parse(d.text || ''), { onLink: this.onLink })); break;
      case 'thought': {
        const open = !!it.open;
        const btn = h('button.fold', { 'aria-expanded': String(open), onclick: () => { it.open = !open; this.draw(it); } }, frag(ico('chevron', 14)), 'Thinking');
        el.append(btn);
        if (open) el.append(h('div.thought-text', {}, d.text || ''));
        break;
      }
      case 'notice': el.append(h(`div.note${d.tone === 'error' ? '.err' : ''}`, {}, d.text)); break;
      case 'plan': {
        el.append(h('div.caption', {}, 'Plan'));
        const list = h('ol.plan', {});
        for (const e of d.entries || []) {
          const done = e.status === 'completed', now = e.status === 'in_progress';
          list.append(h(`li${done ? '.done' : now ? '.now' : ''}`, { 'aria-label': `${e.text}. ${done ? 'Done' : now ? 'In progress' : 'Not started'}` },
            h('span.tick', { 'aria-hidden': 'true', html: done ? ico('check', 14) : '' }), h('span', {}, e.text)));
        }
        el.append(list);
        break;
      }
      case 'tool': this.drawTool(it); break;
      case 'permission': this.drawAsk(it); break;
      default: break;
    }
  }

  drawTool(it) {
    const d = it.data, el = it.el;
    const more = (d.changes && d.changes.length) || d.text;
    const open = it.open ?? false;
    const head = h(more ? 'button.tool-head' : 'div.tool-head', more ? { 'aria-expanded': String(open), onclick: () => { it.open = !open; this.draw(it); } } : {},
      frag(ico(TOOL_ICON[d.tool] || 'prompt')), h('span.t', {}, d.title || 'Tool'),
      h(`span.s${d.status === 'failed' ? '.failed' : ''}`, {}, STATUS[d.status] || ''));
    if (more) head.append(frag(ico('chevron', 14)));
    el.append(head);
    for (const c of d.changes || []) {
      const counts = c.exact === false ? 'changed' : [c.added ? `+${c.added}` : '', c.removed ? `−${c.removed}` : ''].filter(Boolean).join(' ') || 'no change';
      // A long path keeps its end, where the file's name is.
      el.append(h('div.change', {}, frag(ico('file', 14)), h('span.path', { title: c.path }, h('bdi', {}, this.shorten(c.path))), h('span.counts', {}, c.created ? `new, ${counts}` : counts)));
      if (open && c.lines && c.lines.length) {
        const pre = h('pre.diff', { 'aria-label': `Changes to ${this.shorten(c.path)}` });
        for (const [sign, text] of c.lines) pre.append(h(`span.${sign === '+' ? 'add' : sign === '-' ? 'del' : sign === '…' ? 'gap' : 'ctx'}`, {}, `${sign} ${text}\n`));
        el.append(pre);
      }
    }
    if (open && d.text) el.append(h('pre.out', {}, d.text));
  }

  drawAsk(it) {
    const d = it.data, el = it.el;
    const what = `${this.name} ${ASK[d.tool] || 'asks for your permission'}`;
    if (d.chosen) {
      const picked = (d.options || []).find((o) => o.id === d.chosen);
      const said = d.chosen === 'cancelled' ? 'The request was cancelled.' : `You answered: ${picked ? picked.name : d.chosen}.`;
      el.append(h('div.note', {}, `${what}. ${said}`));
      return;
    }
    const box = h('div.ask', { role: 'group', 'aria-label': what });
    box.append(h('div.ask-title', {}, what));
    if (d.title) box.append(h('div.ask-what', {}, d.title));
    for (const p of d.paths || []) box.append(h('div.ask-path', { title: p }, this.shorten(p)));
    const row = h('div.ask-row', {});
    // The agent's own answers, in its order and its words. None is chosen for the person.
    for (const o of d.options || []) {
      row.append(h(`button.pill${o.kind === 'allow_once' ? '.primary' : ''}`, { 'data-kind': KINDS.includes(o.kind) ? o.kind : null, onclick: () => this.native('unified.answer', { id: this.id, item: d.id, option: o.id }) }, o.name));
    }
    box.append(row);
    el.append(box);
  }

  drawState() {
    const st = this.state, s = this.status;
    s.textContent = '';
    const block = (title, text, ...buttons) => {
      const b = h('div.ask', { role: 'group', 'aria-label': title }, h('div.ask-title', {}, title));
      if (text) b.append(h('div.ask-what', {}, text));
      if (st.detail && st.phase === 'failed') b.append(h('pre.out', {}, st.detail));
      b.append(h('div.ask-row', {}, ...buttons));
      s.append(b);
    };
    const again = (label) => h('button.pill.primary', { onclick: () => this.native('unified.start', { id: this.id }) }, label);
    const nativeBtn = h('button.pill', { onclick: () => this.onNative(this) }, `Open ${this.name} in a terminal`);
    if (st.phase === 'starting') s.append(h('div.note', {}, `Starting ${this.name}…`));
    else if (st.phase === 'asleep') {
      block(st.canReopen ? 'This conversation was open when Okkutsu last quit.' : `${this.name} is not started yet.`,
        st.canReopen ? `${this.name} keeps its own record of it. Reopening starts ${this.name} and loads that record.` : '',
        again(st.canReopen ? 'Reopen the conversation' : `Start ${this.name}`));
    } else if (st.phase === 'failed') {
      block(st.problem || `${this.name} stopped.`, st.canReopen ? 'Starting again loads the conversation from its own record.' : '', again('Start again'), nativeBtn);
    } else if (st.phase === 'signIn') {
      const buttons = [];
      for (const m of st.signIn || []) {
        if (!m.terminal) buttons.push(h('button.pill', { disabled: st.signingIn || null, onclick: () => this.native('unified.signIn', { id: this.id, method: m.id }) }, `Sign in: ${m.name}`));
      }
      buttons.push(h('button.pill', { onclick: () => this.onSignIn(this) }, 'Sign in in a terminal'), again('Try again'));
      block(`${this.name} needs you to sign in.`, st.problem || (st.signingIn ? `Waiting for ${this.name}'s sign-in to finish…`
        : `Sign-in is ${this.name}'s own. Okkutsu never sees your password or its tokens. When you have signed in, try again.`), ...buttons);
    }
    this.drawFoot();
  }

  drawFoot() {
    const st = this.state;
    const live = st.phase === 'ready' || st.phase === 'working';
    this.input.disabled = !live;
    this.input.placeholder = live ? `Message ${this.name}` : '';
    const working = st.phase === 'working';
    this.sendBtn.textContent = '';
    // In words, with the key that does the same.
    this.sendBtn.append(working ? 'Stop' : 'Send', frag(kbd([working ? 'esc' : 'return'])));
    this.sendBtn.setAttribute('aria-label', working ? `Stop ${this.name}` : 'Send');
    this.sendBtn.title = working ? 'Stop (esc)' : 'Send (return)';
    this.sendBtn.disabled = !live;
    this.sendBtn.classList.toggle('stop', working);
    const summary = optionSummary(st.options);
    this.optionsBtn.textContent = '';
    this.optionsBtn.append(h('span', {}, summary || this.name), frag(ico('chevron', 14)));
    this.optionsBtn.setAttribute('aria-label', summary ? `Model and reasoning level: ${summary}. Change` : `${this.name}. Switch agent`);
    // Shown only where the agent says it takes images. Where it does not, a pasted or dropped
    // picture is still of use: its path goes into the message (the host says so each time).
    this.attachBtn.style.display = live && st.images ? '' : 'none';
    this.drawTray();
    if (this.first && st.phase !== 'starting') {
      this.first = false;
      if (st.phase === 'ready') this.send();
    }
  }

  drawTray() {
    this.tray.textContent = '';
    this.tray.style.display = this.pending.length ? '' : 'none';
    for (const a of this.pending) this.tray.append(thumb(a, { look: (p) => this.onInspect(p), remove: (p) => this.removeAttachment(p.id) }));
  }

  addAttachments(list, focus = true) {
    for (const a of list) if (!this.pending.some((p) => p.id === a.id)) this.pending.push(a);
    this.drawTray();
    if (focus) this.focus();
  }

  /// The pictures the host holds for this conversation, after the interface started over.
  setAttachments(list) { this.pending = [...(list || [])]; this.drawTray(); }

  removeAttachment(aid) {
    const was = this.pending.find((a) => a.id === aid);
    this.pending = this.pending.filter((a) => a.id !== aid);
    this.native('images.remove', { attachment: aid });
    this.note(was && was.file ? 'The file was removed. If its path is still in your message, take it out before you send.' : '');
    this.drawTray();
  }

  /// A sentence about pictures just given: one that could not be opened, or where a path went.
  note(text) { this.noteEl.textContent = text || ''; }

  grow() {
    const t = this.input;
    t.style.height = 'auto';
    t.style.height = Math.min(220, Math.max(24, t.scrollHeight)) + 'px';
  }

  // ----- from the person -----
  async send() {
    if (this.state.phase !== 'ready' || this.sending) return;
    const text = this.input.value;
    const images = this.pending.filter((a) => !a.file).map((a) => a.id);
    if (!text.trim() && !images.length) return;
    // Said once; sending again, with nothing changed, goes ahead. The choice is the person's.
    const warn = this.caution();
    if (warn && this.warned !== warn) { this.warned = warn; this.cautionEl.textContent = `${warn} Press return again to send anyway.`; return; }
    this.calm();
    this.sending = true;
    let r = null;
    try { r = await this.native('unified.prompt', { id: this.id, text, images }); } catch (e) { r = null; }
    this.sending = false;
    if (r && r.ok) {
      this.input.value = '';
      // A picture saved as a file is still on the disk after its path was sent: it stays here,
      // to be looked at or removed, until the conversation ends.
      this.pending = this.pending.filter((a) => a.file);
      this.note('');
      this.grow();
      this.drawTray();
      this.toEnd(true);
    } else if (images.length) this.note(`Not sent: ${this.name} could not be given the message just now. It is still here, with its images.`);
  }

  calm() { if (this.warned) { this.warned = null; this.cautionEl.textContent = ''; } }

  stop() { this.native('unified.cancel', { id: this.id }); }
}
