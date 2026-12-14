// Okkutsu Continuity in the interface (CONTINUITY.md): the project context panel, where the
// person reads, edits, clears and exports what is kept about a project, and the handoff sheet,
// where they read and approve exactly what a new agent is given. Nothing is sent from here: the
// sheet hands the approved text back to main.js, which starts the agent.
import { S, overlays, native, shortPath, confirmDialog, command } from './main.js';
import { h, frag } from './dom.js';
import { ico, kbd } from './icons.js';
import * as M from './switchmodel.js';
import * as C from './continuitymodel.js';

function center(p, W, H) {
  const w = Math.min(W, innerWidth - 32), hh = Math.min(H, innerHeight - 76);
  Object.assign(p.style, { width: w + 'px', height: hh + 'px', left: Math.round((innerWidth - w) / 2) + 'px', top: Math.max(60, Math.min(126, Math.round((innerHeight - hh) / 2))) + 'px' });
}

/// A text area that is as tall as its text.
function area(value, attrs = {}) {
  const t = h('textarea.notes', { spellcheck: 'false', rows: '1', ...attrs });
  t.value = value || '';
  const fit = () => { t.style.height = 'auto'; t.style.height = Math.min(360, t.scrollHeight + 2) + 'px'; };
  t.addEventListener('input', fit);
  requestAnimationFrame(fit);
  t.fit = fit;
  return t;
}

const switchBtn = (on, label, run) => h('button.switch', { role: 'switch', 'aria-checked': String(!!on), 'aria-label': label,
  onclick: (e) => { const next = e.currentTarget.getAttribute('aria-checked') !== 'true'; e.currentTarget.setAttribute('aria-checked', String(next)); run(next); } });

// ---------- the project context panel ----------
const PARTS = [['notes', 'Notes'], ['tasks', 'Tasks'], ['sessions', 'Agent sessions'], ['handoffs', 'Handoffs']];

