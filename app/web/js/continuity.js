// Okkutsu Continuity in the interface (CONTINUITY.md): the project context panel, where the
// person reads, edits, clears and exports what is kept about a project, and the handoff sheet,
// where they read and approve exactly what a new agent is given. Nothing is sent from here: the
// sheet hands the approved text back to main.js, which starts the agent.
import { S, overlays, native, shortPath, confirmDialog, command } from './main.js';
import { h, frag } from './dom.js';
import { ico, kbd } from './icons.js';
import * as M from './switchmodel.js';
import * as C from './continuitymodel.js';

export function center(p, W, H) {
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

    const UNSAVED = 'This change could not be written to the disk. It is kept until Okkutsu quits.';
    const saveNotes = async (id, text) => {
      const r = await native('continuity.save', { root: root(), notes: { [id]: text } }).catch(() => null);
      if (r) data.context = r.context;
      status.textContent = !r || r.saved === false ? UNSAVED : '';
    };
    /// The list is sent with the number it was read at: a list that changed meanwhile (an
    /// agent's plan arrived) is not written over.
    const saveTasks = async (tasks) => {
      const r = await native('continuity.save', { root: root(), tasks, rev: c().taskRev }).catch(() => null);
      if (!r) { status.textContent = UNSAVED; return; }
      data.context = r.context;
      show(part, true);
      status.textContent = r.stale ? 'The tasks changed while you were editing: an agent updated its plan. They are shown as they are now. Make your change again.'
        : r.saved === false ? UNSAVED : '';
    };

    function head() {
      const g = data.git;
      const out = [h('h2', {}, c().name), h('div.sub', {}, shortPath(data.root)), h('div.gd', {}, C.gitLine(g, data.noAnswer))];
      if (g && g.filtersOff) out.push(h('div.gd', {}, 'This repository names filter programs of its own. Okkutsu does not run them, so a file can show as changed when only its time changed.'));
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
        h('div.sw-text', {}, h('div', {}, 'Keep context for this project'), h('span', {}, 'Kept on this Mac only. Okkutsu gives it to no agent unless you hand it over.')),
        switchBtn(c().enabled, 'Keep context for this project', async (on) => { const r = await native('continuity.save', { root: root(), enabled: on }); if (r) { data.context = r.context; show(part, true); } })));
    }

    function notes() {
      const out = [];
      for (const s of data.sections) {
        const t = area(c().notes[s.id], { 'aria-label': s.title, placeholder: s.hint, 'data-focus': `note-${s.id}`, maxlength: String((data.limits || {}).note || 16384) });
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
      const taskMax = (data.limits || {}).task || 500;
      const rows = h('div.task-rows', { role: 'list' });
      list.forEach((t, i) => {
        const mark = h(`button.tmark.${t.state}`, { 'aria-label': `${C.taskWord(t.state)}. Press to change`, title: C.taskWord(t.state),
          onclick: () => { list[i].state = C.taskNext(t.state); saveTasks(list); } }, t.state === 'done' ? frag(ico('check', 14)) : null);
        const text = h('input.text-field', { type: 'text', value: t.text, 'aria-label': 'Task', spellcheck: 'false', 'data-focus': `task-${i}`, maxlength: String(taskMax) });
        text.addEventListener('change', () => { list[i].text = text.value; saveTasks(list); });
        rows.append(h('div.trow', { role: 'listitem' }, mark, text, t.by === 'you' ? null : h('span.by', {}, `from ${t.by}'s plan`),
          h('button.ibtn', { 'aria-label': `Remove the task ${t.text}`, onclick: () => { list.splice(i, 1); saveTasks(list); } }, frag(ico('close', 14)))));
      });
      const add = h('input.text-field', { type: 'text', placeholder: 'Add a task and press return', 'aria-label': 'Add a task', spellcheck: 'false', 'data-focus': 'task-add', maxlength: String(taskMax) });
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
        // Everything that is kept from a session can be read here: nothing is kept out of sight.
        const kept = [];
        if ((s.asked || []).length) kept.push(h('div.kl', {}, 'Your last messages to it'), ...s.asked.map((x) => h('pre.sent', {}, x)));
        if (s.said) kept.push(h('div.kl', {}, 'Its last reply, which nobody checked'), h('pre.sent', {}, s.said));
        if ((s.files || []).length) kept.push(h('div.kl', {}, 'Files it said it changed'), h('pre.sent', {}, s.files.map(shortPath).join('\n')));
        const more = kept.length ? h('div.kept', {}, ...kept) : null;
        if (more) more.hidden = true;
        const fold = more ? h('button.fold', { 'aria-expanded': 'false', onclick: () => { more.hidden = !more.hidden; fold.setAttribute('aria-expanded', String(!more.hidden)); } }, frag(ico('chevron', 14)), 'What is kept from it') : null;
        rows.append(h('div.lr.sess', { role: 'listitem' }, h('div.t', {}, h('div', {}, s.agentName), h('span', {}, C.sessionLine(s)), r.how ? null : h('span', {}, r.text), fold, more), btn));
      }
      return [h('div.group', {}, h('div.gt', {}, 'Agent sessions'),
        h('div.gd', {}, 'Each agent keeps its own record of a session. Okkutsu keeps what is needed to return to it and, from a conversation in Okkutsu, your last messages, its last reply and the files it said it changed, so a handoff can say where things stood.'), rows)];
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
          h('div.gd', {}, `${x.provider}, ${x.billing}. ${C.outcomeLine(x)}. ${x.check}`), fold, pre));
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
      if (data.noAnswer) {
        // Without git's answer the project this folder belongs to is not known. Nothing is
        // shown or kept under a guess.
        body.append(h('h2', {}, 'Project context'), h('div.sub', {}, shortPath(data.folder)),
          h('div.group', {}, h('div.gt', {}, 'Git gave no answer about this folder'),
            h('div.gd', { role: 'status' }, 'Okkutsu could not find out which project this folder belongs to, so it shows and keeps nothing for it right now. Close this panel and open it again to try once more.')));
        return;
      }
      body.append(...head(), offNote());
      if (data.unreadable) {
        body.append(h('div.group', {}, h('div.gt', {}, 'What was kept for this project could not be read'),
          h('div.gd', { role: 'alert' }, 'The file was set aside, not deleted and not written over. What you see below starts empty. Clearing this project\'s context removes the file that was set aside too.')));
      }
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
/// null), fromName, onApprove(token, draft), onPlain(), onSignIn() }. The approved text stays with the
/// host: it is named by its token and never passes back through here. Returns the sheet's
/// handle: { step(id, state), fail(result, { show, drop }), close(), alive(), stopped(), sending(waits) }.
///
/// A task's brief (ORCHESTRATION.md) is read and approved on the same sheet. Then `ctx.brief` is
/// { id, title, canTrust (only where the agent's use comes out of a subscription), note } and
/// `ctx.prepare()` asks the host for the brief; `ctx.onUnprepared(why)`
/// is told when there is none, and `ctx.onClosed()` when the sheet goes away. The handle's
/// `trust()` says whether the person asked not to be shown this agent's briefs again in this run.
export function openHandoff(ctx) {
  const a = ctx.agent;
  const bill = M.billing(a);
  const brief = ctx.brief || null;
  let trust = false;
  const goText = brief ? `Send to ${a.name}${bill.kind === 'api' ? ' (API-billed)' : ''}` : `Hand over to ${a.name}`;
  const titleText = brief ? `Brief for ${brief.id}: ${a.name}` : `Hand over to ${a.name}`;
  let draft = null;
  let agreed = {};
  let busy = false;
  let open = true;
  let running = false;     // the switch is under way
  let stopAsked = false;
  let panel = null;
  let closeIt = () => {};
  let onDrop = null;       // ends what a failed switch left running, when the sheet goes away
  const stepEls = {};
  const body = h('div.hand-scroll');
  const foot = h('div.sw-foot');
  const status = h('div.why', { role: 'status' });

  function drawHead() {
    const last = brief
      ? [h('div.k', {}, 'Works in'), h('div.v', {}, draft && draft.where ? `${draft.where}${draft.branch ? `, a working copy of its own on the branch ${draft.branch}` : ", the project's own folder"}` : 'Its task\'s folder')]
      : [h('div.k', {}, 'From'), h('div.v', {}, ctx.fromName ? `${ctx.fromName}. Its session stays open in its tab.` : 'No agent session. Only what Okkutsu knows about the project.')];
    return h('div.sw-head', {}, h('h2', {}, titleText), brief ? h('div.sub', {}, brief.title) : null,
      h('div.kv', {},
        h('div.k', {}, 'Goes to'), h('div.v', {}, `${a.vendor}, through ${a.name} as it is signed in on this Mac. ${ctx.choice.mode === 'unified' ? 'It is sent as the first message of a conversation.' : `${a.name} is started with it as its first message.`}`),
        h('div.k', {}, 'Billing'), h('div.v', {}, h('b', {}, bill.word), bill.text ? `. ${bill.text}` : ''),
        ...last));
  }

  function drawRead() {
    body.textContent = '';
    foot.textContent = '';
    body.append(drawHead());
    if (!draft) { body.append(h('div.gd', { role: 'status' }, 'Reading the project…')); return; }
    const src = C.sourceCheck(draft.state, ctx.fromName || 'The agent');
    const sent = h('div.group', {}, h('div.gt', {}, 'What is sent'),
      h('div.gd', {}, `Only the text below, and only when you press the button. You can change any part or switch it off.${draft.removed ? ` Okkutsu took out ${draft.removed === 1 ? 'one thing that looked' : `${draft.removed} things that looked`} like a secret or a mail address; it shows as [removed] or [address removed].` : ''}${draft.kept ? '' : draft.noAnswer ? ' Git gave no answer about this folder, so the context kept for its project could not be found and is not offered.' : ' Project context is off for this project, so only what git says is offered.'}`));
    body.append(sent, h('p.fixed', {}, draft.intro));
    for (const s of draft.sections) {
      const t = area(s.text, { 'aria-label': s.title, 'data-part': s.id, maxlength: String(draft.partLimit || draft.limit) });
      t.addEventListener('input', () => { s.text = t.value; agreed = {}; count(); });
      const box = h('div.part', { 'data-id': s.id },
        h('div.switch-row', {}, h('div.sw-text', {}, h('div', {}, s.title), h('span', {}, C.KIND[s.kind] || '')),
          switchBtn(s.on, `Send the part: ${s.title}`, (on) => { s.on = on; box.classList.toggle('off', !on); t.disabled = !on; agreed = {}; count(); })), t);
      box.classList.toggle('off', !s.on);
      t.disabled = !s.on;
      body.append(box);
    }
    body.append(h('p.fixed', {}, draft.closing));
    const go = h('button.pill.primary.keys', { onclick: () => approve() }, goText, frag(kbd(['cmd', 'return'], true)));
    go.disabled = !src.ok;
    status.textContent = src.text;
    if (brief && brief.note) body.append(h('div.group', {}, h('div.gd', { role: 'status' }, brief.note)));
    // A brief has no "start without": its task is the reason its agent starts at all.
    const left = !brief ? h('button.small-btn', { onclick: () => { closeIt(); ctx.onPlain(); } }, 'Start without a handoff')
      : brief.canTrust ? h('label.trust', {}, switchBtn(trust, `Do not show me ${a.name}'s briefs again in this run`, (on) => { trust = on; }), h('span', {}, `Do not ask again for ${a.name} in this run`))
        : h('span.why.left', {}, bill.kind === 'api' ? 'API-billed: each brief is shown to you before it is sent.' : `${a.name} does not say that its use comes out of a subscription: each brief is shown to you before it is sent.`);
    foot.append(left, h('div.grow'), status, go);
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
    if (foot.go) { foot.go.disabled = !src.ok || n > draft.limit; foot.go.firstChild.textContent = goText; }
  }

  async function approve() {
    if (!draft || busy || (foot.go && foot.go.disabled)) return;
    busy = true;
    foot.go.disabled = true;
    const parts = () => draft.sections.map((s) => ({ id: s.id, on: s.on, text: s.text }));
    const asked = parts();
    const r = await native('handoff.compose', { token: draft.token, sections: asked }).catch(() => null);
    if (!open) return;
    if (r) draft.state = r.state;
    if (JSON.stringify(asked) !== JSON.stringify(parts())) {
      // The text changed while it was being checked. What was checked is not what is on screen
      // now, so nothing is sent on this press.
      busy = false; agreed = {};
      count();
      status.textContent = 'You changed the text while it was being checked. Press again to send it as it is now.';
      return;
    }
    const check = C.sendCheck(r, ctx.fromName || 'The agent', agreed);
    if (!check.ok) {
      busy = false;
      if (check.ask) {
        // A warning is shown once. Pressing again, with nothing changed, goes ahead.
        agreed[check.ask] = true;
        status.textContent = check.text;
        foot.go.disabled = false;
        foot.go.firstChild.textContent = brief ? 'Send anyway' : 'Hand over anyway';
        return;
      }
      count();
      status.textContent = check.text;
      if (r && r.tooLong) foot.go.disabled = true;
      return;
    }
    running = true; stopAsked = false;
    drawProgress();
    ctx.onApprove(draft.token, draft);
  }

  function drawProgress() {
    body.textContent = '';
    foot.textContent = '';
    body.append(drawHead());
    const list = h('ol.steps', { 'aria-label': 'The switch, step by step' });
    for (const [id, text] of C.steps(ctx.fromName, a.name, ctx.choice.mode, !!brief)) {
      stepEls[id] = h('li', { 'data-state': id === 'rest' || id === 'git' ? 'done' : 'wait' }, h('span.mk', { 'aria-hidden': 'true' }), h('span', {}, text));
      list.append(stepEls[id]);
    }
    body.append(h('div.group', {}, h('div.gt', {}, brief ? 'Starting' : 'Switching'),
      h('div.gd', {}, brief ? `${a.name} starts in a tab of its own, in its task's folder.` : 'Your workspace stays as it is until the new agent is ready.'), list));
    status.textContent = '';
    // Until the text leaves, the switch can be stopped and nothing is sent.
    const stop = h('button.small-btn', { 'data-act': 'stop', onclick: () => { stopAsked = true; stop.disabled = true; status.textContent = 'Stopping…'; } }, 'Stop');
    foot.append(stop, h('div.grow'), status);
    foot.stop = stop;
  }

  const handle = {
    alive: () => open,
    trust: () => trust,
    /// The person stopped the switch, with the button or by closing the sheet.
    stopped: () => stopAsked || !open,
    /// The text is leaving now. It cannot be taken back: what can still be stopped is the wait.
    sending(waits) {
      if (!foot.stop) return;
      if (waits && !stopAsked) { foot.stop.textContent = 'Stop waiting'; foot.stop.disabled = false; } else foot.stop.remove();
    },
    close: () => { onDrop = null; running = false; if (open) closeIt(); },
    step(id, state) {
      const el = stepEls[id];
      if (!el) return;
      el.setAttribute('data-state', state);
      if (state === 'now') status.textContent = `${el.textContent}…`;
    },
    /// The switch did not go through. Nothing of the workspace changed.
    fail(result, { show, drop }) {
      busy = false; running = false;
      onDrop = drop;
      for (const el of Object.values(stepEls)) if (el.getAttribute('data-state') === 'now') el.setAttribute('data-state', 'failed');
      status.textContent = '';
      const err = h('div.group', {}, h('div.gt', {}, brief ? `${brief.id}'s agent did not start` : 'The switch did not go through'),
        h('div.gd.err', { role: 'alert' }, brief ? `${result.error || `${a.name} could not be started.`} The task waits for you in the Agents panel.`
          : `${result.error || `${a.name} could not be started.`} Your workspace is as it was${ctx.fromName ? `, and ${ctx.fromName} is untouched` : ''}.`));
      body.append(err);
      foot.textContent = '';
      const shut = h('button.small-btn', { onclick: () => closeIt() }, 'Close');
      foot.append(shut);
      if (show) foot.append(h('button.small-btn', { onclick: () => { onDrop = null; closeIt(); show(); } }, `Show ${a.name}'s terminal`));
      if (result.signIn && a.canSignIn) foot.append(h('button.small-btn', { onclick: () => { closeIt(); ctx.onSignIn(); } }, `Sign in with ${a.name}`));
      // A task is tried again from its row, where its attempts are counted.
      if (brief) { shut.focus(); return; }
      const again = h('button.pill.primary', { onclick: () => { const d = onDrop; onDrop = null; if (d) d(); start(); } }, 'Try again');
      foot.append(h('div.grow'), again);
      again.focus();
    },
  };

  function start() {
    // After a failed try, what the person wrote is kept. What git says is read again.
    const kept = draft ? draft.sections : [];
    draft = null; agreed = {}; busy = false;
    drawRead();
    const asked = ctx.prepare ? ctx.prepare() : native('handoff.prepare', { from: ctx.from ? ctx.from.id : undefined, fromName: ctx.fromName || undefined,
      fromMode: ctx.from && ctx.from.kind === 'unified' ? 'unified' : 'native', cwd: ctx.cwd, to: a.id });
    asked.then((d) => {
      if (!open) return;
      // A part the person switched off stays off, whatever kind it is. Their words are kept
      // too, except in the parts Okkutsu reads fresh from the folder.
      for (const s of d.sections) { const o = kept.find((k) => k.id === s.id); if (o) { s.on = o.on; if (s.kind !== 'checked') s.text = o.text; } }
      draft = d;
      drawRead();
      // The focus is not put on the button that sends: only a click on it, or Command Return, sends.
      setTimeout(() => { if (open && panel) panel.focus(); }, 0);
    }, (e) => {
      if (!open) return;
      if (ctx.onUnprepared) { closeIt(); ctx.onUnprepared(e); } else status.textContent = 'The project could not be read.';
    });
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
    const p = h('div.panel.handoff', { role: 'dialog', 'aria-label': titleText, tabindex: '-1' });
    panel = p;
    center(p, 760, 700);
    p.append(h('button.ibtn.close', { 'aria-label': 'Close', onclick: close }, frag(ico('close'))), body, foot);
    p.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.metaKey && !e.isComposing) { e.preventDefault(); approve(); } });
    start();
    return p;
  }, { onClose: () => { open = false; S.handoffRefresh = null; const d = onDrop; onDrop = null; if (d) d(); if (ctx.onClosed) ctx.onClosed(); } });
  return handle;
}
