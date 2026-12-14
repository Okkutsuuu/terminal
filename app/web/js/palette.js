// The command palette: commands, sessions and projects, grouped as Sessions, Stage and
// Workspace, each with its shortcut. It is what lets the bar stay short.
import { S, sessions, overlays, command, keyFor, label, needsYou, focusSession, focused, ws, center, shortPath, resume, useProfile } from './main.js';
import { h, frag } from './dom.js';
import { ico, kbd, presence, mark } from './icons.js';
import { capKeys } from './keys.js';
import { rank } from './fuzzy.js';

const ICON = {
  'session.new': 'plus', 'session.close': 'close', 'session.next': 'down', 'session.prev': 'up', 'session.splitRight': 'split',
  'session.splitDown': 'splitDown', 'session.focusLeft': 'focus', 'session.focusRight': 'focus', 'session.focusUp': 'focus',
  'session.focusDown': 'focus', 'terminal.find': 'search', 'terminal.clear': 'clear', 'terminal.bigger': 'prompt',
  'terminal.smaller': 'prompt', 'terminal.actualSize': 'prompt', 'stage.toggle': 'stage', 'stage.float': 'float',
  'stage.openLink': 'external', 'stage.openInBrowser': 'window', 'workspace.new': 'plus', 'workspace.open': 'folder',
  'workspace.close': 'close', 'settings': 'sliders', 'switch.open': 'swap', 'continuity.open': 'file', 'agents.open': 'agents',
  'session.attachImage': 'attach',
};
const GROUPS = ['Sessions', 'Stage', 'Workspace'];

function title(c) {
  const st = S.stage.state;
  switch (c.id) {
    case 'stage.toggle': return S.stage.visible ? 'Hide the Stage' : 'Show the Stage';
    case 'stage.float': return S.stage.live && S.stage.live.mode === 'floating' ? 'Dock the Stage beside the terminal' : 'Float the Stage above other windows';
    case 'stage.playPause': return st.playing ? 'Pause the Stage' : 'Play the Stage';
    case 'stage.mute': return st.muted ? 'Unmute the Stage' : 'Mute the Stage';
    case 'appearance.toggle': return S.dark ? 'Switch to the light appearance' : 'Switch to the dark appearance';
    default: return c.title;
  }
}

function lead(c) {
  const st = S.stage.state;
  if (c.id === 'stage.playPause') return ico(st.playing ? 'pause' : 'play');
  if (c.id === 'stage.mute') return ico(st.muted ? 'volume' : 'muted');
  if (c.id === 'stage.float' && S.stage.live && S.stage.live.mode === 'floating') return ico('dock');
  if (c.id === 'appearance.toggle') return ico(S.dark ? 'sun' : 'moon');
  if (c.id === 'workspace.launchpad') return mark(12);
  return ico(ICON[c.id] || 'prompt');
}

function available(c, inWs) {
  const st = S.stage.state;
  if (c.id === 'palette' || c.id.startsWith('session.goto') || c.id === 'session.needsYou' || c.id === 'session.new') return false;
  if (c.id === 'switch.open') return true;
  // Find and clear act on a terminal; a conversation has neither.
  if (c.id === 'terminal.find' || c.id === 'terminal.clear') return inWs && !!focused() && focused().kind === 'terminal';
  if (c.group === 'Sessions') return inWs;
  if (c.id === 'stage.playPause') return !!st.url && (st.canPause || !!st.quiet);
  if (c.id === 'stage.mute') return !!st.url && st.canMute;
  if (c.id === 'stage.openInBrowser') return !!st.canOpenOutside;
  if (c.id === 'stage.float') return S.stage.visible || inWs;
  if (c.id === 'workspace.close') return inWs;
  if (c.id === 'workspace.launchpad') return inWs;
  return true;
}