/// `ctx`: { id: the focused session (or null), cwd, onReturn(session record), onFocus(session id) }.
export function openContinuity(ctx = {}) {
  let data = null;
  let part = S.continuityPart || 'notes';
  overlays.show('continuity', (close) => {
    const p = h('div.panel.settings.context-panel', { role: 'dialog', 'aria-label': 'Project context', tabindex: '-1' });
    center(p, 920, 648);
    const nav = h('nav', { 'aria-label': 'Parts of the project context' }, h('div.title', {}, 'Project context'));
    const body = h('div.body');
    const buttons = {};
    for (const [id, name] of PARTS) { buttons[id] = h('button', { onclick: () => show(id) }, name); nav.append(buttons[id]); }
    const status = h('div.gd', { role: 'status' });
    const root = () => data.root;
    const c = () => data.context;

    const saveNotes = async (id, text) => { const r = await native('continuity.save', { root: root(), notes: { [id]: text } }); if (r) data.context = r.context; };
    const saveTasks = async (tasks) => { const r = await native('continuity.save', { root: root(), tasks }); if (r) { data.context = r.context; show(part, true); } };

    function head() {
      const g = data.git;
      const out = [h('h2', {}, c().name), h('div.sub', {}, shortPath(data.root)), h('div.gd', {}, C.gitLine(g))];
      if (g && g.count) {
        const list = h('div.changes', { role: 'list', 'aria-label': 'Uncommitted changes' });
        for (const ch of g.changes.slice(0, 6)) list.append(h('div.chg', { role: 'listitem' }, h('code', {}, ch.code.replace(/ /g, ' ')), h('bdi', {}, ch.path)));
        if (g.count > 6) list.append(h('div.chg.more', { role: 'listitem' }, `and ${g.count - 6} more`));
        out.push(list);
      }
      return out;
    }

    function offNote() {
      if (!data.on) {
        return h('div.group', {}, h('div.gt', {}, 'Project context is switched off'),
          h('div.gd', {}, 'Okkutsu keeps nothing about your projects while it is off. What git says is still read when you open this panel or prepare a handoff.'),
          h('div', { style: { marginTop: '10px' } }, h('button.small-btn', { onclick: () => { close(); command('settings', { section: 'privacy' }); } }, 'Open Privacy settings')));
      }
      return h('div.group', {}, h('div.switch-row', {},
        h('div.sw-text', {}, h('div', {}, 'Keep context for this project'), h('span', {}, 'Kept on this Mac only. No agent sees it unless you hand it over.')),
        switchBtn(c().enabled, 'Keep context for this project', async (on) => { const r = await native('continuity.save', { root: root(), enabled: on }); if (r) { data.context = r.context; show(part, true); } })));
    }

    function notes() {
      const out = [];
      for (const s of data.sections) {
        const t = area(c().notes[s.id], { 'aria-label': s.title, placeholder: s.hint, 'data-focus': `note-${s.id}` });
        let timer = null;
        const push = () => { clearTimeout(timer); timer = null; saveNotes(s.id, t.value); };
        t.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(push, 600); });
        t.addEventListener('blur', () => { if (timer) push(); });
        out.push(h('div.group', {}, h('div.gt', {}, s.title), t));
      }
      return out;
    }

    function tasks() {
      const list = c().tasks.map((t) => ({ ...t }));
      const rows = h('div.task-rows', { role: 'list' });
      list.forEach((t, i) => {
        const mark = h(`button.tmark.${t.state}`, { 'aria-label': `${C.taskWord(t.state)}. Press to change`, title: C.taskWord(t.state),
          onclick: () => { list[i].state = C.taskNext(t.state); saveTasks(list); } }, t.state === 'done' ? frag(ico('check', 14)) : null);
        const text = h('input.text-field', { type: 'text', value: t.text, 'aria-label': 'Task', spellcheck: 'false', 'data-focus': `task-${i}` });
        text.addEventListener('change', () => { list[i].text = text.value; saveTasks(list); });
        rows.append(h('div.trow', { role: 'listitem' }, mark, text, t.by === 'you' ? null : h('span.by', {}, `from ${t.by}'s plan`),
          h('button.ibtn', { 'aria-label': `Remove the task ${t.text}`, onclick: () => { list.splice(i, 1); saveTasks(list); } }, frag(ico('close', 14)))));
      });
      const add = h('input.text-field', { type: 'text', placeholder: 'Add a task and press return', 'aria-label': 'Add a task', spellcheck: 'false', 'data-focus': 'task-add' });
      add.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing || !add.value.trim()) return;
        e.preventDefault(); e.stopPropagation();
        list.push({ text: add.value.trim(), state: 'pending', by: 'you' });
        saveTasks(list);
      });
      return [h('div.group', {}, h('div.gt', {}, 'Tasks'),
        h('div.gd', {}, 'Your own tasks, and the plan of an agent in a conversation as it last stood. Press a mark to change a task from to do, to in progress, to done.'),
        list.length ? rows : null, h('div', { style: { marginTop: '10px' } }, add))];
    }

    function sessionsPart() {
      const all = [...c().sessions].reverse();
      if (!all.length) return [h('div.group', {}, h('div.gt', {}, 'Agent sessions'), h('div.gd', {}, 'No agent has worked in this project through Okkutsu yet.'))];
      const rows = h('div.list-rows', { role: 'list' });
      for (const s of all) {
        const r = C.returnTo(s, S.agentsAll, data.open || {});
        const btn = r.how ? h('button.small-btn', { onclick: () => { close(); if (r.how === 'tab') ctx.onFocus(r.id); else ctx.onReturn(s, r.how); } }, r.text) : null;
        rows.append(h('div.lr', { role: 'listitem' }, h('div.t', {}, h('div', {}, s.agentName), h('span', {}, C.sessionLine(s)), r.how ? null : h('span', {}, r.text)), btn));
      }
      return [h('div.group', {}, h('div.gt', {}, 'Agent sessions'),
        h('div.gd', {}, 'Each agent keeps its own record of a session. Okkutsu keeps only what is needed to return to it.'), rows)];
    }

    function handoffs() {
      const all = [...c().handoffs].reverse();
      if (!all.length) return [h('div.group', {}, h('div.gt', {}, 'Handoffs'), h('div.gd', {}, 'Nothing has been handed over in this project yet.'))];
      const out = [h('div.group', {}, h('div.gt', {}, 'Handoffs'), h('div.gd', {}, 'Every handoff you approved, with exactly what was sent.'))];
      all.forEach((x) => {
        const pre = h('pre.sent', { tabindex: '0', 'aria-label': 'What was sent' }, x.text);
        pre.hidden = true;
        const fold = h('button.fold', { 'aria-expanded': 'false', onclick: () => { pre.hidden = !pre.hidden; fold.setAttribute('aria-expanded', String(!pre.hidden)); } }, frag(ico('chevron', 14)), 'What was sent');
        out.push(h('div.group.hand', {},
          h('div.gt', {}, `${x.from ? `${x.from} to ${x.to}` : `To ${x.to}`}, ${C.when(x.at)}`),
          h('div.gd', {}, `${x.provider}, ${x.billing}. ${x.outcome === 'delivered' ? 'Delivered' : `Not delivered: ${x.outcome}`}. ${x.check}`), fold, pre));
      });
      return out;
    }

    function foot() {
      return h('div.group.ctx-foot', {}, h('div.row2', {},
        h('button.small-btn', { onclick: async () => {
          const r = await native('continuity.export', { root: root() }).catch(() => null);
          status.textContent = r && r.path ? `Saved to ${shortPath(r.path)}.` : r ? '' : 'The file could not be written.';
        } }, 'Export…'),
        h('button.small-btn', { onclick: () => confirmDialog({
          title: `Clear the context of ${c().name}?`,
          text: 'Your notes and tasks for this project, its list of agent sessions and its handoffs are removed from this Mac. The agents\' own records and your files are not touched. This cannot be undone.',
          ok: 'Clear', run: async () => { await native('continuity.clear', { root: root() }); openContinuity(ctx); }, cancel: 'Cancel',
        }) }, 'Clear this project\'s context…')), status);
    }

    const BUILD = { notes, tasks, sessions: sessionsPart, handoffs };
    function show(id, keep = false) {
      part = id; S.continuityPart = id;
      for (const [k, b] of Object.entries(buttons)) { if (k === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
      const focusKey = document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute('data-focus');
      const top = body.scrollTop;
      body.textContent = '';
      body.append(h('button.ibtn.close', { 'aria-label': 'Close', onclick: close }, frag(ico('close'))));
      if (!data) { body.append(h('h2', {}, 'Project context'), h('div.gd', { role: 'status' }, 'Reading the project…')); return; }
      body.append(...head(), offNote());
      if (data.on && c().enabled) body.append(...BUILD[id](), foot());
      else if (data.on) body.append(h('div.group', {}, h('div.gd', {}, 'Nothing is being kept for this project. What was kept before is still here until you clear it.')), foot());
      if (keep) body.scrollTop = top;
      if (focusKey) { const el = body.querySelector(`[data-focus="${CSS.escape(focusKey)}"]`); if (el) el.focus({ preventScroll: true }); }
    }

    p.append(nav, body);
    show(part);
    native('continuity.get', { id: ctx.id === null || ctx.id === undefined ? undefined : ctx.id, cwd: ctx.cwd }).then((r) => {
      if (!document.contains(p)) return;
      data = r;
      show(part);
    }, () => { body.append(h('div.gd', { role: 'status' }, 'The project could not be read.')); });
    setTimeout(() => buttons[part].focus(), 0);
    return p;
  });
}

