// A stand-in for the native host, for the browser harness only (serve.mjs). It answers the
// interface's messages the way the app does, with shells that just echo. It is never part of
// the app: the app's page does not load it.
//
// A test sets things up before the page boots by putting values in sessionStorage['okk-host']
// (a JSON object merged over `H` below), and looks at `window.__host` afterwards.
(() => {
  const C = window.__config;
  const H = window.__host = {
    launch: 'launchpad', workspaces: null, live: [], replay: {}, agents: [], agentsAll: null, recents: [], selfTest: false,
    switch: { favorites: [], recents: [] }, talks: {},
    a11y: { reduceMotion: false, increaseContrast: false, reduceTransparency: false, voiceOver: false },
    echo: true, nextID: 1, sessions: {}, log: [], acked: {}, sent: {}, settings: { ...C.settings },
    ...JSON.parse(sessionStorage.getItem('okk-host') || '{}'),
  };
  for (const l of H.live) { H.sessions[l.id] = { cols: l.cols, rows: l.rows }; H.nextID = Math.max(H.nextID, l.id + 1); }
  const bytes = (s) => new TextEncoder().encode(s).length;

  /// Output from a session, as the host sends it: text, with its size in bytes.
  H.output = (id, text) => {
    H.sent[id] = (H.sent[id] || 0) + bytes(text);
    window.okk.output({ [id]: text }, {}, { [id]: bytes(text) });
  };

  // ----- Unified conversations: a small stand-in for UnifiedHost and an agent -----
  const AGENTS = () => H.agentsAll || H.agents.map((a) => ({ ...a, installed: true, probed: true, vendor: '', models: [], efforts: [], capabilities: {}, native: {} }));
  const MODELS = [['m-small', 'Model Small'], ['m-large', 'Model Large']];
  const LEVELS = [['low', 'Low'], ['high', 'High']];
  const talkOptions = (t) => [
    { id: 'model', name: 'Model', category: 'model', type: 'select', value: t.model, choices: MODELS.map(([value, name]) => ({ value, name })) },
    { id: 'effort', name: 'Reasoning', category: 'thought_level', type: 'select', value: t.effort, choices: LEVELS.map(([value, name]) => ({ value, name })) },
    { id: 'web', name: 'Web search', category: 'other', type: 'boolean', value: t.web },
  ];
  const talkState = (t) => ({ phase: t.phase, agent: t.name, images: true, options: t.phase === 'asleep' ? [] : talkOptions(t), problem: t.problem || '', detail: '',
    signingIn: false, canReopen: !!t.agentSession, ...(t.usage ? { usage: t.usage } : {}) });
  // A change is copied as it stands when it is sent, the way the real host hands it over.
  const emit = (t, e) => { t.seq++; const batch = [{ id: t.id, seq: t.seq, e: JSON.parse(JSON.stringify(e)) }]; setTimeout(() => window.okk.unified(batch), 0); };
  const setPhase = (t, phase) => { t.phase = phase; emit(t, { op: 'state', state: talkState(t) }); };
  const putItem = (t, item) => { const i = t.items.findIndex((x) => x.id === item.id); if (i < 0) t.items.push(item); else t.items[i] = item; emit(t, { op: 'item', item }); };
  const presence = (t, state, reason = '') => setTimeout(() => window.okk.presence(t.id, { state, notice: state === 'needs', reason, cause: state === 'needs' ? 'permission' : '', agent: t.name, reporting: true }), 0);
  const agentSays = (t, text) => {
    const id = 'i' + (++t.n);
    putItem(t, { kind: 'agent', id, text: '' });
    const item = t.items.find((x) => x.id === id);
    for (const piece of [text.slice(0, 5), text.slice(5)]) { if (!piece) continue; item.text += piece; emit(t, { op: 'text', id, add: piece }); }
  };
  const endTurn = (t) => { setPhase(t, 'ready'); presence(t, 'idle'); };
  const talkPrompt = (t, text) => {
    putItem(t, { kind: 'user', id: 'i' + (++t.n), text });
    setPhase(t, 'working'); presence(t, 'working');
    const [word, ...rest] = text.trim().split(/\s+/);
    if (word === 'edit') {
      const tool = { kind: 'tool', id: 'i' + (++t.n), tool: 'edit', title: `Edit ${rest[0]}`, status: 'pending',
        changes: [{ path: `/Users/you/api/${rest[0]}`, added: 1, removed: 0, created: true, exact: true, lines: [['+', 'a new line']] }] };
      putItem(t, tool);
      t.asking = { tool, ask: { kind: 'permission', id: 'i' + (++t.n), tool: 'edit', title: `Edit ${rest[0]}`, paths: [`/Users/you/api/${rest[0]}`],
        options: [{ id: 'yes', name: 'Allow', kind: 'allow_once' }, { id: 'no', name: 'Reject', kind: 'reject_once' }] } };
      putItem(t, t.asking.ask);
      presence(t, 'needs', 'Wants to change a file');
    } else if (word === 'slow') {
      agentSays(t, 'working on it');
    } else if (word === 'fail') {
      t.problem = 'The agent stopped.'; setPhase(t, 'failed'); presence(t, 'needs', 'Stopped with an error');
    } else {
      agentSays(t, word === 'md' ? '**Bold** and `code`, a [link](https://example.com/x).\n\n```js\nlet a = 1;\n```\n\n- one\n- two\n\n<img src=x onerror="window.__pwned = 1">' : rest.join(' ') || 'ok');
      endTurn(t);
    }
  };

  // Conversations that were running when the interface started over (`live` entries of kind 'unified').
  for (const l of H.live) {
    if (l.kind !== 'unified') continue;
    const given = (H.liveTalks || {})[l.id] || {};
    H.talks[l.id] = { id: l.id, agent: l.agent, name: l.shell, cwd: '/Users/you/api', phase: 'ready', items: [], seq: 0, n: 100, model: 'm-large', effort: 'high', web: false,
      agentSession: l.agentSession || null, ...given };
  }

  const handle = (m) => {
    H.log.push(m);
    switch (m.type) {
      case 'agents.status': return { list: H.agents, all: AGENTS() };
      case 'agents.refresh': return null;
      case 'switch.favorite': {
        H.switch.favorites = H.switch.favorites.filter((k) => k !== m.key);
        if (m.on) H.switch.favorites.unshift(m.key);
        return { switch: H.switch };
      }
      case 'switch.used':
        H.switch.recents = [{ agent: m.agent, mode: m.mode, model: m.model, effort: m.effort }, ...H.switch.recents.filter((r) => !(r.agent === m.agent && r.model === m.model))];
        return { switch: H.switch };
      case 'agent.signIn': {
        const id = H.nextID++;
        H.sessions[id] = { cols: m.cols, rows: m.rows, cwd: m.cwd, signIn: m.agent };
        return { id, shell: 'zsh' };
      }
      case 'unified.open': {
        const a = AGENTS().find((x) => x.id === m.agent);
        if (!a || !a.unified) throw new Error('That agent cannot be used in Unified Mode on this Mac.');
        const id = H.nextID++;
        const t = H.talks[id] = { id, agent: a.id, name: a.name, cwd: m.cwd, phase: m.asleep ? 'asleep' : 'ready', items: [], seq: 0, n: 0,
          model: m.model || 'm-large', effort: m.effort || 'high', web: false, agentSession: m.resume || (m.asleep ? null : 'talk-' + id) };
        H.sessions[id] = { cwd: m.cwd, agent: a.id, kind: 'unified' };
        if (!m.asleep) emit(t, { op: 'state', state: talkState(t) });
        return { id, shell: a.name, cwd: m.cwd };
      }
      case 'unified.snapshot': { const t = H.talks[m.id]; return t ? { state: talkState(t), items: JSON.parse(JSON.stringify(t.items)), seq: t.seq, cwd: t.cwd } : {}; }
      case 'unified.start': {
        const t = H.talks[m.id];
        if (!t) return null;
        emit(t, { op: 'reset' }); t.items = []; t.problem = '';
        if (t.agentSession) putItem(t, { kind: 'agent', id: 'i' + (++t.n), text: 'An earlier reply, loaded again.' });
        else t.agentSession = 'talk-' + t.id;
        setPhase(t, 'ready'); presence(t, 'idle');
        return null;
      }
      case 'unified.prompt': { const t = H.talks[m.id]; if (!t || t.phase !== 'ready') return { ok: false }; talkPrompt(t, m.text); return { ok: true }; }
      case 'unified.cancel': {
        const t = H.talks[m.id];
        if (!t || t.phase !== 'working') return null;
        if (t.asking) { putItem(t, { ...t.asking.ask, chosen: 'cancelled' }); t.asking = null; }
        putItem(t, { kind: 'notice', id: 'i' + (++t.n), text: 'Stopped.', tone: 'info' });
        endTurn(t);
        return null;
      }
      case 'unified.answer': {
        const t = H.talks[m.id];
        if (!t || !t.asking || t.asking.ask.id !== m.item) return null;
        const { tool, ask } = t.asking; t.asking = null;
        putItem(t, { ...ask, chosen: m.option });
        putItem(t, { ...tool, status: m.option === 'yes' ? 'completed' : 'failed' });
        agentSays(t, m.option === 'yes' ? 'Edited.' : 'Not changed.');
        endTurn(t);
        return null;
      }
      case 'unified.option': {
        const t = H.talks[m.id];
        if (!t) return null;
        if (m.option === 'model') t.model = m.value; else if (m.option === 'effort') t.effort = m.value; else if (m.option === 'web') t.web = !!m.value;
        emit(t, { op: 'options', options: talkOptions(t) });
        return null;
      }
      case 'boot':
        return {
          branding: C.branding, platforms: C.platforms, commands: C.commands, settings: H.settings,
          recents: H.recents, resumables: [], agents: H.agents,
          agentsKnown: [{ id: 'claude', name: 'Claude Code' }, { id: 'codex', name: 'Codex' }, { id: 'grok', name: 'Grok Build' }, { id: 'opencode', name: 'OpenCode' }],
          agentsAll: AGENTS(), switch: H.switch,
          workspaces: H.workspaces, launch: H.launch, agentsDetected: true, persist: true, home: '/Users/you',
          loginShell: '/bin/zsh', a11y: H.a11y, active: true, fullscreen: false, selfTest: H.selfTest, stage: {}, live: H.live,
        };
      case 'spawn': {
        const id = H.nextID++;
        H.sessions[id] = { cols: m.cols, rows: m.rows, cwd: m.cwd, agent: m.agent };
        setTimeout(() => H.output(id, `you@mac ${m.cwd || '~'} % `), 0);
        return { id, shell: 'zsh' };
      }
      case 'input':
        if (H.echo && H.sessions[m.id]) setTimeout(() => H.output(m.id, m.data.replace(/\r/g, '\r\n')), 0);
        return null;
      case 'ack': H.acked[m.id] = (H.acked[m.id] || 0) + m.n; return null;
      case 'attach': return H.replay[m.id] ? { text: H.replay[m.id] } : {};
      case 'resize': if (H.sessions[m.id]) Object.assign(H.sessions[m.id], { cols: m.cols, rows: m.rows }); return null;
      case 'info': return { running: !!(H.talks[m.id] && H.talks[m.id].phase === 'working'), cwd: (H.sessions[m.id] || {}).cwd || '/Users/you' };
      case 'close': delete H.sessions[m.id]; delete H.talks[m.id]; setTimeout(() => window.okk.exit(m.id, 0), 0); return null;
      case 'settings.set': H.settings[m.key] = m.value; return { ok: true, settings: H.settings };
      case 'settings.reset': H.settings[m.key] = C.settings[m.key]; return { settings: H.settings };
      case 'history': case 'project.opened': return { recents: H.recents, resumables: [] };
      case 'history.forget': H.switch.recents = []; return { recents: [], resumables: [], switch: H.switch };
      case 'project.choose': return { path: H.choose || null };
      case 'stage.cover': return { snapshot: null };
      case 'notifications.authorize': return { granted: false };
      default: return null;
    }
  };
  window.webkit = { messageHandlers: { okkutsu: { postMessage: (m) => new Promise((ok, no) => { try { ok(handle(m)); } catch (e) { no(e); } }) } } };
})();
