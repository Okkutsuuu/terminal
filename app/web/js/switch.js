// Okkutsu Switch: choose the agent, the mode, the model and the reasoning level for a session,
// and see who pays before starting. What it offers comes from switchmodel.js; this file draws it.
// A second, smaller picker changes the model and level of a running Unified conversation.
import { S, overlays, native, keyFor } from './main.js';
import { h, frag } from './dom.js';
import { ico, kbd } from './icons.js';
import { capKeys } from './keys.js';
import * as M from './switchmodel.js';
import { mark, forget, still } from './motion.js';

const fav = () => (S.switch && S.switch.favorites) || [];
const recents = () => (S.switch && S.switch.recents) || [];

async function toggleFavorite(agentId, modelId) {
  const key = M.favKey(agentId, modelId);
  const r = await native('switch.favorite', { key, on: !fav().includes(key) });
  if (r && r.switch) S.switch = r.switch;
}

function place(p, W, H) {
  const w = Math.min(W, innerWidth - 32), hh = Math.min(H, innerHeight - 76);
  Object.assign(p.style, { width: w + 'px', height: hh + 'px', left: Math.round((innerWidth - w) / 2) + 'px',
    top: Math.max(60, Math.min(110, Math.round((innerHeight - hh) / 2))) + 'px' });
}

/// A list of models with a search field above it. Returns { el, input, move(step), redraw() }.
function modelList({ rows, selected, onPick, onFavorite, label }) {
  const list = h('div.models', { role: 'listbox', 'aria-label': label, id: 'sw-models' });
  let shown = [];
  const redraw = () => {
    shown = rows();
    list.textContent = '';
    if (!shown.length) { list.append(h('div.nothing', {}, 'No model matches. Try fewer letters.')); return; }
    let last = null;
    shown.forEach((r, i) => {
      if (r.group && r.group !== last) list.append(h('div.mgroup', { role: 'presentation' }, r.group));
      last = r.group;
      const on = r.id === selected();
      const row = h(`div.mrow${on ? '.sel' : ''}`, { role: 'option', id: `sw-m${i}`, 'aria-selected': String(on), onclick: () => onPick(r) },
        h('span.lead', { html: on ? ico('check') : '' }),
        h('span.label', {}, r.typed ? `Use the name “${r.name}”` : r.name),
        r.isDefault ? h('span.detail', {}, 'its default') : (!r.own && !r.typed && r.id !== r.name ? h('span.detail', {}, r.id) : null));
      // The list is drawn again for every letter typed; only a choice that changed shows it.
      if (on) mark(row, 'switch:model', r.id, 'turned');
      if (onFavorite && !r.own && !r.typed) {
        row.append(h(`button.star${r.favorite ? '.on' : ''}`, { 'aria-label': r.favorite ? `Remove ${r.name} from favourites` : `Add ${r.name} to favourites`, 'aria-pressed': String(!!r.favorite),
          onclick: (e) => { e.stopPropagation(); onFavorite(r); } }, frag(ico(r.favorite ? 'starOn' : 'star'))));
      }
      list.append(row);
    });
    // Only the list scrolls to its selected row: the panel around it stays where it is.
    const cur = list.querySelector('.mrow.sel');
    if (cur) {
      const top = cur.offsetTop;   // the list is its rows' offset parent
      if (top < list.scrollTop) list.scrollTop = top; else if (top + cur.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + cur.offsetHeight - list.clientHeight;
    }
  };
  const move = (step) => {
    if (!shown.length) return;
    const i = shown.findIndex((r) => r.id === selected());
    onPick(shown[(Math.max(0, i) + step + shown.length) % shown.length], true);
  };
  return { el: list, redraw, move, first: () => shown[0] };
}

function effortSeg({ rows, selected, onPick, ownLabel }) {
  const seg = h('div.seg.efforts', { role: 'radiogroup', 'aria-label': 'Reasoning level' });
  const redraw = () => {
    seg.textContent = '';
    const all = [{ id: '', name: ownLabel }, ...rows()];
    all.forEach((e) => {
      const b = h('button', { role: 'radio', 'aria-checked': String(e.id === selected()), 'aria-pressed': String(e.id === selected()),
        tabindex: e.id === selected() ? '0' : '-1', onclick: () => onPick(e.id) }, e.name);
      if (e.id === selected()) mark(b, 'switch:effort', e.id, 'turned');
      seg.append(b);
    });
    seg.style.display = all.length > 1 ? '' : 'none';
  };
  seg.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const all = ['', ...rows().map((r) => r.id)];
    const i = all.indexOf(selected());
    onPick(all[(i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length]);
    const b = seg.querySelector('[aria-checked="true"]');
    if (b) b.focus();
  });
  return { el: seg, redraw };
}