// ---------- the handoff sheet ----------
/// `ctx`: { agent (what the host says about the destination), choice, cwd, from (session or
/// null), fromName, onApprove(token, text), onPlain(), onSignIn() }. Returns the sheet's handle:
/// { step(id, state), fail(result, { show, drop }), close(), alive() }.
export function openHandoff(ctx) {
  const a = ctx.agent;
  const bill = M.billing(a);
  let draft = null;
  let agreed = {};
  let busy = false;
  let open = true;
  let closeIt = () => {};
  let onDrop = null;       // ends what a failed switch left running, when the sheet goes away
  const stepEls = {};
  const body = h('div.hand-scroll');
  const foot = h('div.sw-foot');
  const status = h('div.why', { role: 'status' });

  function drawHead() {
    return h('div.sw-head', {}, h('h2', {}, `Hand over to ${a.name}`),
      h('div.kv', {},
        h('div.k', {}, 'Goes to'), h('div.v', {}, `${a.vendor}, through ${a.name} as it is signed in on this Mac. ${ctx.choice.mode === 'unified' ? 'It is sent as the first message of a conversation.' : `${a.name} is started with it as its first message.`}`),
        h('div.k', {}, 'Billing'), h('div.v', {}, h('b', {}, bill.word), bill.text ? `. ${bill.text}` : ''),
        h('div.k', {}, 'From'), h('div.v', {}, ctx.fromName ? `${ctx.fromName}. Its session stays open in its tab.` : 'No agent session. Only what Okkutsu knows about the project.')));
  }

  function drawRead() {
    body.textContent = '';
    foot.textContent = '';
    body.append(drawHead());
    if (!draft) { body.append(h('div.gd', { role: 'status' }, 'Reading the project…')); return; }
    const src = C.sourceCheck(draft.state, ctx.fromName || 'The agent');
    const sent = h('div.group', {}, h('div.gt', {}, 'What is sent'),
      h('div.gd', {}, `Only the text below, and only when you press the button. You can change any part or switch it off.${draft.removed ? ` Okkutsu took out ${draft.removed === 1 ? 'one thing that looked' : `${draft.removed} things that looked`} like a secret; it shows as [removed].` : ''}${draft.kept ? '' : ' Project context is off for this project, so only what git says is offered.'}`));
    body.append(sent, h('p.fixed', {}, draft.intro));
    for (const s of draft.sections) {
      const t = area(s.text, { 'aria-label': s.title, 'data-part': s.id });
      t.addEventListener('input', () => { s.text = t.value; agreed = {}; count(); });
      const box = h('div.part', { 'data-id': s.id },
        h('div.switch-row', {}, h('div.sw-text', {}, h('div', {}, s.title), h('span', {}, C.KIND[s.kind] || '')),
          switchBtn(s.on, `Send the part: ${s.title}`, (on) => { s.on = on; box.classList.toggle('off', !on); t.disabled = !on; agreed = {}; count(); })), t);
      box.classList.toggle('off', !s.on);
      t.disabled = !s.on;
      body.append(box);
    }
    body.append(h('p.fixed', {}, draft.closing));
    const go = h('button.pill.primary.keys', { onclick: () => approve() }, `Hand over to ${a.name}`, frag(kbd(['cmd', 'return'], true)));
    go.disabled = !src.ok;
    status.textContent = src.text;
    foot.append(h('button.small-btn', { onclick: () => { closeIt(); ctx.onPlain(); } }, 'Start without a handoff'), h('div.grow'), status, go);
    foot.go = go;
    count();
  }

  const length = () => draft.intro.length + draft.closing.length + draft.sections.filter((s) => s.on).reduce((n, s) => n + s.title.length + s.text.length + 6, 0);
  function count() {
    if (!draft || busy) return;
    const src = C.sourceCheck(draft.state, ctx.fromName || 'The agent');
    const n = length();
    if (src.text) status.textContent = src.text;
    else status.textContent = n > draft.limit ? `Too long: about ${n.toLocaleString('en-US')} characters of ${draft.limit.toLocaleString('en-US')}.` : `About ${n.toLocaleString('en-US')} characters.`;
    if (foot.go) { foot.go.disabled = !src.ok || n > draft.limit; foot.go.firstChild.textContent = `Hand over to ${a.name}`; }
  }

  async function approve() {
    if (!draft || busy || (foot.go && foot.go.disabled)) return;
    busy = true;
    foot.go.disabled = true;
    const r = await native('handoff.compose', { token: draft.token, sections: draft.sections.map((s) => ({ id: s.id, on: s.on, text: s.text })) }).catch(() => null);
    if (!open) return;
    if (r) draft.state = r.state;
    const check = C.sendCheck(r, ctx.fromName || 'The agent', agreed);
    if (!check.ok) {
      busy = false;
      if (check.ask) {
        // A warning is shown once. Pressing again, with nothing changed, goes ahead.
        agreed[check.ask] = true;
        status.textContent = check.text;
        foot.go.disabled = false;
        foot.go.firstChild.textContent = 'Hand over anyway';
        return;
      }
      count();
      status.textContent = check.text;
      if (r && r.tooLong) foot.go.disabled = true;
      return;
    }
    drawProgress();
    ctx.onApprove(draft.token, r.text);
  }

  function drawProgress() {
    body.textContent = '';
    foot.textContent = '';
    body.append(drawHead());
    const list = h('ol.steps', { 'aria-label': 'The switch, step by step' });
    for (const [id, text] of C.steps(ctx.fromName, a.name, ctx.choice.mode)) {
      stepEls[id] = h('li', { 'data-state': id === 'rest' || id === 'git' ? 'done' : 'wait' }, h('span.mk', { 'aria-hidden': 'true' }), h('span', {}, text));
      list.append(stepEls[id]);
    }
    body.append(h('div.group', {}, h('div.gt', {}, 'Switching'), h('div.gd', {}, 'Your workspace stays as it is until the new agent is ready.'), list));
    status.textContent = '';
    foot.append(h('div.grow'), status);
  }

  const handle = {
    alive: () => open,
    close: () => { onDrop = null; if (open) closeIt(); },
    step(id, state) {
      const el = stepEls[id];
      if (!el) return;
      el.setAttribute('data-state', state);
      if (state === 'now') status.textContent = `${el.textContent}…`;
    },
    /// The switch did not go through. Nothing of the workspace changed.
    fail(result, { show, drop }) {
      busy = false;
      onDrop = drop;
      for (const el of Object.values(stepEls)) if (el.getAttribute('data-state') === 'now') el.setAttribute('data-state', 'failed');
      status.textContent = '';
      const err = h('div.group', {}, h('div.gt', {}, 'The switch did not go through'),
        h('div.gd.err', { role: 'alert' }, `${result.error || `${a.name} could not be started.`} Your workspace is as it was${ctx.fromName ? `, and ${ctx.fromName} is untouched` : ''}.`));
      body.append(err);
      foot.textContent = '';
      const again = h('button.pill.primary', { onclick: () => { const d = onDrop; onDrop = null; if (d) d(); start(); } }, 'Try again');
      foot.append(h('button.small-btn', { onclick: () => closeIt() }, 'Close'));
      if (show) foot.append(h('button.small-btn', { onclick: () => { onDrop = null; closeIt(); show(); } }, `Show ${a.name}'s terminal`));
      if (result.signIn && a.canSignIn) foot.append(h('button.small-btn', { onclick: () => { closeIt(); ctx.onSignIn(); } }, `Sign in with ${a.name}`));
      foot.append(h('div.grow'), again);
      again.focus();
    },
  };

  function start() {
    // After a failed try, what the person wrote is kept. What git says is read again.
    const kept = draft ? draft.sections : [];
    draft = null; agreed = {}; busy = false;
    drawRead();
    native('handoff.prepare', { from: ctx.from ? ctx.from.id : undefined, fromName: ctx.fromName || undefined,
      fromMode: ctx.from && ctx.from.kind === 'unified' ? 'unified' : 'native', cwd: ctx.cwd, to: a.id }).then((d) => {
      if (!open) return;
      for (const s of d.sections) { const o = kept.find((k) => k.id === s.id); if (o && s.kind !== 'checked') { s.text = o.text; s.on = o.on; } }
      draft = d;
      drawRead();
      setTimeout(() => { if (open && foot.go) foot.go.focus(); }, 0);
    }, () => { if (open) status.textContent = 'The project could not be read.'; });
  }

  /// The agent handed over from may have finished, or started again, while the sheet is open.
  let asking = false;
  S.handoffRefresh = async () => {
    if (!open || !draft || busy || !ctx.from || asking) return;
    asking = true;
    const r = await native('handoff.state', { from: ctx.from.id }).catch(() => null);
    asking = false;
    if (r && open && draft && !busy && r.state !== draft.state) { draft.state = r.state; agreed = {}; count(); }
  };

  overlays.show('handoff', (close) => {
    closeIt = close;
    const p = h('div.panel.handoff', { role: 'dialog', 'aria-label': `Hand over to ${a.name}`, tabindex: '-1' });
    center(p, 760, 700);
    p.append(h('button.ibtn.close', { 'aria-label': 'Close', onclick: close }, frag(ico('close'))), body, foot);
    p.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.metaKey && !e.isComposing) { e.preventDefault(); approve(); } });
    start();
    return p;
  }, { onClose: () => { open = false; S.handoffRefresh = null; const d = onDrop; onDrop = null; if (d) d(); } });
  return handle;
}
