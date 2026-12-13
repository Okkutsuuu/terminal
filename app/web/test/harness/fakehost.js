// A stand-in for the native host, for the browser harness only (serve.mjs). It answers the
// interface's messages the way the app does, with shells that just echo. It is never part of
// the app: the app's page does not load it.
//
// A test sets things up before the page boots by putting values in sessionStorage['okk-host']
// (a JSON object merged over `H` below), and looks at `window.__host` afterwards.
(() => {
  const C = window.__config;
  const H = window.__host = {
    launch: 'launchpad', workspaces: null, live: [], replay: {}, agents: [], recents: [], selfTest: false,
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

  const handle = (m) => {
    H.log.push(m);
    switch (m.type) {
      case 'boot':
        return {
          branding: C.branding, platforms: C.platforms, commands: C.commands, settings: H.settings,
          recents: H.recents, resumables: [], agents: H.agents,
          agentsKnown: [{ id: 'claude', name: 'Claude Code' }, { id: 'codex', name: 'Codex' }, { id: 'grok', name: 'Grok Build' }, { id: 'opencode', name: 'OpenCode' }],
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
      case 'info': return { running: false, cwd: (H.sessions[m.id] || {}).cwd || '/Users/you' };
      case 'close': delete H.sessions[m.id]; setTimeout(() => window.okk.exit(m.id, 0), 0); return null;
      case 'settings.set': H.settings[m.key] = m.value; return { ok: true, settings: H.settings };
      case 'settings.reset': H.settings[m.key] = C.settings[m.key]; return { settings: H.settings };
      case 'history': case 'history.forget': case 'project.opened': return { recents: H.recents, resumables: [] };
      case 'project.choose': return { path: null };
      case 'stage.cover': return { snapshot: null };
      case 'notifications.authorize': return { granted: false };
      default: return null;
    }
  };
  window.webkit = { messageHandlers: { okkutsu: { postMessage: (m) => new Promise((ok, no) => { try { ok(handle(m)); } catch (e) { no(e); } }) } } };
})();
