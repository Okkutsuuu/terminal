// The self-test's interface half: runs only when the app was started with --selftest. It goes
// through v0.1 with the real controls and commands, and records what it saw. It types only into
// the shells it opened itself, and never answers an agent.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function run(ctx) {
  const { S, sessions, command, native, focused, ws, overlays, setSetting, needsYou } = ctx;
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
  const osc = (state, extra = '') => `printf '\\033]7501;state=${state}:app=selftest${extra}\\007'\r`;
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
      await sleep(900);   // the layout is handed to the host 400 ms after the last change
      await native('test.result', { key: 'interface_before_crash', value: out });
      const r = await native('test.crash');
      if (!r || !r.ok) { check('crash_could_be_caused', false, 'this WebKit does not say which process draws the interface'); await native('test.result', { key: 'interface', value: out }); await native('test.done'); }
      return;
    }
    const all = [...sessions.values()];
    check('crash_both_sessions_back', all.length === 2, all.length);
    check('crash_back_in_one_workspace', S.screen === 'workspace' && ws() && ws().ids.length === 2, ws() && ws().ids);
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

  const opts = await native('test.options');
  await native('test.activate');
  if (opts.testRestore) return restoreCheck();
  if (opts.crashPhase) return crashCheck();

  // ---------- Launchpad ----------
  await step('launchpad', async () => {
    await until(() => S.agentsChecked, 15000);
    const lp = document.querySelector('.launchpad');
    check('launchpad_shown', S.screen === 'launchpad' && lp);
    check('launchpad_headline', lp && /Pick up where\s*you left off\./.test(lp.querySelector('h1').textContent));
    const orbit = document.querySelector('.launchpad canvas.orbit');
    // Under 1180 points wide the Launchpad has no orbit (DESIGN.md), so a small screen cannot check it.
    const wide = innerWidth >= 1180;
    check('launchpad_orbit', wide ? !!orbit : !orbit, wide ? 'wide window' : `no orbit at ${innerWidth} points wide, as designed`);
    if (!wide) out.not_checked = ['launchpad_orbit_drawn: the window is under 1180 points wide'];
    if (orbit) {
      // It is really drawn, and it moves in steps of a tenth of a second.
      const px = orbit.getContext('2d').getImageData(0, 0, orbit.width, orbit.height).data;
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

  // ---------- a workspace with a shell ----------
  let A = null;
  await step('workspace', async () => {
    command('workspace.new');
    A = await until(() => S.screen === 'workspace' && focused(), 8000);
    check('workspace_opened', !!A);
    if (!A) return;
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
    type(A, osc('working'));
    check('presence_working', await until(() => A.presence.state === 'working', 4000));
    check('tab_working_glyph', !!document.querySelector('.tab.focused .presence .spin'));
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
    await snap('stage-docked');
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

  out.window = { w: innerWidth, h: innerHeight, dpr: devicePixelRatio };
  await native('test.result', { key: 'interface', value: out });
  await native('test.done');
}
