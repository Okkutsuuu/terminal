// Scripted terminal checks. Each check sends real input to the real shell and reads the result
// back from xterm.js's buffer. Results go to the host, which writes results.json.
'use strict';

window.dumpViewport = () => { const b = term.buffer.active; const o = []; for (let i = b.viewportY; i < b.viewportY + term.rows; i++) { const l = b.getLine(i); if (l) o.push(l.translateToString(true)); } return o.join('\n'); };

async function runSelfTest(spawnAt) {
  const R = { renderer, checks: {}, events: [] };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const send = (s) => native({ type: 'input', id: sessionId, data: s });
  const tail = (n = 60) => {
    const b = term.buffer.active; const out = [];
    for (let i = Math.max(0, b.length - n); i < b.length; i++) out.push(b.getLine(i).translateToString(true));
    return out.join('\n');
  };
  const viewport = () => {
    const b = term.buffer.active; const out = [];
    for (let i = b.viewportY; i < b.viewportY + term.rows; i++) { const l = b.getLine(i); if (l) out.push(l.translateToString(true)); }
    return out.join('\n').replace(/\n+$/, '');
  };
  const waitFor = async (pred, ms) => {
    const end = performance.now() + ms;
    while (performance.now() < end) { if (pred()) return true; await sleep(25); }
    return false;
  };
  // The shell prints NAME_42 only after running the command; the typed line shows $((40+2)).
  const shellInFront = async () => { const r = await native({ type: 'fg', id: sessionId }); return !!(r && r.shell); };
  const marker = async (name, cmd, ms = 8000) => {
    if (!(await shellInFront())) { R.events.push({ refused_to_type: name }); return false; } // never type into a program
    send((cmd ? cmd + '; ' : '') + `echo ${name}_$((40+2))\r`);
    return await waitFor(() => tail(80).includes(`${name}_42`), ms);
  };
  const check = (name, value) => { R.checks[name] = value; native({ type: 'check', name, value }); };
  const step = (name) => native({ type: 'progress', step: name });

  // Terminal signals Smart Focus and presence can use.
  term.onBell(() => R.events.push({ bell: true }));
  for (const code of [9, 99, 133, 777, 1337, 7501]) {
    term.parser.registerOscHandler(code, (data) => { R.events.push({ osc: code, data }); return false; });
  }
  term.onTitleChange((t) => R.events.push({ title: t }));
  // Swallow DECRQM replies so they are recorded instead of typed into the shell.
  dataTaps.add((d) => { if (/^\x1b\[\?\d+;\d\$y$/.test(d)) { R.events.push({ decrqm_reply: d.replace('\x1b', 'ESC') }); return false; } });
  const pasted = [];
  dataTaps.add((d) => { if (d.includes('\x1b[200~')) pasted.push(d.replace(/\x1b/g, 'ESC')); });
  // Count synchronized-output frames in raw output (Claude Code's renderer uses them).
  const SYNC = [0x1b, 0x5b, 0x3f, 0x32, 0x30, 0x32, 0x36, 0x68]; // ESC [ ? 2 0 2 6 h
  outputTaps.add((bytes) => {
    outer: for (let i = 0; i + SYNC.length <= bytes.length; i++) {
      for (let j = 0; j < SYNC.length; j++) if (bytes[i + j] !== SYNC[j]) continue outer;
      stats.sync2026On++;
    }
  });

  try {
    await waitFor(() => stats.firstOutputAt !== null, 10000);
    check('ms_spawn_to_first_output', stats.firstOutputAt ? Math.round(stats.firstOutputAt - spawnAt) : null);
    await sleep(1500); // let the person's prompt (and any instant-prompt framework) settle

    step('echo'); check('echo', await marker('OKK_ECHO', ''));
    step('size'); check('initial_grid', `${term.cols}x${term.rows}`);
    check('initial_size_matches', await marker(`OKK_SIZE_${term.rows}x${term.cols}`, "echo OKK_SIZE_$(stty size | tr ' ' x)_$((40+2))"));

    term.resize(100, 30);
    await sleep(200);
    step('resize'); check('resize_reaches_pty', await marker('OKK_SIZE2_30x100', "echo OKK_SIZE2_$(stty size | tr ' ' x)_$((40+2))"));
    fit.fit();
    await sleep(200);

    const before = R.events.length;
    step('signals'); await marker('OKK_SIG', "printf '\\a'; printf '\\e]9;okk-osc9\\a'; printf '\\e]777;notify;OkkTitle;OkkBody\\a'; printf '\\e]133;A\\a'; printf '\\e]0;okk-title\\a'");
    check('signals_seen', R.events.slice(before));

    step('decrqm'); await marker('OKK_DQ', "printf '\\e[?2026$p'; printf '\\e[?2004$p'; sleep 0.3");
    check('decrqm_replies', R.events.filter((e) => e.decrqm_reply));

    term.paste('okk-paste');
    await sleep(200);
    send('\x15'); // clear the line again
    check('bracketed_paste', pasted.length ? pasted[0] : 'not wrapped');

    send('echo __OKK_PATH_$(command -v claude >/dev/null && echo claude-yes || echo claude-no)_$(command -v codex >/dev/null && echo codex-yes || echo codex-no)_$(command -v opencode >/dev/null && echo opencode-yes || echo opencode-no)__\r');
    await waitFor(() => /__OKK_PATH_\S+__/.test(tail(20)), 5000);
    check('agents_on_login_path', (tail(20).match(/__OKK_PATH_(\S+)__/) || [])[1] || 'unknown');

    // Throughput: about 2 MB of output through PTY → host → bridge → parser.
    let lastByteAt = 0; const lastTap = (bytes, now) => { lastByteAt = now; }; outputTaps.add(lastTap);
    const b0 = stats.bytes, t0 = performance.now();
    step('throughput'); const tpOk = await marker('OKK_TP_END', 'seq 1 300000', 60000);
    await waitFor(() => stats.parsedAt > t0, 5000);
    const secs = (stats.parsedAt - t0) / 1000;
    check('throughput', { ok: tpOk, mb: +((stats.bytes - b0) / 1048576).toFixed(2), seconds: +secs.toFixed(3),
                            mb_per_s: +(((stats.bytes - b0) / 1048576) / secs).toFixed(2), seconds_until_last_byte_arrived: +((lastByteAt - t0) / 1000).toFixed(3) });
    outputTaps.delete(lastTap);
    send('clear\r'); await sleep(300);

    // Keystroke round trip: interface → host → PTY → shell echo → host → interface (no render).
    const samples = [];
    for (let i = 0; i < 40; i++) {
      const got = new Promise((resolve) => {
        const tap = (bytes, now) => { if (bytes.includes(0x7a)) { outputTaps.delete(tap); resolve(now); } };
        outputTaps.add(tap);
        setTimeout(() => { outputTaps.delete(tap); resolve(null); }, 1000);
      });
      const t = performance.now();
      send('z');
      const at = await got;
      if (at) samples.push(at - t);
      send('\x7f');
      await sleep(30);
    }
    const stat = (arr) => { const a = [...arr].sort((x, y) => x - y); const q = (p) => a.length ? +a[Math.min(a.length - 1, Math.floor(p * a.length))].toFixed(2) : null; return { n: a.length, p50: q(0.5), p95: q(0.95), max: q(1) }; };
    check('keystroke_echo_ms_zsh', { ...stat(samples), note: 'zsh line editor echo; includes the person\'s zsh plugins' });

    // Same measurement against the tty driver's own echo (cat), which isolates Okkutsu's pipeline.
    step('latency tty');
    send('cat\r'); await sleep(400);
    const tty = [];
    for (let i = 0; i < 40; i++) {
      const got = new Promise((resolve) => {
        const tap = (bytes, now) => { if (bytes.includes(0x7a)) { outputTaps.delete(tap); resolve(now); } };
        outputTaps.add(tap);
        setTimeout(() => { outputTaps.delete(tap); resolve(null); }, 1000);
      });
      const t = performance.now();
      send('z');
      const at = await got;
      if (at) tty.push(at - t);
      await sleep(20);
    }
    send('\x03'); await sleep(300);
    check('keystroke_echo_ms_tty', { ...stat(tty), note: 'tty driver echo under cat; Okkutsu pipeline only, excluding render' });

    // Real agents. No prompt is sent, so no model is called. Each is quit with Ctrl-C.
    for (const [name, cmd, pattern] of [
      ['claude', 'claude', /claude code|trust|welcome|claude/i],
      ['codex', 'codex', /codex|openai|trust|sign in/i],
    ]) {
      if (!R.checks.agents_on_login_path.includes(`${name}-yes`)) { check(`agent_${name}`, 'not on PATH'); continue; }
      if (name === 'claude') { native({ type: 'stage-neutral' }); await sleep(3000); } // media playing for Smart Focus
      const syncBefore = stats.sync2026On, evBefore = R.events.length;
      send('clear\r'); await sleep(300);
      send(cmd + '\r');
      step('agent ' + name); const rendered = await waitFor(() => pattern.test(viewport()) && viewport().split('\n').length > 3, 15000);
      await sleep(2500);
      const screen = viewport();
      native({ type: 'snapshot', name: `ui-agent-${name}.png` });
      await sleep(500);
      // Quit with Ctrl-C only, checking the foreground process each time. Never type text.
      let quitPresses = 0;
      for (; quitPresses < 6 && !(await shellInFront()); quitPresses++) { send('\x03'); await sleep(450); }
      if (!(await shellInFront())) { await native({ type: 'terminate-foreground', id: sessionId }); await sleep(800); }
      const back = await marker(`OKK_BACK_${name}`, '', 8000);
      check(`agent_${name}`, {
        rendered, returned_to_shell: back, ctrl_c_presses: quitPresses, sync_frames: stats.sync2026On - syncBefore,
        signals: R.events.slice(evBefore), screen_excerpt: screen.split('\n').slice(0, 30).join('\n'),
      });

    }

    // Exit
    const exited = new Promise((resolve) => { okk.onExit = resolve; setTimeout(() => resolve('timeout'), 6000); });
    if (!(await shellInFront())) { await native({ type: 'terminate-foreground', id: sessionId }); await sleep(800); }
    if (await shellInFront()) send('exit\r'); else native({ type: 'hangup', id: sessionId });
    step('exit'); check('exit_code', await exited);
  } catch (e) {
    R.error = String(e && e.stack || e);
  }
  R.stats = { bytes: stats.bytes, chunks: stats.chunks };
  native({ type: 'terminal-results', ...R });
}