/// The Switch. `ctx`: { from: the session being switched from (or null), prefer: agent id,
/// canHandoff: a handoff can be offered, handoff: it starts switched on, busy(): a sentence when
/// another agent is at work in the folder, onStart(choice, { handoff }) }.
export function openSwitch(ctx = {}) {
  const agents = S.agentsAll || [];
  let choice = M.initial(agents, recents(), ctx.prefer || null);
  if (!choice) return;
  forget('switch:');
  let query = '';
  let handoff = !!ctx.canHandoff && !!ctx.handoff;
  let capsOpen = false;
  let api = null;
  // What the agents say about themselves may have changed since the app started.
  native('agents.status').then((r) => { if (r && r.all) { S.agentsAll = r.all; S.agents = r.list; if (api) api.refresh(); } });

  overlays.show('switch', (close) => {
    const p = h('div.panel.settings.switch-panel', { role: 'dialog', 'aria-label': 'Switch: choose an agent, a mode and a model', tabindex: '-1' });
    place(p, 880, 680);
    const nav = h('nav', { 'aria-label': 'Agents' }, h('div.title', {}, 'Agents'));
    const body = h('div.body');
    const agent = () => (S.agentsAll || []).find((a) => a.id === choice.agent) || agents[0];
    const set = (next) => { choice = M.settle(agent(), { ...choice, ...next }); };

    const input = h('input', { type: 'text', placeholder: 'Search models', spellcheck: 'false', autocomplete: 'off', role: 'combobox',
      'aria-expanded': 'true', 'aria-controls': 'sw-models', 'aria-label': 'Search models' });
    const models = modelList({
      label: 'Models',
      rows: () => M.modelRows(agent(), choice.mode, { query, favorites: fav(), recents: recents() }),
      selected: () => choice.model,
      onPick: (r) => { set({ model: r.id }); drawChoice(); },
      onFavorite: async (r) => { await toggleFavorite(choice.agent, r.id); models.redraw(); },
    });
    const efforts = effortSeg({
      rows: () => M.effortRows(agent(), choice.mode, choice.model),
      selected: () => choice.effort,
      onPick: (id) => { set({ effort: id }); drawChoice(); },
      ownLabel: 'Its own',
    });
    const start = h('button.pill.primary.keys', { onclick: () => go() });
    const why = h('div.why', { role: 'status' });
    const head = h('div.sw-head');
    let headOf = null;
    const modeSeg = h('div.seg.modes', { role: 'radiogroup', 'aria-label': 'Mode' });
    const modeWhy = h('div.gd');
    const modelGroup = h('div.group');
    const effortGroup = h('div.group');
    const caps = h('div.group');
    const foot = h('div.sw-foot');
    const note = h('div.gd.sw-note');
    const mnote = h('div.gd');

    function drawNav() {
      nav.querySelectorAll('button').forEach((b) => b.remove());
      for (const a of S.agentsAll || []) {
        const b = h('button', { 'aria-current': a.id === choice.agent ? 'page' : null, 'aria-label': `${a.name}, ${a.vendor}. ${M.connection(a)}`,
          onclick: () => { choice = M.initial([a], recents(), a.id) || { agent: a.id, mode: null, model: '', effort: '' }; query = ''; input.value = ''; draw(); } },
        h('span.n', {}, a.name), h('span.s', {}, a.installed ? (a.signedIn === false ? 'Not signed in' : a.vendor) : 'Not found'));
        if (a.id === choice.agent) mark(b, 'switch:agent', a.id, 'turned');
        nav.append(b);
      }
    }

    function drawHead() {
      const a = agent();
      const b = M.billing(a);
      head.textContent = '';
      // This element stays while the others are made anew, so its fade is started by hand, and
      // only when the agent it describes has changed.
      if (headOf !== null && headOf !== a.id && !still()) {
        head.classList.remove('turned');
        void head.offsetWidth;
        head.classList.add('turned');
      }
      headOf = a.id;
      head.append(h('h2', {}, a.name),
        h('div.sub', {}, [a.vendor, a.version ? `version ${a.version}` : ''].filter(Boolean).join(', ')),
        h('div.kv', {},
          h('div.k', {}, 'Connection'), h('div.v', {}, M.connection(a)),
          h('div.k', {}, 'Billing'), h('div.v', {}, h('b', {}, b.word), b.text ? `. ${b.text}` : '')));
      const row = h('div.sw-actions');
      if (a.installed && a.canSignIn) {
        row.append(h('button.small-btn', { onclick: () => { close(); ctx.onSignIn && ctx.onSignIn(a.id); } }, a.signedIn === false ? `Sign in with ${a.name}` : 'Change account'));
      }
      row.append(h('button.small-btn', { onclick: async () => { await native('agents.refresh'); why.textContent = 'Checking again…'; } }, 'Check again'));
      head.append(row);
    }

    function drawModes() {
      const a = agent();
      modeSeg.textContent = '';
      const all = M.modes(a);
      for (const m of all) {
        const b = h('button', { role: 'radio', 'aria-checked': String(m.id === choice.mode), 'aria-pressed': String(m.id === choice.mode), disabled: m.ok ? null : true,
          'aria-label': m.ok ? `${m.name} Mode` : `${m.name} Mode, not available. ${m.why}`, onclick: () => { set({ mode: m.id }); draw(); } }, m.name);
        if (m.id === choice.mode) mark(b, 'switch:mode', `${a.id}:${m.id}`, 'turned');
        modeSeg.append(b);
      }
      const un = all.find((m) => m.id === 'unified');
      modeWhy.textContent = choice.mode === 'unified'
        ? `Okkutsu draws the conversation. ${a.name} does the work with its own tools, and every permission request waits for your answer.`
        : choice.mode === 'native' ? `${a.name}'s own terminal interface, unchanged, in a real terminal.${un.ok ? '' : ` Unified Mode is not offered: ${un.why}`}`
          : M.connection(a);
    }

    function drawChoice() {
      const a = agent();
      const c = M.controls(a, choice.mode || 'native');
      modelGroup.style.display = choice.mode && c.model ? '' : 'none';
      effortGroup.style.display = choice.mode && c.effort ? '' : 'none';
      models.redraw();
      efforts.redraw();
      const label = M.startLabel(a, choice, { handoff: hand() });
      start.textContent = '';
      start.append(label.text, frag(kbd(['return'], true)));
      start.disabled = !label.ok;
      why.textContent = label.why;
      mnote.textContent = a.modelsFromAgent ? `This list comes from ${a.name} itself.` : (a.modelsNote || '');
      note.textContent = !choice.mode ? '' : [
        !c.model && !c.effort ? `${a.name} chooses its model itself. Change it inside ${a.name}.` : '',
        ctx.from ? 'This starts a new session. The one you have stays open in its tab.' : '',
        ctx.busy ? ctx.busy() : '',
      ].filter(Boolean).join(' ');
      if (handSwitch) {
        // Offered only where the agent can really be given a first message.
        const can = !choice.mode || M.takesHandoff(a, choice.mode);
        handSwitch.disabled = !can;
        handSwitch.setAttribute('aria-checked', String(handoff && can));
        handText.textContent = can ? 'You read and approve exactly what is sent before anything starts.'
          : `${a.name} cannot be started with a first message in its own terminal here, so nothing can be handed to it there.`;
      }
    }

    function drawCaps() {
      const a = agent();
      caps.textContent = '';
      if (!choice.mode) return;
      const rows = M.capabilityRows(a, choice.mode);
      const btn = h('button.fold', { 'aria-expanded': String(capsOpen), onclick: () => { capsOpen = !capsOpen; drawCaps(); } }, frag(ico('chevron', 14)),
        `What works in ${choice.mode === 'unified' ? 'Unified' : 'Native'} Mode`);
      caps.append(btn);
      if (!capsOpen) return;
      const table = h('div.caps', { role: 'list' });
      for (const r of rows) {
        table.append(h(`div.cap.${r.level}`, { role: 'listitem' }, h('span.c-l', {}, r.label), h('span.c-w', {}, r.word), h('span.c-n', {}, r.note)));
      }
      caps.append(table, h('div.gd', {}, a.checkedWith ? `Checked with ${a.name} ${a.checkedWith}.` : `Not checked on a Mac yet.`));
    }

    const handText = h('span', {}, '');
    const handSwitch = ctx.canHandoff ? h('button.switch', { role: 'switch', 'aria-checked': String(handoff), 'aria-label': 'Hand over this project\'s context',
      onclick: () => { handoff = !handoff; drawChoice(); } }) : null;
    const handoffRow = handSwitch ? h('div.switch-row', {}, h('div.sw-text', {}, h('div', {}, 'Hand over this project\'s context'), handText), handSwitch) : null;
    const hand = () => handoff && !!choice.mode && M.takesHandoff(agent(), choice.mode);

    function draw() { drawNav(); drawHead(); drawModes(); drawChoice(); drawCaps(); }

    function go() {
      const a = agent();
      const label = M.startLabel(a, choice, { handoff: hand() });
      if (!label.ok) return;
      close();
      ctx.onStart({ ...choice }, { handoff: hand() });
    }

    input.addEventListener('input', () => { query = input.value; models.redraw(); });
    p.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && e.target.tagName !== 'BUTTON') {
        e.preventDefault();
        // With something typed, return first picks the best match; a second return starts.
        const first = models.first();
        if (query.trim() && first && first.id !== choice.model) { set({ model: first.id }); query = ''; input.value = ''; drawChoice(); } else go();
      } else if (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        const list = S.agentsAll || [];
        const i = list.findIndex((a) => a.id === choice.agent);
        const a = list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length];
        choice = M.initial([a], recents(), a.id) || { agent: a.id, mode: null, model: '', effort: '' };
        query = ''; input.value = '';
        draw();
      } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && e.target === input) {
        e.preventDefault();
        models.move(e.key === 'ArrowDown' ? 1 : -1);
      }
    });

    modelGroup.append(h('div.gt', {}, 'Model'), h('div.field', {}, frag(ico('search')), input), models.el, mnote);
    effortGroup.append(h('div.gt', {}, 'Reasoning level'), efforts.el);
    foot.append(h('div.hints', { 'aria-hidden': 'true' }, h('span', {}, frag(kbd(['alt', 'up'])), frag(kbd(['alt', 'down'])), 'Agent'), h('span', {}, frag(kbd(['up'])), frag(kbd(['down'])), 'Model')),
      h('div.grow'), why, start);
    const x = h('button.ibtn.close', { 'aria-label': 'Close', onclick: close }, frag(ico('close')));
    const scroll = h('div.sw-scroll', {}, head, h('div.group', {}, h('div.gt', {}, 'Mode'), modeSeg, modeWhy), modelGroup, effortGroup, note, handoffRow, caps);
    body.append(x, scroll, foot);
    p.append(nav, body);
    api = { refresh: () => { if (document.contains(p)) { set({}); draw(); } } };
    S.switchRefresh = api.refresh;
    draw();
    setTimeout(() => (modelGroup.style.display === 'none' ? start : input).focus(), 0);
    return p;
  }, { onClose: () => { S.switchRefresh = null; api = null; } });
}