function items() {
  const out = [];
  const inWs = S.screen === 'workspace' && !!ws();
  const add = (group, it) => out.push({ group, ...it });

  const nyou = needsYou();
  if (nyou) add('Sessions', { title: 'Go to the session that needs you', detail: `${label(nyou)}: ${nyou.presence.reason}`, lead: presence('needs'), keys: keyFor('session.needsYou'), run: () => focusSession(nyou.id, true) });
  S.workspaces.forEach((w, wi) => w.ids.forEach((id, i) => {
    const s = sessions.get(id);
    if (!s) return;
    const here = wi === S.current && inWs;
    add('Sessions', {
      title: `Go to ${label(s)}`, keywords: `${w.name} ${s.program || ''} ${s.shell}`,
      detail: s.presence.notice ? s.presence.reason : (here ? '' : w.name),
      lead: presence(s.exited !== null ? 'idle' : s.presence.state), keys: here && i < 9 ? keyFor('session.goto' + (i + 1)) : '',
      run: () => focusSession(id),
    });
  }));
  if (inWs) {
    add('Sessions', { title: 'New shell session', keywords: 'new session tab zsh terminal', lead: ico('plus'), keys: keyFor('session.new'), run: () => command('session.newShell') });
    for (const a of S.agents) add('Sessions', { title: `New ${a.name} session`, keywords: 'new session agent', lead: ico('plus'), run: () => command('session.newAgent', { agent: a.id }) });
  }
  for (const c of S.commands) {
    if (!available(c, inWs)) continue;
    add(GROUPS.includes(c.group) ? c.group : 'Workspace', { title: title(c), keywords: c.title, lead: lead(c), keys: keyFor(c.id), run: () => command(c.id) });
  }
  for (const id of S.settings['stage.platforms'] || []) {
    const p = S.platforms.find((x) => x.id === id);
    if (p) add('Stage', { title: `Watch ${p.name} in the Stage`, keywords: 'stage platform video', lead: ico('stage'), run: () => command('stage.platform', { id: p.id }) });
  }
  const prof = S.stage.profiles;
  if (prof.profiles.length > 1) for (const p of prof.profiles) if (p.id !== prof.current) add('Stage', { title: `Use the Stage profile ${p.name}`, keywords: 'stage profile account sign in', lead: ico('person'), run: () => useProfile(p.id) });
  if (S.workspaces.length > 1) S.workspaces.forEach((w, i) => { if (i !== S.current || !inWs) add('Workspace', { title: `Switch to ${w.name}`, detail: shortPath(w.root), keywords: 'workspace project', lead: ico('folder'), run: () => command('workspace.switch', { index: i }) }); });
  const canResume = new Set(S.agents.filter((a) => a.canResume).map((a) => a.id));
  for (const r of S.resumables) if (canResume.has(r.agent)) add('Workspace', { title: `Resume ${r.name} in ${r.project}`, detail: r.title || '', keywords: 'resume continue agent', lead: presence('idle'), run: () => resume(r) });
  for (const p of S.recents) if (!S.workspaces.some((w) => w.root === p.path)) add('Workspace', { title: `Open ${p.name}`, detail: shortPath(p.path), keywords: `project recent ${p.path}`, lead: ico('folder'), run: () => command('workspace.openPath', { path: p.path }) });
  return out;
}

export function openPalette() {
  const all = items();
  overlays.show('palette', (close) => {
    const p = h('div.panel.palette', { role: 'dialog', 'aria-label': 'Command palette' });
    const input = h('input', { type: 'text', placeholder: 'Search commands, sessions and projects', spellcheck: 'false', autocomplete: 'off',
      role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'pal-list', 'aria-autocomplete': 'list', autofocus: true });
    const list = h('div.list', { id: 'pal-list', role: 'listbox', 'aria-label': 'Results' });
    let shown = [], sel = 0;

    const draw = () => {
      const q = input.value;
      const ranked = rank(q, all);
      // Groups in their fixed order with no query; ordered by their best match with one.
      const order = q.trim() ? [...new Set(ranked.map((x) => x.group))] : GROUPS;
      shown = order.flatMap((g) => ranked.filter((x) => x.group === g));
      sel = Math.min(sel, Math.max(0, shown.length - 1));
      list.innerHTML = '';
      if (!shown.length) { list.append(h('div.nothing', {}, 'Nothing matches. Try fewer letters.')); input.removeAttribute('aria-activedescendant'); return; }
      let last = null;
      shown.forEach((it, i) => {
        if (it.group !== last) { list.append(h('div.group', { role: 'presentation' }, it.group)); last = it.group; }
        const row = h(`button.row${i === sel ? '.sel' : ''}`, { id: `pal-${i}`, role: 'option', 'aria-selected': String(i === sel), tabindex: '-1',
          onclick: () => { close(); it.run(); }, onmousemove: () => { if (sel !== i) { sel = i; highlight(); } } });
        row.append(h('span.lead', { html: it.lead || '' }), h('span.label', {}, it.title));
        if (it.detail) row.append(h('span.detail', {}, it.detail));
        const keys = capKeys(it.keys);
        if (keys.length) row.append(frag(kbd(keys)));
        list.append(row);
      });
      highlight();
    };
    const highlight = () => {
      list.querySelectorAll('.row').forEach((r, i) => { r.classList.toggle('sel', i === sel); r.setAttribute('aria-selected', String(i === sel)); });
      const r = list.querySelector(`#pal-${sel}`);
      if (r) { input.setAttribute('aria-activedescendant', r.id); r.scrollIntoView({ block: 'nearest' }); }
    };
    input.addEventListener('input', () => { sel = 0; draw(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (shown.length) { sel = (sel + 1) % shown.length; highlight(); } }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (shown.length) { sel = (sel - 1 + shown.length) % shown.length; highlight(); } }
      else if (e.key === 'Enter') { e.preventDefault(); const it = shown[sel]; if (it) { close(); it.run(); } }
    });
    p.append(h('div.field', {}, frag(ico('search', 18)), input), list,
      h('div.foot', { 'aria-hidden': 'true' }, h('span', {}, frag(kbd(['up'])), frag(kbd(['down'])), 'Move'), h('span', {}, frag(kbd(['return'])), 'Run')));
    draw();
    center(p, 660);
    return p;
  });
}
