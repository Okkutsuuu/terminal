// A stand-in for the native host, for the browser harness only (serve.mjs). It answers the
// interface's messages the way the app does, with shells that just echo. It is never part of
// the app: the app's page does not load it.
//
// A test sets things up before the page boots by putting values in sessionStorage['okk-host']
// (a JSON object merged over `H` below), and looks at `window.__host` afterwards.
(() => {
  const C = window.__config;
  const H = window.__host = {
    launch: 'launchpad', workspaces: null, live: [], replay: {}, agents: [], agentsAll: null, recents: [], resumables: [], selfTest: false,
    switch: { favorites: [], recents: [] }, talks: {},
    // Project context: what git "says", the kept context by root, and how agents behave when started.
    git: { branch: 'main', head: 'abc123def456', upstream: null, ahead: 0, behind: 0, worktree: false, count: 2, truncated: false,
      changes: [{ path: 'src/retry.ts', code: ' M' }, { path: 'notes.txt', code: '??' }] },
    contexts: {}, handoffs: {}, moved: [], startAs: {}, nativeUp: true,
    // Pictures: what the host holds, what the next drop, choice or paste brings ([{ name, kind }],
    // kind 'picture', 'file' or 'bad'), and the agents that say they take no images.
    pictures: {}, bring: [], noImages: [],
    // The Stage's profiles, and the one in use.
    profiles: [{ id: 'main', name: 'Main' }], profile: 'main',
    a11y: { reduceMotion: false, increaseContrast: false, reduceTransparency: false, voiceOver: false },
    // Runs of several agents: what is kept per project, what an agent "wrote" as its report
    // (by task), what git "says" each task changed, how the tests end (in order; 0 when none
    // is left), and whether a working copy's changes fit. `noCopies`: why the repository gets
    // no working copies. `ignored`: how much git ignores in a copy. `unstaged`: branches whose
    // staged work the person took out of their folder again. `review`: what to add to what
    // a look at a copy's changes answers (a long diff, a Git LFS file).
    orch: {}, plain: false, reports: {}, changedBy: {}, outside: {}, testExits: [], testsHang: false, merge: 'clean',
    noCopies: '', ignored: 1, unstaged: [], review: {},
    echo: true, nextID: 1, sessions: {}, log: [], acked: {}, sent: {}, settings: { ...C.settings },
    ...JSON.parse(sessionStorage.getItem('okk-host') || '{}'),
  };
  for (const l of H.live) { H.sessions[l.id] = { cols: l.cols, rows: l.rows }; H.nextID = Math.max(H.nextID, l.id + 1); }
  const bytes = (s) => new TextEncoder().encode(s).length;
  const PROFILE_RULE = 'Use a name of 1 to 32 characters that no other profile has.';
  const profilesInfo = (error) => ({ profiles: H.profiles.map((p) => ({ ...p })), current: H.profile, max: 6, ...(error ? { error } : {}) });
  const profileName = (t) => { const c = String(t || '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2060\ufeff\u00ad\u202a-\u202e\u2066-\u2069\u061c\u115f\u1160\u180e\u2800\u3164\uffa0]/g, '').trim(); return c && [...c].length <= 32 ? c : null; };

  /// Output from a session, as the host sends it: text, with its size in bytes.
  H.output = (id, text) => {
    H.sent[id] = (H.sent[id] || 0) + bytes(text);
    window.okk.output({ [id]: text }, {}, { [id]: bytes(text) });
  };

  // ----- Unified conversations: a small stand-in for UnifiedHost and an agent -----
  const AGENTS = () => H.agentsAll || H.agents.map((a) => ({ ...a, installed: true, probed: true, vendor: '', models: [], efforts: [], capabilities: {}, native: { prompt: a.id !== 'opencode' } }));
  const MODELS = [['m-small', 'Model Small'], ['m-large', 'Model Large']];
  const LEVELS = [['low', 'Low'], ['high', 'High']];
  const talkOptions = (t) => [
    { id: 'model', name: 'Model', category: 'model', type: 'select', value: t.model, choices: MODELS.map(([value, name]) => ({ value, name })) },
    { id: 'effort', name: 'Reasoning', category: 'thought_level', type: 'select', value: t.effort, choices: LEVELS.map(([value, name]) => ({ value, name })) },
    { id: 'web', name: 'Web search', category: 'other', type: 'boolean', value: t.web },
  ];
  const talkState = (t) => ({ phase: t.phase, agent: t.name, images: !H.noImages.includes(t.agent), options: t.phase === 'asleep' ? [] : talkOptions(t), problem: t.problem || '', detail: '',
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

  // ----- Project context and handoffs: a small stand-in for ContinuityHost -----
  const SECTIONS = [['objectives', 'What this project is for'], ['requirements', 'What you asked for'], ['decisions', 'Decisions'],
    ['instructions', 'Instructions for agents'], ['defects', 'Known problems'], ['tests', 'Tests and what was verified']];
  const rootOf = (m) => (m.id !== undefined && H.sessions[m.id] && H.sessions[m.id].cwd) || m.cwd || '/Users/you';
  const context = (root) => (H.contexts[root] = H.contexts[root] || { root, name: root.split('/').pop() || root, enabled: true, notes: {}, tasks: [], taskRev: 0, sessions: [], handoffs: [] });
  const on = () => H.settings['continuity.enabled'] !== false;
  const record = (id, agent, name, mode, m) => {
    if (!on()) return;
    const c = context(m.cwd);
    if (!c.enabled) return;
    const sid = m.resumeSession || m.resume || (mode === 'native' ? 'native-' + id : null);
    const old = sid && typeof sid === 'string' ? c.sessions.find((x) => x.agent === agent && x.agentSession === sid) : null;
    const rec = old || { key: 'k' + id, agent, agentName: name, mode, agentSession: typeof sid === 'string' ? sid : null, model: m.model || '', effort: m.effort || '',
      folder: m.cwd, started: new Date().toISOString(), asked: [], said: '', files: [] };
    if (!old) c.sessions.push(rec);
    H.sessions[id].record = rec.key;
  };
  const sessionState = (id) => {
    const t = H.talks[id];
    if (t) return t.asking ? 'needs' : t.phase === 'working' ? 'working' : 'resting';
    const ss = H.sessions[id];
    if (!ss) return 'none';
    return ss.state || (ss.agent ? 'resting' : 'resting');
  };
  const secret = /\bsk-[A-Za-z0-9_-]{20,}/g;
  const ORIGIN = { checked: 'read from the folder by Okkutsu Terminal', yours: 'written by the person', reported: 'said by an agent earlier; nobody checked it', ask: 'from the person' };
  const compose = (d) => [d.intro, ...d.sections.filter((x) => x.on && x.text.trim()).map((x) => `## ${x.title} (${ORIGIN[x.kind]})\n${x.text.trim()}`), d.closing].join('\n\n');
  /// The approved text of a handoff, once, for the agent it was prepared for: like ContinuityHost.take.
  const take = (token, agent) => {
    const d = H.handoffs[token];
    if (!d || !d.ready || d.taken || d.to !== agent || !d.text) return null;
    d.taken = true;
    return d.text;
  };
  const talkPrompt = (t, text, images = []) => {
    const user = { kind: 'user', id: 'i' + (++t.n), text, ...(images.length ? { images: images.map((p) => ({ name: p.name, thumb: p.thumb })), sent: 'pending' } : {}) };
    putItem(t, user);
    setPhase(t, 'working'); presence(t, 'working');
    const [word, ...rest] = text.trim().split(/\s+/);
    // Like the app: the pictures count as received when the agent first shows it took the turn.
    if (images.length && word !== 'slow') setTimeout(() => putItem(t, { ...user, sent: word === 'refuse' ? 'no' : 'yes' }), 0);
    if (word === 'refuse') { putItem(t, { kind: 'notice', id: 'i' + (++t.n), text: 'The agent did not take the message.', tone: 'error' }); endTurn(t); return; }
    if (word === 'image') { agentSays(t, `Images received: ${images.length}.`); endTurn(t); return; }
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

  // ----- Runs of several agents: a small stand-in for OrchestrationHost -----
  const book = (root) => {
    const k = (H.orch[root] = H.orch[root] || {});
    for (const [key, v] of Object.entries({ run: null, areas: [], starts: {}, marks: {}, testCommand: '', unread: {}, files: {} })) if (k[key] === undefined) k[key] = v;
    return k;
  };
  /// Staged before, and still in the person's folder as it was staged.
  const held = (a) => !!a.integrated && !H.unstaged.includes(a.branch);
  const ownerOf = (run, id, seen = []) => {
    const t = run.tasks.find((x) => x.id === id);
    if (!t || !run.git || seen.includes(id)) return null;
    if (t.area === 'own') return t.id;
    const m = /^with:(T\d+)$/.exec(t.area || '');
    return m ? ownerOf(run, m[1], [...seen, id]) : null;
  };
  const named = (m) => {
    const k = book(m.root);
    const t = k.run && k.run.tasks.find((x) => x.id === m.task);
    if (!t) throw new Error("That task is not in this project's run.");
    return { k, run: k.run, t };
  };
  const placeOf = (k, run, id, root) => { const o = ownerOf(run, id); const a = o && k.areas.find((x) => x.run === run.id && x.task === o); return a ? a.real : root; };
  /// Only an agent the person named in Settings is started by a run, as the host has it.
  const notAllowed = (run, id) => {
    const t = run.tasks.find((x) => x.id === id);
    return t && (H.settings['orchestration.allowed'] || []).includes(t.agent) ? null : `${id}'s agent is not among the agents you allowed runs to start. Allow it in Settings, under Agents.`;
  };
  /// Why a brief's agent may not start: the limits the interface cannot lift.
  const refusal = (token) => {
    const d = H.handoffs[token];
    if (!d || !d.brief) return null;
    const k = book(d.brief.root);
    if (!k.run || k.run.id !== d.brief.run) return "That task is no longer in this project's run.";
    if (k.run.state !== 'going') return 'This run is not going, so nothing is started.';
    const no = notAllowed(k.run, d.brief.task);
    if (no) return no;
    const t = k.run.tasks.find((x) => x.id === d.brief.task);
    if (t.agent !== d.brief.agent) return `${d.brief.task} was given to another agent after this brief was written. Read its brief again.`;
    if (H.folderGone) return `The folder ${d.brief.task} works in is no longer there.`;
    return overLimit(k, k.run, d.brief.task, d.brief.root);
  };
  /// The limits the host counts itself: how often a task was started, and how many agents are at work.
  const overLimit = (k, run, id, root) => {
    const most = Math.min(run.limits.attempts, 5);
    if ((k.starts[id] || 0) >= most) return `${id} has been started ${most} ${most === 1 ? 'time' : 'times'}, which is this run's limit for a task.`;
    const working = Object.values(H.sessions).filter((x) => x.task && x.task.root === root && x.task.run === run.id && (run.tasks.find((t) => t.id === x.task.task) || {}).status === 'working').length;
    return working >= Math.min(run.limits.agents, 4) ? `${working} ${working === 1 ? 'agent is' : 'agents are'} at work on this run, which is its limit.` : null;
  };
  const briefStarted = (token, id) => {
    const d = H.handoffs[token];
    if (!d || !d.brief) return;
    const k = book(d.brief.root);
    k.starts[d.brief.task] = (k.starts[d.brief.task] || 0) + 1;
    // Only the file this attempt was told to write is its report.
    k.files[d.brief.task] = d.brief.report;
    delete k.unread[d.brief.task];
    H.sessions[id].task = { ...d.brief };
  };
  /// As the host's watcher does when a task's agent has written its report file: it is read,
  /// kept until the task's work is checked, and the interface is told, with the session it is
  /// from. `from`: a session other than the task's newest (an earlier attempt's, read late).
  H.agentReports = (task, said, from = null) => {
    const hits = Object.entries(H.sessions).filter(([, x]) => x.task && x.task.task === task);
    const hit = from === null ? hits[hits.length - 1] : hits.find(([id]) => Number(id) === from);
    if (!hit) return;
    const [id, x] = hit;
    book(x.task.root).unread[task] = said;
    window.okk.orch({ root: x.task.root, run: x.task.run, task, kind: 'report', said, session: Number(id) });
  };
  /// An agent that was held at work on its brief (`briefHolds`) ends its turn.
  H.letGo = (task) => {
    const t = (H.heldTurns || {})[task];
    if (!t) return;
    delete H.heldTurns[task];
    agentSays(t, 'Done.');
    endTurn(t);
  };
  /// A task's tests end, as the host says it once their terminal has ended.
  H.endTest = (id, exit) => {
    const ss = H.sessions[id];
    if (!ss || !ss.test) return;
    delete H.sessions[id];
    window.okk.exit(id, exit === null ? -15 : exit);
    window.okk.orch({ ...ss.test, kind: 'tested', exit, seconds: 1 });
  };

  // ----- Pictures: a small stand-in for ImageHost -----
  const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  /// What the host answers when a session is given files or a picture: see ImageHost.give.
  const give = (id, list) => {
    const t = H.talks[id], out = { added: [], text: '', notes: [] };
    if (!t && !H.sessions[id]) return {};
    const paths = [];
    const mode = !t ? 'terminal' : H.noImages.includes(t.agent) ? 'plain' : 'message';
    for (const f of list) {
      if (f.kind === 'bad') { out.notes.push(`“${f.name}” could not be opened as an image.`); continue; }
      if (f.kind === 'file' && mode !== 'message') { paths.push(mode === 'terminal' ? `/Users/you/Desktop/${f.name}`.replace(/ /g, '\\ ') : `/Users/you/Desktop/${f.name}`); continue; }
      if (f.kind !== 'picture' && f.kind !== 'file') { paths.push(`/Users/you/Desktop/${f.name}`); continue; }
      const pid = 'p' + (++H.pictureCount);
      const pic = H.pictures[pid] = { id: pid, session: id, name: f.name, thumb: DOT, width: 640, height: 400, bytes: 4096, kind: 'PNG', file: mode !== 'message' };
      out.added.push({ id: pid, name: f.name, thumb: DOT, ...(pic.file ? { file: true } : {}) });
      if (pic.file) paths.push(`/private/tmp/okkutsu-images/run/image-${H.pictureCount}.png`);
    }
    if (mode === 'plain' && list.some((f) => f.kind === 'picture')) out.notes.push(`${t.name} does not take images in a conversation. The image was saved to a private file and its path is in your message.`);
    if (paths.length) out.text = paths.join(' ') + ' ';
    return out;
  };
  H.pictureCount = 0;
  /// A paste, as the app does it: the interface is asked first, and a session that wants what
  /// the clipboard holds is given it. `text` is the clipboard's text, if it has any.
  H.paste = (kind, text = '') => {
    const r = window.okk.edit('paste', text, kind);
    if (r && r.session !== undefined) setTimeout(() => window.okk.pictures(r.session, give(r.session, H.bring)), 0);
    return r;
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
        // `startAs` lets a test make an agent fail to start, or ask for a sign-in.
        const first = m.asleep ? 'asleep' : (H.startAs[a.id] || 'ready');
        const t = H.talks[id] = { id, agent: a.id, name: a.name, cwd: m.cwd, phase: first === 'ready' || first === 'asleep' ? first : 'starting', items: [], seq: 0, n: 0,
          model: m.model || 'm-large', effort: m.effort || 'high', web: false, agentSession: m.resume || (m.asleep ? null : 'talk-' + id) };
        H.sessions[id] = { cwd: m.cwd, agent: a.id, kind: 'unified' };
        record(id, a.id, a.name, 'unified', { ...m, resumeSession: t.agentSession });
        if (first === 'failed') { t.problem = `${a.name} stopped while starting.`; setTimeout(() => setPhase(t, 'failed'), 30); }
        else if (first === 'signIn') setTimeout(() => setPhase(t, 'signIn'), 30);
        else if (!m.asleep) emit(t, { op: 'state', state: talkState(t) });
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
      case 'unified.prompt': {
        const t = H.talks[m.id];
        if (m.handoff) {
          // Named by its token: the text is the one this host kept. The answer comes when the
          // agent has taken the message or refused it. `takeAs` lets a test choose which.
          const brief = (H.handoffs[m.handoff] || {}).brief;
          if (brief && refusal(m.handoff)) return { ok: false, sent: false, why: refusal(m.handoff) };
          if (brief && (!t || t.cwd !== brief.folder)) return { ok: false, sent: false };
          const text = t && t.phase === 'ready' ? take(m.handoff, t.agent) : null;
          if (!text) return { ok: false, sent: false };
          briefStarted(m.handoff, m.id);
          const how = H.takeAs || 'ok';
          if (how === 'never') { putItem(t, { kind: 'user', id: 'i' + (++t.n), text }); setPhase(t, 'working'); return new Promise(() => {}); }
          if (how === 'refuse' || how === 'signIn') {
            putItem(t, { kind: 'user', id: 'i' + (++t.n), text });
            return new Promise((ok) => setTimeout(() => { if (how === 'signIn') setPhase(t, 'signIn'); ok({ ok: false, sent: true, signIn: how === 'signIn' }); }, 40));
          }
          // `briefHolds`: tasks whose agent stays at work on its brief until `letGo` says otherwise.
          if (brief && (H.briefHolds || []).includes(brief.task)) {
            putItem(t, { kind: 'user', id: 'i' + (++t.n), text });
            setPhase(t, 'working');
            (H.heldTurns = H.heldTurns || {})[brief.task] = t;
            return new Promise((ok) => setTimeout(() => ok({ ok: true, sent: true, signIn: false }), H.takeDelay || 20));
          }
          // The stand-in agent just says it has it.
          talkPrompt(t, 'say I have the handoff.');
          t.items.find((x) => x.kind === 'user').text = text;
          return new Promise((ok) => setTimeout(() => ok({ ok: true, sent: true, signIn: false }), H.takeDelay || 20));
        }
        if (!t || t.phase !== 'ready') return { ok: false };
        // Pictures are named by the ids this host gave: all of them must be this conversation's.
        const pics = (m.images || []).map((pid) => H.pictures[pid]);
        if (pics.some((p) => !p || p.session !== m.id || p.file) || (pics.length && H.noImages.includes(t.agent))) return { ok: false };
        for (const p of pics) delete H.pictures[p.id];
        const rec = on() && context(t.cwd).sessions.find((x) => x.key === (H.sessions[m.id] || {}).record);
        if (rec) rec.asked = [...rec.asked, m.text].slice(-5);
        talkPrompt(t, m.text, pics);
        return { ok: true };
      }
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
          recents: H.recents, resumables: H.resumables, agents: H.agents,
          agentsKnown: [{ id: 'claude', name: 'Claude Code' }, { id: 'codex', name: 'Codex' }, { id: 'grok', name: 'Grok Build' }, { id: 'opencode', name: 'OpenCode' }],
          agentsAll: AGENTS(), switch: H.switch,
          workspaces: H.workspaces, launch: H.launch, agentsDetected: true, persist: true, home: '/Users/you',
          loginShell: '/bin/zsh', a11y: H.a11y, active: true, fullscreen: false, selfTest: H.selfTest, stage: {}, stageProfiles: profilesInfo(), live: H.live,
        };
      case 'spawn': {
        // A first message is only ever an approved handoff, named by its token. `noFirst`
        // stands for a shell the text cannot be passed through.
        let prompt = null;
        if (m.handoff) {
          // A run's brief may be refused by the run's limits, and its agent starts in its task's folder.
          const no = refusal(m.handoff);
          if (no) throw new Error(no);
          const brief = (H.handoffs[m.handoff] || {}).brief;
          if (brief) m = { ...m, cwd: brief.folder };
          prompt = take(m.handoff, m.agent);
          if (!prompt) throw new Error('This handoff is no longer open.');
        }
        // Or the person's own words, from the Launchpad's composer (D-055): trimmed, and
        // dropped where the agent has no place for a first message or would read it as an option.
        let asked = false;
        if (!prompt && m.agent && typeof m.ask === 'string' && m.ask.trim()) { prompt = m.ask.trim().slice(0, 32000); asked = true; }
        const spec = AGENTS().find((x) => x.id === m.agent);
        const id = H.nextID++;
        const dropped = prompt && (H.noFirst || (asked && (prompt.startsWith('-') || !(spec && spec.native && spec.native.prompt)))) ? ['prompt'] : [];
        H.sessions[id] = { cols: m.cols, rows: m.rows, cwd: m.cwd, agent: m.agent, prompt: dropped.length ? null : prompt, asked: asked && !dropped.length };
        if (m.handoff) briefStarted(m.handoff, id);
        setTimeout(() => H.output(id, `you@mac ${m.cwd || '~'} % `), 0);
        const out = { id, shell: 'zsh', cwd: m.cwd, dropped };
        if (m.agent) {
          const a = AGENTS().find((x) => x.id === m.agent) || { name: m.agent };
          out.agentSession = m.resumeSession || 'native-' + id;
          record(id, m.agent, a.name, 'native', { ...m, resumeSession: out.agentSession });
          // The agent's program comes to the front of its terminal, unless a test says it fails.
          if (H.nativeUp) setTimeout(() => window.okk.program(id, a.name), 20);
        }
        return out;
      }
      case 'input':
        if (H.echo && H.sessions[m.id]) setTimeout(() => H.output(m.id, m.data.replace(/\r/g, '\r\n')), 0);
        return null;
      case 'ack': H.acked[m.id] = (H.acked[m.id] || 0) + m.n; return null;
      case 'attach': return H.replay[m.id] ? { text: H.replay[m.id] } : {};
      case 'images.drop': case 'images.choose': return give(m.id, H.bring);
      case 'images.remove': delete H.pictures[m.attachment]; return { ok: true };
      case 'images.inspect': { const p = H.pictures[m.attachment]; return p ? { url: p.thumb, name: p.name, width: p.width, height: p.height, bytes: p.bytes, kind: p.kind, file: p.file, sourceWidth: 1280, sourceHeight: 800 } : {}; }
      case 'images.list': return { list: Object.values(H.pictures).filter((p) => p.session === m.id).map((p) => ({ id: p.id, name: p.name, thumb: p.thumb, ...(p.file ? { file: true } : {}) })) };
      case 'resize': if (H.sessions[m.id]) Object.assign(H.sessions[m.id], { cols: m.cols, rows: m.rows }); return null;
      case 'info': return { running: !!(H.talks[m.id] && H.talks[m.id].phase === 'working'), cwd: (H.sessions[m.id] || {}).cwd || '/Users/you' };
      case 'close':
        // A test's terminal that is closed gives no result.
        if (H.sessions[m.id] && H.sessions[m.id].test) { const id = m.id; setTimeout(() => H.endTest(id, null), 0); return null; }
        delete H.sessions[m.id]; delete H.talks[m.id]; for (const p of Object.values(H.pictures)) if (p.session === m.id) delete H.pictures[p.id]; setTimeout(() => window.okk.exit(m.id, 0), 0); return null;
      case 'settings.set': H.settings[m.key] = m.value; return { ok: true, settings: H.settings };
      case 'settings.reset': H.settings[m.key] = C.settings[m.key]; return { settings: H.settings };
      case 'history': case 'project.opened': return { recents: H.recents, resumables: H.resumables };
      case 'history.forget': H.switch.recents = []; return { recents: [], resumables: [], switch: H.switch };
      case 'project.choose': return { path: H.choose || null };
      case 'files.choose': return { paths: H.files || [] };
      case 'continuity.get': {
        const root = rootOf(m);
        const open = {};
        for (const [id, ss] of Object.entries(H.sessions)) if (ss.record && ss.cwd === root) open[ss.record] = Number(id);
        return { on: on(), root, folder: root, git: H.noAnswer ? null : H.git, noAnswer: !!H.noAnswer, files: ['AGENTS.md'], context: JSON.parse(JSON.stringify(context(root))), open,
          unreadable: !!H.unreadable, limits: { note: 16384, task: 500 },
          sections: SECTIONS.map(([id, title]) => ({ id, title, hint: `About: ${title.toLowerCase()}.` })) };
      }
      case 'continuity.save': {
        const c = context(m.root);
        let stale = false;
        if (m.enabled !== undefined) c.enabled = m.enabled;
        if (m.notes) Object.assign(c.notes, m.notes);
        // A list older than the one kept is not written over it.
        if (m.tasks) { if (m.rev !== undefined && m.rev !== c.taskRev) stale = true; else { c.tasks = m.tasks.filter((t) => t.text.trim()); c.taskRev++; } }
        return { context: JSON.parse(JSON.stringify(c)), stale, saved: !H.diskFull };
      }
      case 'continuity.clear': { const off = !context(m.root).enabled; delete H.contexts[m.root]; if (off) context(m.root).enabled = false; return { context: context(m.root) }; }
      case 'continuity.clearAll': {
        // A project that was switched off stays switched off.
        const off = Object.values(H.contexts).filter((c) => !c.enabled).map((c) => c.root);
        H.contexts = {};
        for (const root of off) context(root).enabled = false;
        return null;
      }
      case 'continuity.export': return { path: `/Users/you/Documents/${context(m.root).name} context.md` };
      case 'handoff.state': return { state: sessionState(m.from) };
      case 'handoff.prepare': {
        const root = (m.from !== undefined && H.sessions[m.from] && H.sessions[m.from].cwd) || m.cwd || '/Users/you';
        const c = on() ? context(root) : null;
        const kept = !!(c && c.enabled);
        let removed = 0;
        const clean = (text) => text.replace(secret, () => { removed++; return '[removed]'; });
        const sections = [{ id: 'git', title: 'The repository now', kind: 'checked', on: true,
          text: `Branch: ${H.git.branch}\nLast commit: ${H.git.head}\nUncommitted changes (${H.git.count}), as git status prints them:\n${H.git.changes.map((x) => `  ${x.code} ${x.path}`).join('\n')}` },
        { id: 'files', title: 'Instructions in the repository', kind: 'checked', on: true, text: 'The top folder holds AGENTS.md. Read it before you start.' }];
        if (kept) {
          for (const [id, title] of SECTIONS) if ((c.notes[id] || '').trim()) sections.push({ id, title, kind: 'yours', on: true, text: clean(c.notes[id].trim()) });
          if (c.tasks.length) sections.push({ id: 'tasks', title: 'Tasks', kind: c.tasks.every((t) => t.by === 'you') ? 'yours' : 'reported', on: true,
            text: c.tasks.map((t) => `- [${t.state === 'done' ? 'x' : ' '}] ${t.text}`).join('\n') });
        }
        const rec = kept && m.from !== undefined ? c.sessions.find((x) => x.key === (H.sessions[m.from] || {}).record) : null;
        if (m.fromName) {
          const lines = [`${m.fromName} worked here before you, in ${m.fromMode === 'unified' ? 'a conversation in Okkutsu' : 'its own terminal interface'}.`];
          if (rec && rec.asked.length) lines.push('The person\'s last messages to it:', ...rec.asked.slice(-3).map((x) => `> ${x}`));
          sections.push({ id: 'session', title: 'The earlier session', kind: 'reported', on: true, text: clean(lines.join('\n')) });
        }
        sections.push({ id: 'next', title: 'What to do next', kind: 'ask', on: true, text: rec && rec.asked.length ? 'Continue the task described above.' : 'Tell me in a few lines what you found, then wait for my next message.' });
        const token = 'tok' + (H.nextID++);
        H.handoffs[token] = { root, from: m.from, to: m.to, intro: m.fromName ? `You are taking over work in this folder from ${m.fromName}. Okkutsu Terminal put this note together.` : 'Here is the background of the project in this folder.',
          closing: 'Before you change anything, look at the repository yourself.', sections };
        const d = H.handoffs[token];
        return { token, intro: d.intro, closing: d.closing, removed, folder: root, sections: JSON.parse(JSON.stringify(sections)), git: H.git,
          noAnswer: false, state: m.from === undefined ? 'none' : sessionState(m.from), kept, limit: H.limit || 48000, partLimit: H.limit || 48000 };
      }
      case 'handoff.compose': {
        const d = H.handoffs[m.token];
        if (!d) throw new Error('This handoff is no longer open.');
        if (d.taken) throw new Error('This handoff is no longer open.');
        for (const e of m.sections || []) { const x = d.sections.find((y) => y.id === e.id); if (x) { x.on = e.on; x.text = e.text; } }
        d.text = compose(d);
        const moved = H.moved; H.moved = [];
        const state = d.from === undefined ? 'none' : sessionState(d.from);
        const tooLong = d.text.length > (H.limit || 48000);
        d.ready = !tooLong && state !== 'working' && state !== 'needs';
        // The text stays here: the interface is told about it, not given it back. `composeDelay`
        // gives a test time to change the sheet while the answer is on its way.
        const out = { length: d.text.length, tooLong, secrets: (d.text.match(secret) || []).length,
          secretsIn: d.sections.filter((x) => x.on && secret.test(x.text) | (secret.lastIndex = 0)).map((x) => x.title), moved, recheck: !H.noRecheck, state };
        return H.composeDelay ? new Promise((ok) => setTimeout(() => ok(out), H.composeDelay)) : out;
      }
      case 'handoff.done': {
        const d = H.handoffs[m.token];
        if (!d) throw new Error('This handoff is no longer open.');
        delete H.handoffs[m.token];
        const ok = ['delivered', 'started', 'unconfirmed', 'unseen'].includes(m.result);
        const changed = H.changedDuring || [];
        const check = changed.length ? `These changed after you approved the handoff: ${changed.join(', ')}. The new agent may have changed them itself.`
          : 'The working folder was the same after the switch as when you approved it.';
        if (on() && context(d.root).enabled) {
          const c = context(d.root);
          // A try that did not go through leaves no session behind in the record.
          if (!ok && m.session !== undefined) { const key = (H.sessions[m.session] || {}).record; c.sessions = c.sessions.filter((x) => x.key !== key); }
          const rec = d.from !== undefined ? c.sessions.find((x) => x.key === (H.sessions[d.from] || {}).record) : null;
          if (rec && ok) rec.handedTo = m.to;
          c.handoffs.push({ at: new Date().toISOString(), from: m.fromName || undefined, to: m.to, provider: m.provider, billing: m.billing, mode: m.mode, text: d.text,
            outcome: ok ? m.result : (m.error || 'not handed over'), check });
        }
        return H.doneNever ? new Promise(() => {}) : { changed, check, compared: true, saved: true };
      }
      case 'orch.get': {
        const root = m.cwd || '/Users/you';
        const k = book(root);
        const working = (a) => Object.values(H.sessions).some((x) => x.task && x.cwd === a.real);
        // The sessions this host started for the project's tasks, and its test runs: a kept
        // run takes back only these.
        const of = (key) => Object.entries(H.sessions).filter(([, x]) => x[key] && x[key].root === root).map(([id, x]) => ({ session: Number(id), run: x[key].run, task: x[key].task }));
        return { root, git: !H.plain && !H.noCopies, noAnswer: !!H.orchNoAnswer, changes: H.plain ? 0 : H.git.count, ...(H.plain ? {} : { branch: H.git.branch, head: H.git.head }),
          ...(H.noCopies && !H.plain ? { noCopies: H.noCopies } : {}),
          areas: k.areas.map((a) => ({ run: a.run, task: a.task, path: a.path, branch: a.branch, base: 'abc123def456', there: a.there, working: working(a), commits: a.commits, integrated: held(a) })),
          testCommand: k.testCommand, limits: { agents: 4, attempts: 5, tasks: 12 }, ...(k.run ? { run: JSON.parse(JSON.stringify(k.run)), starts: { ...k.starts } } : {}),
          sessions: of('task'), tests: of('test'), reports: k.run ? { ...k.unread } : {}, context: on() && context(root).enabled };
      }
      case 'orch.save': {
        const k = book(m.root);
        if (m.run) { if (!k.run || k.run.id !== m.run.id) { k.starts = {}; k.unread = {}; k.files = {}; } k.run = JSON.parse(JSON.stringify(m.run)); k.testCommand = m.run.testCommand || k.testCommand; } else k.run = null;
        return { kept: true, saved: !H.diskFull };
      }
      case 'orch.brief': {
        const { k, run, t } = named(m);
        if (t.status !== 'brief') throw new Error('That task is not waiting to start.');
        if (run.state !== 'going') throw new Error('This run is not going, so nothing is started.');
        if (notAllowed(run, t.id)) throw new Error(notAllowed(run, t.id));
        if (overLimit(k, run, t.id, m.root)) throw new Error(overLimit(k, run, t.id, m.root));
        if (H.briefFails) throw new Error(H.briefFails);
        if (H.noCopies && ownerOf(run, t.id)) throw new Error(H.noCopies);
        const owner = ownerOf(run, t.id);
        // Each attempt reports in a file of its own name, told nowhere but in its brief.
        const file = `OKKUTSU-REPORT-${t.id}-${(0x5eed00000000 + H.nextID).toString(16).padStart(12, '0')}.md`;
        let a = owner && k.areas.find((x) => x.run === run.id && x.task === owner), made = false;
        if (owner && !a) {
          const tail = `api-1a2b3c4d/${run.id}-${owner.toLowerCase()}`;
          a = { run: run.id, task: owner, real: `/Users/you/.okkutsu/worktrees/${tail}`, path: `~/.okkutsu/worktrees/${tail}`, branch: `okkutsu/${run.id}/${owner.toLowerCase()}`, there: true, commits: 0, integrated: false };
          k.areas.push(a); made = true;
        }
        const folder = a ? a.real : m.root;
        const sections = [{ id: 'task', title: 'Your task', kind: 'ask', on: true, text: `${t.id}: ${t.title}${t.cause ? `\nYour last attempt was sent back: ${t.cause.kind}.` : ''}` },
          { id: 'place', title: 'Where you work', kind: 'checked', on: true, text: a ? `A working copy of your own, on the branch ${a.branch}.` : "The project's own folder." },
          { id: 'report', title: 'When you stop', kind: 'ask', on: true, text: `Write a file named ${file} at the top of this folder. Its first line is STATUS: finished or STATUS: blocked.` }];
        const token = 'tok' + (H.nextID++);
        const d = H.handoffs[token] = { root: m.root, from: undefined, to: t.agent, intro: 'You are one of several coding agents on this project. Okkutsu Terminal put this brief together.',
          closing: 'Do only this task.', sections, brief: { root: m.root, run: run.id, task: t.id, folder, agent: t.agent, report: file } };
        return { token, intro: d.intro, closing: d.closing, removed: 0, folder, sections: JSON.parse(JSON.stringify(sections)), git: H.git, noAnswer: false, state: 'none', kept: true,
          limit: H.limit || 48000, partLimit: H.limit || 48000, task: t.id, where: a ? a.path : '~/api', made, saved: !H.diskFull, ...(a ? { branch: a.branch } : {}) };
      }
      case 'orch.report': {
        // The file of the task's last started attempt is read, if it is there. A report that
        // was read before and not yet checked is given again.
        const { k } = named(m);
        if (H.reports[m.task] !== undefined && k.files[m.task]) k.unread[m.task] = H.reports[m.task];
        delete H.reports[m.task];
        const said = k.unread[m.task];
        (H.rested = H.rested || []).push(m.task);
        return { found: said !== undefined, said: said || '' };
      }
      case 'orch.check': {
        const { k, run, t } = named(m);
        delete k.unread[m.task];
        if (H.checkProblem) return { compared: false, files: [], commits: 0, outside: [], problem: H.checkProblem };
        const late = H.reports[m.task];
        delete H.reports[m.task];
        const owner = ownerOf(run, t.id);
        const a = owner && k.areas.find((x) => x.run === run.id && x.task === owner);
        const files = a ? (H.changedBy[t.id] || (t.writes ? [{ path: 'src/calc.js', added: 3, deleted: 1 }] : [])) : [];
        if (a && files.length) a.commits++;
        return { compared: !H.plain, files, commits: a ? a.commits : 0, outside: H.outside[t.id] || [], ...(late !== undefined ? { late } : {}) };
      }
      case 'orch.test': {
        const { k, run, t } = named(m);
        if (t.status !== 'testing' || !run.testCommand) throw new Error('That task is not waiting for its tests.');
        const id = H.nextID++;
        const cwd = placeOf(k, run, t.id, m.root);
        H.sessions[id] = { cols: m.cols, rows: m.rows, cwd, test: { root: m.root, run: run.id, task: t.id, command: run.testCommand } };
        setTimeout(() => H.output(id, `$ ${run.testCommand}\r\n`), 0);
        if (!H.testsHang) { const exit = H.testExits.length ? H.testExits.shift() : 0; setTimeout(() => H.endTest(id, exit), 40); }
        return { id, shell: 'zsh', cwd, command: run.testCommand };
      }
      case 'orch.review': {
        const a = book(m.root).areas.find((x) => x.run === m.run && x.task === m.task);
        if (!a) throw new Error('That working copy is not known.');
        H.seen = 'seen' + (H.nextID++);
        const files = a.commits ? [{ path: 'src/calc.js', added: 3, deleted: 1 }, { path: 'test/calc.test.js', added: 12, deleted: 0 }] : [];
        return { run: a.run, task: a.task, branch: a.branch, base: 'abc123def456', tip: 'fed456cba321', head: H.git.head, there: a.there, path: a.path, integrated: held(a),
          files, count: files.length, commits: a.commits, onto: H.git.branch, ignored: a.there ? H.ignored : 0, seen: H.seen,
          diff: files.length ? 'diff --git a/src/calc.js b/src/calc.js\n--- a/src/calc.js\n+++ b/src/calc.js\n@@ -1,2 +1,4 @@\n const add = (a, b) => a + b;\n-const old = 1;\n+const divide = (a, b) => a / b;\n+<img src=x onerror="window.__pwned = 1">' : '',
          merge: H.merge, ...(H.merge === 'conflicts' ? { conflicts: ['src/calc.js'] } : {}),
          ...(H.merge === 'programs' ? { why: `This repository names a merge program of its own (sneaky). Okkutsu does not run it. Merge ${a.branch} yourself.` } : {}),
          ...(files.length ? H.review : {}) };
      }
      case 'orch.integrate': {
        const a = book(m.root).areas.find((x) => x.commits && !held(x));
        if (!m.seen || m.seen !== H.seen || !a) return { ok: false, why: 'Look at the changes again first: what you saw is no longer what is there.' };
        H.seen = null;
        if (H.merge !== 'clean') return { ok: false, why: 'Nothing was brought in.' };
        a.integrated = true;
        H.unstaged = H.unstaged.filter((x) => x !== a.branch);
        H.staged = (H.staged || []).concat(a.branch);
        return { ok: true, saved: true };
      }
      case 'orch.remove': {
        const k = book(m.root);
        const a = k.areas.find((x) => x.run === m.run && x.task === m.task);
        if (!a) throw new Error('That working copy is not known.');
        if (Object.values(H.sessions).some((x) => x.cwd === a.real)) return { ok: false, why: 'A session is still open in this copy. Close it first.' };
        // A copy the run still has work to do in is not removed.
        if (k.run && k.run.id === a.run && ['going', 'paused'].includes(k.run.state) && k.run.tasks.some((t) => t.status !== 'done' && ownerOf(k.run, t.id) === a.task)) {
          return { ok: false, why: 'This run still has work to do in this copy. End the run first, or wait until its tasks there are done.' };
        }
        // What git ignores in the folder is on no branch: it is asked about before the folder goes.
        if (a.there && H.ignored && !m.ignored) return { ok: false, confirm: true, ignored: H.ignored };
        a.there = false;
        if (!m.branch) return { ok: true, folderGone: true, branchGone: false };
        // The branch goes unasked only while its work is still in the folder as it was staged.
        if (a.commits && !held(a) && !m.lose) return { ok: false, confirm: true, files: 2, commits: a.commits, folderGone: true, branchGone: false };
        k.areas = k.areas.filter((x) => x !== a);
        return { ok: true, folderGone: true, branchGone: true };
      }
      case 'stage.cover': return { snapshot: (m.on && H.coverPicture) || null };
      // Stage profiles, with the same rules as the app's own store (AppState.swift).
      case 'stage.profiles': return profilesInfo();
      case 'stage.profile.add': {
        const name = profileName(m.name);
        if (H.profiles.length >= 6) return profilesInfo('There can be 6 profiles at most. Remove one first.');
        if (!name || H.profiles.some((p) => p.name.toLowerCase() === name.toLowerCase())) return profilesInfo(PROFILE_RULE);
        H.profiles.push({ id: `0000000${H.profiles.length}-0000-4000-8000-000000000000`.toUpperCase(), name });
        return profilesInfo();
      }
      case 'stage.profile.rename': {
        const name = profileName(m.name), p = H.profiles.find((x) => x.id === m.id);
        if (!p || !name || H.profiles.some((x) => x.id !== m.id && x.name.toLowerCase() === name.toLowerCase())) return profilesInfo(PROFILE_RULE);
        p.name = name;
        return profilesInfo();
      }
      case 'stage.profile.use':
        if (H.profiles.some((p) => p.id === m.id)) H.profile = m.id;
        return profilesInfo();
      case 'stage.profile.clear': H.cleared = (H.cleared || []).concat(m.id); return profilesInfo();
      case 'stage.profile.remove':
        if (m.id !== 'main') { H.profiles = H.profiles.filter((p) => p.id !== m.id); if (H.profile === m.id) H.profile = 'main'; }
        // `storeStays`: WebKit would not let the emptied store go this time.
        return { ...profilesInfo(), storeRemoved: !H.storeStays };
      case 'stage.cmd': H.stageCmds = (H.stageCmds || []).concat(m.cmd); return null;
      case 'stage.layout': H.stageLayout = m; return null;
      case 'notifications.authorize': return { granted: false };
      default: return null;
    }
  };
  window.webkit = { messageHandlers: { okkutsu: { postMessage: (m) => new Promise((ok, no) => { try { ok(handle(m)); } catch (e) { no(e); } }) } } };
})();
