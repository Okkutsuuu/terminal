// The self-test's interface half: runs only when the app was started with --selftest. It goes
// through the app with the real controls and commands, and records what it saw. It types only
// into the shells it opened itself. It answers the questions of the tests' own stand-in agent
// and never a real agent's. The one exception is the acceptance run (`acceptance` below),
// which says what it answers and why.
import { choicesOn, towardsYes, requestAnswer, codeRead } from './selftest-answers.js';
import { orbit } from './launchpad.js';
import { ask as composer } from './ask.js';
import { leavingNow, still } from './motion.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function run(ctx) {
  const { S, sessions, command, native, focused, ws, overlays, setSetting, needsYou, startAgent, stageProfiles } = ctx;
  const out = {};
  const check = (name, ok, detail) => { out[name] = detail === undefined ? !!ok : { ok: !!ok, detail }; };
  const until = async (fn, ms = 6000, step = 40) => {
    const t0 = performance.now();
    while (performance.now() - t0 < ms) { const v = fn(); if (v) return v; await sleep(step); }
    return null;
  };
  const snap = (name) => native('test.snap', { name });
  const tail = (s, n = 80) => {
    const b = s.view.term.buffer.active;
    let t = '';
    for (let i = Math.max(0, b.length - n); i < b.length; i++) { const l = b.getLine(i); if (l) t += l.translateToString(true) + '\n'; }
    return t;
  };
  const type = (s, text) => native('input', { id: s.id, data: text });
  // A Unified conversation with the tests' stand-in agent (Tests/fixtures/fake-acp-agent.mjs).
  const phase = (u) => u.view.state.phase;
  const said = (u, kind = 'agent') => [...u.view.col.querySelectorAll(`.item.${kind}`)].map((e) => e.textContent).join('\n');
  const ask = async (u, text) => { await until(() => phase(u) === 'ready', 8000); u.view.input.value = text; await u.view.send(); };
  const clickText = (sel, text) => { const b = [...document.querySelectorAll(sel)].find((e) => e.textContent.trim().startsWith(text)); if (b) b.click(); return !!b; };
  const osc = (state, extra = '') => `printf '\\033]7501;state=${state}:app=selftest${extra}\\007'\r`;
  const notChecked = (why) => { out.not_checked = [...(out.not_checked || []), why]; };
  // What the app cost between two readings, as a share of one core, for this process and the
  // two of WebKit's that draw the interface (-1 where WebKit does not say which that is).
  const loadOver = async (ms, during) => {
    const a = await native('test.load');
    if (during) await during(); else await sleep(ms);
    const b = await native('test.load');
    const share = (k) => (!(a[k] >= 0) || !(b[k] >= 0) ? -1 : +(100 * (b[k] - a[k]) / (b.at_ms - a.at_ms)).toFixed(1));
    return { host_pct: share('host_ms'), interface_pct: share('web_ms'), gpu_pct: share('gpu_ms'), seconds: +((b.at_ms - a.at_ms) / 1000).toFixed(2), low_power: !!b.low_power };
  };
  // The frames the display gives for `ms`, and how evenly: the gaps between them.
  const frames = (ms, each) => new Promise((resolve) => {
    const gaps = [];
    const t0 = performance.now();
    let last = 0, raf = 0, done = false;
    const end = () => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      gaps.sort((x, y) => x - y);
      const n = gaps.length, sec = (performance.now() - t0) / 1000;
      resolve(n ? { frames: n, per_s: +(n / sec).toFixed(1), median_ms: +gaps[n >> 1].toFixed(1), p95_ms: +gaps[Math.min(n - 1, Math.floor(n * 0.95))].toFixed(1), worst_ms: +gaps[n - 1].toFixed(1) } : { frames: 0, per_s: 0 });
    };
    const tick = () => {
      const now = performance.now();
      if (last) gaps.push(now - last);
      last = now;
      if (each) each(now - t0);
      if (now - t0 < ms) raf = requestAnimationFrame(tick); else end();
    };
    raf = requestAnimationFrame(tick);
    // A display that gives no frames (a covered window, some virtual machines) still gets an answer.
    setTimeout(end, ms + 500);
  });
  const spread = (list) => { const v = [...list].sort((x, y) => x - y), n = v.length; return n ? { median: +v[n >> 1].toFixed(2), p95: +v[Math.min(n - 1, Math.floor(n * 0.95))].toFixed(2), max: +v[n - 1].toFixed(2), samples: n } : { samples: 0 }; };
  const step = async (name, fn) => {
    try { await fn(); } catch (e) { out[name + '_exception'] = String(e && (e.stack || e.message) || e); }
    // Reported after every step, so a step that never ends cannot lose the ones before it.
    await native('test.result', { key: 'interface', value: out });
  };

  // Two launches with --test-restore <folder>: the first leaves a split workspace there, with one
  // shell moved into a subfolder, and quits; the second checks it all comes back as shells.
  async function restoreCheck() {
    const dir = opts.testRestore;
    const w0 = ws();
    if (S.screen !== 'workspace' || !w0) {
      out.restore_phase = 'save';
      command('workspace.openPath', { path: dir });
      const A = await until(() => focused(), 8000);
      check('restore_save_workspace_opened', !!A);
      await until(() => A && /\S/.test(tail(A)), 5000);
      command('session.splitRight');
      const B = await until(() => focused() && focused() !== A && focused(), 5000);
      check('restore_save_split', !!B);
      await until(() => B && /\S/.test(tail(B)), 5000);
      type(B, 'mkdir -p okk-sub && cd okk-sub\r');
      await sleep(1500);   // the layout is handed to the host 400 ms after the last change
    } else {
      out.restore_phase = 'check';
      check('restore_workspace_back', w0.root.replace(/\/$/, '') === dir, w0.root);
      check('restore_two_sessions', w0.ids.length === 2, w0.ids.length);
      check('restore_split_kept', !!w0.tree && w0.tree.t === 'split', w0.tree && w0.tree.t);
      const B = sessions.get(w0.tree && w0.tree.b && w0.tree.b.t === 'leaf' ? w0.tree.b.id : w0.ids[1]);
      await until(() => B && /\S/.test(tail(B)), 5000);
      type(B, 'pwd\r');
      // A long path wraps in the terminal, so the lines are joined before looking.
      check('restore_shell_back_in_its_folder', await until(() => tail(B).replace(/\n/g, '').includes('/okk-sub'), 4000));
      check('restore_started_no_agent', [...sessions.values()].every((s) => !s.agent));
      await snap('restored');
    }
    await native('test.result', { key: 'interface', value: out });
    await native('test.done');
  }

  // One launch with --test-crash: two sessions are started, the interface's own process is ended
  // on purpose, and the interface that comes back must find both still running, with their
  // screens drawn again. Nothing may have been restarted.
  async function crashCheck() {
    const pidOf = (s, mark) => { const m = tail(s, 300).replace(/\n/g, '').match(new RegExp(mark + '-(\\d+)-')); return m ? m[1] : null; };
    if (opts.crashPhase === 'run') {
      command('workspace.new');
      const A = await until(() => S.screen === 'workspace' && focused(), 8000);
      check('crash_first_session_started', !!A);
      await until(() => A && /\S/.test(tail(A)), 10000);
      // The shell says when it is told the window changed size, and which process it is.
      type(A, "trap 'echo okk-winch' WINCH; echo okk-a-$$-\r");
      check('crash_first_shell_answered', await until(() => pidOf(A, 'okk-a'), 8000), pidOf(A, 'okk-a'));
      command('session.newShell');
      const B = await until(() => focused() && focused() !== A && focused(), 8000);
      check('crash_second_session_started', !!B);
      await until(() => B && /\S/.test(tail(B)), 10000);
      type(B, 'echo okk-b-$$-\r');
      check('crash_second_shell_answered', await until(() => pidOf(B, 'okk-b'), 8000), pidOf(B, 'okk-b'));
      if (opts.fakeAgent) {
        // A Unified conversation is running too. It lives in the host, so it must come back.
        await until(() => (S.agentsAll || []).some((a) => a.id === 'fake' && a.installed), 20000);
        const U = await startAgent({ agent: 'fake', mode: 'unified', model: '', effort: '' }, { dir: opts.scratch });
        check('crash_conversation_started', !!U && await until(() => phase(U) === 'ready', 15000), U && phase(U));
        if (U) {
          await ask(U, 'say okk-crash-mark');
          check('crash_conversation_answered', await until(() => said(U).includes('okk-crash-mark') && phase(U) === 'ready', 8000));
        }
        command('session.focus', { id: B.id });
        await sleep(200);
      }
      await sleep(900);   // the layout is handed to the host 400 ms after the last change
      await native('test.result', { key: 'interface_before_crash', value: out });
      const r = await native('test.crash');
      if (!r || !r.ok) { check('crash_could_be_caused', false, 'this WebKit does not say which process draws the interface'); await native('test.result', { key: 'interface', value: out }); await native('test.done'); }
      return;
    }
    const everything = [...sessions.values()];
    const all = everything.filter((s) => s.kind === 'terminal');
    const talks = everything.filter((s) => s.kind === 'unified');
    check('crash_both_sessions_back', all.length === 2, all.length);
    check('crash_back_in_one_workspace', S.screen === 'workspace' && ws() && ws().ids.length === everything.length, ws() && ws().ids);
    if (opts.fakeAgent) {
      const U = talks[0];
      check('crash_conversation_back', talks.length === 1, talks.length);
      if (U) {
        check('crash_conversation_drawn_again', await until(() => said(U).includes('okk-crash-mark') && said(U, 'user').includes('say okk-crash-mark'), 6000), said(U).slice(0, 200));
        check('crash_conversation_still_ready', phase(U) === 'ready', phase(U));
        await ask(U, 'say okk-after-crash');
        check('crash_conversation_carries_on', await until(() => said(U).includes('okk-after-crash'), 8000));
      }
    }
    const A = await until(() => all.find((s) => pidOf(s, 'okk-a')), 6000);
    const B = await until(() => all.find((s) => pidOf(s, 'okk-b')), 6000);
    // Found by what each shell printed before the crash, so its screen has been drawn again.
    check('crash_screens_drawn_again', !!A && !!B, [A && pidOf(A, 'okk-a'), B && pidOf(B, 'okk-b')]);
    if (A && B) {
      check('crash_hidden_session_kept_its_grid', A.view.term.cols === B.view.term.cols && A.view.term.cols >= 80, [A.view.term.cols, B.view.term.cols]);
      check('crash_focus_kept', focused() === B, focused() && focused().id);
      check('crash_program_told_to_redraw', await until(() => tail(A, 300).includes('okk-winch'), 5000));
      const before = { a: pidOf(A, 'okk-a'), b: pidOf(B, 'okk-b') };
      type(A, 'echo okk-a2-$$-\r');
      type(B, 'echo okk-b2-$$-\r');
      const a2 = await until(() => pidOf(A, 'okk-a2'), 6000), b2 = await until(() => pidOf(B, 'okk-b2'), 6000);
      check('crash_same_shells_still_running', a2 === before.a && b2 === before.b, { before, after: { a: a2, b: b2 } });
      await snap('after-crash');
    }
    await native('test.result', { key: 'interface', value: out });
    await native('test.done');
  }

  // One launch with --test-acceptance <folder> (scripts/acceptance.sh): the gate for v0.2
  // (RELEASE-READINESS.md), with the real agents signed in on this Mac, in a throwaway git
  // repository made for the run. Here, and only here, the run plays the person all the way:
  // it sends real messages to real agents, so a little of the owner's plans with them is used,
  // and it gives the answer a person would give to an agent's question about the two files of
  // that repository, with the control or the key a person has. Each such answer is written
  // down in `accept_log`. It answers no other question, and Okkutsu itself answers none.
  async function acceptance() {
    const repo = String(opts.acceptance).replace(/\/$/, '');
    const log = [];
    const did = (what) => { log.push(what); out.accept_log = log; };
    const part = async (name, fn) => {
      try { await fn(); } catch (e) { out[`accept_${name}_exception`] = String(e && (e.stack || e.message) || e); }
      await native('test.result', { key: 'interface', value: out });
    };
    const tidy = (t) => String(t || '').split(S.home || '\u0000').join('~');
    const flat = (t) => tidy(t).replace(/\s+/g, ' ').trim();
    const agent = (id) => (S.agentsAll || []).find((a) => a.id === id);
    const option = (u, cat) => ((u.view.state || {}).options || []).find((o) => o.category === cat) || {};
    const rows = (s) => tail(s, s.view.term.rows);
    /// Chooses the plain "yes, this once" of the question on `s`'s screen, as a person would:
    /// arrow keys until the agent's own pointer is seen on that line, and only then Return
    /// (selftest-answers.js). Returns the line chosen, or null when it could not be reached, in
    /// which case nothing was confirmed.
    const chooseYes = async (s) => {
      for (let moves = 0; moves < 6; moves++) {
        const step = towardsYes(choicesOn(tidy(rows(s))));
        if (!step.press) return null;
        if (step.press === 'return') { type(s, '\r'); return step.text; }
        type(s, (s.view.term.modes.applicationCursorKeysMode ? '\x1bO' : '\x1b[') + (step.press === 'down' ? 'B' : 'A'));
        await sleep(400);
      }
      return null;
    };
    const closeSession = async (s) => {
      if (!s || !sessions.has(s.id)) return;
      command('session.focus', { id: s.id }); await sleep(120);
      command('session.close');
      if (await until(() => overlays.kind === 'dialog', 800)) document.querySelector('.dialog .pill.primary').click();
      await until(() => !sessions.has(s.id), 8000);
    };
    // A command in the run's own shell, and how it ended.
    let marks = 0;
    const sh = async (s, cmd, ms = 20000) => {
      const mark = `okkm${++marks}`;
      type(s, `clear; ${cmd}; echo ${mark}-$?-\r`);
      const re = new RegExp(`${mark}-(\\d+)-`);
      const hit = await until(() => re.exec(rows(s).replace(/\n/g, '')), ms, 150);
      return { code: hit ? Number(hit[1]) : -1, text: tidy(rows(s)).trim() };
    };
    // A request an agent makes in a conversation is the person's to answer. The run allows one
    // about files inside `folder` with the agent's own "allow once", and says no to any other
    // (a command, a web page, a file elsewhere) with the agent's own "reject once", each by its
    // button: selftest-answers.js says which it is. Where neither can be pressed, the request
    // is left unanswered and the turn is stopped. `n` counts what was pressed.
    const real = (p) => p.replace(/^\/private(?=\/(var|tmp)\/)/, '');
    const answerRequest = async (u, box, folder, named, n, who = '') => {
      const text = [...box.querySelectorAll('.ask-title, .ask-what, .ask-path')].map((e) => flat(e.textContent)).filter(Boolean).join(' · ');
      const paths = [...box.querySelectorAll('.ask-path')].map((p) => p.getAttribute('title') || '');
      const may = requestAnswer({ about: box.getAttribute('aria-label') || '', paths, text, folder, named }) === 'allow';
      const allow = box.querySelector('.ask-row .pill.primary');
      const no = box.querySelector('.ask-row [data-kind="reject_once"]');
      if (may && allow && n.allowed < 10) {
        n.allowed += 1;
        did(`Pressed "${allow.textContent.trim()}" (the agent's own allow-once)${who} at: ${text.slice(0, 200)}`);
        allow.click();
        await until(() => !box.isConnected, 6000);
        return 'allowed';
      }
      if (!may && no && n.declined < 5) {
        n.declined += 1;
        did(`Pressed "${no.textContent.trim()}" (the agent's own reject-once)${who}, because it is not about a file of this run: ${text.slice(0, 200)}`);
        no.click();
        await until(() => !box.isConnected, 6000);
        return 'declined';
      }
      did(`Left unanswered, and stopped the turn${who}: ${text.slice(0, 200)}`);
      u.view.sendBtn.click();
      await until(() => phase(u) !== 'working', 15000);
      return 'stopped';
    };
    // Waits for a conversation's turn to end, answering its requests on the way as above: here
    // the files are the repository's two. `first` is called at the first request.
    const turn = async (u, ms, first) => {
      await until(() => phase(u) === 'working' || u.view.col.querySelector('.item.permission .ask'), 6000);
      const end = performance.now() + ms;
      const n = { allowed: 0, declined: 0 };
      let met = false;
      while (performance.now() < end) {
        const box = u.view.col.querySelector('.item.permission .ask');
        if (box) {
          if (!met && first) await first(box);
          met = true;
          if (await answerRequest(u, box, repo, /calc\.js|test\.js/, n) === 'stopped') return { went: false, asked: n.allowed, declined: n.declined, why: 'a request the run does not answer' };
          continue;
        }
        if (phase(u) === 'ready') return { went: true, asked: n.allowed, declined: n.declined };
        if (phase(u) !== 'working') return { went: false, asked: n.allowed, declined: n.declined, why: phase(u) };
        await sleep(200);
      }
      return { went: false, asked: n.allowed, declined: n.declined, why: 'not finished in time' };
    };
    const notices = [];   // which real agent raised a Smart Focus notice
    let A = null, U = null, C = null, R = null, ok = false;

    // 1, 2: the project, and two agents that are signed in on the person's own plans.
    await part('project', async () => {
      command('workspace.openPath', { path: repo });
      A = await until(() => S.screen === 'workspace' && focused(), 10000);
      check('accept_project_opened', !!A && !!ws() && ws().root.replace(/\/$/, '') === repo, ws() && tidy(ws().root));
      if (!A) return;
      await until(() => /\S/.test(tail(A)), 10000);
      const g = await sh(A, 'test "$(git rev-list --count HEAD)" = 1 && test -z "$(git status --porcelain)" && node test.js');
      check('accept_repository_starts_clean_and_its_tests_pass', g.code === 0, g.text.slice(-300));
      await until(() => ['grok', 'claude'].every((id) => agent(id) && agent(id).probed), 90000, 200);
      const facts = (a) => (a ? { installed: a.installed, version: a.version, checkedWith: a.checkedWith, signedIn: a.signedIn === undefined ? null : a.signedIn,
        billing: a.billing, account: a.account, env: a.env, models: (a.models || []).map((m) => m.id).slice(0, 40), modelsFromAgent: a.modelsFromAgent } : null);
      out.accept_agents = { grok: facts(agent('grok')), claude: facts(agent('claude')), codex: facts(agent('codex')) };
      // Nothing is sent to an agent that is signed out, or that an API key would bill.
      const usable = (a) => !!a && a.installed && a.signedIn === true && a.billing === 'subscription' && !(a.env || []).length;
      ok = usable(agent('grok')) && usable(agent('claude'));
      check('accept_two_agents_signed_in_on_their_own_plans', ok, out.accept_agents);
      if (!ok) did('Stopped before sending anything: an agent is missing, signed out, or would be billed as API usage.');
    });
    if (!A || !ok) { await native('test.done'); return; }

    // The gate for v0.3 (RELEASE-READINESS.md; scripts/acceptance.sh run): one run of two tasks
    // with the same real agents. Claude Code builds in a working copy of its own, in its own
    // terminal interface; Okkutsu reads from git what it changed and runs the tests itself;
    // Grok Build reviews in a conversation; the work is then staged in the repository's folder.
    // The run plays the person: it allows the two agents, writes the tasks, reads and sends
    // each brief, and brings the work in. An agent's question is answered only when it is
    // about a file inside that task's own working copy, and each answer is written down.
    if (opts.acceptanceRun) {
      const W = ws();
      const get = () => native('orch.get', { cwd: repo });
      const poll = async (fn, ms = 8000) => { const t0 = performance.now(); for (;;) { const v = await fn(); if (v || performance.now() - t0 > ms) return v; await sleep(150); } };
      const q = (sel) => document.querySelector('.agents-panel ' + sel);
      const put = (el, v) => { if (!el) return false; el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); return true; };
      const choose = (el, v) => { if (!el) return false; el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); return true; };
      const live = () => (W.orch && W.orch.run) || null;
      const seen = () => { const r = live(); return r ? { state: r.state, tasks: r.tasks.map((t) => [t.id, t.status, t.attempts, tidy(t.why)].join(' ')), log: r.log.slice(-16).map((l) => tidy(l.text)) } : null; };
      const mine = () => [...sessions.values()].filter((x) => x.orchRoot && W.ids.includes(x.id));
      const openPanel = async () => { if (overlays.kind !== 'agents') { if (overlays.open) overlays.close(); command('agents.open'); } return until(() => overlays.kind === 'agents' && q('.hand-scroll h2'), 5000); };
      const sheet = () => document.querySelector('.panel.handoff:not(.agents-panel)');
      const sheetGo = () => sheet() && sheet().querySelector('.sw-foot .pill.primary');
      const answer = (text) => clickText('.agents-panel .oask .small-btn.strong', text);
      let written = false, going = false;

      await part('run_draft', async () => {
        await openPanel();
        for (const name of ['Claude Code', 'Grok Build']) {
          const sw = q(`.allow .switch[aria-label="Runs may start ${name}"]`);
          if (sw && sw.getAttribute('aria-checked') !== 'true') sw.click();
          await sleep(250);
        }
        const allowed = await until(() => ['claude', 'grok'].every((id) => (S.settings['orchestration.allowed'] || []).includes(id)), 5000);
        check('accept_run_two_agents_allowed_by_the_person', !!allowed, S.settings['orchestration.allowed']);
        if (!allowed) return;
        did('Allowed runs to start Claude Code and Grok Build, with their two switches in the Agents panel. The setting is kept in memory for this run only.');
        put(q('textarea[aria-label="What should be done"]'), 'Add a function power(a, b) to calc.js');
        clickText('.agents-panel .pill', 'One task');
        await until(() => q('.otask[data-task="T1"]'), 4000);
        choose(q('select[aria-label="T1: agent"]'), 'claude');
        await sleep(200);
        put(q('textarea[aria-label="T1: requirements"]'), 'Add a function power(a, b) to calc.js that returns a raised to the power b, export it, and add one test for it to test.js in the style of the test that is there. Change no other file of the project, and do not run any command: the tests are run after you.');
        const tests = q('button.switch[aria-label="Run the tests after T1"]');
        if (tests && tests.getAttribute('aria-checked') !== 'true') tests.click();
        await sleep(200);
        put(q('input[aria-label="Test command"]'), 'node test.js');
        clickText('.agents-panel .small-btn', 'Add a task');
        await until(() => q('.otask[data-task="T2"]'), 4000);
        put(q('input[aria-label="T2: what is to be done"]'), 'Review the power function and its test');
        choose(q('select[aria-label="T2: agent"]'), 'grok');
        await sleep(200);
        clickText('.agents-panel .seg[aria-label="T2: mode"] button', 'Unified');
        await sleep(200);
        choose(q('select[aria-label="T2: kind of task"]'), 'review');
        await sleep(200);
        put(q('textarea[aria-label="T2: requirements"]'), 'Read calc.js and test.js in this folder. Approve if power(a, b) returns a raised to the power b and test.js tests it; ask for changes only if it is wrong or not tested. Change no file but your report, and do not run any command.');
        const draft = await poll(async () => { const g = await get(); return g.run && g.run.tasks.length === 2 && g.run.testCommand === 'node test.js' && /do not run any command/.test(g.run.tasks[1].requirements) ? g : null; });
        const [d1, d2] = draft ? draft.run.tasks : [{}, {}];
        written = !!draft && draft.run.state === 'draft' && d1.agent === 'claude' && d1.mode === 'native' && d1.role === 'build' && d1.area === 'own' && d1.writes === true && d1.tests === true
          && d2.agent === 'grok' && d2.mode === 'unified' && d2.role === 'review' && d2.reviews === 'T1' && d2.writes === false && d2.area === 'with:T1' && draft.run.limits.agents === 2 && draft.run.limits.attempts === 2;
        check('accept_run_written_as_meant', written, draft ? [draft.run.limits, draft.run.tasks.map((t) => [t.id, t.role, t.agent, t.mode, t.area, t.writes, t.tests, t.needs.join('+'), t.reviews].join(' '))] : await get());
        check('accept_run_nothing_started_while_it_was_written', !!draft && draft.areas.length === 0 && Object.keys(draft.starts || {}).length === 0 && mine().length === 0, draft && [draft.areas, draft.starts]);
        const foot = () => flat((q('.sw-foot') || {}).textContent);
        out.accept_run_start_says = foot().slice(0, 600);
        await snap('accept-run-draft');
        if (!written) did('Stopped before starting anything: the run was not written as meant.');
      });
      if (!written) { await native('test.done'); return; }

      // Starting shows the first brief. Its working copy is made, nothing is sent yet, and
      // the repository's own folder is as it was.
      await part('run_start', async () => {
        const go = q('.sw-foot .pill.primary');
        if (!go || go.disabled) { check('accept_run_can_start_as_written', false, flat((q('.sw-foot') || {}).textContent)); return; }
        check('accept_run_can_start_as_written', true);
        did('Started the run, with its start button.');
        go.click();
        const shown = await until(() => overlays.kind === 'handoff' && sheet() && sheet().querySelector('.part') && sheetGo() && !sheetGo().disabled, 30000);
        const head = sheet() ? flat((sheet().querySelector('.sw-head') || {}).textContent) : '';
        const parts = sheet() ? [...sheet().querySelectorAll('.part textarea')].map((t) => t.value) : [];
        check('accept_run_start_shows_the_first_brief', !!shown && sheet().querySelector('h2').textContent === 'Brief for T1: Claude Code' && /a working copy of its own on the branch okkutsu\/r[0-9a-f]{6}\/t1/.test(head) && /Billing/.test(flat(sheet().textContent)),
          shown ? head.slice(0, 400) : seen());
        check('accept_run_brief_holds_the_task_and_how_to_report', /^Task T1: Add a function power\(a, b\) to calc\.js/.test(parts[0] || '') && parts.some((t) => /OKKUTSU-REPORT-T1-[0-9a-f]{12}\.md/.test(t)) && parts.some((t) => /STATUS: finished/.test(t)), parts.map((t) => tidy(t).slice(0, 160)));
        const made = await get();
        const g = await sh(A, 'test "$(git rev-list --count HEAD)" = 1 && test -z "$(git status --porcelain)" && test "$(git worktree list | wc -l | tr -d " ")" = 2');
        check('accept_run_working_copy_made_before_anything_is_sent', made.areas.length === 1 && made.areas[0].task === 'T1' && made.areas[0].there === true && Object.keys(made.starts || {}).length === 0 && mine().length === 0 && g.code === 0, [made.areas, made.starts, g.text.slice(-200)]);
        await snap('accept-run-brief');
        going = !!shown;
      });
      if (!going) { did('Stopped: the run did not show its first brief. Nothing was sent.'); await native('test.done'); return; }

      // The run itself. Each brief is read and sent from its sheet. Claude Code's own questions
      // and Grok Build's requests are the person's to answer: the run answers the ones about a
      // file in the task's own working copy, and no other.
      const briefs = {};
      const sendBrief = async (id) => {
        if (overlays.kind !== 'handoff') {
          await openPanel();
          if (!await until(() => [...document.querySelectorAll(`.agents-panel .otask[data-task="${id}"] .oacts button`)].some((b) => b.textContent === 'Read the brief'), 10000)) return false;
          clickText(`.agents-panel .otask[data-task="${id}"] .oacts button`, 'Read the brief');
        }
        if (!await until(() => overlays.kind === 'handoff' && sheet() && sheet().querySelector('.part') && sheetGo() && !sheetGo().disabled, 30000)) return false;
        const text = [...sheet().querySelectorAll('.part textarea')].map((t) => t.value).join('\n\n');
        briefs[id] = [...(briefs[id] || []), { head: flat((sheet().querySelector('.sw-head') || {}).textContent).slice(0, 400), length: text.length, text: tidy(text).slice(0, 3000) }];
        out.accept_run_briefs = briefs;
        did(`Read the brief for ${id} (${text.length} characters) and sent it, with its send button.`);
        sheetGo().click();
        return !!await until(() => { const t = live() && live().tasks.find((x) => x.id === id); return t && t.status !== 'brief'; }, 30000);
      };
      // Claude Code's questions are on its own screen. The run chooses the plain "yes" at the one
      // about trusting its working copy and at those about writing the two files or its report.
      // Any other is left as it is; one that stays for a minute ends the run's part here.
      const trusted = new Set(), edits = new Map(), counts = new Map(), waiting = new Map();
      let unanswered = '';
      const tendTerminal = async (c) => {
        // A question is on its screen when its pointer is on one of several answers.
        const choices = choicesOn(tidy(rows(c)));
        if (choices.length < 2 || choices.filter((x) => x.on).length !== 1) { waiting.delete(c.id); return; }
        const text = flat(rows(c));
        const mayTrust = !trusted.has(c.id) && /trust/i.test(text);
        const n = edits.get(c.id) || 0;
        const mayWrite = n < 12 && /Do you want to (make this edit|create|overwrite|write)/i.test(text) && new RegExp(`calc\\.js|test\\.js|OKKUTSU-REPORT-${c.task}-[0-9a-f]{12}\\.md`).test(text);
        const said = mayTrust || mayWrite ? await chooseYes(c) : null;
        if (said) {
          waiting.delete(c.id);
          if (mayTrust) { trusted.add(c.id); did(`Chose "${said}" at Claude Code's question about trusting its working copy (${c.task}): ${text.slice(0, 160)}`); }
          else { edits.set(c.id, n + 1); did(`Chose "${said}" at Claude Code's question (${c.task}): ${(/Do you want to[^?]*\?/.exec(text) || [''])[0].slice(0, 120)}`); }
          await sleep(2500);
          return;
        }
        if (!waiting.has(c.id)) waiting.set(c.id, performance.now());
        else if (performance.now() - waiting.get(c.id) > 60000) {
          unanswered = text.slice(-300);
          did(`Left unanswered (${c.task}), a question of Claude Code's that the run does not answer: ${unanswered}`);
        }
      };
      const tendConversation = async (u) => {
        const box = u.view.col.querySelector('.item.permission .ask');
        if (!box) return;
        if (!counts.has(u.id)) counts.set(u.id, { allowed: 0, declined: 0 });
        await answerRequest(u, box, String(u.cwd || ''), new RegExp(`calc\\.js|test\\.js|OKKUTSU-REPORT-${u.task}-[0-9a-f]{12}\\.md`), counts.get(u.id), ` for ${u.task}`);
      };
      let sent = 0, sawClaude = null;
      const t0 = performance.now();
      await part('run_work', async () => {
        const end = performance.now() + 900000;
        while (performance.now() < end) {
          const r = live();
          if (!r || r.state !== 'going' || unanswered || r.tasks.some((t) => ['ask', 'failed', 'stopped'].includes(t.status))) break;
          const next = r.tasks.find((t) => t.status === 'brief');
          if (next) { if (!await sendBrief(next.id)) break; sent += 1; continue; }
          for (const s of mine()) {
            if (s.exited !== null) continue;
            if (s.kind === 'unified') await tendConversation(s);
            else if (s.agent === 'claude') {
              if (!sawClaude) { sawClaude = { cwd: tidy(String(s.cwd || '')), own: /-t1\/?$/.test(String(s.cwd || '')) && real(String(s.cwd || '')).replace(/\/$/, '') !== real(repo), task: s.task }; await snap('accept-run-claude'); }
              // Its questions are answered while its task is at work, not once the task is over.
              if (r.tasks.some((t) => t.id === s.task && ['starting', 'working'].includes(t.status))) await tendTerminal(s);
            }
          }
          await sleep(400);
        }
        const r = live();
        const host = await get();
        const seconds = Math.round((performance.now() - t0) / 1000);
        const [t1, t2] = r ? r.tasks : [{}, {}];
        const every = (t) => [...((t && t.past) || []), t && t.result].filter(Boolean);
        const names = (x) => ((x && x.files) || []).map((f) => f.path);
        out.accept_run = { state: r && r.state, seconds, briefs_sent: sent, claude: sawClaude, answered: { trust: trusted.size, writes: [...edits.values()], requests: [...counts.values()], left_unanswered: unanswered }, log: r ? r.log.map((l) => tidy(l.text)) : [], starts: host.starts,
          areas: (host.areas || []).map((a) => ({ task: a.task, branch: a.branch, commits: a.commits, there: a.there, staged: a.integrated })),
          tasks: (r ? r.tasks : []).map((t) => ({ id: t.id, agent: t.agent, mode: t.mode, status: t.status, attempts: t.attempts, why: tidy(t.why),
            attempts_were: every(t).map((x) => ({ status: x.status || '', verdict: x.verdict || '', by_the_person: !!x.decided, files: names(x), test: x.test ? { command: x.test.command, exit: x.test.exit, seconds: x.test.seconds } : null, usage: x.usage || null })) })) };
        out.accept_run_reports = { T1: every(t1).map((x) => tidy(x.said || '').slice(0, 2000)), T2: every(t2).map((x) => tidy(x.said || '').slice(0, 2000)) };
        await openPanel();
        out.accept_run_rows = [...document.querySelectorAll('.agents-panel .otask.live')].map((e) => flat(e.textContent).slice(0, 400));
        await snap('accept-run-ended');
        const ended = !!r && r.state === 'ended' && r.tasks.every((t) => t.status === 'done');
        check('accept_run_went_to_its_end_with_both_tasks_done', ended, seen());
        check('accept_run_claude_code_worked_in_a_working_copy_of_its_own', !!sawClaude && sawClaude.own && sawClaude.task === 'T1', sawClaude);
        const r1 = (t1 && t1.result) || {}, r2 = (t2 && t2.result) || {};
        check('accept_run_claude_code_wrote_its_report_as_asked', every(t1).length > 0 && every(t1).every((x) => !!x.said && x.status === 'finished' && !x.decided), every(t1).map((x) => [x.status, !!x.said, !!x.decided]));
        check('accept_run_git_says_what_claude_code_changed', names(r1).includes('calc.js') && names(r1).includes('test.js') && !names(r1).some((p) => /OKKUTSU-REPORT/.test(p)), names(r1));
        check('accept_run_tests_were_run_by_okkutsu_and_passed', !!r1.test && r1.test.command === 'node test.js' && r1.test.exit === 0, r1.test || null);
        check('accept_run_grok_build_reviewed_and_gave_its_verdict', !!t2 && t2.status === 'done' && r2.verdict === 'approve' && !!r2.said && !r2.decided && every(t2).every((x) => ['approve', 'changes'].includes(x.verdict)), every(t2).map((x) => [x.verdict, !!x.said, !!x.decided]));
        check('accept_run_review_changed_no_file', every(t2).every((x) => !(x.outside || []).length), every(t2).map((x) => x.outside || []));
        check('accept_run_host_counted_every_start', !!r && (host.starts || {}).T1 === t1.attempts && (host.starts || {}).T2 === t2.attempts && t1.attempts <= 2 && t2.attempts <= 2 && sent === t1.attempts + t2.attempts, [host.starts, sent]);
        const kept = ((await native('continuity.get', { cwd: repo })).context.handoffs || []).filter((x) => /^Task T[12]$/.test(x.from));
        check('accept_run_every_brief_is_kept_as_it_was_sent', kept.length === sent && kept.every((x) => ['started', 'delivered', 'unseen', 'unconfirmed'].includes(x.outcome)), kept.map((x) => [x.from, x.to, x.outcome, x.text.length]));
        const g = await sh(A, 'test "$(git rev-list --count HEAD)" = 1 && test -z "$(git status --porcelain)" && test -z "$(git stash list)" && ! grep -q power calc.js');
        check('accept_run_repositorys_own_folder_untouched_by_the_run', g.code === 0, g.text.slice(-300));
        going = ended;
      });
      if (!going) { did('Stopped: the run did not end with both tasks done. Nothing was brought in.'); out.accept_finished = true; await native('test.result', { key: 'interface', value: out }); await native('test.done'); return; }

      // The work is looked at, then staged in the repository's own folder, and never committed.
      await part('run_bring_in', async () => {
        await openPanel();
        const copy = () => document.querySelector('.agents-panel .otask.copy');
        const copyActs = () => (copy() ? [...copy().querySelectorAll('.oacts button')].map((b) => b.textContent) : []);
        await until(() => copyActs().includes('Review changes'), 10000);
        clickText('.agents-panel .otask.copy .oacts button', 'Review changes');
        await until(() => q('.gd[data-merge]'), 30000);
        const shown = { merge: (q('.gd[data-merge]') || { dataset: {} }).dataset.merge, head: (q('h2') || {}).textContent, sub: flat((q('.sub') || {}).textContent), files: [...document.querySelectorAll('.agents-panel .chg bdi')].map((e) => e.textContent),
          added: [...document.querySelectorAll('.agents-panel pre.diff .add')].map((e) => e.textContent).slice(0, 40), go: (q('.sw-foot .pill.primary') || {}).textContent, off: (q('.sw-foot .pill.primary') || {}).disabled };
        out.accept_run_changes = shown;
        check('accept_run_changes_are_shown_before_they_come_in', shown.merge === 'clean' && shown.files.includes('calc.js') && shown.files.includes('test.js') && shown.added.some((l) => /power/.test(l)) && shown.go === 'Stage in my folder (main)' && shown.off === false, shown);
        await snap('accept-run-changes');
        if (shown.merge !== 'clean' || shown.off !== false) return;
        did('Brought the work in, with "Stage in my folder".');
        q('.sw-foot .pill.primary').click();
        check('accept_run_staging_says_nothing_was_committed', !!await until(() => /Staged in your folder\. Nothing was committed/.test((q('.sw-foot .why') || {}).textContent || ''), 30000), flat((q('.sw-foot') || {}).textContent));
        const g = await sh(A, 'test "$(git rev-list --count HEAD)" = 1 && test "$(git diff --cached --name-only | tr "\\n" " ")" = "calc.js test.js " && test -z "$(git stash list)" && grep -q power calc.js && node test.js');
        check('accept_run_work_is_staged_in_the_folder_with_no_commit_and_the_tests_pass', g.code === 0, g.text.slice(-400));
        clickText('.agents-panel .sw-foot .small-btn', 'Back');
        check('accept_run_working_copy_says_it_is_staged', !!await until(() => copy() && /staged in your folder/.test(copy().textContent), 8000), copy() && flat(copy().textContent));

        // Cleaning up: the run's sessions, the folder, then the branch, whose work is in the folder now.
        clickText('.agents-panel .sw-foot .small-btn', 'Clear run');
        await until(() => q('.sw-foot .oask'), 3000);
        answer('Clear');
        await until(() => !live() && mine().length === 0, 15000);
        for (let i = 0; i < 3 && !copyActs().includes('Delete its branch'); i++) {
          clickText('.agents-panel .otask.copy .oacts button', 'Remove the folder');
          await until(() => q('.otask.copy .oask'), 3000);
          answer('Remove the folder');
          if (await until(() => /ignored by git/.test((copy() && copy().textContent) || '') || copyActs().includes('Delete its branch') || /still open in this copy/.test((q('.gd.err') || {}).textContent || ''), 10000)
            && /ignored by git/.test((copy() && copy().textContent) || '')) {
            out.accept_run_ignored_in_the_copy = flat((q('.otask.copy .oask span') || {}).textContent);
            did(`Chose "Remove anyway" at Okkutsu's own question about the working copy: ${out.accept_run_ignored_in_the_copy.slice(0, 200)}`);
            answer('Remove anyway');
          }
          await until(() => copyActs().includes('Delete its branch'), 10000);
        }
        clickText('.agents-panel .otask.copy .oacts button', 'Delete its branch');
        // A branch that holds more than was staged is asked about. That is the person's to
        // answer after a look, so the run only writes the question down.
        const gone = !!await until(() => (!copy() && !q('.oask')) || q('.otask.copy .oask'), 20000) && !copy();
        if (!gone) out.accept_run_branch_kept = flat(((q('.otask.copy .oask') || q('.gd.err') || copy() || {}).textContent) || '').slice(0, 400);
        else did('Cleared the run, removed its working copy and deleted its branch, each with its own button. The staged work stays in the folder.');
        if (overlays.open) overlays.close();
        command('session.focus', { id: A.id });
        await sleep(300);
        const end = await sh(A, 'test "$(git worktree list | wc -l | tr -d " ")" = 1 && test -z "$(git branch --list "okkutsu/*")" && test "$(git rev-list --count HEAD)" = 1 && test "$(git diff --cached --name-only | tr "\\n" " ")" = "calc.js test.js "');
        check('accept_run_cleaned_up_and_the_staged_work_stays', gone && (await get()).areas.length === 0 && end.code === 0, [gone, end.text.slice(-300)]);
        await snap('accept-run-end');
      });

      out.window = { w: innerWidth, h: innerHeight, dpr: devicePixelRatio };
      out.accept_finished = true;
      await native('test.result', { key: 'interface', value: out });
      await native('test.done');
      return;
    }

    // 12: something playing in the Stage beside the work, muted.
    await part('stage', async () => {
      if (!S.stage.visible) command('stage.toggle');
      await until(() => S.stage.live && S.stage.live.mode === 'docked', 5000);
      const w = await native('test.stageWatch');
      out.accept_stage = w;
      check('accept_stage_plays_beside_the_work', !!w && w.video_found === true && !!await until(() => S.stage.state.playing, 10000), [w, S.stage.state.playing]);
      check('accept_terminal_keeps_80_columns_beside_the_stage', A.view.term.cols >= 80, A.view.term.cols);
    });

    // 2, 3, 4: Grok Build in Unified Mode, with a model and a reasoning level from the Switch.
    await part('grok_start', async () => {
      command('session.focus', { id: A.id });
      command('switch.open');
      check('accept_switch_opens', !!await until(() => overlays.kind === 'switch', 4000));
      clickText('.switch-panel nav button', 'Grok Build'); await sleep(200);
      clickText('.switch-panel .modes button', 'Unified'); await sleep(200);
      const g = agent('grok');
      const offered = [...document.querySelectorAll('.switch-panel .mrow')].map((r) => flat(r.textContent));
      out.accept_grok_models_offered = offered.slice(0, 20);
      check('accept_switch_lists_grok_builds_own_models', offered.length > 0 && g.modelsFromAgent === true, offered.length);
      check('accept_switch_says_who_pays', /Billing/.test(document.querySelector('.sw-head').textContent), flat(document.querySelector('.sw-head').textContent));
      const pick = (g.models || []).find((m) => m.isDefault) || (g.models || [])[0] || {};
      if (pick.name) clickText('.switch-panel .mrow', pick.name);
      await sleep(120);
      const levels = [...document.querySelectorAll('.switch-panel .efforts button')].map((e) => e.textContent.trim());
      out.accept_grok_levels_offered = levels;
      const level = levels.includes('Low') ? 'low' : '';
      if (level) clickText('.switch-panel .efforts button', 'Low');
      await sleep(120);
      await snap('accept-switch-grok');
      const go = document.querySelector('.sw-foot .pill.primary');
      check('accept_start_is_plain_when_no_agent_is_left', !!go && /^Start/.test(go.textContent.trim()), go && go.textContent);
      if (go) go.click();
      U = await until(() => !overlays.open && focused() && focused().kind === 'unified' && focused(), 10000);
      check('accept_grok_conversation_opens', !!U);
      if (!U) return;
      const up = await until(() => (phase(U) !== 'starting' ? phase(U) : null), 120000, 200);
      check('accept_grok_ready', up === 'ready', [up, flat(U.view.status.textContent).slice(0, 300)]);
      if (up !== 'ready') return;
      const said0 = flat(said(U, 'notice'));
      const m = option(U, 'model'), l = option(U, 'thought_level');
      out.accept_grok_live = { model: m.value, models: (m.choices || []).length, level: l.value, levels: (l.choices || []).map((c) => c.value), notices: said0.slice(0, 400) };
      check('accept_grok_runs_the_chosen_model_or_says_it_cannot', !pick.id || m.value === pick.id || /does not offer/.test(said0), [pick.id, m.value, said0.slice(0, 200)]);
      check('accept_grok_runs_the_chosen_level_or_says_it_cannot', !level || l.value === level || /does not offer/.test(said0), [level, l.value, said0.slice(0, 200)]);
      check('accept_composer_shows_the_live_model', !!m.value && U.view.optionsBtn.textContent.trim().length > 0, U.view.optionsBtn.textContent);
    });
    if (!U || phase(U) !== 'ready') { did('Stopped: Grok Build did not become ready.'); await native('test.done'); return; }

    // 5, 6, 13: a real task. The person is in another tab when the agent asks for something.
    await part('grok_task', async () => {
      await ask(U, 'In this repository, add a function multiply(a, b) to calc.js and export it, and add one test for it to test.js in the style of the test that is there. Edit only those two files and do not run any command. When both files are saved, reply with the single word FINISHED.');
      command('session.focus', { id: A.id });
      const t = await turn(U, 420000, async () => {
        check('accept_tab_says_the_agent_needs_you', !!await until(() => U.presence.state === 'needs', 5000), U.presence);
        const raised = !!await until(() => U.presence.notice && document.querySelector('.tab.notice'), 5000);
        if (raised) notices.push('Grok Build');
        out.accept_grok_notice = { raised, live: document.getElementById('live').textContent, quiet: (await until(() => S.stage.state.quiet, 4000)) || '', pausedFor: S.stage.state.pausedFor || '' };
        await snap('accept-needs-you');
      });
      out.accept_grok_turn = { went: t.went, asked: t.asked, declined: t.declined, why: t.why || '' };
      check('accept_grok_finished_the_task', t.went === true, [t, flat(said(U)).slice(-300)]);
      // Media that was quieted for the agent plays again when the person says so.
      if (S.stage.state.quiet) { native('stage.cmd', { cmd: 'play' }); await until(() => !S.stage.state.quiet && S.stage.state.playing, 6000); }
      check('accept_stage_still_playing_after_the_task', !!S.stage.state.playing, [S.stage.state.playing, S.stage.state.quiet || '']);
      const files = await sh(A, 'grep -q multiply calc.js && grep -q multiply test.js && node test.js');
      check('accept_grok_changed_both_files_and_the_tests_pass', files.code === 0, files.text.slice(-400));
      const st = await sh(A, 'git status --porcelain');
      check('accept_changes_are_in_the_working_folder', /M calc\.js/.test(st.text) && /M test\.js/.test(st.text), st.text.slice(-300));
      check('accept_change_summary_drawn', !!U.view.col.querySelector('.item.tool .change'), flat(said(U, 'tool')).slice(0, 300));
      command('session.focus', { id: U.id });
      await sleep(300);
      await snap('accept-grok-task');
    });

    // 11: a picture of this run's own window, as a screenshot arrives, read by the agent. The
    // code in it is printed in the run's shell and is in no text the agent is given.
    await part('picture', async () => {
      const code = `OKK${Array.from({ length: 5 }, () => 'ACDEFHJKLMNPRTUVWXY34679'[Math.floor(Math.random() * 24)]).join('')}`;
      // A window that cannot be seen is not drawn again, so a picture of it would show an
      // earlier moment (the second run on the development Mac: a full-screen video was in front).
      // The run waits a while for the window to be in sight, and sends no picture if it never is.
      let inSight = false;
      for (let i = 0; i < 90 && !inSight; i++) { inSight = !!((await native('test.inSight')) || {}).visible; if (!inSight) await sleep(1000); }
      check('accept_window_in_sight_for_the_screenshot', inSight, inSight ? 'in sight' : 'The window stayed out of sight for 90 seconds (a full-screen app on another desktop?). No picture was sent to the agent.');
      if (!inSight) return;
      command('session.focus', { id: A.id });
      await until(() => focused() === A, 3000);
      await sh(A, `printf '\\n\\n      %s\\n\\n      %s\\n\\n' ${code} ${code}`);
      await sleep(700);
      // As a screenshot is: every pixel the display has for the window. (A picture with one
      // pixel to a point, as the run's other pictures are, has letters eleven pixels tall.)
      out.accept_shot = await native('test.snap', { name: 'accept-shot', real: true });
      check('accept_screenshot_is_drawn_all_over', !!out.accept_shot && out.accept_shot.drawn === true, out.accept_shot);
      if (!out.accept_shot || out.accept_shot.drawn !== true) return;
      command('session.focus', { id: U.id });
      await until(() => focused() === U && phase(U) === 'ready', 8000);
      check('accept_attach_button_where_grok_takes_images', U.view.state.images === true, U.view.state.images);
      await native('test.paste', { what: 'shot', name: 'accept-shot' });
      const thumb = await until(() => U.view.tray.querySelector('.thumb img'), 30000);
      check('accept_screenshot_waits_in_the_message', !!thumb, U.view.noteEl.textContent);
      if (!thumb) return;
      await snap('accept-picture-waiting');
      U.view.input.value = 'This is a screenshot of a terminal window. A code that starts with OKK is printed in it. Reply with that code and nothing else.';
      await U.view.send();
      const t = await turn(U, 240000);
      const note = [...U.view.col.querySelectorAll('.item.user .sent-note')].pop();
      check('accept_received_is_said_once_grok_took_the_picture', !!note && /received the image/.test(note.textContent), note && note.textContent);
      // Read letter for letter, or with one of its eight characters taken for another: five of
      // them are random and in no text the agent was given, so either shows the picture itself
      // was read. Which of the two it was is written down (D-044).
      const reading = codeRead(code, said(U));
      out.accept_grok_reading = { code, ...reading };
      check('accept_grok_read_the_code_in_the_screenshot', t.went === true && reading.read !== 'no', [code, reading, flat(said(U)).slice(-200)]);
      const rep = await native('test.images');
      check('accept_nothing_is_held_after_sending', rep.held === 0 && rep.files.length === 0, rep);
    });

    // 7, 8, 9: leaving Grok Build for Claude Code, with a handoff the person reads and approves.
    await part('switch', async () => {
      command('session.focus', { id: U.id });
      await until(() => focused() === U && phase(U) === 'ready', 8000);
      const before = sessions.size;
      command('switch.open');
      await until(() => overlays.kind === 'switch', 4000);
      clickText('.switch-panel nav button', 'Claude Code'); await sleep(200);
      const panel = flat(document.querySelector('.switch-panel').textContent);
      check('accept_switch_says_why_claude_code_is_native_only', /Unified Mode is not offered: Anthropic/.test(panel), panel.slice(0, 500));
      clickText('.switch-panel .mrow', 'Sonnet'); await sleep(120);
      clickText('.switch-panel .efforts button', 'Low'); await sleep(120);
      await snap('accept-switch-claude');
      const go = document.querySelector('.sw-foot .pill.primary');
      check('accept_handoff_offered_when_leaving_an_agent', !!go && /Review the handoff/.test(go.textContent), go && go.textContent);
      if (go) go.click();
      const sheet = await until(() => overlays.kind === 'handoff' && document.querySelector('.handoff .part'), 15000);
      check('accept_handoff_sheet_opens', !!sheet);
      if (!sheet) return;
      const sheetText = () => flat((document.querySelector('.handoff') || {}).textContent);
      const sheetGo = () => document.querySelector('.handoff .sw-foot .pill.primary');
      const partText = (id) => { const t = document.querySelector(`.handoff .part[data-id="${id}"] textarea`); return t ? t.value : ''; };
      check('accept_handoff_says_what_git_says_now', /Branch: main/.test(partText('git')) && /calc\.js/.test(partText('git')) && /test\.js/.test(partText('git')), partText('git').slice(0, 400));
      check('accept_handoff_holds_what_grok_was_asked', /multiply/.test(partText('session')), partText('session').slice(0, 400));
      check('accept_handoff_says_who_gets_it_and_who_pays', /Goes to/.test(sheetText()) && /Billing/.test(sheetText()) && /Claude Code/.test(sheetText()), sheetText().slice(0, 400));
      check('accept_nothing_started_before_approval', sessions.size === before, sessions.size);
      const next = document.querySelector('.handoff .part[data-id="next"] textarea');
      if (next) {
        next.value = 'Add a function divide(a, b) to calc.js that throws an Error when b is 0, export it, and add one test for it to test.js. Edit only those two files and do not run any command.';
        next.dispatchEvent(new Event('input', { bubbles: true }));
      }
      await snap('accept-handoff');
      await until(() => sheetGo() && !sheetGo().disabled, 15000);
      did('Approved the handoff to Claude Code, with its send button.');
      if (sheetGo()) sheetGo().click();
      C = await until(() => !overlays.open && focused() && focused().agent === 'claude' && focused().kind !== 'unified' && focused(), 60000);
      check('accept_claude_code_gets_its_tab', !!C, C ? '' : sheetText().slice(-400));
      check('accept_grok_conversation_stays_open', sessions.has(U.id) && phase(U) === 'ready', phase(U));
      const got = await native('continuity.get', { cwd: repo });
      const hand = (got.context.handoffs || []).slice(-1)[0];
      out.accept_handoff = hand ? { outcome: hand.outcome, from: hand.from, to: hand.to, mode: hand.mode, billing: hand.billing, check: hand.check, length: hand.text.length, text: tidy(hand.text).slice(0, 2400) } : null;
      check('accept_handoff_recorded_as_started_with_it', !!hand && hand.outcome === 'started' && hand.to === 'Claude Code' && hand.from === 'Grok Build', hand && [hand.outcome, hand.from, hand.to]);
      check('accept_handoff_text_is_what_was_approved', !!hand && hand.text.includes('Add a function divide(a, b)') && hand.text.includes('Branch: main'), hand && hand.text.length);
    });
    if (!C) { did('Stopped: Claude Code was not started.'); await native('test.done'); return; }

    // 9, 13: Claude Code works in its own interface. Its questions are its own: the run chooses
    // "yes" for this once, as the person would, at the one about trusting the throwaway folder
    // and at those about editing the two files, and answers nothing else.
    await part('claude_task', async () => {
      command('session.focus', { id: A.id });
      const seen = new Set();
      let trusted = false, edits = 0, finished = false, lastCheck = 0;
      const end = performance.now() + 420000;
      while (performance.now() < end && C.exited === null) {
        const text = flat(rows(C));
        seen.add(`${C.presence.reporting ? 'reports' : 'silent'}:${C.presence.state}`);
        if (C.presence.notice && !notices.includes('Claude Code')) {
          notices.push('Claude Code');
          out.accept_claude_notice = { presence: { ...C.presence }, live: document.getElementById('live').textContent, quiet: S.stage.state.quiet || '' };
          await snap('accept-claude-needs-you');
        }
        if (!trusted && /trust/i.test(text) && choicesOn(tidy(rows(C))).length) {
          const said = await chooseYes(C);
          if (said) {
            trusted = true;
            did(`Chose "${said}" at Claude Code's question about trusting the throwaway folder: ${text.slice(0, 160)}`);
            await sleep(2500);
            continue;
          }
        }
        if (edits < 8 && /Do you want to (make this edit|create|overwrite|write)/i.test(text) && /calc\.js|test\.js/.test(text) && choicesOn(tidy(rows(C))).length) {
          const said = await chooseYes(C);
          if (said) {
            edits += 1;
            did(`Chose "${said}" at Claude Code's question: ${(/Do you want to[^?]*\?/.exec(text) || [''])[0].slice(0, 120)}`);
            await sleep(2500);
            continue;
          }
        }
        if (performance.now() - lastCheck > 6000) {
          lastCheck = performance.now();
          const f = await sh(A, 'grep -q divide calc.js && grep -q divide test.js');
          if (f.code === 0) { finished = true; break; }
        }
        await sleep(400);
      }
      // Its screen comes to rest.
      let still = rows(C);
      for (let i = 0; finished && i < 20; i++) { await sleep(2000); const now = rows(C); if (now === still) break; still = now; }
      out.accept_claude = { trusted, edits, finished, exited: C.exited, presence: [...seen], program: C.program || '', dropped: C.dropped || [], screen: flat(rows(C)).slice(-700) };
      check('accept_claude_code_continued_the_task', finished, out.accept_claude.screen);
      const files = await sh(A, 'grep -q divide calc.js && grep -q divide test.js && grep -q multiply calc.js && node test.js');
      check('accept_both_agents_work_is_in_the_files_and_the_tests_pass', files.code === 0, files.text.slice(-400));
      command('session.focus', { id: C.id });
      await sleep(500);
      await snap('accept-claude-task');
      out.accept_smart_focus_notices_from = notices.slice();
      check('accept_smart_focus_notice_from_a_real_agent', notices.length > 0, notices);
    });

    // 10: back to the first agent's session, by the agent's own record of it.
    await part('return', async () => {
      const offers = () => [...document.querySelectorAll('.context-panel .small-btn')].map((b) => b.textContent.trim());
      const panelSays = () => flat((document.querySelector('.context-panel .body') || {}).textContent || '').slice(0, 300);
      // The panel says "Reading the project" until git has answered, which takes as long as it
      // takes: the list is waited for. (The run of 14 December on the development Mac looked
      // after a fixed 300 ms, found the list not drawn yet, and never pressed "Return to it".)
      const sessionsList = async (want) => {
        command('session.focus', { id: C.id });
        command('continuity.open');
        await until(() => overlays.kind === 'continuity' && document.querySelector('.context-panel nav'), 8000);
        clickText('.context-panel nav button', 'Agent sessions');
        await until(() => offers().includes(want), 20000, 100);
        return [offers(), panelSays()];
      };
      let list = await sessionsList('Go to its tab');
      out.accept_sessions_offered = list[0];
      check('accept_open_sessions_are_offered_by_their_tabs', list[0].includes('Go to its tab'), list);
      await snap('accept-sessions');
      if (overlays.open) overlays.close();
      await closeSession(U);
      check('accept_grok_conversation_closed', !sessions.has(U.id));
      list = await sessionsList('Return to it');
      check('accept_closed_session_can_be_returned_to', list[0].includes('Return to it'), list);
      await snap('accept-sessions-closed');
      clickText('.context-panel .small-btn', 'Return to it');
      R = await until(() => !overlays.open && focused() && focused().kind === 'unified' && focused(), 15000);
      check('accept_return_opens_a_conversation', !!R);
      if (!R) return;
      const up = await until(() => (phase(R) !== 'starting' ? phase(R) : null), 120000, 200);
      check('accept_returned_conversation_ready', up === 'ready', [up, flat(R.view.status.textContent).slice(0, 300)]);
      check('accept_earlier_conversation_loaded_from_groks_record', !!await until(() => said(R, 'user').includes('multiply(a, b)'), 15000), flat(said(R, 'user')).slice(0, 300));
      if (up !== 'ready') return;
      const had = R.view.col.querySelectorAll('.item.agent').length;
      await ask(R, 'Which function did you add to calc.js earlier in this conversation? Reply with its name only.');
      const t = await turn(R, 180000);
      const fresh = [...R.view.col.querySelectorAll('.item.agent')].slice(had).map((e) => e.textContent).join('\n');
      check('accept_returned_agent_remembers_its_work', t.went === true && /multiply/i.test(fresh), flat(fresh).slice(-200));
      await snap('accept-returned');
    });

    // 14, 15, 16: failures on purpose, with the real program, and what is left standing.
    await part('failures', async () => {
      const others = () => sessions.has(A.id) && sessions.has(C.id) && (!R || (sessions.has(R.id) && phase(R) === 'ready'));
      // The agent's own program ends as it starts.
      command('session.focus', { id: A.id });
      const F = await startAgent({ agent: 'grok', mode: 'unified', model: '', effort: '' }, { dir: repo });
      check('accept_another_conversation_starts', !!F);
      if (F) {
        let ended = false;
        for (let i = 0; i < 60 && !ended; i++) { ended = ((await native('test.agentKill', { id: F.id })) || {}).ok === true; if (!ended) await sleep(50); }
        check('accept_agent_program_ended_as_it_started', ended);
        check('accept_failed_start_is_said', !!await until(() => phase(F) === 'failed' && F.view.status.querySelector('.ask'), 20000), [phase(F), flat(F.view.status.textContent).slice(0, 300)]);
        out.accept_failed_start_words = flat(F.view.status.textContent).slice(0, 300);
        check('accept_failed_start_leaves_the_other_sessions', others(), ws().ids);
        await snap('accept-failed-start');
        clickText('.conv-status .pill.primary', 'Start again');
        const up = await until(() => phase(F) === 'ready', 120000, 200);
        check('accept_start_again_after_a_failed_start', !!up, [phase(F), flat(F.view.status.textContent).slice(0, 300)]);
        await closeSession(F);
      }
      // No valid sign-in: Grok Build itself, started with an empty home folder of the run's
      // own. The person's sign-in is not touched.
      command('session.focus', { id: A.id });
      await native('test.agentHome', { agent: 'grok', on: true });
      const G = await startAgent({ agent: 'grok', mode: 'unified', model: '', effort: '' }, { dir: repo });
      if (G) {
        const where = await until(() => (phase(G) !== 'starting' ? phase(G) : null), 120000, 200);
        check('accept_missing_sign_in_is_said', where === 'signIn' && /needs you to sign in/.test(G.view.status.textContent), [where, flat(G.view.status.textContent).slice(0, 300)]);
        check('accept_tab_says_it_needs_you_to_sign_in', G.presence.state === 'needs', G.presence);
        check('accept_nothing_can_be_sent_without_a_sign_in', G.view.input.disabled === true);
        check('accept_missing_sign_in_leaves_the_other_sessions', others(), ws().ids);
        await snap('accept-sign-in');
        await native('test.agentHome', { agent: 'grok', on: false });
        clickText('.conv-status .pill.primary', 'Try again');
        const up = await until(() => phase(G) === 'ready', 120000, 200);
        check('accept_try_again_works_once_signed_in', !!up, [phase(G), flat(G.view.status.textContent).slice(0, 300)]);
        await closeSession(G);
      }
      await native('test.agentHome', { agent: 'grok', on: false });
      check('accept_workspace_kept_through_the_failures', others() && S.screen === 'workspace' && ws().root.replace(/\/$/, '') === repo, ws().ids);
      const g = await sh(A, 'test "$(git rev-list --count HEAD)" = 1 && test -z "$(git stash list)" && git status --porcelain');
      check('accept_git_history_untouched_and_changes_kept', g.code === 0 && /M calc\.js/.test(g.text) && /M test\.js/.test(g.text), g.text.slice(-300));
      check('accept_stage_still_there_at_the_end', S.stage.visible === true && /youtube\.com/.test(S.stage.state.url || ''), [S.stage.visible, S.stage.state.url, S.stage.state.playing]);
      command('session.focus', { id: A.id });
      await sleep(300);
      await snap('accept-end');
    });

    out.window = { w: innerWidth, h: innerHeight, dpr: devicePixelRatio };
    out.accept_finished = true;
    await native('test.result', { key: 'interface', value: out });
    await native('test.done');
  }

  const opts = await native('test.options');
  await native('test.activate');
  if (opts.testRestore) return restoreCheck();
  if (opts.crashPhase) return crashCheck();
  if (opts.acceptance) return acceptance();

  // ---------- Launchpad ----------
  await step('launchpad', async () => {
    await until(() => S.agentsChecked, 15000);
    const lp = document.querySelector('.launchpad');
    check('launchpad_shown', S.screen === 'launchpad' && lp);
    // The headline says what the board holds: nothing is open yet, so it greets, with or without a history.
    const head = lp ? lp.querySelector('h1').textContent.replace(/\s+/g, ' ').trim() : '';
    check('launchpad_headline', head === 'Pick up where you left off.' || head === 'What are we building?', head);
    // The interface's faces are its own, from the bundle. One that did not load would be drawn
    // in a face of the system's, and nothing else in this run would notice.
    const faces = {};
    for (const f of ['470 16px "Hanken Grotesk"', '400 12px "Fragment Mono"', '400 13px "JetBrains Mono"']) {
      faces[f] = await document.fonts.load(f).then((l) => l.map((x) => x.status).join() || 'none', (e) => `failed: ${e && e.name}`);
    }
    check('interface_faces_loaded', Object.values(faces).every((v) => /^loaded(,loaded)*$/.test(v)), faces);
    const canvas = document.querySelector('.launchpad canvas.orbit');
    // Under 1180 points wide the Launchpad has no orbit (DESIGN.md), so a small screen cannot check it.
    const wide = innerWidth >= 1180;
    check('launchpad_orbit', wide ? !!canvas : !canvas, wide ? 'wide window' : `no orbit at ${innerWidth} points wide, as designed`);
    if (!wide) notChecked('launchpad_orbit_drawn: the window is under 1180 points wide');
    if (canvas) {
      // It is really drawn. It opens out as the Launchpad comes (DESIGN.md 12), so it is looked
      // at once it has: its first frames hold almost nothing.
      await until(() => !orbit.arrivedAt, 3000);
      const px = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let ink = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i] > 40) ink++;
      check('launchpad_orbit_drawn', ink > 2000, ink);
    }
    out.agents_found = S.agents.map((a) => a.id);
    check('launchpad_agent_pills', document.querySelectorAll('.launchpad .sat').length === S.agents.length, S.agents.length);
    check('launchpad_under_orbit', !!(document.querySelector('.under-orbit') || document.querySelector('.lp-none')));
    await setSetting('appearance.interface', 'light'); await sleep(250);
    await snap('launchpad-light');
    await setSetting('appearance.interface', 'dark'); await sleep(250);
    check('dark_theme_applied', document.documentElement.dataset.theme === 'dark');
    await snap('launchpad-dark');
    await setSetting('appearance.interface', 'light'); await sleep(150);
    command('palette'); await sleep(250);
    check('palette_on_launchpad', overlays.kind === 'palette' && document.querySelectorAll('.palette .row').length > 0);
    await snap('palette-launchpad');
    overlays.close();
  });

  // ---------- Orbital Motion on the Launchpad (DESIGN.md 12) ----------
  // The pointer here is the test's own: events sent to the Launchpad, as a mouse would send
  // them. A person may be using this Mac meanwhile, and a real pointer over the window is felt
  // too, so a measurement during which one moved is taken again, and said if it never was clean.
  await step('motion_launchpad', async () => {
    const lp = () => document.querySelector('.launchpad:not(.leaving)');
    if (!lp() || !orbit.canvas.isConnected) { notChecked('orbit motion: this window has no orbit (under 1180 points wide)'); return; }
    const display = await frames(600);
    out.display_frames_per_s = display.per_s;
    if (!orbit.moving) { notChecked(`orbit motion: the orbit stands still here (${still() ? 'reduced motion is on, or the window is not in front' : 'not moving'})`); return; }
    if (display.frames < 6) { notChecked('orbit motion: this display gives no animation frames, so nothing can be seen moving'); return; }
    let real = 0;
    const seen = (e) => { if (e.isTrusted) real++; };
    addEventListener('pointermove', seen, true);
    // A check of something that answers the test's own pointer. If it fails while a real
    // pointer moved over the window, or the window lost its place in front, that explains it:
    // said as not checked, never counted as passed.
    const steady = (name, ok, detail) => {
      if (!ok && (real > 0 || !S.active)) notChecked(`${name}: ${S.active ? 'a real pointer moved over the window meanwhile' : 'the window lost its place in front meanwhile'}`);
      else check(name, ok, detail);
      real = 0;
    };
    const motionWas = S.settings['appearance.motion'];
    try {
      // Left alone: ten drawings a second, none of them with the display.
      let calm = null;
      for (let i = 0; i < 4 && !calm; i++) {
        await until(() => !orbit.lively, 4000);
        real = 0;
        const s0 = orbit.steps, q0 = orbit.quick;
        const load = await loadOver(3000);
        if (real === 0 || i === 3) calm = { drawn_per_s: +((orbit.steps - s0) / load.seconds).toFixed(1), with_the_display: orbit.quick - q0, load, a_real_pointer_moved: real > 0 };
      }
      out.orbit_left_alone = calm;
      if (calm.a_real_pointer_moved) notChecked('orbit_left_alone_is_drawn_ten_times_a_second: a real pointer kept moving over the window');
      else if (!S.active || !orbit.moving) { notChecked('orbit motion: the window lost its place in front, so the orbit stood still'); return; }
      else check('orbit_left_alone_is_drawn_ten_times_a_second', calm.drawn_per_s >= 7 && calm.drawn_per_s <= 12 && calm.with_the_display === 0, calm);

      if (!orbit.answering) {
        notChecked(S.a11y && S.a11y.lowPower ? 'orbit answering the pointer: Low Power Mode is on, so it keeps to its calm pace'
          : 'orbit answering the pointer: the orbit is not answering here (the window is not in front)');
        return;
      }
      // The pointer goes round inside the orbit for three seconds: the dashes give way, drawn with the display.
      const b = orbit.box, cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      const point = (x, y) => { const el = lp(); if (el) el.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, bubbles: true })); };
      const s1 = orbit.steps, q1 = orbit.quick;
      orbit.worst = 0;
      real = 0;
      let pacing = null, felt = 0;
      const load = await loadOver(0, async () => {
        pacing = await frames(3000, (t) => { point(cx + Math.cos(t / 400) * Math.min(180, b.w / 4), cy + Math.sin(t / 400) * Math.min(90, b.h / 5)); felt = Math.max(felt, orbit.ptr.s); });
      });
      const quick = +((orbit.quick - q1) / load.seconds).toFixed(1);
      out.orbit_answering_the_pointer = { felt: +felt.toFixed(2), drawn_per_s: +((orbit.steps - s1) / load.seconds).toFixed(1), with_the_display_per_s: quick,
        drawing_ms: +orbit.cost.toFixed(2), worst_drawing_ms: +orbit.worst.toFixed(2), display: pacing, load,
        note: 'drawing_ms is script time for one drawing of the orbit; display is the gaps between the frames the display gave meanwhile' };
      steady('orbit_gives_way_to_the_pointer_with_the_display', felt > 0.5 && quick >= Math.min(pacing.per_s, 60) * 0.6, { felt, quick, display: pacing.per_s });
      const el = lp();
      if (el) el.dispatchEvent(new PointerEvent('pointerleave', {}));
      steady('orbit_goes_calm_when_the_pointer_leaves', !!await until(() => !orbit.lively && orbit.ptr.s === 0, 5000), { lively: orbit.lively, felt: orbit.ptr.s });

      // An agent: the dashes gather at its pill; picking it sends a ripple and opens its menu.
      const pill = () => document.querySelector('.launchpad:not(.leaving) .sat');
      if (pill()) {
        pill().dispatchEvent(new PointerEvent('pointerenter', {}));
        steady('orbit_gathers_at_an_agent', !!await until(() => orbit.at.on && orbit.at.s > 0.9, 4000), { on: orbit.at.on, held: orbit.at.s });
        await snap('launchpad-agent');
        if (pill()) pill().click();
        steady('picking_an_agent_sends_a_ripple_and_opens_its_menu', !!orbit.rip && overlays.kind === 'menu', { ripple: !!orbit.rip, overlay: overlays.kind });
        overlays.close();
        await sleep(60);
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        if (pill()) pill().dispatchEvent(new PointerEvent('pointerleave', {}));
        steady('orbit_lets_go_and_goes_calm', !!await until(() => !orbit.at.on && orbit.at.s === 0 && !orbit.rip && !orbit.lively, 5000), { on: orbit.at.on, held: orbit.at.s, ripple: !!orbit.rip, lively: orbit.lively });
      } else notChecked('orbit_gathers_at_an_agent: no coding agent was found on this Mac, so the orbit has no pills');

      // Reduced motion, as set in Settings: the orbit stands still and answers nothing. (It is
      // drawn once more whenever the Launchpad is, so one or two drawings in a second mean still:
      // moving, there would be ten.)
      await setSetting('appearance.motion', 'reduced');
      await sleep(150);
      const s2 = orbit.steps;
      point(cx, cy); point(cx + 30, cy + 20);
      if (pill()) pill().dispatchEvent(new PointerEvent('pointerenter', {}));
      await sleep(1000);
      check('orbit_stands_still_under_reduced_motion', !orbit.moving && orbit.steps - s2 <= 2 && orbit.ptr.s === 0 && orbit.at.s === 0 && !document.querySelector('.launchpad.arriving, .sat.pop'), { moving: orbit.moving, drawn: orbit.steps - s2 });
      await setSetting('appearance.motion', motionWas);
      await sleep(150);
      real = 0;
      steady('orbit_moves_again_after_reduced_motion', orbit.moving && !!await until(() => orbit.steps > s2 + 5, 3000));
    } finally {
      removeEventListener('pointermove', seen, true);
      if (S.settings['appearance.motion'] !== motionWas) await setSetting('appearance.motion', motionWas);
    }
  });

  // ---------- a workspace with a shell ----------
  let A = null;
  await step('workspace', async () => {
    command('workspace.new');
    A = await until(() => S.screen === 'workspace' && focused(), 8000);
    check('workspace_opened', !!A);
    if (!A) return;
    // The Launchpad only fades above the workspace, which is already in use; then it is gone.
    await sleep(30);
    const going = document.querySelector('.launchpad');
    if (going) check('launchpad_leaves_above_a_workspace_already_in_use', going.classList.contains('leaving') && going.inert && !going.contains(document.activeElement), going.className);
    else notChecked(`launchpad_leaves_above_a_workspace_already_in_use: ${still() ? 'motion is off here, so it was removed at once' : 'it was gone before it could be looked at'}`);
    check('launchpad_gone_after_leaving', !!await until(() => !document.querySelector('.launchpad, canvas.orbit'), 2000));
    check('shell_output', await until(() => tail(A).trim().length > 0, 10000));
    type(A, "printf 'okk-%s\\n' ready\r");
    check('typing_reaches_shell', await until(() => tail(A).includes('okk-ready'), 8000));
    const t = A.view.term;
    out.grid = { cols: t.cols, rows: t.rows, cell: A.view.cell, dpr: devicePixelRatio, renderer: A.view.renderer };
    check('grid_holds_80_columns', t.cols >= 80, `${t.cols} by ${t.rows}`);
    check('row_height_whole_device_pixels', Math.abs(A.view.cell.h * devicePixelRatio - Math.round(A.view.cell.h * devicePixelRatio)) < 0.01, A.view.cell.h);
    check('tab_shows_shell', !!document.querySelector('.tab.focused'));
    await snap('workspace-light');
  });

  // ---------- latency and throughput ----------
  if (A) await step('performance', async () => {
    type(A, 'clear; cat\r');
    await sleep(600);
    const samples = [];
    for (let i = 0; i < 30; i++) {
      const t0 = performance.now();
      await new Promise((resolve) => {
        const sub = A.view.term.onWriteParsed(() => { sub.dispose(); resolve(); });
        type(A, 'k');
        setTimeout(() => { sub.dispose(); resolve(); }, 500);
      });
      samples.push(performance.now() - t0);
      if (i % 10 === 9) type(A, '\r');
      await sleep(15);
    }
    type(A, '\x03'); await sleep(200); type(A, 'clear\r'); await sleep(400);
    samples.sort((a, b) => a - b);
    out.keystroke_echo_ms = { median: +samples[15].toFixed(2), p95: +samples[28].toFixed(2), max: +samples[29].toFixed(2), note: 'key sent to its echo parsed by the terminal engine, through the PTY; excludes paint' };
    const bytes = 8_000_000;
    const t0 = performance.now();
    type(A, `head -c ${bytes / 2} /dev/zero | tr '\\0' 'x' | fold -w 100; head -c ${bytes / 2} /dev/urandom | base64 -b 100; echo okk-$((40+2))-done\r`);
    const done = await until(() => tail(A, 6).includes('okk-42-done'), 120000, 25);
    const sec = (performance.now() - t0) / 1000;
    out.throughput = done ? { mb: +(bytes / 1e6 * 1.17).toFixed(1), seconds: +sec.toFixed(2), mb_per_s: +((bytes * 1.17 / 1e6) / sec).toFixed(1) } : 'did not finish';
    type(A, 'clear\r'); await sleep(300);
  });

  // ---------- flow control: a program that writes without end ----------
  if (A) await step('flow', async () => {
    const before = await native('test.flow', { id: A.id });
    type(A, 'yes okk-flood-0123456789-0123456789-0123456789-0123456789\r');
    await sleep(3000);
    const during = await native('test.flow', { id: A.id });
    const t0 = performance.now();
    type(A, '\x03');
    await sleep(100);
    type(A, 'echo okk-$((50+5))-stopped\r');
    const stopped = await until(() => tail(A, 6).includes('okk-55-stopped'), 15000, 25);
    const after = await native('test.flow', { id: A.id });
    // Whether reading had to pause depends on how fast this Mac draws, so it is recorded, not
    // checked; PTYSessionTests checks the pausing itself with a reader that never keeps up.
    check('flood_backlog_stayed_bounded', during.waiting <= (1 << 20) + 65536, during.waiting);
    check('flood_stops_on_control_c', !!stopped);
    out.flood = { seconds_to_prompt_after_control_c: +((performance.now() - t0) / 1000).toFixed(2),
      host_mb: { before: before.host_mb, during: during.host_mb, after: after.host_mb }, pauses: after.pauses - before.pauses };
    check('flood_host_memory_stayed_flat', during.host_mb - before.host_mb < 64, out.flood.host_mb);
    type(A, 'clear\r'); await sleep(300);
  });

  // ---------- paste: text that tries to end the paste early ----------
  if (A) await step('paste', async () => {
    // cat -v shows what arrives; bracketed paste is on while it runs. The marker says the shell
    // has taken the line: zsh has bracketed paste on at its own prompt too.
    type(A, "printf '\\033[?2004h'; echo okk-paste-$((3+4)); cat -v; printf '\\033[?2004l'\r");
    const shown = () => tail(A, A.view.term.rows).replace(/\n/g, '');
    check('paste_bracketed_mode_on', !!await until(() => A.view.term.modes.bracketedPasteMode && shown().includes('okk-paste-7'), 6000));
    window.okk.edit('paste', 'okk-safe\x1b[201~okk-typed');
    const seen = await until(() => shown().includes('okk-safeokk-typed') && shown(), 4000);
    check('paste_cannot_end_itself_early', !!seen && /\^\[\[200~okk-safeokk-typed\^\[\[201~/.test(seen), (seen || shown()).trim().slice(-160));
    type(A, '\r\x04'); await sleep(300);
    type(A, 'clear\r'); await sleep(300);
  });

  // ---------- presence from OSC 7501 ----------
  if (A) await step('presence', async () => {
    await sleep(400);
    out.load_one_shell_idle = await loadOver(2500);
    type(A, osc('working'));
    check('presence_working', await until(() => A.presence.state === 'working', 4000));
    check('tab_working_glyph', !!document.querySelector('.tab.focused .presence .spin'));
    // What the one looping motion of the working window costs: the arc in a working agent's tab.
    await sleep(400);
    out.load_one_agent_working_arc = await loadOver(2500);
    type(A, osc('idle'));
    await until(() => A.presence.state === 'idle', 3000);
  });

  // ---------- the Stage, docked, with the neutral clip ----------
  const stageState = () => native('test.stage');
  if (opts.testMedia && A) await step('stage', async () => {
    check('neutral_clip_loaded', (await native('test.stageClip')).ok);
    S.stage.loadedOnce = true;
    command('stage.toggle');
    check('stage_playing', await until(() => S.stage.state.playing && S.stage.state.url, 10000));
    check('stage_docked_single_session', await until(() => S.stage.live && S.stage.live.mode === 'docked', 3000), S.stage.live && S.stage.live.mode);
    await sleep(300);
    check('sheet_keeps_80_columns_with_stage', A.view.term.cols >= 80, A.view.term.cols);
    const st = await stageState();
    check('native_stage_placed', Array.isArray(st.docked), st.docked);
    check('stage_controls_shown', !!document.querySelector('.stage .controls .big'));
    // The security boundary, from the page's own world: no bridge, no controls, no app files.
    const iso = await native('test.isolation');
    check('stage_page_sees_no_bridge', iso && iso.okkutsu === 'absent' && iso.stage === 'absent', iso);
    check('stage_page_sees_no_controls', iso && iso.controls === 'undefined', iso && iso.controls);
    check('stage_page_cannot_fetch_app', iso && /^blocked/.test(iso.fetchApp), iso && iso.fetchApp);
    check('stage_page_gets_no_microphone', iso && /^denied/.test(iso.capture), iso && iso.capture);
    // A fact for the record, not a check: whether a page in the Stage is offered screen sharing.
    out.stage_page_screen_share = (iso && iso.screenShare) || 'not asked';
    await snap('stage-docked');
  });

  // ---------- Orbital Motion in the workspace: panels leaving, and keys while the layout eases ----------
  if (A) await step('motion_workspace', async () => {
    // Motion that is off because the person asked for less of it is a state to check. Motion
    // that is off only because the window is not in front shows nothing either way: those
    // checks are said as not checked, never counted as passed.
    const reduced = () => document.documentElement.dataset.motion === 'reduced';
    const moving = !reduced();
    // A closed panel is out of the page at once, and fades where no key, pointer or script reaches it.
    command('palette');
    await until(() => overlays.kind === 'palette' && document.querySelector('.panel.palette'), 2000);
    await sleep(250);
    const away = still() && !reduced();
    overlays.close();
    const shut = { in_the_page: !!document.querySelector('.panel, .veil, .leaving'), fading: leavingNow(), keys_in_the_terminal: !!(document.activeElement && document.activeElement.closest('.sheet')) };
    check('closed_panel_is_out_of_the_page_at_once_with_the_keys_back_in_the_terminal', !shut.in_the_page && shut.keys_in_the_terminal, shut);
    if (away) notChecked('closed_panel_fades_out_of_reach: the window is not in front, so nothing fades');
    else check('closed_panel_fades_out_of_reach', shut.fading === (moving ? 2 : 0), shut);
    check('closed_panel_is_gone_after_its_fade', !!await until(() => leavingNow() === 0, 1500));
    if (!opts.testMedia || !S.stage.visible || !S.stage.live || S.stage.live.mode !== 'docked') { notChecked('keys while the layout eases: the Stage is not docked in this run'); return; }

    // The Stage is hidden and shown three times, with keys typed while the layout changes: once
    // easing, once as the cuts reduced motion makes of it. The same resize either way.
    const motionWas = S.settings['appearance.motion'];
    type(A, 'clear; cat\r');
    await sleep(600);
    try {
      // A key's echo is waited for up to three seconds, so that one that came late can be told
      // from one that never came (3000). Half a second or more fails the check either way.
      const echo = () => new Promise((resolve) => {
        const t0 = performance.now();
        const sub = A.view.term.onWriteParsed(() => { sub.dispose(); resolve(performance.now() - t0); });
        type(A, 'k');
        setTimeout(() => { sub.dispose(); resolve(3000); }, 3000);
      });
      const round = async () => {
        const keys = [], gaps = [], shown = [], slow = [];
        let eased = 0, lost = false;
        const fades0 = (await stageState()).fades;
        for (let i = 0; i < 6; i++) {
          if (!S.active) lost = true;
          command('stage.toggle');
          const pace = frames(260);
          await sleep(25);   // drawn on the next turn of the event loop
          if (document.querySelector('.area.easing')) eased++;
          for (let k = 0; k < 4; k++) { keys.push(await echo()); await sleep(40); }
          gaps.push(await pace);
          // Where a key was slow: which change of the six, each of its four keys, and the
          // longest the display went without a frame in that change. A key and the display
          // stalling together is the whole interface standing still, not a key held back.
          if (Math.max(...keys.slice(-4)) >= 100) slow.push({ change: i + 1, keys_ms: keys.slice(-4).map((x) => Math.round(x)), worst_frame_gap_ms: Math.round(gaps[gaps.length - 1].worst_ms || 0) });
          await sleep(260);
          if (S.stage.visible) shown.push((await stageState()).opacity);
          // The line is ended, and what that writes has arrived before the next key is timed.
          type(A, '\r');
          await sleep(150);
        }
        const worst = Math.max(...gaps.map((g) => g.worst_ms || 0)), per = gaps.reduce((n, g) => n + (g.per_s || 0), 0) / gaps.length;
        return { keys: spread(keys), slow, eased, shown, lost: lost || !S.active, fades: (await stageState()).fades - fades0, display: { per_s: +per.toFixed(1), worst_ms: +worst.toFixed(1) } };
      };
      const eases = await round();
      await setSetting('appearance.motion', 'reduced');
      await sleep(150);
      const cuts = await round();
      await setSetting('appearance.motion', motionWas);
      out.keystroke_echo_while_the_layout_eases_ms = { ...eases.keys, display: eases.display };
      out.keystroke_echo_while_the_layout_cuts_ms = { ...cuts.keys, display: cuts.display };
      // Shown three times in each round: the Stage's own view fades in each time the layout
      // eases and never when it cuts, and is set fully opaque either way.
      if (eases.lost) {
        notChecked('layout_eases_in_one_step_and_cuts_under_reduced_motion: the window lost its place in front, so nothing eased');
        notChecked('stage_view_fades_in_when_the_layout_eases_and_not_when_it_cuts: the window lost its place in front');
      } else {
        check('layout_eases_in_one_step_and_cuts_under_reduced_motion', (moving ? eases.eased === 6 : eases.eased === 0) && cuts.eased === 0, { eases: eases.eased, cuts: cuts.eased });
        check('stage_view_fades_in_when_the_layout_eases_and_not_when_it_cuts', eases.fades === (moving ? 3 : 0) && cuts.fades === 0, { eases: eases.fades, cuts: cuts.fades });
      }
      check('stage_view_fully_shown_after_it_arrives', [...eases.shown, ...cuts.shown].every((o) => o === 1) && eases.shown.length === 3 && cuts.shown.length === 3, { eases: eases.shown, cuts: cuts.shown });
      // Easing may not make a key slower than the same change made as a cut does, beyond noise.
      // No key may take half a second (3000 stands for one that was never echoed). What was
      // slow, if anything, is said with the display's own gap in that change.
      check('keys_are_echoed_as_fast_while_the_layout_eases', eases.keys.max < 500 && cuts.keys.max < 500 && eases.keys.median <= Math.max(cuts.keys.median * 2, cuts.keys.median + 15), { eases: eases.keys, cuts: cuts.keys, slow: { eases: eases.slow, cuts: cuts.slow } });
    } finally {
      if (S.settings['appearance.motion'] !== motionWas) await setSetting('appearance.motion', motionWas);
      type(A, '\x03'); await sleep(200); type(A, 'clear\r'); await sleep(300);
    }
    // Hiding the Stage may have paused its clip (a setting). The test set it playing, so it does again.
    check('stage_docked_again_after_the_rounds', !!await until(() => S.stage.visible && S.stage.live && S.stage.live.mode === 'docked', 3000));
    if (!S.stage.state.playing) native('stage.cmd', { cmd: 'play' });
    check('stage_playing_again_after_the_rounds', !!await until(() => S.stage.state.playing && !S.stage.state.quiet, 6000), { playing: S.stage.state.playing, quiet: S.stage.state.quiet });
  });

  // ---------- a split, and the 80-column rule ----------
  let B = null;
  if (A) await step('split', async () => {
    command('session.splitRight');
    B = await until(() => ws().ids.length === 2 && focused() && focused().id !== A.id && focused(), 8000);
    check('split_opened', !!B);
    await until(() => S.tiles && S.tiles.length === 2, 3000);
    check('split_two_sheets', S.tiles && S.tiles.length === 2);
    await sleep(400);
    if (S.stage.visible) {
      const mode = S.stage.live && S.stage.live.mode;
      const fits = A.view.term.cols >= 80 && B.view.term.cols >= 80;
      check('stage_floats_when_terminal_would_lose_80_columns', mode === 'floating' || fits, { mode, cols: [A.view.term.cols, B.view.term.cols] });
      const st = await stageState();
      check('floating_panel_visible', mode !== 'floating' || st.panelVisible);
    }
    check('focused_and_resting_sheets', document.querySelectorAll('.sheet.rest').length === 1);
    await snap('split');
  });

  // ---------- Smart Focus: a session that is not focused needs you ----------
  if (A && B) await step('smartFocus', async () => {
    await until(() => tail(B).trim().length > 0, 8000);
    const msg = btoa('Run the test suite?');
    type(A, osc('blocked', `:kind=permission:msg=${msg}`));
    check('notice_raised', await until(() => A.presence.notice, 4000), A.presence);
    check('notice_tab', !!document.querySelector('.tab.notice'), document.querySelector('.tab.notice') && document.querySelector('.tab.notice').textContent);
    check('needs_you_announced', /needs you/.test(document.getElementById('live').textContent), document.getElementById('live').textContent);
    if (opts.testMedia) {
      check('media_quieted_for_agent', await until(() => S.stage.state.quiet === 'suspended', 3000), S.stage.state.quiet);
      const st = await stageState();
      check('webkit_reports_suspended', st.state === 'suspended', st.state);
      check('paused_for_line', S.stage.state.pausedFor && S.stage.state.pausedFor.length > 0, S.stage.state.pausedFor);
    }
    check('focus_did_not_move', focused() && focused().id === B.id);
    await snap('notice');
    command('session.needsYou');
    check('go_to_session_that_needs_you', await until(() => focused() && focused().id === A.id, 2000));
    if (opts.testMedia) {
      native('stage.cmd', { cmd: 'play' });
      check('play_releases_media', await until(() => !S.stage.state.quiet && S.stage.state.playing, 4000));
    }
    type(A, osc('clear'));
    check('notice_cleared_by_agent', await until(() => !A.presence.notice, 4000));
    check('no_session_needs_you', !needsYou());
  });

  // ---------- close confirmation ----------
  if (B) await step('close', async () => {
    command('session.focus', { id: B.id });
    await sleep(150);
    type(B, 'sleep 30\r');
    await until(() => B.program === 'sleep', 4000);
    command('session.close');
    check('close_asks_when_running', await until(() => overlays.kind === 'dialog', 3000));
    const d = document.querySelector('.dialog');
    check('close_dialog_names_program', d && /sleep/.test(d.textContent), d && d.textContent);
    await snap('close-confirm');
    const ok = d && d.querySelector('.pill.primary');
    if (ok) ok.click();
    check('session_closed', await until(() => !sessions.has(B.id), 4000));
    check('back_to_one_sheet', await until(() => S.tiles && S.tiles.length === 1, 3000));
    if (S.stage.visible) check('stage_docks_again', await until(() => S.stage.live && S.stage.live.mode === 'docked', 3000));
  });

  // ---------- palette, find, Settings ----------
  if (A) await step('overlays', async () => {
    command('palette'); await sleep(200);
    const input = document.querySelector('.palette input');
    input.value = 'split'; input.dispatchEvent(new Event('input'));
    await sleep(100);
    const first = document.querySelector('.palette .row.sel');
    check('palette_search', first && /Split/.test(first.textContent), first && first.textContent);
    await snap('palette');
    overlays.close();
    await sleep(150);
    type(A, "printf 'okk-find-me\\n'\r"); await sleep(300);
    command('terminal.find'); await sleep(150);
    const f = document.querySelector('.find input');
    if (f) { f.value = 'okk-find'; f.dispatchEvent(new Event('input')); await sleep(250); }
    check('find_in_terminal', f && /of/.test(document.querySelector('.find .count').textContent), f && document.querySelector('.find .count').textContent);
    await snap('find');
    if (f) f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    for (const id of ['general', 'appearance', 'terminal', 'stage', 'smartFocus', 'agents', 'shortcuts', 'privacy']) {
      command('settings', { section: id }); await sleep(200);
      check(`settings_${id}`, overlays.kind === 'settings' && document.querySelector('.settings h2'));
      await snap(`settings-${id}`);
    }
    overlays.close();
  });

  // ---------- dark, floating, hidden with sound ----------
  if (A) await step('appearance', async () => {
    await setSetting('appearance.interface', 'dark'); await sleep(300);
    await snap('workspace-dark');
    command('settings', { section: 'appearance' }); await sleep(200);
    await snap('settings-appearance-dark');
    overlays.close();
    await setSetting('appearance.interface', 'light'); await sleep(200);
  });
  if (A && opts.testMedia) await step('stageModes', async () => {
    command('stage.float');
    check('stage_floats', await until(() => S.stage.live && S.stage.live.mode === 'floating', 3000));
    check('floating_panel_shown', (await stageState()).panelVisible);
    command('stage.float');
    check('stage_docks', await until(() => S.stage.live && S.stage.live.mode === 'docked', 3000));
    await sleep(300);
    check('no_false_warning_when_docking_fits', !overlays.open, overlays.kind);
    // A Stage that docks while a dialog is open goes under it, and comes back when it closes.
    command('stage.float');
    await until(() => S.stage.live && S.stage.live.mode === 'floating', 3000);
    command('palette');
    await until(() => overlays.kind === 'palette', 2000);
    command('stage.float');
    await until(() => S.stage.live && S.stage.live.mode === 'docked', 3000);
    await until(() => S.stage.covered, 2000);
    check('stage_docked_under_open_overlay_is_covered', !(await stageState()).docked, { covered: !!S.stage.covered });
    overlays.close();
    await sleep(400);
    check('stage_shown_after_overlay_closes', !!(await stageState()).docked);
    native('stage.cmd', { cmd: 'play' });
    native('stage.cmd', { cmd: 'unmute' });
    await until(() => S.stage.state.playing && !S.stage.state.muted, 3000);
    command('stage.toggle');
    check('chip_when_hidden_and_playing', await until(() => document.querySelector('.bar .chip'), 3000));
    await snap('chip');
    native('stage.cmd', { cmd: 'pause' });
    check('pause_from_chip_state', await until(() => !S.stage.state.playing, 3000));
  });

  // ---------- the Switch and a Unified conversation, with the tests' stand-in agent ----------
  // The stand-in is test equipment, not a person's agent. Where this step presses one of its
  // permission answers, it stands in for the person; the app itself never answers one.
  if (A && opts.fakeAgent) await step('unified', async () => {
    const fake = await until(() => (S.agentsAll || []).find((a) => a.id === 'fake' && a.installed && a.probed), 20000);
    check('switch_knows_the_stand_in', !!fake, (S.agentsAll || []).map((a) => [a.id, a.installed, a.probed]));
    if (!fake) return;
    command('switch.open', { dir: opts.scratch });
    check('switch_opens', await until(() => overlays.kind === 'switch', 3000));
    const names = [...document.querySelectorAll('.switch-panel nav .n')].map((e) => e.textContent);
    check('switch_lists_every_known_agent', ['Claude Code', 'Codex', 'Grok Build', 'OpenCode', 'Fake Agent'].every((n) => names.includes(n)), names);
    clickText('.switch-panel nav button', 'Fake Agent');
    await sleep(120);
    check('switch_says_who_pays', /Billing/.test(document.querySelector('.sw-head').textContent) && /Billing not known/.test(document.querySelector('.sw-head').textContent), document.querySelector('.sw-head').textContent);
    clickText('.switch-panel .modes button', 'Unified');
    await sleep(120);
    check('switch_lists_models', document.querySelectorAll('.switch-panel .mrow').length === 4, document.querySelectorAll('.switch-panel .mrow').length);
    const search = document.querySelector('.switch-panel .field input');
    search.value = 'huge'; search.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(80);
    check('switch_model_search', document.querySelectorAll('.switch-panel .mrow').length === 1 && /Fake Huge/.test(document.querySelector('.switch-panel .mrow').textContent));
    search.value = ''; search.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(80);
    clickText('.switch-panel .mrow', 'Fake Small');
    await sleep(80);
    const levels = () => [...document.querySelectorAll('.switch-panel .efforts button')].map((e) => e.textContent);
    check('switch_levels_follow_the_model', levels().join() === 'Its own,Low,Medium', levels());
    clickText('.switch-panel .mrow', 'Fake Huge');
    await sleep(80);
    check('switch_levels_of_another_model', levels().join() === 'Its own,Low,Medium,High,Extra high', levels());
    clickText('.switch-panel .efforts button', 'Extra high');
    // A favourite is kept by the host and moves to the top of the list.
    const star = [...document.querySelectorAll('.switch-panel .mrow')].find((r) => /Fake Huge/.test(r.textContent)).querySelector('.star');
    star.click();
    check('switch_favourite_kept', await until(() => S.switch.favorites.includes('fake/fake-huge') && /Favourites/.test((document.querySelector('.switch-panel .mgroup') || {}).textContent || ''), 3000), S.switch.favorites);
    clickText('.switch-panel .fold', 'What works');
    await sleep(80);
    check('switch_shows_capabilities', document.querySelectorAll('.switch-panel .cap').length === 15, document.querySelectorAll('.switch-panel .cap').length);
    await snap('switch');
    document.querySelector('.sw-foot .pill.primary').click();
    const U = await until(() => !overlays.open && focused() && focused().kind === 'unified' && focused(), 8000);
    check('unified_conversation_opens', !!U);
    if (!U) return;
    check('unified_agent_ready', await until(() => phase(U) === 'ready', 15000), phase(U));
    const option = (cat) => (U.view.state.options || []).find((o) => o.category === cat) || {};
    check('unified_starts_with_the_chosen_model_and_level', await until(() => option('model').value === 'fake-huge' && option('thought_level').value === 'xhigh', 5000), [option('model').value, option('thought_level').value]);
    check('switch_remembers_the_choice', await until(() => (S.switch.recents[0] || {}).agent === 'fake' && S.switch.recents[0].model === 'fake-huge' && S.switch.recents[0].mode === 'unified', 3000), S.switch.recents[0]);
    check('unified_composer_shows_model_and_level', /Fake Huge/.test(U.view.optionsBtn.textContent), U.view.optionsBtn.textContent);

    await ask(U, 'say hello from the stand-in');
    check('unified_reply_streams_in', await until(() => said(U).includes('hello from the stand-in') && phase(U) === 'ready', 8000), said(U));
    check('unified_tab_says_finished_or_idle', await until(() => ['done', 'idle'].includes(U.presence.state), 3000), U.presence);
    await ask(U, 'think');
    check('unified_markdown_drawn_as_text', await until(() => U.view.col.querySelector('.item.agent pre') && U.view.col.querySelector('.item.agent strong'), 6000));
    check('unified_thought_folded', !!U.view.col.querySelector('.item.thought .fold'));
    await ask(U, 'plan');
    check('unified_plan_drawn', await until(() => U.view.col.querySelectorAll('.plan li.done').length === 3 && phase(U) === 'ready', 6000), U.view.col.querySelectorAll('.plan li').length);

    // A permission request waits for the person. Nothing answers it, however long it waits.
    await ask(U, 'edit okk-unified.txt');
    const box = await until(() => U.view.col.querySelector('.item.permission .ask'), 6000);
    check('unified_permission_request_shown', !!box, said(U, 'permission'));
    check('unified_tab_needs_you', await until(() => U.presence.state === 'needs', 4000), U.presence);
    await sleep(900);
    check('unified_permission_waits_for_the_person', !!U.view.col.querySelector('.item.permission .ask') && phase(U) === 'working');
    check('unified_permission_offers_the_agents_own_answers', [...U.view.col.querySelectorAll('.item.permission .ask-row .pill')].map((b) => b.textContent).join() === 'Allow,Always allow edits,Reject');
    check('unified_permission_answers_say_which_kind_they_are', [...U.view.col.querySelectorAll('.item.permission .ask-row .pill')].map((b) => b.dataset.kind).join() === 'allow_once,allow_always,reject_once');
    await snap('unified-permission');
    clickText('.item.permission .ask-row .pill', 'Allow');
    check('unified_edit_reported', await until(() => said(U).includes('Edited okk-unified.txt') && phase(U) === 'ready', 8000), said(U).slice(-200));
    check('unified_change_summary', !!U.view.col.querySelector('.item.tool .change') && /okk-unified\.txt/.test(U.view.col.querySelector('.item.tool .change').textContent), said(U, 'tool'));
    type(A, `cat '${opts.scratch}/okk-unified.txt'\r`);
    check('unified_file_really_written', await until(() => tail(A).includes('edited by the fake agent'), 5000));

    // The model and level of the running conversation, from its own live options.
    U.view.optionsBtn.click();
    check('unified_options_open', await until(() => overlays.kind === 'options', 3000));
    await snap('unified-options');
    clickText('.options .mrow', 'Fake Small');
    check('unified_model_changed_live', await until(() => option('model').value === 'fake-small', 5000), option('model').value);
    check('unified_level_follows_the_agent', await until(() => ['low', 'medium'].includes(option('thought_level').value), 3000), option('thought_level').value);
    if (overlays.open) overlays.close();
    await ask(U, 'usage');
    check('unified_usage_reported', await until(() => U.view.state.usage && U.view.state.usage.used === 12000, 6000), U.view.state.usage);

    await ask(U, 'slow');
    check('unified_working', await until(() => phase(U) === 'working' && said(U).includes('tick 3'), 6000));
    U.view.sendBtn.click();
    check('unified_stop', await until(() => phase(U) === 'ready' && said(U, 'notice').includes('Stopped.'), 6000), phase(U));
    await snap('unified-conversation');

    // The agent's program ends in the middle of a turn: the conversation says so and can start again.
    await ask(U, 'crash');
    check('unified_failure_shown', await until(() => phase(U) === 'failed' && U.view.status.querySelector('.ask'), 8000), phase(U));
    await snap('unified-failed');
    clickText('.conv-status .pill.primary', 'Start again');
    check('unified_starts_again', await until(() => phase(U) === 'ready', 15000), phase(U));
    check('unified_conversation_loaded_again', await until(() => said(U).includes('hello from the stand-in'), 5000), said(U).slice(0, 200));
    await ask(U, 'say back again');
    check('unified_carries_on_after_restart', await until(() => said(U).includes('back again'), 8000));

    command('session.close');
    if (await until(() => overlays.kind === 'dialog', 600)) document.querySelector('.dialog .pill.primary').click();
    check('unified_closed', await until(() => !sessions.has(U.id), 5000));

    // Its saved sign-in is refused as it starts. The conversation says so, sends nothing, and
    // "Try again" starts it once the sign-in is good, with the model and level first chosen.
    await native('test.fakeNext', { how: 'signIn' });
    const G = await startAgent({ agent: 'fake', mode: 'unified', model: 'fake-huge', effort: 'high' }, { dir: opts.scratch });
    check('unified_sign_in_needed_is_said', !!G && !!await until(() => phase(G) === 'signIn' && /needs you to sign in/.test(G.view.status.textContent), 15000), G && phase(G));
    if (G) {
      check('unified_nothing_can_be_sent_before_signing_in', G.view.input.disabled === true && G.presence.state === 'needs', G.presence);
      await native('test.fakeNext', { how: '' });
      clickText('.conv-status .pill.primary', 'Try again');
      check('unified_try_again_starts_it_once_signed_in', !!await until(() => phase(G) === 'ready', 15000), phase(G));
      const kept = (cat) => ((G.view.state.options || []).find((o) => o.category === cat) || {}).value;
      check('unified_first_choice_kept_across_the_sign_in', !!await until(() => kept('model') === 'fake-huge' && kept('thought_level') === 'high', 5000), [kept('model'), kept('thought_level')]);
      command('session.close');
      if (await until(() => overlays.kind === 'dialog', 600)) document.querySelector('.dialog .pill.primary').click();
      await until(() => !sessions.has(G.id), 5000);
    }
    await native('test.fakeNext', { how: '' });
  });

  // ---------- project context and a handoff, in a git repository of the run's own ----------
  if (A && opts.fakeAgent) await step('continuity', async () => {
    const poll = async (fn, ms = 6000) => { const t0 = performance.now(); for (;;) { const v = await fn(); if (v || performance.now() - t0 > ms) return v; await sleep(100); } };
    const repo = await native('test.git');
    check('context_repository_made', !!repo && repo.ok, repo);
    if (!repo || !repo.ok) return;
    const get = (extra = {}) => native('continuity.get', { cwd: repo.path, ...extra });
    const first = await get();
    check('context_reads_what_git_says', !!first.git && first.git.branch === 'okk-main' && first.git.count === 2
      && first.git.changes.map((c) => c.code + c.path).sort().join() === ' Mtracked.txt,??notes.txt', first.git);
    check('context_finds_the_instruction_file', first.files.join() === 'AGENTS.md', first.files);
    check('context_starts_empty', first.on === true && first.context.sessions.length === 0 && first.context.handoffs.length === 0 && first.root.endsWith('/repo'), first.root);

    // An agent works there. What it was asked, its last reply and its plan are kept.
    const U = await startAgent({ agent: 'fake', mode: 'unified', model: '', effort: '' }, { dir: repo.path });
    check('context_agent_started_in_the_repository', !!U && await until(() => phase(U) === 'ready', 15000), U && phase(U));
    if (!U) return;
    await ask(U, 'say the retry test is fixed');
    await until(() => said(U).includes('the retry test is fixed') && phase(U) === 'ready', 8000);
    await ask(U, 'plan');
    await until(() => said(U).includes('Plan finished.') && phase(U) === 'ready', 8000);
    const kept = await poll(async () => { const g = await get({ id: U.id }); const k = g.context.sessions[0]; return k && k.asked.length === 2 && k.said === 'Plan finished.' && g.context.tasks.length === 3 ? g : null; });
    const k0 = kept ? kept.context.sessions[0] : {};
    check('context_records_the_session', !!kept && k0.agentName === 'Fake Agent' && k0.mode === 'unified' && !!k0.agentSession, kept ? kept.context.sessions : (await get()).context);
    check('context_keeps_what_was_asked_and_the_last_reply', !!kept && k0.asked.join('|') === 'say the retry test is fixed|plan' && k0.said === 'Plan finished.');
    check('context_keeps_the_agents_plan_as_tasks', !!kept && kept.context.tasks.every((t) => t.by === 'Fake Agent' && t.state === 'done'), kept && kept.context.tasks);

    // The panel, with the real controls.
    command('session.focus', { id: U.id });
    command('continuity.open');
    check('context_panel_opens', await until(() => overlays.kind === 'continuity' && document.querySelector('.context-panel textarea.notes'), 6000));
    const panel = () => (document.querySelector('.context-panel .body') || {}).textContent || '';
    check('context_panel_shows_what_git_says', /okk-main/.test(panel()) && document.querySelectorAll('.context-panel .chg').length === 2, panel().slice(0, 300));
    const note = document.querySelector('.context-panel textarea.notes');
    if (note) { note.value = 'A retry library.'; note.dispatchEvent(new Event('input', { bubbles: true })); }
    check('context_note_kept_as_typed', await poll(async () => (await get()).context.notes.objectives === 'A retry library.', 5000));
    // A note that holds something shaped like a key and a mail address, both made up here from
    // pieces. The app's own filter has to take them out of the handoff.
    const madeUpKey = ['sk', 'ant', 'a1B2'.repeat(8)].join('-');
    const madeUpMail = ['someone', 'example.org'].join('@');
    await native('continuity.save', { root: first.root, notes: { decisions: `The demo key is ${madeUpKey} and questions go to ${madeUpMail}. See icon@2x.png.` } });
    clickText('.context-panel nav button', 'Tasks');
    check('context_panel_lists_the_plan', await until(() => document.querySelectorAll('.context-panel .trow').length === 3, 3000), document.querySelectorAll('.context-panel .trow').length);
    await snap('context');
    clickText('.context-panel .ctx-foot .small-btn', 'Export');
    const footText = () => (document.querySelector('.context-panel .ctx-foot') || {}).textContent || '';
    check('context_export_written', await until(() => /Saved to .*repo context\.md/.test(footText()), 5000), footText());
    if (overlays.open) overlays.close();

    // Leaving the agent for another. Nothing starts and nothing is sent before the text is approved.
    const toHandoff = async (from) => {
      command('session.focus', { id: from.id });
      command('switch.open');
      await until(() => overlays.kind === 'switch', 3000);
      clickText('.switch-panel nav button', 'Fake Agent'); await sleep(120);
      clickText('.switch-panel .modes button', 'Unified'); await sleep(120);
      const go = document.querySelector('.sw-foot .pill.primary');
      const label = go ? go.textContent : '';
      if (go) go.click();
      await until(() => overlays.kind === 'handoff' && document.querySelector('.handoff .part'), 8000);
      return label;
    };
    const sheetText = () => (document.querySelector('.handoff') || {}).textContent || '';
    const sheetGo = () => document.querySelector('.handoff .sw-foot .pill.primary');
    const partText = (id) => { const t = document.querySelector(`.handoff .part[data-id="${id}"] textarea`); return t ? t.value : ''; };
    const before = sessions.size;
    const label = await toHandoff(U);
    check('handoff_offered_when_leaving_an_agent', /Review the handoff/.test(label), label);
    check('handoff_sheet_opens', !!document.querySelector('.handoff .part'));
    check('handoff_says_what_git_says_now', /Branch: okk-main/.test(partText('git')) && /tracked\.txt/.test(partText('git')) && /notes\.txt/.test(partText('git')), partText('git'));
    check('handoff_names_the_instruction_file', /AGENTS\.md/.test(partText('files')), partText('files'));
    check('handoff_holds_the_note_the_plan_and_the_earlier_session', partText('objectives') === 'A retry library.' && /Run the tests/.test(partText('tasks'))
      && /> plan/.test(partText('session')) && /Plan finished\./.test(partText('session')), [partText('objectives'), partText('tasks'), partText('session')]);
    check('handoff_says_who_gets_it_and_who_pays', /Goes to/.test(sheetText()) && /Billing/.test(sheetText()) && /Fake Agent\. Its session stays open/.test(sheetText()));
    check('handoff_takes_out_what_looks_like_a_secret', partText('decisions') === 'The demo key is [removed] and questions go to [address removed]. See icon@2x.png.'
      && /took out 2 things that looked like a secret/.test(sheetText()), partText('decisions'));
    check('handoff_send_button_does_not_hold_the_focus', document.activeElement !== sheetGo(), document.activeElement && document.activeElement.className);
    check('handoff_nothing_started_before_approval', sessions.size === before, sessions.size);
    // Only a handoff the person approved can start an agent with a first message or be sent
    // as one: a token nobody approved is refused, and this one is not approved yet.
    const sheetToken = (await native('handoff.prepare', { cwd: repo.path, to: 'fake' })).token;
    const unapproved = await native('spawn', { cwd: repo.path, cols: 80, rows: 24, agent: 'fake', handoff: sheetToken }).then(() => 'started', (e) => String(e && e.message ? e.message : e));
    const madeUp = await native('unified.prompt', { id: U.id, handoff: 'made-up-token' }).catch(() => null);
    check('handoff_text_needs_the_persons_approval', /no longer open/.test(unapproved) && !!madeUp && madeUp.ok === false && madeUp.sent === false && sessions.size === before, [unapproved, madeUp]);
    await snap('handoff');
    const nextArea = document.querySelector('.handoff .part[data-id="next"] textarea');
    if (nextArea) { nextArea.value = 'Run the tests, then stop.'; nextArea.dispatchEvent(new Event('input', { bubbles: true })); }
    const tasksSwitch = document.querySelector('.handoff .part[data-id="tasks"] .switch');
    if (tasksSwitch) tasksSwitch.click();
    if (sheetGo()) sheetGo().click();
    const V = await until(() => !overlays.open && focused() && focused().kind === 'unified' && focused() !== U && focused(), 25000);
    check('handoff_new_agent_gets_its_tab_once_ready', !!V && ['ready', 'working'].includes(phase(V)), V ? phase(V) : sheetText().slice(-300));
    check('handoff_earlier_agent_stays_open', sessions.has(U.id) && phase(U) === 'ready', phase(U));
    if (!V) return;
    const rec = await poll(async () => { const g = await get(); return g.context.handoffs.length === 1 ? g : null; });
    const hand = rec ? rec.context.handoffs[0] : null;
    check('handoff_recorded_as_delivered', !!hand && hand.outcome === 'delivered' && hand.from === 'Fake Agent' && hand.to === 'Fake Agent' && /same after the switch/.test(hand.check), hand && [hand.outcome, hand.check]);
    check('handoff_text_is_what_was_approved', !!hand && hand.text.includes('## What to do next (from the person)\nRun the tests, then stop.') && !hand.text.includes('## Tasks')
      && hand.text.includes('## The repository now (read from the folder by Okkutsu Terminal)\nBranch: okk-main')
      && hand.text.includes('## What this project is for (written by the person)\nA retry library.'), hand && hand.text.slice(0, 900));
    check('handoff_text_holds_no_secret', !!hand && !hand.text.includes(madeUpKey) && !hand.text.includes(madeUpMail) && hand.text.includes('[removed]'), hand && hand.text.slice(0, 900));
    check('handoff_delivered_whole', !!hand && await until(() => said(V).includes(`Received ${hand.text.length} characters.`), 8000), said(V));
    check('handoff_marks_the_earlier_session', !!rec && rec.context.sessions.some((x) => x.handedTo === 'Fake Agent'), rec && rec.context.sessions.map((x) => x.handedTo));
    check('handoff_is_not_kept_as_something_asked', await poll(async () => { const g = await get(); const x = g.context.sessions[g.context.sessions.length - 1]; return !!x && x.said.startsWith('Received') && x.asked.length === 0; }, 5000));

    // The new agent stops as it starts: the workspace is as it was, and the failure is on record.
    await native('test.fakeNext', { how: 'fail' });
    const tabs = ws().ids.join();
    const count = sessions.size;
    await toHandoff(V);
    if (sheetGo()) sheetGo().click();
    check('handoff_failed_start_is_said', await until(() => /did not go through/.test(sheetText()), 25000), sheetText().slice(-400));
    check('handoff_failed_start_leaves_the_workspace', ws().ids.join() === tabs && focused() === V, ws().ids);
    await snap('handoff-failed');
    const afterFail = await poll(async () => { const g = await get(); return g.context.handoffs.length === 2 ? g : null; });
    const failed = afterFail ? afterFail.context.handoffs[1] : null;
    check('handoff_failure_recorded', !!failed && !['delivered', 'started', 'unconfirmed', 'unseen'].includes(failed.outcome), failed && failed.outcome);
    check('handoff_failed_try_leaves_no_session_record', !!afterFail && afterFail.context.sessions.length === rec.context.sessions.length, afterFail && afterFail.context.sessions.length);
    clickText('.handoff .sw-foot .pill.primary', 'Try again');
    check('handoff_try_again_reads_the_project_again', await until(() => document.querySelector('.handoff .part') && sheetGo() && !sheetGo().disabled, 8000));
    check('handoff_what_failed_was_ended', await until(() => sessions.size === count, 6000), sessions.size);

    // Its saved sign-in has run out: said plainly, and nothing was sent.
    await native('test.fakeNext', { how: 'signIn' });
    if (sheetGo()) sheetGo().click();
    check('handoff_expired_sign_in_is_said', await until(() => /needs you to sign in again/.test(sheetText()), 25000), sheetText().slice(-400));
    check('handoff_expired_sign_in_leaves_the_workspace', ws().ids.join() === tabs, ws().ids);
    await native('test.fakeNext', { how: '' });
    clickText('.handoff .sw-foot .pill.primary', 'Try again');
    await until(() => document.querySelector('.handoff .part') && sheetGo() && !sheetGo().disabled, 8000);
    if (sheetGo()) sheetGo().click();
    const W = await until(() => !overlays.open && focused() && focused().kind === 'unified' && focused() !== V && focused() !== U && focused(), 25000);
    check('handoff_goes_through_after_the_failures', !!W && await until(() => /Received \d+ characters\./.test(said(W)), 8000), W ? said(W) : sheetText().slice(-300));
    check('handoff_only_the_new_agent_was_added', sessions.size === count + 1 && sessions.has(U.id) && sessions.has(V.id), sessions.size);

    // Switched off, nothing is kept; cleared, the project is forgotten.
    await setSetting('continuity.enabled', false);
    check('context_off_is_said', (await get()).on === false);
    await setSetting('continuity.enabled', true);
    if (W) command('session.focus', { id: W.id });
    command('continuity.open');
    await until(() => overlays.kind === 'continuity' && document.querySelector('.context-panel .ctx-foot'), 6000);
    clickText('.context-panel .ctx-foot .small-btn', 'Clear');
    if (await until(() => overlays.kind === 'dialog', 3000)) document.querySelector('.dialog .pill.primary').click();
    check('context_clear_forgets_the_project', await poll(async () => { const g = await get(); return g.context.sessions.length === 0 && g.context.handoffs.length === 0 && !g.context.notes.objectives && g.context.tasks.length === 0; }, 5000));
    await sleep(200);
    if (overlays.open) overlays.close();
    for (const x of [U, V, W]) {
      if (!x || !sessions.has(x.id)) continue;
      command('session.focus', { id: x.id }); await sleep(80);
      command('session.close');
      if (await until(() => overlays.kind === 'dialog', 600)) document.querySelector('.dialog .pill.primary').click();
      await until(() => !sessions.has(x.id), 5000);
    }
    check('context_conversations_closed', ![...sessions.values()].some((x) => x.kind === 'unified'), sessions.size);
    check('context_nothing_recorded_after_clearing', (await get()).context.sessions.length === 0);
  });

  // ---------- pictures: a paste and a drop, into a conversation and into a terminal ----------
  // Pastes come from a pasteboard of the run's own (test.paste): the person's clipboard is not
  // touched. The pictures are opened by the real helper and saved by the real host.
  if (A && opts.fakeAgent) await step('vision', async () => {
    const report = () => native('test.images');
    const poll = async (fn, ms = 6000) => { const t0 = performance.now(); for (;;) { const v = await fn(); if (v || performance.now() - t0 > ms) return v; await sleep(100); } };
    const thumbs = (u) => [...u.view.tray.querySelectorAll('.thumb img')];
    const dropOn = (el) => {
      const dt = new DataTransfer();
      for (const type of ['dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    };
    // The page cannot make a drag that carries files, so the two listeners are told it does.
    const asFiles = (on) => { DataTransfer.prototype.__okkTypes = on; };
    const realTypes = Object.getOwnPropertyDescriptor(DataTransfer.prototype, 'types');
    Object.defineProperty(DataTransfer.prototype, 'types', { configurable: true, get() { return DataTransfer.prototype.__okkTypes ? ['Files'] : realTypes.get.call(this); } });

    const U = await startAgent({ agent: 'fake', mode: 'unified', model: '', effort: '' }, { dir: opts.scratch });
    check('vision_conversation_opens', !!U && !!await until(() => phase(U) === 'ready', 15000), U && phase(U));
    if (!U) return;
    check('vision_attach_button_where_the_agent_takes_images', U.view.state.images === true && U.view.attachBtn.style.display !== 'none', U.view.state.images);

    await native('test.paste', { what: 'picture' });
    const first = await until(() => thumbs(U)[0], 20000);
    check('vision_pasted_picture_waits_in_the_message', !!first && first.getAttribute('src').startsWith('data:image/jpeg;base64,') && U.view.input.value === '', first ? first.getAttribute('src').slice(0, 30) : U.view.noteEl.textContent);
    check('vision_preview_draws', !!first && !!await until(() => first.naturalWidth > 0 && first.naturalWidth <= 256, 4000), first && first.naturalWidth);
    let rep = await report();
    check('vision_waiting_picture_is_held_in_memory_not_in_a_file', rep.held === 1 && rep.files.length === 0, rep);
    await snap('vision-tray');

    U.view.tray.querySelector('.thumb .pic').click();
    const look = await until(() => overlays.kind === 'dialog' && document.querySelector('.look'), 5000);
    const big = look && look.querySelector('.look-pic img');
    check('vision_picture_can_be_looked_at', !!look && /640 × 400/.test(look.textContent) && /PNG/.test(look.textContent) && !!await until(() => big.naturalWidth === 640 && big.naturalHeight === 400, 4000), look && look.textContent);
    await snap('vision-look');
    clickText('.look .pill', 'Done');
    await until(() => !overlays.open, 2000);

    await native('test.paste', { what: 'text', text: 'image of what' });
    check('vision_text_still_pastes_as_text', !!await until(() => U.view.input.value === 'image of what', 4000) && thumbs(U).length === 1, U.view.input.value);
    await native('test.paste', { what: 'junk' });
    check('vision_bytes_that_are_no_picture_are_refused', !!await until(() => /not an image Okkutsu can open/.test(U.view.noteEl.textContent), 8000) && thumbs(U).length === 1, U.view.noteEl.textContent);
    await native('test.paste', { what: 'file' });
    check('vision_copied_picture_file_waits_too', !!await until(() => thumbs(U).length === 2, 20000), U.view.noteEl.textContent);
    U.view.tray.querySelectorAll('.thumb .x')[1].click();
    check('vision_removed_picture_is_let_go', !!await poll(async () => thumbs(U).length === 1 && (await report()).held === 1, 3000), await report());

    await U.view.send();
    check('vision_agent_received_the_picture', !!await until(() => /Images received: 1 \(image\/png \d+ bytes\)/.test(said(U)), 10000), said(U).slice(-200));
    const note = [...U.view.col.querySelectorAll('.item.user .sent-note')].pop();
    check('vision_received_is_said_once_the_agent_took_it', !!note && note.textContent === 'Fake Agent received the image.' && thumbs(U).length === 0, note && note.textContent);
    check('vision_sent_picture_keeps_its_preview', U.view.col.querySelectorAll('.item.user .sent-images img').length === 1);
    rep = await report();
    check('vision_nothing_is_held_after_sending', rep.held === 0 && rep.files.length === 0, rep);

    // A drop on the conversation: the host reads the dropped file itself.
    await until(() => phase(U) === 'ready', 8000);
    await native('test.drop', {});
    asFiles(true); dropOn(U.view.scroll); asFiles(false);
    check('vision_dropped_picture_waits_in_the_message', !!await until(() => thumbs(U).length === 1, 20000), U.view.noteEl.textContent);
    await ask(U, 'refuse it');
    const refused = await until(() => { const n = [...U.view.col.querySelectorAll('.item.user .sent-note')].pop(); return n && n.textContent === 'Not sent.' && n; }, 8000);
    check('vision_refused_message_says_not_sent', !!refused);

    // A picture too heavy to send as it is (a photograph): it comes back smaller, as a JPEG.
    // The helper gives back plain pixels, about 25 MB of them here; the host writes the file.
    await until(() => phase(U) === 'ready', 8000);
    await native('test.paste', { what: 'photo' });
    const heavy = await until(() => thumbs(U)[0], 45000);
    let seen = '';
    if (heavy) {
      U.view.tray.querySelector('.thumb .pic').click();
      const panel = await until(() => overlays.kind === 'dialog' && document.querySelector('.look'), 5000);
      const pic = panel && panel.querySelector('.look-pic img');
      if (pic) await until(() => pic.naturalWidth > 0, 6000);
      seen = panel ? `${panel.textContent} [${pic ? pic.naturalWidth : 0}]` : '';
      clickText('.look .pill', 'Done');
      await until(() => !overlays.open, 2000);
      U.view.tray.querySelector('.thumb .x').click();
      await until(() => thumbs(U).length === 0, 3000);
    }
    const heavyWidth = Number((/\[(\d+)\]$/.exec(seen) || [0, 0])[1]);
    check('vision_heavy_picture_comes_out_smaller_as_jpeg', !!heavy && /· JPEG\. Made smaller from 3072 × 2048\./.test(seen) && heavyWidth > 0 && heavyWidth < 3072, seen || U.view.noteEl.textContent);

    // A picture of this window as a screenshot is, with every pixel the display has for it
    // (the acceptance run sends one to a real agent): it is that large, and it is taken in.
    await until(() => phase(U) === 'ready', 8000);
    const shot = (await native('test.snap', { name: 'vision-shot', real: true })) || {};
    const px = Array.isArray(shot.pixels) ? shot.pixels : [0, 0];
    check('vision_window_shot_has_the_displays_own_pixels', !!shot.file && shot.scale === devicePixelRatio && px[0] === Math.round(innerWidth * shot.scale) && px[1] === Math.round(innerHeight * shot.scale), [shot, devicePixelRatio, innerWidth, innerHeight]);
    // The first such picture had the right size and the window in one corner of it.
    check('vision_window_shot_is_drawn_all_over', shot.drawn === true, shot);
    await native('test.paste', { what: 'shot', name: 'vision-shot' });
    const shotThumb = await until(() => thumbs(U)[0], 30000);
    let shotSeen = '';
    if (shotThumb) {
      U.view.tray.querySelector('.thumb .pic').click();
      const panel = await until(() => overlays.kind === 'dialog' && document.querySelector('.look'), 5000);
      shotSeen = panel ? panel.textContent : '';
      clickText('.look .pill', 'Done');
      await until(() => !overlays.open, 2000);
      U.view.tray.querySelector('.thumb .x').click();
      await until(() => thumbs(U).length === 0, 3000);
    }
    check('vision_window_shot_is_taken_in_at_its_size', !!shotThumb && px[0] > 0 && shotSeen.includes(`${px[0]} × ${px[1]}`), shotSeen || U.view.noteEl.textContent);

    // No more than eight wait at a time: the ninth is left out, and said to be.
    await until(() => phase(U) === 'ready', 8000);
    for (let i = 1; i <= 9; i++) {
      await native('test.paste', { what: 'picture' });
      await until(() => thumbs(U).length === Math.min(i, 8) && (i < 9 || /already waiting/.test(U.view.noteEl.textContent)), 20000);
    }
    rep = await report();
    check('vision_no_more_than_eight_wait', thumbs(U).length === 8 && rep.held === 8 && /8 images are already waiting/.test(U.view.noteEl.textContent), [thumbs(U).length, rep.held, U.view.noteEl.textContent]);

    // A terminal: the picture becomes a private file and only its path is typed.
    command('session.focus', { id: A.id });
    await until(() => focused() === A, 2000);
    type(A, 'clear\r'); await sleep(400);
    await native('test.paste', { what: 'picture' });
    const line = () => tail(A, A.view.term.rows).replace(/\n/g, '');
    const typedPath = await until(() => { const m = /(\/\S*okkutsu-images\/run-[0-9a-f]+\/image-\d+\.png)/.exec(line()); return m && m[1]; }, 20000);
    check('vision_terminal_gets_a_path_not_a_picture', !!typedPath, line().slice(-200));
    const strip = A.sheet.querySelector('.saved');
    check('vision_terminal_says_saved_never_attached', !!strip && /Saved to a private file/.test(strip.textContent) && !/attached/i.test(strip.textContent) && strip.querySelectorAll('.thumb img').length === 1, strip && strip.textContent);
    rep = await report();
    check('vision_saved_file_is_private', rep.files.length === 1 && rep.present === 1 && rep.fileModes.join() === '600' && rep.folderMode === '700' && rep.inTemporary === true, rep);
    await snap('vision-terminal');
    // The shell is asked what the file is: it is a real PNG of the size drawn.
    type(A, '\x15'); await sleep(150);
    if (typedPath) type(A, `file ${typedPath} | sed 's/^.*: /okk-kind: /'\r`);
    check('vision_saved_file_is_a_real_picture', !!await until(() => /okk-kind: PNG image data, 640 x 400/.test(line()), 6000), line().slice(-240));

    type(A, 'clear\r'); await sleep(300);
    const drop = await native('test.drop', { other: true });
    asFiles(true); dropOn(A.view.el); asFiles(false);
    check('vision_files_dropped_on_a_terminal_are_typed_as_paths', !!await until(() => line().includes('a\\ picture.png') && line().includes('some\\ notes.txt'), 6000), { line: line().slice(-300), drop });
    rep = await report();
    check('vision_dropped_files_are_not_copied', rep.files.length === 1, rep);
    check('vision_dropped_picture_is_said_to_be_the_file_itself', /The path is the file's own/.test(A.sheet.querySelector('.saved').textContent), A.sheet.querySelector('.saved').textContent);
    type(A, '\x15'); await sleep(150);

    // A picture chosen with "Attach an Image" is written afresh for a terminal too.
    type(A, 'clear\r'); await sleep(300);
    await native('test.attach', { id: A.id });
    const chosen = await until(() => /okkutsu-images\/run-[0-9a-f]+\/image-\d+\.png/.test(line()) && !line().includes('a\\ picture.png'), 20000);
    rep = await report();
    check('vision_chosen_picture_is_a_private_copy_in_a_terminal_too', !!chosen && rep.files.length === 2 && rep.present === 2, { line: line().slice(-200), rep });
    A.sheet.querySelectorAll('.saved .thumb .x')[1].click();
    await poll(async () => (await report()).files.length === 1, 3000);
    type(A, '\x15'); await sleep(150);

    // An agent that says it takes no images: the path goes into the message, said plainly.
    await native('test.fakeNext', { how: 'noImages' });
    const N = await startAgent({ agent: 'fake', mode: 'unified', model: '', effort: '' }, { dir: opts.scratch });
    await until(() => N && phase(N) === 'ready', 15000);
    await native('test.fakeNext', { how: '' });
    check('vision_no_attach_button_where_the_agent_takes_none', !!N && N.view.state.images === false && N.view.attachBtn.style.display === 'none', N && N.view.state.images);
    if (N) {
      await native('test.paste', { what: 'picture' });
      check('vision_path_in_the_message_where_images_are_not_taken', !!await until(() => /okkutsu-images\/run-[0-9a-f]+\/image-\d+\.png $/.test(N.view.input.value), 20000) && /does not take images/.test(N.view.noteEl.textContent), [N.view.input.value, N.view.noteEl.textContent]);
      N.view.input.value = '';
    }

    // Ending a session removes what was saved for it.
    for (const x of [U, N]) {
      if (!x || !sessions.has(x.id)) continue;
      command('session.focus', { id: x.id }); await sleep(80);
      command('session.close');
      if (await until(() => overlays.kind === 'dialog', 600)) document.querySelector('.dialog .pill.primary').click();
      await until(() => !sessions.has(x.id), 5000);
    }
    rep = await report();
    check('vision_closing_a_conversation_removes_its_file', rep.files.length === 1 && rep.present === 1 && rep.held === 0, rep);
    command('session.focus', { id: A.id });
    A.sheet.querySelector('.saved .thumb .x').click();
    check('vision_removing_a_saved_picture_removes_its_file', !!await poll(async () => (await report()).files.length === 0, 3000), await report());
    Object.defineProperty(DataTransfer.prototype, 'types', realTypes);
  });

  // ---------- the Stage's profiles, and what it says about windows and the browser ----------
  if (A) await step('stageProfiles', async () => {
    const took = (r) => { stageProfiles(r); return r || {}; };
    // A mark in the page's own storage: it lives in the website data store of the profile in use.
    const mark = async (set) => (await native('test.stageMark', set === undefined ? {} : { set })) || {};
    // A plain page of the run's own. Asked of the page itself, since the Stage's web view is
    // another one after every change of profile.
    const page = async () => {
      await native('test.stagePage');
      for (let i = 0; i < 50; i++) { if ((await mark()).host === 'neutral.okkutsu.invalid') return true; await sleep(200); }
      return false;
    };
    const docked = () => !!S.stage.live && S.stage.live.mode === 'docked';
    const tellText = () => (document.querySelector('.stage .tell') || {}).textContent || '';
    const dialogText = () => (overlays.kind === 'dialog' && (document.querySelector('.dialog') || {}).textContent) || '';
    const closeDialog = () => { const b = overlays.kind === 'dialog' && document.querySelector('.dialog .pill.primary'); if (b) b.click(); };
    if (!S.stage.visible) command('stage.toggle');
    await until(() => S.stage.live && S.stage.live.mode !== 'hidden', 3000);
    const first = took(await native('stage.profiles'));
    check('profiles_start_with_main_in_use', first.profiles && first.profiles.length === 1 && first.profiles[0].id === 'main' && first.current === 'main', first);
    check('profile_page_loaded', await page());
    check('profile_main_keeps_a_mark', (await mark('main-mark')).mark === 'main-mark');

    // A page sends the Stage somewhere that never answers. The Stage goes on naming the page
    // that is showing, not the one that has not arrived (D-045).
    const showing = { url: S.stage.state.url, place: S.stage.state.place };
    const hang = (await native('test.stageHang')) || {};
    const onItsWay = await until(() => S.stage.state.loading, 4000);
    await sleep(1500);
    check('load_that_has_not_arrived_does_not_rename_the_stage',
      !!hang.port && !!onItsWay && S.stage.state.loading && S.stage.state.url === showing.url && S.stage.state.place === showing.place && !!showing.place,
      { hang, was: showing, now: { url: S.stage.state.url, place: S.stage.state.place, loading: S.stage.state.loading } });
    check('profile_page_loaded_again', await page());

    let r = took(await native('stage.profile.add', { name: '  Second ' }));
    const second = (r.profiles || [])[1] || {};
    check('profile_added_under_the_name_typed', (r.profiles || []).length === 2 && second.name === 'Second' && !r.error, r);
    check('profile_with_a_taken_name_is_refused', !!(await native('stage.profile.add', { name: 'second' })).error);
    // The run's profile always has the same store: emptied first, in case an earlier run left it.
    check('profile_can_be_signed_out', ((await native('stage.profile.clear', { id: second.id })) || {}).current === 'main');
    r = took(await native('stage.profile.use', { id: second.id }));
    check('profile_in_use_changes', r.current === second.id, r);
    check('profile_page_loaded_in_the_other_profile', await page());
    const fresh = await mark();
    check('profile_has_storage_of_its_own', fresh.mark === null, fresh);
    check('profile_second_keeps_a_mark', (await mark('second-mark')).mark === 'second-mark');
    if (S.stage.live && S.stage.live.mode === 'docked') {
      check('profile_in_use_is_shown_in_the_stage', await until(() => (document.querySelector('.stage .head .who') || {}).textContent === 'Second', 2000));
    }
    took(await native('stage.profile.use', { id: 'main' }));
    await page();
    check('profile_main_still_has_its_mark', (await mark()).mark === 'main-mark', await mark());
    took(await native('stage.profile.use', { id: second.id }));
    await page();
    check('profile_second_still_has_its_mark', (await mark()).mark === 'second-mark', await mark());

    // A page's button asks for a window of its own: none is opened, and the Stage says so.
    const asked = await native('test.stageWindow');
    check('page_window_is_not_opened', asked && asked.opened === false, asked);
    check('refused_window_is_said', await until(() => S.stage.state.windowRefused, 3000), S.stage.state);
    if (docked()) {
      check('refused_window_note_shown', await until(() => /opens none/.test(tellText()), 2000));
      await snap('stage-note');
    } else {
      // A floating Stage has no room for the note: the main window says it once.
      check('floating_stage_says_the_refused_window', await until(() => /opens none/.test(dialogText()), 2000), dialogText());
      await snap('stage-note-floating');
      closeDialog();
    }
    // "Open in your browser": a self-test run opens nothing, but the page counts as opened there.
    await native('stage.cmd', { cmd: 'browser' });
    check('page_opened_in_browser_is_said_to_be_outside', await until(() => S.stage.state.outside && !S.stage.state.windowRefused, 3000), S.stage.state);
    if (docked()) {
      check('browser_note_takes_the_place_of_the_window_note', await until(() => /outside/.test(tellText()) && !/opens none/.test(tellText()), 2000), tellText());
    } else {
      check('floating_stage_says_the_page_is_in_the_browser', await until(() => /outside/.test(dialogText()), 2000), dialogText());
      closeDialog();
    }
    await native('stage.cmd', { cmd: 'dismiss' });
    check('stage_notes_can_be_closed', await until(() => !S.stage.state.outside && !S.stage.state.windowRefused, 3000), S.stage.state);

    // An address that is not https: it does not load, the page that was showing stays, and the
    // Stage says why in its own words. macOS refuses it before anything is sent.
    const kept = S.stage.state.url;
    await native('stage.load', { url: 'http://neutral.okkutsu.invalid/plain' });
    const why = await until(() => S.stage.state.failed, 8000);
    await until(() => S.stage.state.url === kept, 3000);
    check('plain_http_is_not_loaded_and_the_stage_says_why',
      !!why && /https/.test(S.stage.state.failed) && S.stage.state.failed.startsWith('http://neutral.okkutsu.invalid ') && S.stage.state.url === kept,
      { said: S.stage.state.failed, url: S.stage.state.url, kept });
    await native('stage.cmd', { cmd: 'dismiss' });
    check('a_note_that_a_page_did_not_load_can_be_closed', await until(() => !S.stage.state.failed, 3000), S.stage.state.failed);

    // Signing the profile in use out: its storage is gone, the Stage has another web view,
    // and that one shows the site's front page and never the address that was open.
    await native('test.stagePage', { path: '/private/page' });
    for (let i = 0; i < 25 && (await mark()).path !== '/private/page'; i++) await sleep(200);
    const inside = 'https://neutral.okkutsu.invalid/private/page';
    check('stage_shows_a_page_inside_the_site', await until(() => S.stage.state.url === inside, 3000), S.stage.state.url);
    // Every address the host names from here on is kept: the front page does not exist, so
    // the Stage shows it only for a moment.
    const named = [], tell = window.okk.stage;
    window.okk.stage = (st) => { named.push(st.url); return tell(st); };
    const view = S.stage.state.view;
    took(await native('stage.profile.clear', { id: second.id }));
    check('signing_out_gives_the_stage_another_web_view', await until(() => S.stage.state.view > view, 3000), [view, S.stage.state.view]);
    check('signed_out_stage_opens_the_front_page', await until(() => named.includes('https://neutral.okkutsu.invalid/'), 3000), named.slice(-6));
    await sleep(300);
    window.okk.stage = tell;
    const left = named.findIndex((u) => u !== inside);
    check('signed_out_stage_never_reopens_the_address', left >= 0 && !named.slice(left).includes(inside), named.slice(-6));
    await page();
    const wiped = await mark();
    check('signed_out_profile_has_no_storage_left', wiped.mark === null, wiped);
    check('signing_out_keeps_the_profile_in_use', took(await native('stage.profiles')).current === second.id);

    // Removing the profile in use: back to the main one, and its store leaves the Mac.
    const before = await native('test.stageStores');
    check('profile_store_is_one_of_webkits', before && before.own === true, before);
    r = took(await native('stage.profile.remove', { id: second.id }));
    check('removing_the_profile_in_use_goes_back_to_main', (r.profiles || []).length === 1 && r.current === 'main', r);
    check('removed_profile_store_is_removed', r.storeRemoved === true, r);
    const after = await native('test.stageStores');
    check('removed_profile_store_is_gone', after && after.own === false && after.stale.length === 0, after);
    await page();
    check('main_profile_untouched_by_the_removal', (await mark()).mark === 'main-mark', await mark());
    check('main_profile_cannot_be_removed', (took(await native('stage.profile.remove', { id: 'main' })).profiles || []).length === 1);
  });

  // ---------- the Stage's history: back, forward and the page again ----------
  // The run's own page, and steps of the kind a site takes without loading a page, so going
  // back and forward waits on no network. The page again is asked of the network, and the
  // neutral host is nowhere: what is checked there is that the Stage says so and keeps the page.
  if (A) await step('stageHistory', async () => {
    const at = (path) => `https://neutral.okkutsu.invalid${path}`;
    const st = () => S.stage.state;
    const now = () => ({ url: st().url, back: st().canBack, forward: st().canForward, failed: st().failed, loading: st().loading });
    // The Stage's own controls where it is docked. A floating Stage's bar is the host's.
    const press = (label, cmd) => {
      const b = S.stage.live && S.stage.live.mode === 'docked' && document.querySelector(`.hrow.nav button[aria-label="${label}"]`);
      if (b && !b.disabled) { b.click(); return 'control'; }
      native('stage.cmd', { cmd });
      return 'host';
    };
    if (!S.stage.visible) command('stage.toggle');
    await until(() => S.stage.live && S.stage.live.mode !== 'hidden', 3000);
    // A page of the run's own that is in the Stage's history, as a page from a site is.
    await native('test.stagePage', { path: '/history/one', history: true });
    check('history_first_page_showing', await until(() => st().url === at('/history/one'), 6000), now());
    const stepped = await native('test.stageStep', { path: '/history/two' });
    check('history_a_step_inside_the_site_is_named', await until(() => st().url === at('/history/two') && st().canBack === true && st().canForward === false, 4000), { stepped, ...now() });
    let by = press('Back', 'back');
    check('history_back_shows_the_page_before', await until(() => st().url === at('/history/one') && st().canForward === true, 4000), { by, ...now() });
    by = press('Forward', 'forward');
    check('history_forward_shows_the_page_after', await until(() => st().url === at('/history/two') && st().canForward === false, 4000), { by, ...now() });

    // The page again: it never arrives, the Stage says whose page did not, and what is showing stays.
    by = press('Reload this page', 'reload');
    const why = await until(() => st().failed, 20000);
    await until(() => !st().loading, 3000);
    check('history_reload_that_cannot_arrive_is_said', !!why && /neutral\.okkutsu\.invalid/.test(st().failed) && st().url === at('/history/two') && !st().loading, { by, ...now() });
    // And again after that: the address that was asked for is asked for once more.
    const told = [], tell = window.okk.stage;
    window.okk.stage = (s) => { told.push(s.failed || ''); return tell(s); };
    by = press('Reload this page', 'reload');
    const again = await until(() => told.includes('') && told[told.length - 1] !== '', 20000);
    window.okk.stage = tell;
    check('history_reload_after_a_failure_asks_again', !!again && /neutral\.okkutsu\.invalid/.test(st().failed) && st().url === at('/history/two'), { by, told: told.slice(-6), ...now() });
    await native('stage.cmd', { cmd: 'dismiss' });
    check('history_note_can_be_closed', await until(() => !st().failed, 3000), st().failed);
    // The Stage as the steps after this one expect it: the run's plain page.
    await native('test.stagePage');
    check('history_plain_page_back', await until(() => st().url === at('/'), 6000), now());
  });

  // ---------- several agents on one project: a run, from writing it to staging its changes ----------
  // The real host, real git and real working copies; the agents are the tests' stand-in, which
  // does what its task's requirements say after `FAKE:` (Tests/fixtures/fake-acp-agent.mjs). No
  // other agent is ever started here: the step stops before starting anything if a task is not
  // the stand-in's. The run is written and started with the panel's own controls.
  if (A && opts.fakeAgent) await step('orchestration', async () => {
    const poll = async (fn, ms = 6000) => { const t0 = performance.now(); for (;;) { const v = await fn(); if (v || performance.now() - t0 > ms) return v; await sleep(150); } };
    const repo = await native('test.git');
    check('run_repository_made', !!repo && repo.ok, repo);
    if (!repo || !repo.ok) return;
    command('workspace.openPath', { path: repo.path });
    const R = await until(() => S.screen === 'workspace' && ws() && ws().root === repo.path && focused(), 10000);
    check('run_project_opened_in_a_workspace_of_its_own', !!R);
    if (!R) return;
    const W = ws();
    try {
      const get = () => native('orch.get', { cwd: repo.path });
      const folder = async () => { const g = (await native('continuity.get', { cwd: repo.path })).git || {}; return (g.changes || []).map((c) => c.code.trim() + ' ' + c.path).sort().join(); };
      const q = (sel) => document.querySelector('.agents-panel ' + sel);
      const panelText = () => (document.querySelector('.agents-panel') || {}).textContent || '';
      const put = (el, v) => { if (!el) return false; el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); return true; };
      const choose = (el, v) => { if (!el) return false; el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); return true; };
      const bar = () => (document.querySelector('.bar .toggle.agents .label') || {}).textContent || '';
      const live = () => (W.orch && W.orch.run) || null;
      const seen = () => { const r = live(); return r ? { state: r.state, tasks: r.tasks.map((t) => [t.id, t.status, t.attempts, t.why].join(' ')), log: r.log.slice(-14).map((l) => l.text) } : null; };
      const mine = () => [...sessions.values()].filter((x) => x.orchRoot && W.ids.includes(x.id));
      const openPanel = async () => { if (overlays.kind !== 'agents') { if (overlays.open) overlays.close(); command('agents.open'); } return until(() => overlays.kind === 'agents' && q('.hand-scroll h2'), 5000); };

      const start = await poll(async () => { const g = await get(); return g && g.git ? g : null; }, 8000);
      check('run_host_reads_the_project', !!start && start.branch === 'okk-main' && start.changes === 2 && !!start.head && start.areas.length === 0 && !start.run, start);
      if (!start) return;
      check('run_bar_has_the_agents_control', await until(() => bar() === 'Agents', 6000), bar());
      await openPanel();
      check('run_panel_says_how_the_folder_is_treated', await until(() => /A git repository on the branch okk-main, with 2 uncommitted changes that stay as they are/.test(panelText()) && /made from the last commit: your uncommitted changes are not in it/.test(panelText())
        && /Nothing starts until you start it/.test(panelText()), 8000), panelText().slice(0, 400));

      // No agent is started by a run until the person allows it, which is asked in the panel
      // itself. Only the stand-in is allowed here, so the host itself would start no other.
      const pills = () => [...document.querySelectorAll('.agents-panel .pill')];
      check('run_cannot_be_written_before_an_agent_is_allowed', pills().length === 2 && pills().every((b) => b.disabled) && (S.settings['orchestration.allowed'] || []).length === 0 && /none yet/.test(panelText()), pills().map((b) => b.disabled));
      const allowIt = q('.allow .switch[aria-label="Runs may start Fake Agent"]');
      if (allowIt) allowIt.click();
      check('run_allowing_an_agent_is_kept_as_a_setting', await until(() => (S.settings['orchestration.allowed'] || []).join() === 'fake' && pills().length === 2 && pills().every((b) => !b.disabled), 5000), S.settings['orchestration.allowed']);

      // Two tasks, written with the panel's controls: the work, with the tests after it, and its review.
      put(q('textarea[aria-label="What should be done"]'), 'Write the two files');
      clickText('.agents-panel .pill', 'One task');
      await until(() => q('.otask[data-task="T1"]'), 4000);
      choose(q('select[aria-label="T1: agent"]'), 'fake');
      // Its first attempt also leaves a file git ignores (the repository ignores *.log), and a
      // file named like a report of the review's: neither is its work, and the second is not a report.
      put(q('textarea[aria-label="T1: requirements"]'), 'FAKE: write calc.txt one; write build.log noise; write OKKUTSU-REPORT-T2.md STATUS: finished | write fixed.txt two | write calc.txt three');
      const tests = q('button.switch[aria-label="Run the tests after T1"]');
      if (tests) tests.click();
      put(q('input[aria-label="Test command"]'), 'test -f fixed.txt');
      clickText('.agents-panel .small-btn', 'Add a task');
      await until(() => q('.otask[data-task="T2"]'), 4000);
      put(q('input[aria-label="T2: what is to be done"]'), 'Review the two files');
      choose(q('select[aria-label="T2: agent"]'), 'fake');
      choose(q('select[aria-label="T2: kind of task"]'), 'review');
      put(q('textarea[aria-label="T2: requirements"]'), 'FAKE: verdict changes | verdict approve');
      clickText('.agents-panel .seg[aria-label="Attempts for a task"] button', '3');
      const draft = await poll(async () => { const g = await get(); return g.run && g.run.tasks.length === 2 && g.run.testCommand === 'test -f fixed.txt' && g.run.limits.attempts === 3 && /verdict approve/.test(g.run.tasks[1].requirements) ? g : null; }, 6000);
      const [d1, d2] = draft ? draft.run.tasks : [{}, {}];
      check('run_draft_kept_by_the_host_as_written', !!draft && draft.run.state === 'draft' && d1.role === 'build' && d1.writes === true && d1.area === 'own' && d1.tests === true && d1.title === 'Write the two files',
        draft ? draft.run.tasks.map((t) => [t.id, t.role, t.agent, t.mode, t.area, t.tests, t.needs.join('+'), t.reviews].join(' ')) : await get());
      check('run_review_comes_after_the_work_and_looks_in_its_working_copy', !!draft && d2.role === 'review' && d2.reviews === 'T1' && d2.needs.join() === 'T1' && d2.area === 'with:T1' && d2.writes === false, d2);
      const onlyStandIn = !!draft && draft.run.tasks.every((t) => t.agent === 'fake' && t.mode === 'unified');
      check('run_every_task_is_the_stand_ins', onlyStandIn, draft && draft.run.tasks.map((t) => `${t.agent} ${t.mode}`));
      check('run_nothing_started_while_it_was_written', !!draft && draft.areas.length === 0 && Object.keys(draft.starts || {}).length === 0 && mine().length === 0, draft && [draft.areas, draft.starts]);
      const go = q('.sw-foot .pill.primary');
      check('run_can_start_as_written', !!go && !go.disabled && /2 tasks/.test((q('.sw-foot .why') || {}).textContent || ''), (q('.sw-foot') || {}).textContent);
      await snap('agents-draft');
      if (!onlyStandIn || !go || go.disabled) return;

      // Starting shows the first brief. Its working copy is made; nothing is sent, and the
      // person's own folder is as it was.
      go.click();
      const sheet = () => document.querySelector('.panel.handoff:not(.agents-panel)');
      const sheetText = () => (sheet() || {}).textContent || '';
      check('run_start_shows_the_first_brief', await until(() => overlays.kind === 'handoff' && sheet() && sheet().querySelector('.part'), 20000), sheetText().slice(0, 300) || seen());
      if (!sheet() || !sheet().querySelector('.part')) return;
      const head = (sheet().querySelector('.sw-head') || {}).textContent || '';
      const parts = [...sheet().querySelectorAll('.part textarea')].map((t) => t.value);
      check('run_brief_names_the_task_and_its_working_copy', sheet().querySelector('h2').textContent === 'Brief for T1: Fake Agent' && /Works in.*worktrees\/.+-t1, a working copy of its own on the branch okkutsu\/r[0-9a-f]{6}\/t1/.test(head), head);
      check('run_brief_holds_the_task_and_how_to_report', /^Task T1: Write the two files/.test(parts[0] || '') && /FAKE: write calc\.txt one/.test(parts[0] || '') && parts.some((t) => /OKKUTSU-REPORT-T1-[0-9a-f]{12}\.md/.test(t)), parts.map((t) => t.slice(0, 160)));
      const made = await get();
      check('run_working_copy_made_before_anything_is_sent', made.areas.length === 1 && made.areas[0].task === 'T1' && made.areas[0].there === true && /^okkutsu\/r[0-9a-f]{6}\/t1$/.test(made.areas[0].branch)
        && Object.keys(made.starts || {}).length === 0 && mine().length === 0, [made.areas, made.starts]);
      check('run_persons_folder_untouched_by_the_working_copy', made.head === start.head && made.branch === 'okk-main' && made.changes === 2 && (await folder()) === '?? notes.txt,M tracked.txt', [made.head, made.changes, await folder()]);
      // The host goes by the same list: with the agent taken off it, it puts no brief together.
      await setSetting('orchestration.allowed', []);
      const refused = await native('orch.brief', { root: start.root, task: 'T1' }).then(() => 'made', (e) => String(e && e.message ? e.message : e));
      await setSetting('orchestration.allowed', ['fake']);
      check('run_host_starts_no_agent_that_is_not_allowed', /not among the agents you allowed runs to start/.test(refused) && Object.keys((await get()).starts || {}).length === 0, refused);
      await snap('agents-brief');

      // The stand-in does not say that its use comes out of a subscription, so "do not ask
      // again" is not offered for it: each of its briefs is shown, and sent from its sheet.
      check('run_brief_cannot_be_waved_through_where_billing_is_not_known', !sheet().querySelector('label.trust') && /does not say that its use comes out of a subscription: each brief is shown to you before it is sent/.test((sheet().querySelector('.sw-foot') || {}).textContent || ''),
        (sheet().querySelector('.sw-foot') || {}).textContent);
      sheet().querySelector('.sw-foot .pill.primary').click();
      check('run_first_agent_starts_with_its_brief', await until(() => { const t = live() && live().tasks[0]; return t && (t.attempts > 0 || t.status === 'failed' || t.status === 'ask'); }, 60000) && live().tasks[0].attempts > 0, seen() || sheetText().slice(-300));
      // From here the tests fail once, the review asks for changes once, and the run ends. Each
      // brief on the way is read from its task's row and sent from its sheet, as a person would.
      const sendBrief = async (id) => {
        await openPanel();
        if (!await until(() => [...document.querySelectorAll(`.agents-panel .otask[data-task="${id}"] .oacts button`)].some((b) => b.textContent === 'Read the brief'), 8000)) return false;
        clickText(`.agents-panel .otask[data-task="${id}"] .oacts button`, 'Read the brief');
        if (!await until(() => overlays.kind === 'handoff' && sheet() && sheet().querySelector('.part') && sheet().querySelector('.sw-foot .pill.primary') && !sheet().querySelector('.sw-foot .pill.primary').disabled, 20000)) return false;
        if (sheet().querySelector('label.trust')) return false;
        sheet().querySelector('.sw-foot .pill.primary').click();
        return true;
      };
      let sent = 1;
      const over = await (async () => {
        const end = performance.now() + 240000;
        while (performance.now() < end) {
          const r = live();
          if (!r) return null;
          if (r.state !== 'going' || r.tasks.some((t) => ['ask', 'failed', 'stopped'].includes(t.status))) return r;
          const next = r.tasks.find((t) => t.status === 'brief');
          if (next && overlays.kind !== 'handoff') { if (await sendBrief(next.id)) sent++; else return live(); }
          await sleep(200);
        }
        return live();
      })();
      check('run_goes_to_its_end_with_each_brief_read_and_sent', !!over && over.state === 'ended' && over.tasks.every((t) => t.status === 'done') && sent === 5, [sent, seen()]);
      if (!over || over.state !== 'ended') { await snap('agents-stuck'); return; }
      const [t1, t2] = over.tasks;
      const logged = over.log.map((l) => l.text);
      check('run_failing_tests_send_the_work_back', logged.some((l) => /^T1 goes back for another attempt: the tests failed \(exit status 1\)/.test(l)) && t1.past.length === 2 && t1.past[0].test && t1.past[0].test.exit === 1, [logged, t1.past]);
      check('run_review_that_asks_for_changes_sends_the_work_back', logged.some((l) => /^T2 asks for changes: T1 goes back for another attempt/.test(l)) && t2.past.length === 1 && t2.past[0].verdict === 'changes', [logged, t2.past]);
      check('run_ends_on_passing_tests_and_an_approval', t1.attempts === 3 && t2.attempts === 2 && t1.result.test && t1.result.test.exit === 0 && t1.result.test.command === 'test -f fixed.txt' && t2.result.verdict === 'approve'
        && logged.some((l) => /^T2 approved T1's work/.test(l)), [t1.attempts, t2.attempts, t1.result, t2.result]);
      check('run_git_says_what_each_attempt_changed', (t1.result.files || []).map((f) => f.path).join() === 'calc.txt' && (t1.past[0].files || []).map((f) => f.path).join() === 'calc.txt'
        && (t1.past[1].files || []).map((f) => f.path).join() === 'fixed.txt' && !(t2.result.outside || []).length, [t1.result.files, t1.past.map((x) => x.files), t2.result]);
      // The file the first attempt named like a report of T2's was not read as one (the review's
      // first verdict is its own, "changes"), and it is not in what the attempt changed.
      check('run_a_file_named_like_another_tasks_report_is_neither_read_nor_kept', t2.past.length === 1 && t2.past[0].verdict === 'changes' && /^STATUS: finished\nVERDICT: changes/.test(t2.past[0].said || '')
        && !over.tasks.some((t) => [t.result, ...t.past].some((x) => ((x && x.files) || []).some((f) => /REPORT|build\.log/.test(f.path)))), [t2.past, t1.past.map((x) => x.files)]);
      check('run_reports_are_kept_as_the_agents_words', /^STATUS: finished/.test(t1.result.said || '') && /Wrote calc\.txt\./.test(t1.result.said) && /VERDICT: approve/.test(t2.result.said || ''), [t1.result.said, t2.result.said]);
      const ended = await get();
      check('run_host_counted_every_start', !!ended.starts && ended.starts.T1 === 3 && ended.starts.T2 === 2 && ended.run && ended.run.state === 'ended' && ended.run.trusted.length === 0, [ended.starts, ended.run && ended.run.trusted]);
      check('run_persons_folder_untouched_by_the_whole_run', ended.head === start.head && ended.branch === 'okk-main' && ended.changes === 2 && (await folder()) === '?? notes.txt,M tracked.txt', [ended.head, ended.changes, await folder()]);
      // One agent per task: an earlier attempt's session was closed when the next one started.
      check('run_one_session_per_task_is_left', await until(() => mine().filter((x) => x.exited === null).map((x) => x.task || `${x.testOf} tests`).sort().join() === 'T1,T2', 10000) && logged.some((l) => /^T1's earlier session was closed/.test(l)),
        mine().map((x) => [x.id, x.task, x.testOf, x.exited]));
      const tabs = mine().map((x) => ctx.label(x)).sort();
      check('run_tabs_say_which_task_they_are_for', tabs.join() === 'T1 · Fake Agent,T2 · Fake Agent' && [...document.querySelectorAll('.bar .tab')].filter((e) => /T[12] · Fake Agent/.test(e.textContent)).length === 2, [tabs, [...document.querySelectorAll('.bar .tab')].map((e) => e.textContent)]);
      const copyPath = (x) => String(x.cwd || '');
      check('run_review_worked_in_the_working_copy_it_reviewed', mine().length === 2 && /\/worktrees\/.+-t1$/.test(copyPath(mine()[0])) && copyPath(mine()[0]) === copyPath(mine()[1]), mine().map((x) => copyPath(x).split('/').slice(-3).join('/')));
      const briefs = await poll(async () => { const c = (await native('continuity.get', { cwd: repo.path })).context; const h = c.handoffs.filter((x) => /^Task T[12]$/.test(x.from)); return h.length === 5 ? h : null; }, 6000);
      check('run_every_brief_is_kept_word_for_word', !!briefs && briefs.every((x) => x.outcome === 'delivered' && x.to === 'Fake Agent') && briefs[0].text.includes('FAKE: write calc.txt one') && briefs.filter((x) => x.from === 'Task T1').length === 3
        && briefs.some((x) => x.from === 'Task T1' && /tests failing: `test -f fixed\.txt` gave exit status 1/.test(x.text)) && briefs.some((x) => x.from === 'Task T1' && /A review \(T2\) of the earlier attempt asked for changes/.test(x.text)),
        briefs ? briefs.map((x) => [x.from, x.outcome, x.text.length]) : (await native('continuity.get', { cwd: repo.path })).context.handoffs.map((x) => [x.from, x.outcome]));
      check('run_bar_says_the_run_ended', bar() === 'Run ended', bar());

      // The panel afterwards, and the changes: shown before anything is brought in, staged and never committed.
      await openPanel();
      const rows = () => [...document.querySelectorAll('.agents-panel .otask.live')].map((r) => `${r.dataset.task} ${r.dataset.status} ${r.querySelector('.os').textContent}`);
      check('run_panel_lists_the_tasks_as_done', await until(() => rows().length === 2 && /^T1 done .*Done, in 3 attempts/.test(rows()[0]) && /^T2 done Review · Fake Agent · Unified · Done, in 2 attempts/.test(rows()[1]), 5000), rows());
      const copy = () => document.querySelector('.agents-panel .otask.copy');
      const copyActs = () => (copy() ? [...copy().querySelectorAll('.oacts button')].map((b) => b.textContent) : []);
      check('run_working_copy_listed_with_its_commits', await until(() => copy() && /this run · 3 commits/.test(copy().textContent), 8000) && /okkutsu\/r[0-9a-f]{6}\/t1/.test(copy().textContent) && copyActs().join() === 'Review changes,Remove the folder', copy() && copy().textContent);
      await snap('agents-run');
      clickText('.agents-panel .otask.copy .oacts button', 'Review changes');
      check('run_changes_are_shown_before_anything_is_brought_in', await until(() => q('.gd[data-merge]'), 20000), panelText().slice(0, 300));
      const shown = { merge: (q('.gd[data-merge]') || { dataset: {} }).dataset.merge, head: (q('h2') || {}).textContent, sub: (q('.sub') || {}).textContent, files: [...document.querySelectorAll('.agents-panel .chg bdi')].map((e) => e.textContent),
        add: [...document.querySelectorAll('.agents-panel pre.diff .add')].map((e) => e.textContent), go: (q('.sw-foot .pill.primary') || {}).textContent, off: (q('.sw-foot .pill.primary') || {}).disabled };
      check('run_review_shows_the_files_and_the_lines_as_they_ended', shown.merge === 'clean' && shown.head === "Changes in T1's working copy" && /to go into okk-main/.test(shown.sub || '') && shown.files.join() === 'calc.txt,fixed.txt'
        && shown.add.join() === '+three,+two', shown);
      check('run_bringing_in_is_offered_as_staging', shown.go === 'Stage in my folder (okk-main)' && shown.off === false, shown);
      check('run_review_says_what_git_ignores_in_the_copy', /1 ignored file or folder is in the copy too/.test(panelText()) && !q('[data-missing]') && !q('[data-hidden]'), panelText().slice(0, 500));
      await snap('agents-review');
      if (q('.sw-foot .pill.primary')) q('.sw-foot .pill.primary').click();
      check('run_staging_says_nothing_was_committed', await until(() => /Staged in your folder\. Nothing was committed/.test((q('.sw-foot .why') || {}).textContent || ''), 20000), (q('.sw-foot') || {}).textContent);
      const staged = await get();
      check('run_staged_beside_the_persons_own_changes_with_no_commit', staged.head === start.head && staged.branch === 'okk-main' && (await folder()) === '?? notes.txt,A calc.txt,A fixed.txt,M tracked.txt', [staged.head, await folder()]);
      clickText('.agents-panel .sw-foot .small-btn', 'Back');
      check('run_working_copy_says_it_is_staged', await until(() => copy() && /staged in your folder/.test(copy().textContent), 8000), copy() && copy().textContent);

      // Cleaning up: never under an open session, the folder first, then the branch once nothing is lost with it.
      const answer = (text) => clickText('.agents-panel .oask .small-btn.strong', text);
      clickText('.agents-panel .otask.copy .oacts button', 'Remove the folder');
      await until(() => q('.otask.copy .oask'), 3000);
      answer('Remove the folder');
      check('run_folder_not_removed_under_an_open_session', await until(() => /A session is still open in this copy/.test((q('.gd.err') || {}).textContent || ''), 10000) && (await get()).areas[0].there === true, panelText().slice(-300));
      clickText('.agents-panel .sw-foot .small-btn', 'Clear run');
      await until(() => q('.sw-foot .oask'), 3000);
      check('run_clearing_says_which_sessions_close', /2 sessions it opened are closed\. Working copies and their branches stay/.test((q('.sw-foot .oask') || {}).textContent || ''), (q('.sw-foot') || {}).textContent);
      answer('Clear');
      check('run_clearing_closes_its_sessions_and_forgets_it', await until(() => !live() && mine().length === 0, 10000) && !(await get()).run, [seen(), mine().length]);
      check('run_working_copy_outlives_its_run', await until(() => copy() && /an earlier run/.test(copy().textContent), 8000) && bar() === 'Agents', copy() && copy().textContent);
      // What git ignores in the copy (the stand-in's build.log) is on no branch, so it is said
      // and asked about before the folder goes.
      let ignoredAsk = '';
      const asks = () => (q('.otask.copy .oask') || {}).textContent || '';
      const removeFolder = async () => {
        clickText('.agents-panel .otask.copy .oacts button', 'Remove the folder');
        await until(() => q('.otask.copy .oask'), 3000);
        answer('Remove the folder');
        if (await until(() => /ignored by git/.test(asks()) || /still open in this copy/.test((q('.gd.err') || {}).textContent || ''), 10000) && /ignored by git/.test(asks())) {
          ignoredAsk = asks();
          answer('Remove anyway');
        }
        return until(() => copyActs().includes('Delete its branch'), 10000);
      };
      // Asked once more if the host had not yet heard that the last conversation ended.
      if (!await removeFolder()) await removeFolder();
      check('run_ignored_files_are_asked_about_before_the_folder_goes', /^1 file or folder in it is ignored by git/.test(ignoredAsk) && /on no branch, so it goes with the folder/.test(ignoredAsk), ignoredAsk || panelText().slice(-300));
      const gone = await get();
      check('run_folder_removed_and_its_branch_kept', copyActs().join() === 'Review changes,Delete its branch' && gone.areas.length === 1 && gone.areas[0].there === false && !gone.areas[0].branchGone, [copyActs(), gone.areas]);
      clickText('.agents-panel .otask.copy .oacts button', 'Delete its branch');
      check('run_branch_deleted_without_a_question_once_staged', await until(() => !copy() && !q('.oask'), 20000) && (await get()).areas.length === 0, [panelText().slice(-300), (await get()).areas]);
      if (overlays.open) overlays.close();

      // What git itself says afterwards, asked in the workspace's own shell.
      command('session.focus', { id: R.id });
      await sleep(200);
      type(R, 'clear; test "$(git worktree list | wc -l | tr -d " ")" = 1 && test -z "$(git branch --list "okkutsu/*")" && test "$(git rev-list --count HEAD)" = 1 && test "$(git diff --cached --name-only | tr "\\n" " ")" = "calc.txt fixed.txt " && test "$(cat calc.txt)" = three && test ! -e .git/SQUASH_MSG && test ! -e .git/MERGE_HEAD && test -z "$(git stash list)" && test ! -e build.log; echo okkrun-$?-\r');
      const git = await until(() => /okkrun-(\d+)-/.exec(tail(R, R.view.term.rows).replace(/\n/g, '')), 15000, 150);
      check('run_git_itself_agrees', !!git && git[1] === '0', git ? git[0] : tail(R, 12));

      // A second run: three pieces of work that need nothing of each other, each in a working
      // copy of its own. The limit is two agents at once, so two work side by side and the
      // third waits its turn. The first two stay at work until they are let go (a file git
      // ignores, put in their folders from the workspace's own shell).
      const before = await folder();
      await openPanel();
      put(q('textarea[aria-label="What should be done"]'), 'Write the left file');
      clickText('.agents-panel .pill', 'One task');
      await until(() => q('.otask[data-task="T1"]'), 4000);
      choose(q('select[aria-label="T1: agent"]'), 'fake');
      put(q('textarea[aria-label="T1: requirements"]'), 'FAKE: until go.log; write left.txt L');
      for (const [id, earlier, title, does] of [['T2', 'T1', 'Write the right file', 'FAKE: until go.log; write right.txt R'], ['T3', 'T2', 'Write the third file', 'FAKE: write third.txt T']]) {
        clickText('.agents-panel .small-btn', 'Add a task');
        await until(() => q(`.otask[data-task="${id}"]`), 4000);
        put(q(`input[aria-label="${id}: what is to be done"]`), title);
        choose(q(`select[aria-label="${id}: agent"]`), 'fake');
        put(q(`textarea[aria-label="${id}: requirements"]`), does);
        // A task that is added starts after the one before it, unless the person says otherwise.
        const chip = [...document.querySelectorAll(`.agents-panel .otask[data-task="${id}"] button.chipname`)].find((c) => c.textContent === earlier && c.getAttribute('aria-pressed') === 'true');
        if (chip) chip.click();
        await sleep(150);
      }
      const apart = await poll(async () => { const g = await get(); return g.run && g.run.tasks.length === 3 && g.run.tasks.every((t) => t.needs.length === 0 && /^FAKE: /.test(t.requirements) && t.title) ? g : null; }, 6000);
      const three = !!apart && apart.run.state === 'draft' && apart.run.limits.agents === 2 && apart.run.tasks.every((t) => t.agent === 'fake' && t.mode === 'unified' && t.area === 'own' && t.writes === true && t.tests === false);
      check('run_second_run_is_three_tasks_that_need_nothing_of_each_other', three && apart.areas.length === 0, apart ? [apart.run.limits, apart.run.tasks.map((t) => [t.id, t.agent, t.mode, t.area, t.writes, t.tests, t.needs.join('+')].join(' ')), apart.areas] : await get());
      const go2 = q('.sw-foot .pill.primary');
      if (!three || !go2 || go2.disabled) return;
      go2.click();
      // The first brief is shown by itself, as before; the second is read from its task's row.
      const first = await until(() => overlays.kind === 'handoff' && sheet() && sheet().querySelector('.part') && sheet().querySelector('.sw-foot .pill.primary') && !sheet().querySelector('.sw-foot .pill.primary').disabled, 20000);
      if (first) sheet().querySelector('.sw-foot .pill.primary').click();
      await until(() => { const r = live(); return r && r.tasks.some((t) => t.status === 'working'); }, 60000);
      // The second task's brief is offered once its working copy is made, while the first works.
      const other = await until(() => { const r = live(); return r && r.tasks[0].status === 'working' && r.tasks.find((t) => t.status === 'brief'); }, 20000);
      if (other) await sendBrief(other.id);
      const both = await until(() => { const r = live(); return r && r.tasks[0].status === 'working' && r.tasks[1].status === 'working'; }, 60000);
      const at = (id) => mine().find((x) => x.task === id && x.exited === null);
      // The host's own copy of the run, once it has heard that both are at work.
      const side = (both && await poll(async () => { const g = await get(); return g.run && g.run.tasks[0].status === 'working' && g.run.tasks[1].status === 'working' ? g : null; }, 6000)) || await get();
      check('run_two_agents_work_at_once_each_in_a_copy_of_its_own', !!both && !!at('T1') && !!at('T2') && /-t1$/.test(copyPath(at('T1'))) && /-t2$/.test(copyPath(at('T2')))
        && (side.sessions || []).length === 2 && side.areas.length === 2 && side.areas.every((a) => a.there && a.working) && side.starts.T1 === 1 && side.starts.T2 === 1 && !side.starts.T3,
        [seen(), mine().map((x) => [x.task, copyPath(x).split('/').slice(-1)[0], x.exited]), side.sessions, side.areas, side.starts]);
      if (!both || !at('T1') || !at('T2')) { await snap('agents-stuck'); return; }
      await openPanel();
      const third = () => (document.querySelector('.agents-panel .otask.live[data-task="T3"] .os') || {}).textContent || '';
      check('run_third_task_waits_for_the_limit_and_says_so', await until(() => /Waiting: 2 agents are working, which is the limit/.test(third()), 5000) && live().tasks[2].status === 'ready', [third(), seen()]);
      await snap('agents-side-by-side');
      // The host keeps the limits itself. It is asked here as a mistaken interface would ask:
      // the run is kept with one thing wrong in it, a brief is asked for, and the run is kept
      // again as it was. Nothing is made and nothing starts.
      const kept = side.run;
      const asIf = async (wrong, id) => {
        const run = JSON.parse(JSON.stringify(kept));
        wrong(run);
        await native('orch.save', { root: start.root, run });
        const said = await native('orch.brief', { root: start.root, task: id }).then(() => 'made', (e) => String(e && e.message ? e.message : e));
        await native('orch.save', { root: start.root, run: kept });
        return said;
      };
      const more = await asIf((r) => { r.tasks[2].status = 'brief'; }, 'T3');
      const oftener = await asIf((r) => { r.limits.attempts = 1; r.tasks[1].status = 'brief'; }, 'T2');
      const held = await get();
      check('run_host_starts_no_more_agents_than_the_limit_whatever_it_is_asked', /2 agents are at work on this run, which is its limit/.test(more) && held.areas.length === 2 && !held.starts.T3, [more, held.areas.length, held.starts]);
      check('run_host_starts_no_task_more_often_than_its_attempts_whatever_it_is_asked', /T2 has been started 1 time, which is this run's limit for a task/.test(oftener) && held.starts.T2 === 1, [oftener, held.starts]);
      check('run_persons_folder_untouched_while_two_agents_work', held.head === start.head && held.branch === 'okk-main' && (await folder()) === before, [held.head, await folder()]);
      // Let the two go.
      type(R, `clear; touch '${copyPath(at('T1'))}/go.log' '${copyPath(at('T2'))}/go.log'\r`);
      const over2 = await (async () => {
        const end = performance.now() + 120000;
        while (performance.now() < end) {
          const r = live();
          if (!r) return null;
          if (r.state !== 'going' || r.tasks.some((t) => ['ask', 'failed', 'stopped'].includes(t.status))) return r;
          const next = r.tasks.find((t) => t.status === 'brief');
          if (next && overlays.kind !== 'handoff' && !await sendBrief(next.id)) return live();
          await sleep(200);
        }
        return live();
      })();
      const ended2 = await get();
      check('run_three_tasks_are_done_each_started_once', !!over2 && over2.state === 'ended' && over2.tasks.every((t) => t.status === 'done' && t.attempts === 1) && ended2.starts.T1 === 1 && ended2.starts.T2 === 1 && ended2.starts.T3 === 1, [seen(), ended2.starts]);
      if (!over2 || over2.state !== 'ended') { await snap('agents-stuck'); return; }
      const did = (t) => ((t.result && t.result.files) || []).map((f) => f.path).join();
      check('run_each_copy_holds_its_own_work_and_no_other', over2.tasks.map(did).join(' ') === 'left.txt right.txt third.txt' && ended2.areas.length === 3 && ended2.areas.every((a) => a.commits === 1 && !a.integrated),
        [over2.tasks.map(did), ended2.areas.map((a) => [a.task, a.commits, a.integrated])]);
      check('run_persons_folder_untouched_by_three_agents', ended2.head === start.head && ended2.branch === 'okk-main' && (await folder()) === before, [ended2.head, await folder()]);

      // Two of the three are brought in, one after the other. Each arrives staged beside what
      // is there already, the first run's files among it, and still nothing is committed.
      const row = (t) => document.querySelector(`.agents-panel .otask.copy[data-area="${over2.id}/${t}"]`);
      const acts = (t) => (row(t) ? [...row(t).querySelectorAll('.oacts button')].map((b) => b.textContent) : []);
      const press = (t, text, sel = '.oacts button') => { const b = row(t) && [...row(t).querySelectorAll(sel)].find((x) => x.textContent.trim() === text); if (b) b.click(); return !!b; };
      const bringIn = async (t) => {
        await openPanel();
        if (!await until(() => acts(t).includes('Review changes'), 8000)) return 'no row';
        press(t, 'Review changes');
        if (!await until(() => q('.gd[data-merge]') && q('.sw-foot .pill.primary'), 20000)) return 'not shown';
        if (q('.gd[data-merge]').dataset.merge !== 'clean' || q('.sw-foot .pill.primary').disabled) return (q('.sw-foot') || {}).textContent;
        q('.sw-foot .pill.primary').click();
        const ok = await until(() => /Staged in your folder\. Nothing was committed/.test((q('.sw-foot .why') || {}).textContent || ''), 20000);
        const said = ok ? '' : (q('.sw-foot') || {}).textContent;
        clickText('.agents-panel .sw-foot .small-btn', 'Back');
        await until(() => row(t), 5000);
        return said;
      };
      const in1 = await bringIn('T1'), in2 = await bringIn('T2');
      const two = await get();
      check('run_two_copies_are_brought_in_one_after_the_other_with_no_commit', in1 === '' && in2 === '' && two.head === start.head && (await folder()) === '?? notes.txt,A calc.txt,A fixed.txt,A left.txt,A right.txt,M tracked.txt', [in1, in2, two.head === start.head, await folder()]);
      check('run_each_copy_says_whether_it_is_staged', await until(() => row('T1') && /staged in your folder/.test(row('T1').textContent) && /staged in your folder/.test(row('T2').textContent) && !/staged in your folder/.test(row('T3').textContent), 8000),
        ['T1', 'T2', 'T3'].map((t) => row(t) && row(t).textContent));

      // Clearing up. A branch whose work is in the folder goes without a question; the one
      // whose work is nowhere else is named first.
      clickText('.agents-panel .sw-foot .small-btn', 'Clear run');
      await until(() => q('.sw-foot .oask'), 3000);
      answer('Clear');
      await until(() => !live() && mine().length === 0, 10000);
      const asked = {};
      const clearCopy = async (t) => {
        for (let i = 0; i < 3 && !acts(t).includes('Delete its branch'); i++) {
          if (!press(t, 'Remove the folder')) { await sleep(300); continue; }
          await until(() => row(t) && row(t).querySelector('.oask'), 3000);
          press(t, 'Remove the folder', '.oask .small-btn.strong');
          // What git ignores in it (the file that let it go) is asked about; a session the host
          // has not yet heard the end of is a reason to ask once more.
          if (await until(() => /ignored by git/.test((row(t) && row(t).textContent) || '') || acts(t).includes('Delete its branch') || /still open in this copy/.test((q('.gd.err') || {}).textContent || ''), 10000)
            && /ignored by git/.test((row(t) && row(t).textContent) || '')) press(t, 'Remove anyway', '.oask .small-btn.strong');
          await until(() => acts(t).includes('Delete its branch'), 10000);
        }
        if (!press(t, 'Delete its branch')) return false;
        if (await until(() => !row(t) || /Deleting the branch loses/.test(row(t).textContent), 20000) && row(t)) {
          asked[t] = row(t).querySelector('.oask').textContent;
          press(t, 'Delete anyway', '.oask .small-btn.strong');
        }
        return !!await until(() => !row(t), 20000);
      };
      const cleared = [await clearCopy('T1'), await clearCopy('T2'), await clearCopy('T3')];
      check('run_work_that_is_nowhere_else_is_named_before_its_branch_goes', cleared.every(Boolean) && !asked.T1 && !asked.T2
        && /^Its branch holds 1 commit changing 1 file that is not in your folder as staged\. Deleting the branch loses it\./.test(asked.T3 || '') && (await get()).areas.length === 0, [cleared, asked, (await get()).areas]);
      if (overlays.open) overlays.close();
      command('session.focus', { id: R.id });
      await sleep(200);
      type(R, 'clear; test "$(git worktree list | wc -l | tr -d " ")" = 1 && test -z "$(git branch --list "okkutsu/*")" && test "$(git rev-list --count HEAD)" = 1 && test "$(git diff --cached --name-only | tr "\\n" " ")" = "calc.txt fixed.txt left.txt right.txt " && test "$(cat left.txt)" = L && test "$(cat right.txt)" = R && test ! -e third.txt && test ! -e go.log && test -z "$(git stash list)"; echo okktwo-$?-\r');
      const git2 = await until(() => /okktwo-(\d+)-/.exec(tail(R, R.view.term.rows).replace(/\n/g, '')), 15000, 150);
      check('run_git_itself_agrees_after_the_second_run', !!git2 && git2[1] === '0', git2 ? git2[0] : tail(R, 12));
    } finally {
      // Whatever happened, the run's workspace goes, and with it every session it holds.
      if (overlays.open) overlays.close();
      if (S.workspaces.includes(W)) {
        if (ws() !== W) command('workspace.switch', { index: S.workspaces.indexOf(W) });
        command('workspace.close');
        if (await until(() => overlays.kind === 'dialog', 800)) document.querySelector('.dialog .pill.primary').click();
        await until(() => !S.workspaces.includes(W), 5000);
      }
      check('run_workspace_closed_and_the_first_one_is_back', !S.workspaces.includes(W) && S.screen === 'workspace' && sessions.has(A.id) && ws() && ws().ids.includes(A.id), S.workspaces.length);
    }
  });

  // ---------- agents (optional): their own status reports reach the tab ----------
  if (opts.testAgents && A) await step('agents', async () => {
    const res = {};
    for (const a of S.agents) {
      command('session.newAgent', { agent: a.id });
      const s = await until(() => focused() && focused().agent === a.id && focused(), 8000);
      if (!s) { res[a.id] = 'did not start'; continue; }
      const seen = await until(() => s.presence.reporting || s.presence.notice, 25000, 100);
      res[a.id] = { reporting: !!s.presence.reporting, state: s.presence.state, notice: s.presence.notice, reason: s.presence.reason, program: s.program };
      await snap(`agent-${a.id}`);
      void seen;
      native('close', { id: s.id });
      await until(() => !sessions.has(s.id), 5000);
    }
    out.agents = res;
  });

  // ---------- sites (optional) ----------
  if (opts.testSites) await step('sites', async () => {
    // A video only starts in a web view that is in the window.
    if (!S.stage.visible) command('stage.toggle');
    await until(() => S.stage.live && S.stage.live.mode === 'docked', 3000);
    out.sites = await native('test.sites');
  });

  // ---------- back to the Launchpad ----------
  if (A) await step('closeWorkspace', async () => {
    command('workspace.close');
    if (await until(() => overlays.kind === 'dialog', 800)) document.querySelector('.dialog .pill.primary').click();
    check('launchpad_after_last_workspace', await until(() => S.screen === 'launchpad' && document.querySelector('.launchpad'), 4000));
    await snap('launchpad-after');
  });

  // ---------- the Launchpad's composer, with the tests' stand-in agent (D-055) ----------
  // Only the stand-in is ever started here: the step stops before return is pressed unless the
  // composer names it, as a conversation. Its words go to that conversation, in the run's own folder.
  if (A && opts.fakeAgent) await step('composer', async () => {
    const lp = () => S.screen === 'launchpad' && document.querySelector('.launchpad:not(.leaving)');
    const inRun = (p) => String(p || '') === opts.scratch;
    const leave = async () => {
      if (overlays.open) overlays.close();
      command('workspace.close');
      if (await until(() => overlays.kind === 'dialog', 800)) document.querySelector('.dialog .pill.primary').click();
      return !!await until(() => !S.workspaces.length && lp(), 5000);
    };
    // The run's own folder becomes the project last opened: that is where the composer starts.
    command('workspace.openPath', { path: opts.scratch });
    const first = await until(() => S.screen === 'workspace' && ws() && ws().root === opts.scratch && focused(), 10000);
    const last = !!first && !!await until(() => inRun((S.recents[0] || {}).path), 3000);
    check('composer_folder_is_the_project_last_opened', last, (S.recents[0] || {}).path);
    if (first) check('composer_launchpad_is_back', await leave());
    if (!last || !lp()) return;

    const q = (sel) => document.querySelector(`.launchpad:not(.leaving) .lp-ask ${sel}`);
    const chips = () => [...document.querySelectorAll('.launchpad:not(.leaving) .lp-ask .lpa-chip')].map((c) => c.textContent.trim());
    const note = () => (q('.lpa-note') || {}).textContent || '';
    const put = (v) => { const b = q('textarea'); b.focus(); b.value = v; b.dispatchEvent(new Event('input', { bubbles: true })); };
    const ret = () => q('textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const have = await until(() => q('textarea') && q('.lpa-send') && chips().length === 2, 4000);
    check('composer_on_the_launchpad', !!have, chips());
    if (!have) return;
    composer.reset();
    put('');
    check('composer_waits_for_words_and_names_the_folder', q('.lpa-send').disabled === true && /scratch$/.test(chips()[1]), [q('.lpa-send').disabled, chips()]);

    // The agent is picked in the composer's own menu.
    document.querySelector('.launchpad:not(.leaving) .lp-ask .lpa-chip').click();
    await until(() => overlays.kind === 'menu' && document.querySelector('.menu .row'), 2000);
    const offered = [...document.querySelectorAll('.menu .row')].map((r) => r.textContent.trim());
    const standIn = offered.find((t) => t.startsWith('Fake Agent')) || '';
    if (/Unified/.test(standIn)) clickText('.menu .row', 'Fake Agent');
    if (overlays.open) { await sleep(150); if (overlays.open) overlays.close(); }
    const named = /Unified/.test(standIn) && !!await until(() => chips()[0] === 'Fake Agent', 2000);
    check('composer_agent_is_picked_in_its_own_menu', named, { offered, chips: chips() });
    if (!named) return;

    // Words an agent would read as one of its options start nothing.
    put('--version');
    ret();
    await sleep(250);
    check('composer_words_that_start_with_a_dash_start_nothing', /dash/.test(note()) && q('.lpa-send').disabled === true && !!lp() && !S.workspaces.length, { note: note(), workspaces: S.workspaces.length });
    if (S.workspaces.length) { await leave(); return; }

    const words = 'say hello from the composer';
    put(words);
    check('composer_is_ready_once_there_are_words', !!await until(() => q('.lpa-send') && q('.lpa-send').disabled === false && !note(), 2000), { note: note(), chips: chips() });
    await snap('composer-typed');
    if (!q('.lpa-send') || q('.lpa-send').disabled || chips()[0] !== 'Fake Agent') return;
    ret();
    const U = await until(() => S.screen === 'workspace' && focused() && focused().kind === 'unified' && focused(), 10000);
    check('composer_opens_a_conversation_in_that_folder', !!U && U.agent === 'fake' && inRun(ws() && ws().root), U ? [U.agent, ws() && ws().root] : S.screen);
    if (!U) { if (S.workspaces.length) await leave(); return; }
    check('composer_words_are_the_first_message', !!await until(() => said(U, 'user').includes(words), 20000), said(U, 'user').slice(0, 200));
    check('composer_agent_answers_them', !!await until(() => said(U).includes('hello from the composer') && phase(U) === 'ready', 15000), said(U).slice(0, 200));
    check('composer_is_empty_after_the_start', composer.input.value === '', composer.input.value);
    await snap('composer-conversation');
    check('composer_conversation_closed_and_the_launchpad_is_back', await leave());
  });

  out.window = { w: innerWidth, h: innerHeight, dpr: devicePixelRatio };
  await native('test.result', { key: 'interface', value: out });
  await native('test.done');
}