/// The model and reasoning level of a running Unified conversation, from the conversation's
/// own live options. A pick is sent to the agent at once; what the agent answers is what shows.
export function openOptions(session, { onSwitch }) {
  forget('switch:');
  const view = session.view;
  const options = () => view.state.options || [];
  const byCat = (cat) => options().find((o) => o.category === cat && o.type === 'select');
  const send = (o, value) => native('unified.option', { id: session.id, option: o.id, value });
  let query = '';
  overlays.show('options', (close) => {
    const p = h('div.panel.palette.options', { role: 'dialog', 'aria-label': `Model and reasoning level for ${view.name}` });
    const input = h('input', { type: 'text', placeholder: 'Search models', spellcheck: 'false', autocomplete: 'off', role: 'combobox', 'aria-expanded': 'true',
      'aria-controls': 'sw-models', 'aria-label': 'Search models', autofocus: true });
    const asAgent = () => {
      const m = byCat('model');
      return { id: session.agent, name: view.name, installed: true, unified: true, models: m ? m.choices.map((c) => ({ id: c.value, name: c.name })) : [],
        efforts: ['x'], native: {} };
    };
    const models = modelList({
      label: 'Models',
      rows: () => M.modelRows(asAgent(), 'unified', { query, favorites: fav(), recents: recents() }).filter((r) => !r.own && !r.typed),
      selected: () => (byCat('model') || {}).value,
      onPick: (r, byKey) => { const m = byCat('model'); if (m && r.id !== m.value) send(m, r.id); if (!byKey) close(); },
      onFavorite: async (r) => { await toggleFavorite(session.agent, r.id); models.redraw(); },
    });
    const efforts = effortSeg({
      rows: () => ((byCat('thought_level') || {}).choices || []).map((c) => ({ id: c.value, name: M.effortName(c.value) === c.value ? c.name : M.effortName(c.value) })),
      selected: () => (byCat('thought_level') || {}).value || '',
      onPick: (id) => { const o = byCat('thought_level'); if (o && id) send(o, id); },
      ownLabel: '',
    });
    const level = h('div.gt', {}, 'Reasoning level');
    const others = h('div.others');
    const usage = h('div.gd');
    const redraw = () => {
      models.redraw();
      efforts.redraw();
      efforts.el.firstChild && !efforts.el.firstChild.textContent && efforts.el.firstChild.remove();   // no "its own" here: the level is live
      efforts.el.style.display = level.style.display = byCat('thought_level') ? '' : 'none';
      others.textContent = '';
      for (const o of options()) {
        if (o.category === 'model' || o.category === 'thought_level') continue;
        if (o.type === 'boolean') {
          others.append(h('div.switch-row', {}, h('div.sw-text', {}, h('div', {}, o.name)),
            h('button.switch', { role: 'switch', 'aria-checked': String(!!o.value), 'aria-label': o.name, onclick: () => send(o, !o.value) })));
        } else if (o.type === 'select' && (o.choices || []).length <= 6) {
          const seg = h('div.seg', { role: 'radiogroup', 'aria-label': o.name });
          for (const c of o.choices) seg.append(h('button', { role: 'radio', 'aria-checked': String(c.value === o.value), 'aria-pressed': String(c.value === o.value), onclick: () => send(o, c.value) }, c.name));
          others.append(h('div.gt', {}, o.name), seg);
        }
      }
      const u = view.state.usage;
      usage.textContent = u && u.size ? `${view.name} reports ${u.used.toLocaleString()} of ${u.size.toLocaleString()} tokens of context used${u.cost ? `, ${u.cost.amount} ${u.cost.currency} so far` : ''}.` : '';
    };
    view.onOptionsChanged = redraw;
    input.addEventListener('input', () => { query = input.value; models.redraw(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); models.move(e.key === 'ArrowDown' ? 1 : -1); }
      else if (e.key === 'Enter') { e.preventDefault(); const f = models.first(); if (query.trim() && f) { const m = byCat('model'); if (m && f.id !== m.value) send(m, f.id); } close(); }
    });
    p.append(h('div.field', {}, frag(ico('search', 18)), input), models.el,
      h('div.opt-foot', {}, level, efforts.el, others, usage,
        h('div.row2', {}, h('button.small-btn', { onclick: () => { close(); onSwitch(); } }, 'Switch agent', frag(kbd(capKeys(keyFor('switch.open'))))))));
    redraw();
    const w = 560;
    Object.assign(p.style, { width: w + 'px', left: Math.max(8, Math.round((innerWidth - w) / 2)) + 'px', top: Math.max(60, Math.min(124, innerHeight * 0.14)) + 'px' });
    return p;
  }, { onClose: () => { view.onOptionsChanged = null; } });
}
