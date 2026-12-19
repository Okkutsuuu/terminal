// Drives the interface in a headless browser against the stand-in host and checks the parts that
// need a real page: the Launchpad's orbit, output acknowledgements, paste, and taking running
// sessions up again after an interface restart.
//
//   node web/test/harness/check.mjs [--shots <folder>]
//
// Needs Playwright with a Chromium. Without it the checks are skipped, not failed: on a Mac the
// app's own self-test covers the same ground in WebKit, and only that counts as a macOS result.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { serve } from './serve.mjs';

let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch (e) {
  console.log('skipped: Playwright is not installed here');
  process.exit(0);
}
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shots) fs.mkdirSync(shots, { recursive: true });

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || detail === undefined ? '' : '  ' + JSON.stringify(detail)}`); };
const { server, url } = await serve();
const browser = await chromium.launch();
const errors = [];

async function open(host = {}, size = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e.message)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript((h) => sessionStorage.setItem('okk-host', JSON.stringify(h)), host);
  await page.goto(url);
  await page.waitForFunction(() => window.okk && window.__host && window.__host.log.some((m) => m.type === 'ui-state'), null, { timeout: 15000 });
  return page;
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, name + '.png') }); };
const text = (page, id) => page.evaluate(async (id) => {
  const { sessions } = await import('/js/main.js');
  const b = sessions.get(id).view.term.buffer.active;
  let t = '';
  for (let i = 0; i < b.length; i++) { const l = b.getLine(i); if (l) t += l.translateToString(true) + '\n'; }
  return t;
}, id);

try {
  // ---------- the Launchpad and its orbit ----------
  let page = await open({ agents: [{ id: 'claude', name: 'Claude Code', path: '/x/claude', canResume: true }, { id: 'grok', name: 'Grok Build', path: '/x/grok', canResume: true }] });
  const orbit = () => page.evaluate(() => {
    const c = document.querySelector('.launchpad canvas.orbit');
    if (!c) return null;
    const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let ink = 0, sum = 0;
    for (let i = 3; i < px.length; i += 4) { if (px[i] > 40) ink++; sum = (sum + px[i] * (i % 9973)) % 1000000007; }
    return { ink, sum, w: c.width, h: c.height };
  });
  // What the orbit is doing: drawings so far, how many of them were with the display, and what holds it.
  const view = () => page.evaluate(async () => {
    const { orbit } = await import('/js/launchpad.js');
    return { steps: orbit.steps, quick: orbit.quick, lively: orbit.lively, felt: orbit.ptr.s, held: orbit.at.s, holding: orbit.at.on, ripple: !!orbit.rip, cost: orbit.cost };
  });
  const over = async (ms) => { const a = await view(); await page.waitForTimeout(ms); const b = await view(); return { steps: b.steps - a.steps, quick: b.quick - a.quick }; };
  check('the Launchpad arrives and can be used meanwhile', await page.evaluate(() => { const lp = document.querySelector('.launchpad'); return lp.classList.contains('arriving') && !lp.inert && getComputedStyle(lp).pointerEvents !== 'none'; }));
  // The orbit opens out as the Launchpad comes; a second and a bit later all of it is there.
  await page.waitForTimeout(1200);
  const o1 = await orbit();
  check('launchpad shows the orbit on a canvas', o1 && o1.ink > 2000, o1);
  check('the canvas covers the orbit and not the window', o1 && o1.w * o1.h < 1440 * 900 * 0.45, o1);
  check('one pill per agent, Grok Build among them', (await page.locator('.launchpad .sat').allTextContents()).join('|') === 'Claude Code|Grok Build');
  const alone = await over(1000);
  check('left alone the orbit is drawn ten times a second, never with the display', alone.steps >= 8 && alone.steps <= 12 && alone.quick === 0, alone);
  const o2 = await orbit();
  check('the orbit moves', o1 && o2 && o1.sum !== o2.sum);
  await shot(page, 'launchpad');

  // The pointer: the dashes give way, drawn with the display while they do, and calm again after.
  await page.mouse.move(1000, 520);
  const felt0 = await view();
  for (let i = 0; i < 12; i++) { await page.mouse.move(1000 + i * 9, 520 + i * 5); await page.waitForTimeout(30); }
  const felt1 = await view();
  check('the dashes give way to the pointer, drawn with the display', felt1.felt > 0.5 && felt1.quick - felt0.quick >= 10, { felt: felt1.felt, quick: felt1.quick - felt0.quick });
  await shot(page, 'launchpad-pointer');
  await page.waitForTimeout(3400);
  const rested = await view(), afterRest = await over(1000);
  check('a resting pointer lets the dashes close in and the orbit go calm', rested.felt === 0 && !rested.lively && afterRest.quick === 0 && afterRest.steps <= 12, { rested, afterRest });
  // An agent: the dashes gather at its pill, and the pointer on it pushes nothing.
  await page.hover('.launchpad .sat >> nth=0');
  await page.waitForTimeout(900);
  const held = await view();
  check('the dashes gather at the agent under the pointer', held.holding && held.held > 0.9 && held.felt < 0.05, held);
  await shot(page, 'launchpad-agent');
  await page.click('.launchpad .sat >> nth=0');
  const picked = await view();
  check('picking an agent sends a ripple and opens its menu', picked.ripple && await page.evaluate(() => !!document.querySelector('.menu')), picked);
  await page.keyboard.press('Escape');
  // The pill has the keyboard now, so it keeps the dashes until the keyboard moves on too.
  await page.mouse.move(300, 700);
  await page.evaluate(() => document.activeElement.blur());
  await page.waitForTimeout(1500);
  const let_go = await view();
  check('the dashes let go when the pointer and the keyboard leave the agent', !let_go.holding && let_go.held === 0 && !let_go.ripple && !let_go.lively, let_go);
  check('a drawing of the orbit costs little', let_go.cost < 6, let_go.cost);

  await page.evaluate(() => window.okk.window({ active: false, fullscreen: false, visible: true }));
  await page.waitForTimeout(150);
  const o3 = await orbit();
  await page.waitForTimeout(450);
  const o4 = await orbit();
  check('the orbit stands still when the window is not in front', o3 && o4 && o3.sum === o4.sum);
  await page.evaluate(() => window.okk.window({ active: true, fullscreen: false, visible: true }));
  await page.evaluate(() => window.okk.a11y({ reduceMotion: true, increaseContrast: false, reduceTransparency: false, voiceOver: false }));
  await page.evaluate(() => window.okk.window({ active: true, fullscreen: false, visible: true }));
  await page.waitForTimeout(150);
  const o5 = await orbit();
  const still0 = await view();
  await page.mouse.move(1000, 520);
  await page.mouse.move(1040, 540);
  await page.hover('.launchpad .sat >> nth=1');
  await page.waitForTimeout(450);
  const o6 = await orbit(), still1 = await view();
  check('the orbit stands still under reduced motion', o5 && o6 && o5.sum === o6.sum && o5.ink > 2000);
  check('under reduced motion the pointer and the agents move nothing', still1.steps === still0.steps && still1.felt === 0 && still1.held === 0 && await page.evaluate(() => !document.querySelector('.launchpad.arriving, .sat.pop')), { still0, still1 });
  await page.mouse.move(300, 700);
  // Low Power Mode: the orbit keeps turning at its calm pace and answers nothing.
  await page.evaluate(() => window.okk.a11y({ reduceMotion: false, increaseContrast: false, reduceTransparency: false, voiceOver: false, lowPower: true }));
  await page.waitForTimeout(150);
  await page.mouse.move(1000, 520);
  for (let i = 0; i < 8; i++) { await page.mouse.move(1000 + i * 9, 520 + i * 5); await page.waitForTimeout(30); }
  await page.hover('.launchpad .sat >> nth=0');
  const saving = await view(), savingOver = await over(1000);
  check('in Low Power Mode the orbit turns at its calm pace and answers nothing', saving.felt === 0 && saving.held === 0 && !saving.lively && savingOver.quick === 0 && savingOver.steps >= 8 && savingOver.steps <= 12, { saving, savingOver });
  await page.mouse.move(300, 700);
  await page.evaluate(() => window.okk.a11y({ reduceMotion: false, increaseContrast: false, reduceTransparency: false, voiceOver: false, lowPower: false }));

  // ---------- the Launchpad's composer: an agent started with what the person typed (D-055) ----------
  {
    const twoAgents = [{ id: 'claude', name: 'Claude Code', path: '/x/claude', canResume: true }, { id: 'opencode', name: 'OpenCode', path: '/x/opencode', canResume: false }];
    const recents = [{ name: 'api', path: '/Users/you/api', openedAt: Date.now() - 3600e3 }];
    const p2 = await open({ agents: twoAgents, recents, files: ['/Users/you/api/src/retry.ts', '/Users/you/api/notes.txt'] });
    const spawns = () => p2.evaluate(() => window.__host.log.filter((m) => m.type === 'spawn').map((m) => ({ agent: m.agent || null, cwd: m.cwd, ask: m.ask === undefined ? null : m.ask, handoff: m.handoff === undefined ? null : m.handoff })));
    const note = () => p2.locator('.lp-ask .lpa-note').textContent();
    const startOff = () => p2.evaluate(() => document.querySelector('.lp-ask .lpa-send').disabled);
    await p2.waitForSelector('.lp-ask textarea');
    const row = await p2.evaluate(() => ({ chips: [...document.querySelectorAll('.lp-ask .lpa-chip')].map((b) => b.textContent.trim()), send: document.querySelector('.lp-ask .lpa-send').disabled, label: document.querySelector('.lp-ask textarea').getAttribute('aria-label') }));
    check('the composer names the agent and the folder it would start, and waits for words', row.chips.join('|') === 'Claude Code|inapi' && row.send === true && !!row.label, row);
    // Any key that types, anywhere on the page, goes to the composer.
    await p2.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
    await p2.keyboard.type('f');
    check('a key that types goes to the composer wherever the keyboard was', await p2.evaluate(() => document.activeElement === document.querySelector('.lp-ask textarea') && document.activeElement.value === 'f'));
    // Words an agent would read as one of its options are refused here, before anything starts.
    await p2.fill('.lp-ask textarea', '--dangerously-skip-permissions');
    await p2.keyboard.press('Enter');
    await p2.waitForTimeout(150);
    check('words that start with a dash start nothing, and the composer says why', /cannot start with a dash/.test(await note()) && await startOff() && (await spawns()).length === 0 && await p2.evaluate(() => !!document.querySelector('.launchpad')), { note: await note(), spawns: await spawns() });
    // An agent with no place for a first message is not started with one.
    await p2.fill('.lp-ask textarea', 'fix the build');
    await p2.click('.lp-ask .lpa-chip >> nth=0');
    await p2.waitForSelector('.menu');
    const offered = await p2.evaluate(() => [...document.querySelectorAll('.menu .mrow, .menu .row')].map((r) => ({ t: r.textContent, off: r.disabled || r.getAttribute('aria-disabled') === 'true' })));
    check('the agent menu marks an agent that takes no first message', offered.some((r) => /OpenCode/.test(r.t) && /Takes no first message/.test(r.t) && r.off) && offered.some((r) => /Claude Code/.test(r.t) && !r.off), offered);
    await p2.keyboard.press('Escape');
    await p2.waitForFunction(() => !document.querySelector('.menu'), null, { timeout: 2000 }).catch(() => null);
    // Attached files are named after the words, one path a line; shift-return is a new line.
    await p2.click('.lp-ask .lpa-btn');
    await p2.waitForSelector('.lp-ask .lpa-file');
    const chips = await p2.locator('.lp-ask .lpa-file').allTextContents();
    check('attached files are shown by name', chips.map((c) => c.trim()).join('|') === 'retry.ts|notes.txt', chips);
    await p2.focus('.lp-ask textarea');
    await p2.keyboard.press('End');
    await p2.keyboard.press('Shift+Enter');
    await p2.keyboard.type('then run the tests');
    check('shift-return is a new line and starts nothing', (await p2.inputValue('.lp-ask textarea')) === 'fix the build\nthen run the tests' && (await spawns()).length === 0);
    await p2.keyboard.press('Enter');
    await p2.waitForFunction(() => window.__host.log.some((m) => m.type === 'spawn'), null, { timeout: 4000 }).catch(() => null);
    await p2.waitForFunction(() => !document.querySelector('.launchpad:not(.leaving)'), null, { timeout: 4000 }).catch(() => null);
    const started = await spawns();
    check('return starts the chosen agent in the chosen folder with the words and the files named', started.length === 1 && started[0].agent === 'claude' && started[0].cwd === '/Users/you/api'
      && started[0].ask === 'fix the build\nthen run the tests\n\n/Users/you/api/src/retry.ts\n/Users/you/api/notes.txt' && started[0].handoff === null, started);
    const given = await p2.evaluate(() => Object.values(window.__host.sessions).filter((x) => x.agent).map((x) => ({ prompt: x.prompt, asked: x.asked })));
    check('the host gave the agent those words as its first message', given.length === 1 && given[0].asked === true && given[0].prompt === started[0].ask, given);
    check('nothing was typed into the terminal for it', await p2.evaluate(() => !window.__host.log.some((m) => m.type === 'input' && /fix the build/.test(m.data || ''))));
    // Back on the Launchpad the composer is empty: what was sent is gone from it.
    await p2.evaluate(() => window.okk.command('workspace.launchpad'));
    await p2.waitForSelector('.launchpad:not(.leaving) .lp-ask textarea');
    check('what was sent is gone from the composer', (await p2.inputValue('.lp-ask textarea')) === '' && (await p2.locator('.lp-ask .lpa-file').count()) === 0);
    // Return on nothing typed starts no agent: it does what the board's first row does.
    const before = (await spawns()).length;
    await p2.focus('.lp-ask textarea');
    await p2.keyboard.press('Enter');
    await p2.waitForTimeout(300);
    check('return on nothing typed starts no agent with a message', (await spawns()).slice(before).every((x) => x.ask === null), (await spawns()).slice(before));
    await p2.context().close();
  }

  // ---------- a session: output is drawn and acknowledged ----------
  await page.evaluate(() => window.okk.command('workspace.new'));
  await page.waitForFunction(() => window.__host.acked[1] > 0, null, { timeout: 8000 });
  // The Launchpad fades above the workspace, which already has the keys; then it is gone.
  check('the workspace has the keys while the Launchpad fades', await page.evaluate(() => {
    const lp = document.querySelector('.launchpad');
    return (!lp || (lp.classList.contains('leaving') && lp.inert)) && !!document.activeElement.closest('.sheet');
  }));
  await page.waitForTimeout(300);
  check('leaving the Launchpad removes the orbit', await page.evaluate(() => !document.querySelector('canvas.orbit') && !document.querySelector('.launchpad')));
  await page.evaluate(() => window.__host.output(1, 'héllo wörld ✓\r\n'));
  await page.waitForFunction(() => window.__host.acked[1] === window.__host.sent[1], null, { timeout: 5000 });
  check('output is drawn', (await text(page, 1)).includes('héllo wörld ✓'));
  check('every byte drawn is acknowledged, counted in bytes', await page.evaluate(() => window.__host.acked[1] === window.__host.sent[1]));
  // Back to the Launchpad and straight out again, before it has finished arriving: nothing is left over.
  await page.evaluate(() => window.okk.command('workspace.launchpad'));
  await page.waitForTimeout(60);
  const lpBack = await page.evaluate(() => ({ lp: document.querySelectorAll('.launchpad').length, arriving: !!document.querySelector('.launchpad.arriving'), pops: document.querySelectorAll('.sat.pop').length }));
  await page.evaluate(async () => { const { switchWorkspace } = await import('/js/main.js'); switchWorkspace(0); });
  await page.waitForTimeout(40);
  await page.evaluate(() => window.okk.command('workspace.launchpad'));
  await page.waitForTimeout(40);
  const twice = await page.evaluate(() => document.querySelectorAll('.launchpad').length);
  await page.evaluate(async () => { const { switchWorkspace } = await import('/js/main.js'); switchWorkspace(0); });
  await page.waitForTimeout(350);
  check('coming and going quickly leaves one Launchpad, then none', lpBack.lp === 1 && lpBack.arriving && lpBack.pops === 2 && twice === 1 && await page.evaluate(() => document.querySelectorAll('.launchpad, canvas.orbit').length === 0), { lpBack, twice });
  // A window too narrow for the orbit, then reduced motion: the Launchpad still leaves as a cut.
  await page.evaluate(() => window.okk.command('workspace.launchpad'));
  await page.waitForTimeout(250);
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.waitForTimeout(120);
  await page.evaluate(() => window.okk.a11y({ reduceMotion: true, increaseContrast: false, reduceTransparency: false, voiceOver: false }));
  await page.waitForTimeout(60);
  const narrow = await page.evaluate(() => ({ lp: !!document.querySelector('.launchpad'), orbit: !!document.querySelector('canvas.orbit') }));
  await page.evaluate(async () => { const { switchWorkspace } = await import('/js/main.js'); switchWorkspace(0); });
  await page.waitForTimeout(40);
  check('a narrow Launchpad under reduced motion leaves as a cut', narrow.lp && !narrow.orbit && await page.evaluate(() => !document.querySelector('.launchpad')), narrow);
  await page.evaluate(() => window.okk.a11y({ reduceMotion: false, increaseContrast: false, reduceTransparency: false, voiceOver: false }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(120);

  // A flood: 4 MB in 64 KB pieces. All of it is acknowledged, in far fewer messages than pieces.
  const flood = await page.evaluate(async () => {
    const H = window.__host, before = H.log.filter((m) => m.type === 'ack').length;
    const piece = ('x'.repeat(98) + '\r\n').repeat(655), n = 64;
    for (let i = 0; i < n; i++) { H.output(1, piece); if (i % 8 === 7) await new Promise((r) => setTimeout(r, 0)); }
    const t0 = performance.now();
    while (H.acked[1] !== H.sent[1] && performance.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 20));
    return { acked: H.acked[1], sent: H.sent[1], messages: H.log.filter((m) => m.type === 'ack').length - before, pieces: n };
  });
  check('a flood is acknowledged in full', flood.acked === flood.sent, flood);
  check('acknowledgements are batched', flood.messages <= flood.pieces, flood);

  // Output for a session that is closed here is acknowledged without being drawn.
  const late = await page.evaluate(async () => {
    const H = window.__host;
    window.okk.command('session.newShell');
    await new Promise((r) => setTimeout(r, 300));
    const { sessions } = await import('/js/main.js');
    const id = Math.max(...sessions.keys());
    window.okk.exit(id, 0);
    H.output(id, 'too late\r\n');
    await new Promise((r) => setTimeout(r, 100));
    return { acked: H.acked[id], sent: H.sent[id], open: sessions.has(id) };
  });
  check('late output for a closed session is acknowledged and dropped', !late.open && late.acked === late.sent, late);

  // ---------- paste ----------
  const paste = async (bracketed) => page.evaluate(async (bracketed) => {
    const H = window.__host;
    H.echo = false;
    H.output(1, bracketed ? '\x1b[?2004h' : '\x1b[?2004l');
    await new Promise((r) => setTimeout(r, 150));
    const before = H.log.length;
    window.okk.edit('paste', 'safe\x1b[201~typed\n');
    await new Promise((r) => setTimeout(r, 150));
    return H.log.slice(before).filter((m) => m.type === 'input').map((m) => m.data).join('');
  }, bracketed);
  const pb = await paste(true);
  check('a paste cannot end itself early', pb === '\x1b[200~safetyped\r\x1b[201~', JSON.stringify(pb));
  const pp = await paste(false);
  check('outside bracketed paste the text is typed as it is', pp === 'safe\x1b[201~typed\r', JSON.stringify(pp));
  const viaEvent = await page.evaluate(async () => {
    const H = window.__host;
    H.output(1, '\x1b[?2004h');
    await new Promise((r) => setTimeout(r, 150));
    const before = H.log.length;
    const dt = new DataTransfer();
    dt.setData('text/plain', 'a\x1b[201~b');
    document.querySelector('.xterm-helper-textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 150));
    return H.log.slice(before).filter((m) => m.type === 'input').map((m) => m.data).join('');
  });
  check('a paste the page starts itself goes the same way', viaEvent === '\x1b[200~ab\x1b[201~', JSON.stringify(viaEvent));
  await shot(page, 'workspace');

  // ---------- a tab's own name ----------
  const tabText = () => page.locator('.bar .tab.focused > span').first().textContent();
  const nameWas = await tabText();
  await page.dblclick('.bar .tab.focused');
  await page.waitForSelector('.dialog input', { timeout: 3000 }).catch(() => null);
  check('a double click on a tab asks for its name', await page.evaluate(() => { const i = document.querySelector('.dialog input'); return !!i && i.getAttribute('aria-label') === 'Rename session' && document.activeElement === i; }));
  await page.fill('.dialog input', '  api   server <img src=x onerror=boom()> ');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.querySelector('.dialog'), null, { timeout: 3000 }).catch(() => null);
  const named = await page.evaluate(() => ({ tab: document.querySelector('.bar .tab.focused > span').textContent, label: document.querySelector('.bar .tab.focused').getAttribute('aria-label'), drawn: !!document.querySelector('.bar img') }));
  check('the tab shows the name the person gave it, as text', named.tab === 'api server <img src=x onerror=boom()>' && named.label.startsWith(named.tab) && !named.drawn, named);
  await page.waitForFunction(() => window.__host.log.some((m) => m.type === 'workspaces' && /api server/.test(m.json)), null, { timeout: 3000 }).catch(() => null);
  const keptName = await page.evaluate(() => { const m = window.__host.log.filter((x) => x.type === 'workspaces').pop(); return m ? JSON.parse(m.json).workspaces.flatMap((w) => w.sessions).filter((x) => x.title) : []; });
  check('the name is kept with the session, and no other session has one', keptName.length === 1 && keptName[0].title === named.tab, keptName);
  await page.evaluate(() => window.okk.command('session.rename'));
  await page.waitForSelector('.dialog input', { timeout: 3000 }).catch(() => null);
  check('renaming again starts from the name it has', (await page.inputValue('.dialog input').catch(() => null)) === named.tab);
  await page.fill('.dialog input', ' ');
  await page.click('.dialog .pill.primary');
  await page.waitForFunction(() => !document.querySelector('.dialog'), null, { timeout: 3000 }).catch(() => null);
  check('an empty name gives the tab back to what runs in it', (await tabText()) === nameWas && !!nameWas, { nameWas, now: await tabText() });

  // ---------- VoiceOver ----------
  const sr = await page.evaluate(async () => {
    const { sessions } = await import('/js/main.js');
    const t = sessions.get(1).view.term;
    const off = t.options.screenReaderMode;
    window.okk.a11y({ reduceMotion: false, increaseContrast: false, reduceTransparency: false, voiceOver: true });
    return { off, on: t.options.screenReaderMode };
  });
  check('the screen copy for VoiceOver is kept only while VoiceOver is on', sr.off === false && sr.on === true, sr);
  await page.context().close();

  // ---------- the interface starts over while sessions keep running ----------
  const saved = { current: 0, workspaces: [{ root: '/Users/you/api', name: 'api', focused: 6,
    tree: { t: 'split', dir: 'row', ratio: 0.5, a: { t: 'leaf', id: 5 }, b: { t: 'leaf', id: 6 } },
    sessions: [{ id: 5, agent: 'claude' }, { id: 6, agent: null }, { id: 7, agent: null }] }], stage: { visible: false, url: '' } };
  const presence = { state: 'working', notice: false, reason: '', cause: '', agent: 'Claude Code', reporting: true };
  const idle = { state: 'idle', notice: false, reason: '', cause: '', agent: '', reporting: false };
  page = await open({
    launch: 'restore', workspaces: JSON.stringify(saved),
    live: [{ id: 5, shell: 'zsh', agent: 'claude', cols: 100, rows: 30, presence, program: 'Claude Code' },
      { id: 6, shell: 'zsh', cols: 60, rows: 20, presence: idle }, { id: 9, shell: 'zsh', cols: 132, rows: 43, presence: idle }],
    replay: { 5: '\x1b[?2004hclaude was here\r\n', 6: 'shell six\r\n% ', 9: 'orphan nine\r\n% ' },
  });
  await page.waitForFunction(() => window.__host.log.filter((m) => m.type === 'attach').length === 3, null, { timeout: 8000 });
  await page.waitForTimeout(300);
  const back = await page.evaluate(async () => {
    const { sessions, S } = await import('/js/main.js');
    const H = window.__host, w = S.workspaces[0];
    const s5 = sessions.get(5), s9 = sessions.get(9);
    return {
      spawned: H.log.filter((m) => m.type === 'spawn').length, ids: [...sessions.keys()].sort(), tabs: w.ids, tree: w.tree, focused: w.focused,
      workspaces: S.workspaces.length, screen: S.screen, agent5: s5.agent, presence5: s5.presence.state, program5: s5.program,
      bracketed5: s5.view.term.modes.bracketedPasteMode, grid9: [s9.view.term.cols, s9.view.term.rows],
      attach: H.log.filter((m) => m.type === 'attach').map((m) => m.id).sort(),
    };
  });
  check('nothing is started again', back.spawned === 0, back.spawned);
  check('the running sessions are taken up, and only those', JSON.stringify(back.ids) === '[5,6,9]', back.ids);
  check('the layout comes back around them', back.screen === 'workspace' && back.workspaces === 1 && back.tree.t === 'split' && back.focused === 6, back);
  check('a running session the layout did not know becomes a tab', back.tabs.includes(9), back.tabs);
  check('each session is asked for its recent output once', JSON.stringify(back.attach) === '[5,6,9]', back.attach);
  check('the agent session keeps its agent, state and program', back.agent5 === 'claude' && back.presence5 === 'working' && back.program5 === 'Claude Code', back);
  check('replayed modes are in force', back.bracketed5 === true);
  check('a hidden session keeps the grid its program is drawing for', back.grid9[0] === 132 && back.grid9[1] === 43, back.grid9);
  check('replayed output is on screen', (await text(page, 5)).includes('claude was here') && (await text(page, 6)).includes('shell six') && (await text(page, 9)).includes('orphan nine'));
  await page.evaluate(() => window.__host.output(5, 'and carries on\r\n'));
  await page.waitForFunction(() => window.__host.acked[5] === window.__host.sent[5], null, { timeout: 5000 });
  check('new output follows the replay', /claude was here\s+and carries on/.test(await text(page, 5)));
  await shot(page, 'after-restart');
  await page.context().close();

  // With nothing saved at all, running sessions still come back.
  page = await open({ launch: 'restore', workspaces: null, live: [{ id: 3, shell: 'zsh', cols: 90, rows: 25, presence: idle }], replay: { 3: 'still here\r\n' } });
  await page.waitForFunction(() => window.__host.log.some((m) => m.type === 'attach'), null, { timeout: 8000 });
  await page.waitForTimeout(200);
  check('running sessions come back even with no saved layout', (await text(page, 3)).includes('still here'));
  await page.context().close();

  // An ordinary restore (the app was quit and started again) still starts shells.
  page = await open({ launch: 'restore', workspaces: JSON.stringify(saved), live: [] });
  await page.waitForFunction(() => window.__host.log.filter((m) => m.type === 'spawn').length === 3, null, { timeout: 8000 });
  check('an ordinary restore starts a shell per saved session', await page.evaluate(() => window.__host.log.filter((m) => m.type === 'attach').length === 0));
  await page.context().close();

  // ---------- the Switch ----------
  const caps = (level) => Object.fromEntries(['authentication', 'accountSelection', 'models', 'reasoning', 'sessionCreate', 'sessionRestore', 'modelSwitch', 'agentSwitch',
    'permissions', 'attachments', 'streaming', 'lifecycle', 'usage', 'cancel', 'recovery'].map((k) => [k, [level, level === 'yes' ? '' : 'Only in its own terminal interface']]));
  const agentsAll = [
    { id: 'claude', name: 'Claude Code', vendor: 'Anthropic', installed: true, impostor: false, probed: true, version: '2.1.346', checkedWith: '2.1.346', signedIn: true,
      billing: 'subscription', account: 'Claude Max', env: [], modelsFromAgent: false, modelsNote: 'Claude Code takes these short names, or a full model name.',
      models: [{ id: 'fable', name: 'Fable' }, { id: 'opus', name: 'Opus' }, { id: 'sonnet', name: 'Sonnet' }, { id: 'haiku', name: 'Haiku' }], efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
      canResume: true, unified: false, unifiedWhy: 'Anthropic allows subscription use only in Claude Code itself.', canSignIn: true,
      capabilities: { native: caps('yes'), unified: caps('no') }, native: { model: true, effort: true, prompt: true, session: true } },
    { id: 'codex', name: 'Codex', vendor: 'OpenAI', installed: true, impostor: false, probed: true, version: '0.177.1', checkedWith: '0.177.1', signedIn: false,
      billing: 'unknown', account: '', env: [], models: [], modelsFromAgent: false, modelsNote: '', efforts: [], canResume: true, unified: false,
      unifiedWhy: 'OpenAI does not allow its sign-in to be used this way.', canSignIn: true, capabilities: { native: caps('yes') }, native: { model: true, effort: true } },
    { id: 'grok', name: 'Grok Build', vendor: 'xAI', installed: true, impostor: false, probed: true, version: '2.0.21', checkedWith: '2.0.21', signedIn: true,
      billing: 'api', account: '', env: ['XAI_API_KEY'], modelsFromAgent: true, modelsNote: '',
      models: [{ id: 'm-large', name: 'Model Large', isDefault: true }, { id: 'm-small', name: 'Model Small', efforts: ['low'] }], efforts: ['low', 'high'],
      canResume: true, unified: true, unifiedWhy: '', canSignIn: true, capabilities: { native: caps('yes'), unified: caps('yes') }, native: { model: true, effort: true, prompt: true } },
    { id: 'opencode', name: 'OpenCode', vendor: 'OpenCode', installed: false, impostor: false, probed: true, version: '', checkedWith: '', billing: 'unknown', account: '', env: [],
      models: [], modelsFromAgent: false, modelsNote: '', efforts: [], canResume: false, unified: false, unifiedWhy: 'Not checked on a Mac yet.', canSignIn: false, capabilities: {}, native: {} },
  ];
  const found = agentsAll.filter((a) => a.installed).map((a) => ({ id: a.id, name: a.name, path: '/x/' + a.id, canResume: a.canResume }));
  const logged = (page, type) => page.evaluate((type) => window.__host.log.filter((m) => m.type === type), type);
  const clickText = (page, sel, text) => page.evaluate(([sel, text]) => { const b = [...document.querySelectorAll(sel)].find((e) => e.textContent.trim().startsWith(text)); if (b) b.click(); return !!b; }, [sel, text]);
  const tick = (page, ms = 120) => page.waitForTimeout(ms);
  const talk = (page) => page.evaluate(async () => {
    const { focused } = await import('/js/main.js');
    const s = focused();
    if (!s || s.kind !== 'unified') return null;
    const all = (sel) => [...s.view.col.querySelectorAll(sel)].map((e) => e.textContent);
    return { id: s.id, phase: s.view.state.phase, agent: all('.item.agent'), user: all('.item.user'), notes: all('.item.notice'), tools: all('.item.tool'),
      asks: all('.item.permission'), status: s.view.status.textContent, options: s.view.optionsBtn.textContent, disabled: s.view.input.disabled };
  });

  page = await open({ agents: found, agentsAll });
  await page.evaluate(() => window.okk.command('workspace.openPath', { path: '/Users/you/api' }));
  await page.waitForFunction(() => window.__host.acked[1] > 0, null, { timeout: 8000 });
  await page.evaluate(() => window.okk.command('switch.open'));
  await page.waitForSelector('.switch-panel');
  check('the Switch lists every known agent, found or not', (await page.locator('.switch-panel nav .n').allTextContents()).join('|') === 'Claude Code|Codex|Grok Build|OpenCode');
  const head = () => page.locator('.sw-head').textContent();
  check('it starts on the first agent found and says who pays', /Claude Code/.test(await head()) && /Signed in/.test(await head()) && /Subscription\. Claude Max/.test(await head()), await head());
  const modes = () => page.evaluate(() => [...document.querySelectorAll('.switch-panel .modes button')].map((b) => [b.textContent, b.disabled, b.getAttribute('aria-checked')]));
  check('Unified Mode is not offered where the provider does not allow it, and says why',
    JSON.stringify(await modes()) === '[["Native",false,"true"],["Unified",true,"false"]]' && /Anthropic allows subscription use only/.test(await page.locator('.switch-panel .sw-scroll').textContent()), await modes());
  await tick(page, 260);
  await shot(page, 'switch-claude');
  // Search, pick with return, start with return.
  await page.locator('.switch-panel .field input').fill('son');
  await tick(page);
  // Claude Code takes any model name, so what was typed is offered as a name too, after the match.
  check('model search narrows the list', (await page.locator('.switch-panel .mrow .label').allTextContents()).join('|') === 'Sonnet|Use the name “son”');
  await page.keyboard.press('Enter');
  await tick(page);
  check('return picks the best match first', await page.evaluate(() => (document.querySelector('.switch-panel .mrow.sel .label') || {}).textContent) === 'Sonnet' && (await logged(page, 'spawn')).length === 1);
  await clickText(page, '.switch-panel .efforts button', 'Extra high');
  await page.locator('.switch-panel .field input').fill('claude-opus-9-preview');
  await tick(page);
  check('a full model name can be typed where the agent takes one', (await page.locator('.switch-panel .mrow .label').allTextContents()).some((t) => t.includes('Use the name “claude-opus-9-preview”')));
  await page.locator('.switch-panel .field input').fill('; rm -rf');
  await tick(page);
  check('a typed name that could be a command is not offered', (await page.locator('.switch-panel .mrow').count()) === 0);
  await page.locator('.switch-panel .field input').fill('');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__host.log.filter((m) => m.type === 'spawn').length === 2, null, { timeout: 5000 });
  const native = (await logged(page, 'spawn'))[1];
  check('Native Mode starts the agent with the chosen model and level', native.agent === 'claude' && native.model === 'sonnet' && native.effort === 'xhigh' && native.cwd === '/Users/you/api', native);
  check('the choice is remembered', JSON.stringify((await logged(page, 'switch.used'))[0]) === JSON.stringify({ type: 'switch.used', agent: 'claude', mode: 'native', model: 'sonnet', effort: 'xhigh' }));

  // Another agent, by keyboard; an API-billed one says so on the button.
  await page.evaluate(() => window.okk.command('switch.open'));
  await page.waitForSelector('.switch-panel');
  check('the Switch opens on the last choice for the agent in front', await page.evaluate(() => (document.querySelector('.switch-panel .mrow.sel .label') || {}).textContent) === 'Sonnet');
  await page.keyboard.press('Alt+ArrowDown');
  await tick(page);
  check('option-down moves to the next agent, which is not signed in', /Codex/.test(await head()) && /Not signed in/.test(await head()), await head());
  await clickText(page, '.sw-actions .small-btn', 'Sign in with Codex');
  await page.waitForFunction(() => window.__host.log.some((m) => m.type === 'agent.signIn'), null, { timeout: 5000 });
  check('sign-in is the agent\'s own command, in a terminal', (await logged(page, 'agent.signIn'))[0].agent === 'codex' && !(await page.locator('.switch-panel').count()));
  await page.evaluate(() => window.okk.command('switch.open', { prefer: 'grok' }));
  await page.waitForSelector('.switch-panel');
  await clickText(page, '.switch-panel .modes button', 'Unified');
  await tick(page);
  check('an API-billed agent says so before it starts', /API-billed/.test(await head()) && /paid per use/.test(await head()) && /API-billed/.test(await page.locator('.sw-foot .pill.primary').textContent()), await head());
  check('models the agent listed itself are said to be its own', /comes from Grok Build itself/.test(await page.locator('.switch-panel .sw-scroll').textContent()));
  await clickText(page, '.switch-panel .mrow', 'Model Small');
  await tick(page);
  check('reasoning levels follow the model', (await page.locator('.switch-panel .efforts button').allTextContents()).join('|') === 'Its own|Low');
  await page.locator('.switch-panel .mrow', { hasText: 'Model Large' }).locator('.star').click({ force: true });
  await page.waitForFunction(() => window.__host.switch.favorites.includes('grok/m-large'), null, { timeout: 4000 });
  await tick(page);
  check('a favourite moves to the top', (await page.locator('.switch-panel .mgroup').first().textContent()) === 'Favourites');
  await clickText(page, '.switch-panel .fold', 'What works');
  await tick(page);
  check('capabilities are listed for the mode', (await page.locator('.switch-panel .cap').count()) === 15);
  await shot(page, 'switch-grok');
  await clickText(page, '.switch-panel .mrow', 'Model Large');
  await page.locator('.sw-foot .pill.primary').click();
  await page.waitForFunction(() => window.__host.log.some((m) => m.type === 'unified.open'), null, { timeout: 5000 });
  await tick(page, 250);

  // ---------- a Unified conversation ----------
  let t = await talk(page);
  const opened = (await logged(page, 'unified.open'))[0];
  check('Unified Mode opens a conversation with the chosen model', !!t && t.phase === 'ready' && opened.agent === 'grok' && opened.model === 'm-large' && opened.cwd === '/Users/you/api', { t, opened });
  check('its tab carries the agent\'s name', (await page.locator('.bar .tab.focused').textContent()).trim() === 'Grok Build');
  check('the composer shows the model and level in the agent\'s words', /Model Large · High/.test(t.options), t.options);
  await page.locator('.composer textarea').fill('say hello there');
  await page.keyboard.press('Enter');
  await page.waitForFunction(async () => { const { focused } = await import('/js/main.js'); return focused().view.col.textContent.includes('hello there') && focused().view.state.phase === 'ready'; }, null, { timeout: 5000 });
  await tick(page, 150);   // a streamed reply is drawn again at most every 50 ms
  t = await talk(page);
  check('a message is sent with return and the reply streams in', t.user.join() === 'say hello there' && t.agent.join() === 'hello there', t);
  check('the composer is emptied after sending', (await page.locator('.composer textarea').inputValue()) === '');
  await page.locator('.composer textarea').fill('md');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.item.agent pre'), null, { timeout: 5000 });
  const md = await page.evaluate(() => { const e = [...document.querySelectorAll('.item.agent')].pop(); return { strong: !!e.querySelector('strong'), code: !!e.querySelector('code'), pre: e.querySelector('pre').textContent, li: e.querySelectorAll('li').length,
    link: !!e.querySelector('.link'), anchors: e.querySelectorAll('a').length, img: e.querySelectorAll('img').length, pwned: window.__pwned, text: e.textContent }; });
  check('what the agent writes is drawn as text: no HTML of its own, no real links', md.strong && md.code && md.pre.includes('let a = 1;') && md.li === 2 && md.link && md.anchors === 0 && md.img === 0 && md.pwned === undefined && md.text.includes('<img src=x'), md);
  await page.locator('.item.agent .link').last().click();
  await tick(page);
  check('a link is handed to the host to open in the browser', (await logged(page, 'openURL')).some((m) => m.url === 'https://example.com/x'));

  // A permission request: shown in the conversation, answered only by the person.
  await page.locator('.composer textarea').fill('edit notes.txt');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.item.permission .ask');
  await tick(page, 400);
  await page.keyboard.press('Enter');
  await tick(page, 200);
  check('a permission request waits: nothing answers it', (await logged(page, 'unified.answer')).length === 0 && (await page.locator('.item.permission .ask').count()) === 1);
  check('the request offers the agent\'s own answers', (await page.locator('.item.permission .ask-row .pill').allTextContents()).join('|') === 'Allow|Reject');
  check('each answer says which kind it is', (await page.locator('.item.permission .ask-row .pill').evaluateAll((els) => els.map((e) => e.dataset.kind))).join('|') === 'allow_once|reject_once');
  check('the tab says the agent needs you', /Grok Build needs you/.test(await page.locator('.bar .tab.notice').textContent().catch(() => '')));
  await shot(page, 'conversation-permission');
  await clickText(page, '.item.permission .ask-row .pill', 'Allow');
  await page.waitForFunction(async () => { const { focused } = await import('/js/main.js'); return focused().view.state.phase === 'ready'; }, null, { timeout: 5000 });
  t = await talk(page);
  const answer = (await logged(page, 'unified.answer'))[0];
  check('the person\'s answer is what is sent', answer && answer.option === 'yes' && /You answered: Allow/.test(t.asks.join()) && /Done/.test(t.tools.join()), { answer, t });
  check('the change is summarized with its file and line counts', /notes\.txt/.test(t.tools.join()) && /new, \+1/.test(t.tools.join()), t.tools);

  // The model of the running conversation.
  await page.locator('.composer .opt').click();
  await page.waitForSelector('.options');
  await tick(page, 260);
  await shot(page, 'conversation-options');
  await clickText(page, '.options .mrow', 'Model Small');
  await page.waitForFunction(() => window.__host.log.some((m) => m.type === 'unified.option'), null, { timeout: 4000 });
  await tick(page, 200);
  t = await talk(page);
  check('the model is changed through the agent, and what the agent says is what shows', JSON.stringify((await logged(page, 'unified.option'))[0]) === JSON.stringify({ type: 'unified.option', id: t.id, option: 'model', value: 'm-small' }) && /Model Small · High/.test(t.options), t.options);

  // Stopping a turn, and a failure.
  await page.locator('.composer textarea').fill('slow');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.send.stop');
  await page.locator('.composer textarea').press('Escape');
  await page.waitForFunction(async () => { const { focused } = await import('/js/main.js'); return focused().view.state.phase === 'ready'; }, null, { timeout: 5000 });
  t = await talk(page);
  check('escape stops the turn', (await logged(page, 'unified.cancel')).length === 1 && t.notes.join().includes('Stopped.'), t.notes);
  await shot(page, 'conversation');
  await page.evaluate(() => window.okk.settings({ ...window.__host.settings, 'appearance.interface': 'dark' }));
  await tick(page, 200);
  await shot(page, 'conversation-dark');
  await page.evaluate(() => window.okk.settings({ ...window.__host.settings, 'appearance.interface': 'light' }));
  await page.evaluate(() => window.okk.command('terminal.find'));
  await tick(page);
  check('find in the terminal is not offered in a conversation', (await page.locator('.find').count()) === 0);
  await page.locator('.composer textarea').fill('fail');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.conv-status .ask');
  t = await talk(page);
  check('a failure is said in the conversation, and the composer is off', t.phase === 'failed' && /The agent stopped\./.test(t.status) && t.disabled, t);
  await shot(page, 'conversation-failed');
  await clickText(page, '.conv-status .pill', 'Start again');
  await page.waitForFunction(async () => { const { focused } = await import('/js/main.js'); return focused().view.state.phase === 'ready'; }, null, { timeout: 5000 });
  t = await talk(page);
  check('starting again loads the conversation from the agent\'s record', (await logged(page, 'unified.start')).length === 1 && t.agent.join().includes('loaded again') && !t.disabled, t);
  await page.waitForTimeout(600);
  const savedNow = JSON.parse((await logged(page, 'workspaces')).pop().json);
  check('the saved layout says which sessions are conversations', savedNow.workspaces[0].sessions.some((x) => x.kind === 'unified' && x.agent === 'grok') && savedNow.workspaces[0].sessions.some((x) => !x.kind));
  await page.context().close();

  // From the Launchpad the Switch asks for a folder first.
  page = await open({ agents: found, agentsAll, choose: '/Users/you/web' });
  await page.evaluate(() => window.okk.command('switch.open', { prefer: 'grok' }));
  await page.waitForSelector('.switch-panel');
  await tick(page, 260);
  await shot(page, 'switch-launchpad');
  await clickText(page, '.switch-panel .modes button', 'Unified');
  await page.locator('.sw-foot .pill.primary').click();
  await page.waitForFunction(() => window.__host.log.some((m) => m.type === 'unified.open'), null, { timeout: 5000 });
  await tick(page, 200);
  const fromLp = await page.evaluate(async () => { const { S } = await import('/js/main.js'); return { screen: S.screen, root: S.workspaces[0] && S.workspaces[0].root, chose: window.__host.log.filter((m) => m.type === 'project.choose').length }; });
  check('from the Launchpad the Switch asks for a folder, then opens it', fromLp.screen === 'workspace' && fromLp.root === '/Users/you/web' && fromLp.chose === 1, fromLp);
  await page.context().close();

  // ---------- conversations across a relaunch and an interface restart ----------
  const savedTalk = { current: 0, workspaces: [{ root: '/Users/you/api', name: 'api', focused: 5, tree: { t: 'leaf', id: 5 },
    sessions: [{ id: 5, agent: 'grok', kind: 'unified', agentSession: 'abc-123', cwd: '/Users/you/api/sub' }, { id: 6, agent: null }] }], stage: { visible: false, url: '' } };
  page = await open({ launch: 'restore', workspaces: JSON.stringify(savedTalk), live: [], agents: found, agentsAll });
  await page.waitForFunction(() => window.__host.log.some((m) => m.type === 'unified.open'), null, { timeout: 8000 });
  await page.waitForSelector('.conv-status .ask');
  const reopened = (await logged(page, 'unified.open'))[0];
  t = await talk(page);
  check('after a relaunch a conversation comes back asleep, not started', reopened.asleep === true && reopened.resume === 'abc-123' && reopened.cwd === '/Users/you/api/sub' && t.phase === 'asleep' && (await logged(page, 'unified.start')).length === 0, { reopened, t });
  check('it says what reopening does', /was open when Okkutsu last quit/.test(t.status) && /Reopen the conversation/.test(t.status), t.status);
  await shot(page, 'conversation-asleep');
  await clickText(page, '.conv-status .pill', 'Reopen the conversation');
  await page.waitForFunction(async () => { const { focused } = await import('/js/main.js'); return focused().view.state.phase === 'ready'; }, null, { timeout: 5000 });
  check('reopening is the person\'s click', (await logged(page, 'unified.start')).length === 1 && (await talk(page)).agent.join().includes('loaded again'));
  await page.context().close();

  const idleNow = { state: 'idle', notice: false, reason: '', cause: '', agent: 'Grok Build', reporting: true };
  page = await open({
    launch: 'restore', workspaces: JSON.stringify(savedTalk), agents: found, agentsAll,
    live: [{ id: 5, kind: 'unified', agent: 'grok', shell: 'Grok Build', agentSession: 'abc-123', presence: idleNow }, { id: 6, shell: 'zsh', cols: 80, rows: 24, presence: idle }],
    liveTalks: { 5: { seq: 9, items: [{ kind: 'user', id: 'i1', text: 'what was said before' }, { kind: 'agent', id: 'i2', text: 'and the answer to it' }] } },
    replay: { 6: 'shell six\r\n% ' },
  });
  await page.waitForFunction(() => window.__host.log.some((m) => m.type === 'unified.snapshot'), null, { timeout: 8000 });
  await tick(page, 300);
  t = await talk(page);
  const after = await page.evaluate(() => { const L = window.__host.log; return { opens: L.filter((m) => m.type === 'unified.open').length, spawns: L.filter((m) => m.type === 'spawn').length, attach: L.filter((m) => m.type === 'attach').map((m) => m.id), snaps: L.filter((m) => m.type === 'unified.snapshot').length }; });
  check('after an interface restart a running conversation is drawn again, not started again', t && t.phase === 'ready' && t.user.join() === 'what was said before' && t.agent.join() === 'and the answer to it' && after.opens === 0 && after.spawns === 0 && after.snaps === 1 && JSON.stringify(after.attach) === '[6]', { t, after });
  await page.evaluate(() => window.okk.unified([{ id: 5, seq: 9, e: { op: 'item', item: { kind: 'agent', id: 'old', text: 'a change already in the snapshot' } } }, { id: 5, seq: 10, e: { op: 'item', item: { kind: 'agent', id: 'new', text: 'a new change' } } }]));
  await tick(page);
  t = await talk(page);
  check('changes already in what was loaded are not drawn twice', t.agent.length === 2 && t.agent[1] === 'a new change', t.agent);
  await page.context().close();

  // ---------- project context and handing over to another agent ----------
  page = await open({ agents: found, agentsAll });
  const post = (page, m) => page.evaluate((m) => window.webkit.messageHandlers.okkutsu.postMessage(m), m);
  const tabs = (page) => page.evaluate(() => [...document.querySelectorAll('.bar .tab')].map((t) => t.textContent.trim()));
  const ready = (page) => page.waitForFunction(async () => { const { focused } = await import('/js/main.js'); const s = focused(); return s && s.kind === 'unified' && s.view.state.phase === 'ready'; }, null, { timeout: 5000 });
  const startVia = async (agent, mode) => {
    await page.evaluate((agent) => window.okk.command('switch.open', { prefer: agent }), agent);
    await page.waitForSelector('.switch-panel');
    await clickText(page, '.switch-panel .modes button', mode);
    await tick(page);
  };
  await page.evaluate(() => window.okk.command('workspace.openPath', { path: '/Users/you/api' }));
  await page.waitForFunction(() => window.__host.acked[1] > 0, null, { timeout: 8000 });
  await startVia('grok', 'Unified');
  const row = () => page.evaluate(() => { const b = document.querySelector('.switch-panel .switch-row .switch'); return b ? b.getAttribute('aria-checked') : null; });
  check('from a shell a handoff is offered but not switched on', (await row()) === 'false' && /^Start/.test(await page.locator('.sw-foot .pill.primary').textContent()));
  await page.locator('.sw-foot .pill.primary').click();
  await ready(page);
  await page.locator('.composer textarea').fill('say the retry test is fixed');
  await page.keyboard.press('Enter');
  await page.waitForFunction(async () => { const { focused } = await import('/js/main.js'); return focused().view.col.textContent.includes('retry test is fixed') && focused().view.state.phase === 'ready'; }, null, { timeout: 5000 });

  // The panel: read, edit, export.
  await page.evaluate(() => window.okk.command('continuity.open'));
  await page.waitForSelector('.context-panel textarea.notes');
  const panelText = () => page.locator('.context-panel .body').textContent();
  check('project context shows the project and what git says now', /api/.test(await panelText()) && /On the branch main, 2 uncommitted changes\./.test(await panelText()) && (await page.locator('.context-panel .chg').count()) === 2, await panelText());
  check('it has a part for each kind of note', (await page.locator('.context-panel textarea.notes').count()) === 6);
  // Made-up strings shaped like keys, put together here so no scanner takes this file for a leak.
  const fakeKey = ['sk', 'abcdefghijklmnopqrstuvwxyz123456'].join('-'), fakeKey2 = ['sk', 'zyxwvutsrqponmlkjihgfedcba987654'].join('-');
  await page.locator('.context-panel textarea.notes').first().fill(`A retry library. Key for the demo: ${fakeKey}`);
  await page.waitForFunction(() => window.__host.log.some((m) => m.type === 'continuity.save' && m.notes), null, { timeout: 4000 });
  check('a note is kept as it is typed', (await logged(page, 'continuity.save')).pop().notes.objectives.startsWith('A retry library.'));
  await tick(page, 260);
  await shot(page, 'context-notes');
  await clickText(page, '.context-panel nav button', 'Tasks');
  await page.locator('.context-panel input[aria-label="Add a task"]').fill('Add a test for the timeout');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.context-panel .trow').length === 1, null, { timeout: 4000 });
  await page.locator('.context-panel .tmark').click();
  await page.waitForFunction(() => document.querySelector('.context-panel .tmark.current'), null, { timeout: 4000 });
  check('a task can be added and marked in progress', (await page.evaluate(() => window.__host.contexts['/Users/you/api'].tasks)).map((t) => `${t.text}:${t.state}:${t.by}`).join() === 'Add a test for the timeout:current:you');
  check('the panel is still open after return in a field', (await page.locator('.context-panel').count()) === 1);
  await shot(page, 'context-tasks');
  // An agent's plan arrives while the list is on screen: the person's next change is not written over it.
  await page.evaluate(() => { const c = window.__host.contexts['/Users/you/api']; c.tasks.push({ text: 'Fix the retry', state: 'pending', by: 'Grok Build' }); c.taskRev++; });
  await page.locator('.context-panel .tmark').first().click();
  await page.waitForFunction(() => /changed while you were editing/.test(document.querySelector('.context-panel .ctx-foot').textContent), null, { timeout: 4000 });
  check('a task list that changed meanwhile is shown as it is now, not written over',
    (await page.evaluate(() => window.__host.contexts['/Users/you/api'].tasks)).map((t) => `${t.text}:${t.state}`).join() === 'Add a test for the timeout:current,Fix the retry:pending'
    && (await page.locator('.context-panel .trow').count()) === 2, await page.locator('.context-panel .ctx-foot').textContent());
  check('notes and tasks have a length limit in the field itself', (await page.locator('.context-panel input[aria-label="Add a task"]').getAttribute('maxlength')) === '500');
  await clickText(page, '.context-panel nav button', 'Agent sessions');
  check('the agent session is listed, with a way to its tab', /Grok Build/.test(await panelText()) && /Unified Mode/.test(await panelText()) && (await page.locator('.context-panel .lr .small-btn').textContent()) === 'Go to its tab', await panelText());
  await clickText(page, '.context-panel .lr .fold', 'What is kept from it');
  check('everything kept from a session can be read in the panel', /Your last messages to it/.test(await panelText()) && (await page.locator('.context-panel .kept pre.sent').first().textContent()) === 'say the retry test is fixed'
    && /your last messages, its last reply and the files it said it changed/.test(await panelText()), await panelText());
  await clickText(page, '.context-panel nav button', 'Handoffs');
  check('no handoff yet', /Nothing has been handed over/.test(await panelText()));
  await clickText(page, '.context-panel .ctx-foot .small-btn', 'Export');
  await page.waitForFunction(() => /Saved to/.test(document.querySelector('.context-panel .ctx-foot').textContent), null, { timeout: 4000 });
  check('export says where the file went', /Saved to ~\/Documents\/api context\.md/.test(await page.locator('.context-panel .ctx-foot').textContent()));
  await page.keyboard.press('Escape');

  // An agent whose command has no place for a first message is not offered a handoff it could not take.
  await startVia('codex', 'Native');
  check('no handoff is offered to an agent that cannot be given a first message', (await row()) === 'false' && await page.locator('.switch-panel .switch-row .switch').isDisabled()
    && /^Start/.test(await page.locator('.sw-foot .pill.primary').textContent()) && /cannot be started with a first message/.test(await page.locator('.switch-panel .switch-row').textContent()),
    await page.locator('.switch-panel .switch-row').textContent());
  await page.keyboard.press('Escape');

  // Leaving an agent: the handoff is on, and nothing starts before it is approved.
  await startVia('claude', 'Native');
  check('leaving an agent, the handoff is switched on and the button says so', (await row()) === 'true' && /Review the handoff/.test(await page.locator('.sw-foot .pill.primary').textContent()));
  const spawnsBefore = (await logged(page, 'spawn')).length;
  await page.locator('.sw-foot .pill.primary').click();
  await page.waitForSelector('.handoff .part');
  const sheet = () => page.locator('.handoff').textContent();
  const parts = () => page.evaluate(() => [...document.querySelectorAll('.handoff .part')].map((p) => ({ id: p.dataset.id, on: p.querySelector('.switch').getAttribute('aria-checked') === 'true', text: p.querySelector('textarea').value })));
  let ps = await parts();
  check('the sheet says where the text goes and who pays', /Anthropic, through Claude Code/.test(await sheet()) && /Subscription/.test(await sheet()) && /Grok Build\. Its session stays open/.test(await sheet()), await sheet());
  check('it shows every part that would be sent', ps.map((x) => x.id).join() === 'git,files,objectives,tasks,session,next' && ps.every((x) => x.on), ps.map((x) => x.id));
  check('what git says and the earlier session are in it', /Branch: main/.test(ps[0].text) && /src\/retry\.ts/.test(ps[0].text) && /> say the retry test is fixed/.test(ps[4].text), ps);
  check('a secret in a note is taken out, and the sheet says so', /\[removed\]/.test(ps[2].text) && !/sk-abcdef/.test(ps[2].text) && /took out one thing that looked like a secret/.test(await sheet()), ps[2]);
  check('nothing has started or been sent yet', (await logged(page, 'spawn')).length === spawnsBefore && (await logged(page, 'handoff.compose')).length === 0);
  check('the button that sends does not hold the focus: return alone sends nothing', await page.evaluate(() => document.activeElement === document.querySelector('.handoff')));
  check('each part says where it comes from', /Read by Okkutsu just now/.test(await sheet()) && /Your notes/.test(await sheet()) && /What you ask the new agent to do/.test(await sheet()));
  await tick(page, 260);
  await shot(page, 'handoff-sheet');
  // Switch the tasks off, change what to do next, and put a secret in by hand.
  await page.locator('.handoff .part[data-id="tasks"] .switch').click();
  await page.locator('.handoff .part[data-id="next"] textarea').fill(`Run the tests, then stop. Token ${fakeKey2}`);
  await page.locator('.handoff .sw-foot .pill.primary').click();
  await page.waitForFunction(() => /Hand over anyway/.test(document.querySelector('.handoff .sw-foot .pill.primary').textContent), null, { timeout: 4000 });
  check('a secret typed into the text is pointed out before anything is sent, with the part it is in',
    /still holds 1 thing that looks like a secret, in “What to do next”/.test(await page.locator('.handoff .why').textContent()) && (await logged(page, 'spawn')).length === spawnsBefore, await page.locator('.handoff .why').textContent());
  await page.locator('.handoff .part[data-id="next"] textarea').fill('Run the tests, then stop.');
  await page.evaluate(() => { window.__host.moved = ['src/retry.ts']; });
  await page.locator('.handoff .sw-foot .pill.primary').click();
  await page.waitForFunction(() => /Something changed in the folder/.test(document.querySelector('.handoff .why').textContent), null, { timeout: 4000 });
  check('files that changed while reading are pointed out', /src\/retry\.ts/.test(await page.locator('.handoff .why').textContent()) && (await logged(page, 'spawn')).length === spawnsBefore);
  const tabsBefore = await tabs(page);
  await page.locator('.handoff .sw-foot .pill.primary').click();
  await page.waitForFunction((n) => window.__host.log.filter((m) => m.type === 'spawn').length === n + 1, spawnsBefore, { timeout: 5000 });
  await page.waitForFunction(() => !document.querySelector('.handoff'), null, { timeout: 8000 });
  const sp = (await logged(page, 'spawn')).pop();
  const first = await page.evaluate(() => { const H = window.__host; return H.sessions[H.nextID - 1].prompt; });
  check('the interface names the handoff by its token and never passes the text itself', typeof sp.handoff === 'string' && sp.handoff.length > 3 && sp.prompt === undefined && sp.text === undefined
    && !(await logged(page, 'handoff.compose')).some((m) => 'text' in m), sp);
  check('the agent is started with exactly the approved text as its first message',
    sp.agent === 'claude' && first.startsWith('You are taking over work in this folder from Grok Build.') && first.includes('## What to do next (from the person)\nRun the tests, then stop.')
    && first.includes('## The repository now (read from the folder by Okkutsu Terminal)') && !first.includes('## Tasks') && !first.includes('sk-') && first.endsWith('look at the repository yourself.'), first);
  const doneMsg = (await logged(page, 'handoff.done')).pop();
  check('the outcome is recorded with who it went to: started with it, not "delivered"', doneMsg.result === 'started' && doneMsg.to === 'Claude Code' && doneMsg.provider === 'Anthropic' && doneMsg.billing === 'Subscription' && doneMsg.mode === 'native', doneMsg);
  const tabsAfter = await tabs(page);
  check('the new agent gets its tab only after it is up, and the one left stays open', tabsAfter.length === tabsBefore.length + 1 && tabsAfter.includes('Grok Build') && (await page.locator('.bar .tab.focused').textContent()).trim() === 'Claude Code', { tabsBefore, tabsAfter });
  check('the switch is said for a screen reader', /Claude Code was started with the handoff as its first message\. Grok Build stays open in its tab\./.test(await page.locator('#live').textContent()), await page.locator('#live').textContent());
  await page.evaluate(() => window.okk.command('continuity.open'));
  await page.waitForSelector('.context-panel');
  await clickText(page, '.context-panel nav button', 'Handoffs');
  await page.waitForSelector('.context-panel .hand');
  await clickText(page, '.context-panel .hand .fold', 'What was sent');
  check('the handoff is kept with what was sent and what the check found', /Grok Build to Claude Code/.test(await panelText()) && /Claude Code was started with it as its first message/.test(await panelText()) && !/Delivered/.test(await panelText()) && /same after the switch/.test(await panelText())
    && (await page.locator('.context-panel pre.sent').textContent()).includes('Run the tests, then stop.'), await panelText());
  await tick(page, 260);
  await shot(page, 'context-handoffs');
  await clickText(page, '.context-panel nav button', 'Agent sessions');
  check('the session that was left says where the project went', /handed over to Claude Code/.test(await panelText()), await panelText());
  await page.keyboard.press('Escape');

  // A switch that fails leaves the workspace as it was.
  await page.evaluate(() => { window.__host.startAs = { grok: 'failed' }; });
  const before = { tabs: await tabs(page), focused: (await page.locator('.bar .tab.focused').textContent()).trim(), closes: (await logged(page, 'close')).length };
  await startVia('grok', 'Unified');
  await page.locator('.sw-foot .pill.primary').click();
  await page.waitForSelector('.handoff .part');
  check('from an agent in its own terminal, the sheet says what Okkutsu cannot see', (await parts()).some((x) => x.id === 'session' && /its own terminal interface/.test(x.text)));
  await page.locator('.handoff .sw-foot .pill.primary').click();
  await page.waitForFunction(() => /did not go through/.test((document.querySelector('.handoff') || {}).textContent || ''), null, { timeout: 8000 });
  check('a failed start is said, with the agent\'s own reason', /Grok Build stopped while starting\./.test(await sheet()) && /Your workspace is as it was, and Claude Code is untouched/.test(await sheet()), await sheet());
  check('the workspace did not change', JSON.stringify(await tabs(page)) === JSON.stringify(before.tabs) && (await page.locator('.bar .tab.focused').textContent()).trim() === before.focused);
  await tick(page, 260);
  await shot(page, 'handoff-failed');
  const failedDone = (await logged(page, 'handoff.done')).pop();
  await clickText(page, '.handoff .sw-foot .small-btn', 'Close');
  await page.waitForFunction((n) => window.__host.log.filter((m) => m.type === 'close').length === n + 1, before.closes, { timeout: 4000 });
  check('what was started for the switch is ended again, and the failure is recorded', failedDone.result === 'failed' && /stopped while starting/.test(failedDone.error) && JSON.stringify(await tabs(page)) === JSON.stringify(before.tabs), failedDone);
  check('a try that failed leaves no session behind in the project\'s record', (await page.evaluate(() => window.__host.contexts['/Users/you/api'].sessions.map((x) => x.agent))).join() === 'grok,claude');
  // An expired sign-in: the agent's own sign-in is offered.
  await page.evaluate(() => { window.__host.startAs = { grok: 'signIn' }; });
  await startVia('grok', 'Unified');
  await page.locator('.sw-foot .pill.primary').click();
  await page.waitForSelector('.handoff .part');
  await page.locator('.handoff .sw-foot .pill.primary').click();
  await page.waitForFunction(() => /needs you to sign in again/.test((document.querySelector('.handoff') || {}).textContent || ''), null, { timeout: 8000 });
  const signIns = (await logged(page, 'agent.signIn')).length;
  await clickText(page, '.handoff .sw-foot .small-btn', 'Sign in with Grok Build');
  await page.waitForFunction((n) => window.__host.log.filter((m) => m.type === 'agent.signIn').length === n + 1, signIns, { timeout: 4000 });
  check('an expired sign-in leads to the agent\'s own sign-in, in a terminal', (await logged(page, 'agent.signIn')).pop().agent === 'grok');
  await page.evaluate(() => { window.__host.startAs = {}; });
  await page.context().close();

  // An agent that is still working, or waiting for an answer, is not handed over from.
  page = await open({ agents: found, agentsAll });
  await page.evaluate(() => window.okk.command('workspace.openPath', { path: '/Users/you/api' }));
  await page.waitForFunction(() => window.__host.acked[1] > 0, null, { timeout: 8000 });
  await startVia('grok', 'Unified');
  await page.locator('.sw-foot .pill.primary').click();
  await ready(page);
  const firstTalk = (await talk(page)).id;
  await page.locator('.composer textarea').fill('slow');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.send.stop');
  await startVia('claude', 'Native');
  await page.locator('.sw-foot .pill.primary').click();
  await page.waitForSelector('.handoff .part');
  check('while the agent works the handoff waits, and says why', /Grok Build is still working/.test(await page.locator('.handoff .why').textContent()) && await page.locator('.handoff .sw-foot .pill.primary').isDisabled());
  await post(page, { type: 'unified.cancel', id: firstTalk });
  await page.waitForFunction(() => !document.querySelector('.handoff .sw-foot .pill.primary').disabled, null, { timeout: 5000 });
  check('once it is at rest the handoff can go ahead', /characters\./.test(await page.locator('.handoff .why').textContent()));
  await page.keyboard.press('Escape');
  await page.locator('.composer textarea').fill('edit notes.txt');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.item.permission .ask');
  await startVia('claude', 'Native');
  await page.locator('.sw-foot .pill.primary').click();
  await page.waitForSelector('.handoff .part');
  check('a waiting permission request is never answered by a switch', /waiting for your answer/.test(await page.locator('.handoff .why').textContent()) && await page.locator('.handoff .sw-foot .pill.primary').isDisabled() && (await logged(page, 'unified.answer')).length === 0);
  await page.keyboard.press('Escape');
  await clickText(page, '.item.permission .ask-row .pill', 'Reject');
  await ready(page);

  // A second agent in the same folder: said where the person is about to start it.
  await page.locator('.composer textarea').fill('slow');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.send.stop');
  await startVia('grok', 'Unified');
  check('the Switch says when another agent is at work in the folder', /Grok Build is working in this folder now\. Two agents in one folder/.test(await page.locator('.switch-panel .sw-scroll').textContent()));
  await page.locator('.switch-panel .switch-row .switch').click();
  await page.locator('.sw-foot .pill.primary').click();
  await page.waitForFunction((id) => import('/js/main.js').then(({ focused }) => { const s = focused(); return s && s.kind === 'unified' && s.id !== id && s.view.state.phase === 'ready'; }), firstTalk, { timeout: 5000 });
  const prompts = (await logged(page, 'unified.prompt')).length;
  await page.locator('.sheet.talk:not([style*="display: none"]) .composer textarea').last().fill('say hi');
  await page.keyboard.press('Enter');
  await tick(page, 200);
  const caution = await page.evaluate(async () => { const { focused } = await import('/js/main.js'); return focused().view.cautionEl.textContent; });
  check('a message to a second agent in the folder is held for a second thought', /is working in this folder too/.test(caution) && /Press return again/.test(caution) && (await logged(page, 'unified.prompt')).length === prompts, caution);
  await shot(page, 'conversation-caution');
  await page.keyboard.press('Enter');
  await page.waitForFunction((n) => window.__host.log.filter((m) => m.type === 'unified.prompt').length === n + 1, prompts, { timeout: 4000 });
  check('pressing return again sends it: the choice is the person\'s', (await page.evaluate(async () => { const { focused } = await import('/js/main.js'); return focused().view.cautionEl.textContent; })) === '');

  // A Native Mode agent that stops right after starting: its terminal is offered, nothing is opened by itself.
  await page.evaluate(() => { window.__host.nativeUp = false; });
  const tabsNow = await tabs(page);
  await startVia('claude', 'Native');
  await page.locator('.sw-foot .pill.primary').click();
  await page.waitForSelector('.handoff .part');
  await page.locator('.handoff .sw-foot .pill.primary').click();
  await page.waitForFunction(() => window.__host.log.filter((m) => m.type === 'spawn' && m.agent === 'claude').length === 1, null, { timeout: 5000 });
  const heldID = await page.evaluate(() => window.__host.nextID - 1);
  await page.evaluate((id) => { window.okk.program(id, 'Claude Code'); setTimeout(() => window.okk.program(id, null), 300); }, heldID);
  await page.waitForFunction(() => /did not go through/.test((document.querySelector('.handoff') || {}).textContent || ''), null, { timeout: 8000 });
  check('an agent that stops right after starting is not given a tab by itself', /stopped right after it started/.test(await sheet()) && JSON.stringify(await tabs(page)) === JSON.stringify(tabsNow), await sheet());
  await clickText(page, '.handoff .sw-foot .small-btn', 'Show Claude Code');
  await page.waitForFunction((n) => document.querySelectorAll('.bar .tab').length === n + 1, tabsNow.length, { timeout: 4000 });
  check('its terminal can be looked at, when the person asks', (await tabs(page)).length === tabsNow.length + 1 && !(await page.locator('.handoff').count()));

  await page.context().close();

  // ---------- a switch can be stopped, and says honestly how it ended ----------
  page = await open({ agents: found, agentsAll });
  await page.evaluate(() => window.okk.command('workspace.openPath', { path: '/Users/you/api' }));
  await page.waitForFunction(() => window.__host.acked[1] > 0, null, { timeout: 8000 });
  await startVia('claude', 'Native');
  await page.locator('.sw-foot .pill.primary').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.bar .tab')].some((t) => t.textContent.trim() === 'Claude Code'), null, { timeout: 5000 });
  const toSheet = async (agent, mode) => { await startVia(agent, mode); await page.locator('.sw-foot .pill.primary').click(); await page.waitForSelector('.handoff .part'); await tick(page, 60); };
  const sendBtn = () => page.locator('.handoff .sw-foot .pill.primary');
  const why = () => page.locator('.handoff .why').textContent();
  const hostSet = (o) => page.evaluate((o) => Object.assign(window.__host, o), o);
  const count = async (type) => (await logged(page, type)).length;

  // Too long is refused whole: no part is cut to make it fit.
  await hostSet({ limit: 300 });
  await toSheet('grok', 'Unified');
  check('a handoff that is too long cannot be sent, and no part is cut to make it fit', /Too long/.test(await why()) && await sendBtn().isDisabled()
    && (await page.locator('.handoff .part textarea').first().getAttribute('maxlength')) === '300', await why());
  await page.keyboard.press('Escape');
  await hostSet({ limit: 0 });

  // The text is changed while the host is checking it: nothing is sent on that press.
  await toSheet('grok', 'Unified');
  await hostSet({ composeDelay: 500 });
  let opens = await count('unified.open');
  await sendBtn().click();
  await page.locator('.handoff .part[data-id="next"] textarea').fill('Something else entirely.');
  await page.waitForFunction(() => /changed the text while it was being checked/.test(document.querySelector('.handoff .why').textContent), null, { timeout: 4000 });
  check('a change made while the text is being checked stops the send', (await count('unified.open')) === opens && !(await sendBtn().isDisabled()), await why());
  await hostSet({ composeDelay: 0 });

  // Stopped before the new agent is ready: nothing is sent, and what was started is ended.
  await hostSet({ startAs: { grok: 'hang' } });
  let closes = await count('close');
  const tabs0 = await tabs(page);
  await sendBtn().click();
  await page.waitForSelector('.handoff [data-act="stop"]');
  check('while a switch runs it can be stopped', (await page.locator('.handoff [data-act="stop"]').textContent()) === 'Stop');
  await page.locator('.handoff [data-act="stop"]').click();
  await page.waitForFunction(() => !document.querySelector('.handoff'), null, { timeout: 5000 });
  await page.waitForFunction((n) => window.__host.log.filter((m) => m.type === 'close').length === n + 1, closes, { timeout: 4000 });
  let done = (await logged(page, 'handoff.done')).pop();
  check('a switch that is stopped sends nothing, ends what it started and says so', done.result === 'stopped' && !(await logged(page, 'unified.prompt')).some((m) => m.handoff)
    && /The switch was stopped\. Nothing was sent\./.test(await page.locator('#live').textContent()) && JSON.stringify(await tabs(page)) === JSON.stringify(tabs0), done);
  // Closing the sheet while it runs is the same as stopping.
  await toSheet('grok', 'Unified');
  closes = await count('close');
  let dones = await count('handoff.done');
  await sendBtn().click();
  await page.waitForSelector('.handoff [data-act="stop"]');
  await page.keyboard.press('Escape');
  await page.waitForFunction((n) => window.__host.log.filter((m) => m.type === 'handoff.done').length === n + 1, dones, { timeout: 5000 });
  await page.waitForFunction((n) => window.__host.log.filter((m) => m.type === 'close').length === n + 1, closes, { timeout: 4000 });
  done = (await logged(page, 'handoff.done')).pop();
  check('closing the sheet while a switch runs stops it: nothing is sent behind the person\'s back', done.result === 'stopped' && !(await logged(page, 'unified.prompt')).some((m) => m.handoff)
    && JSON.stringify(await tabs(page)) === JSON.stringify(tabs0), done);
  await hostSet({ startAs: {} });

  // The agent is ready but refuses the message: that is not "delivered".
  await hostSet({ takeAs: 'refuse' });
  await toSheet('grok', 'Unified');
  await page.locator('.handoff .part[data-id="git"] .switch').click();
  await sendBtn().click();
  await page.waitForFunction(() => /did not go through/.test((document.querySelector('.handoff') || {}).textContent || ''), null, { timeout: 8000 });
  done = (await logged(page, 'handoff.done')).pop();
  const refused = (await logged(page, 'unified.prompt')).pop();
  check('a message the agent did not take is a failed switch, not a delivered one', done.result === 'failed' && /did not take the handoff/.test(done.error) && /did not take the handoff/.test(await page.locator('.handoff').textContent())
    && typeof refused.handoff === 'string' && refused.text === undefined && JSON.stringify(await tabs(page)) === JSON.stringify(tabs0), done);
  check('the failed try left no session in the record', (await page.evaluate(() => window.__host.contexts['/Users/you/api'].sessions.map((x) => x.agent))).join() === 'claude');
  await hostSet({ takeAs: 'ok' });
  closes = await count('close');
  await clickText(page, '.handoff .sw-foot .pill.primary', 'Try again');
  await page.waitForSelector('.handoff .part');
  await page.waitForFunction((n) => window.__host.log.filter((m) => m.type === 'close').length === n + 1, closes, { timeout: 4000 });
  check('trying again keeps a part switched off that the person switched off', (await page.locator('.handoff .part[data-id="git"] .switch').getAttribute('aria-checked')) === 'false'
    && await page.locator('.handoff .part[data-id="git"] textarea').isDisabled());

  // Taken by the agent: only now is it called delivered.
  await tick(page, 60);
  await sendBtn().click();
  await page.waitForFunction(() => !document.querySelector('.handoff'), null, { timeout: 8000 });
  done = (await logged(page, 'handoff.done')).pop();
  const given = await page.evaluate(() => { const H = window.__host; const t = Object.values(H.talks).pop(); return t.items.find((x) => x.kind === 'user').text; });
  check('a conversation is called delivered once the agent has taken the message', done.result === 'delivered' && /Grok Build has the handoff\. Claude Code stays open in its tab\./.test(await page.locator('#live').textContent())
    && (await page.locator('.bar .tab.focused').textContent()).trim() === 'Grok Build' && given.startsWith('You are taking over work') && !given.includes('## The repository now'), { done, given });
  await page.evaluate(() => window.okk.command('continuity.open'));
  await page.waitForSelector('.context-panel');
  await clickText(page, '.context-panel nav button', 'Handoffs');
  await page.waitForSelector('.context-panel .hand');
  const handText = await page.locator('.context-panel .body').textContent();
  check('the record tells the tries apart', /Delivered: Grok Build took the message/.test(handText) && /Not handed over: Grok Build did not take the handoff/.test(handText) && /Not handed over: The switch was stopped before anything was sent/.test(handText), handText);
  await page.keyboard.press('Escape');

  // Sent, and no answer yet: the person can stop waiting. The agent has the text, so it is
  // not ended: it gets its tab, and the record says what is known.
  await ready(page);
  await hostSet({ takeAs: 'never' });
  await toSheet('grok', 'Unified');
  const tabs1 = await tabs(page);
  closes = await count('close');
  await sendBtn().click();
  await page.waitForFunction(() => { const b = document.querySelector('.handoff [data-act="stop"]'); return b && b.textContent === 'Stop waiting'; }, null, { timeout: 5000 });
  await page.locator('.handoff [data-act="stop"]').click();
  await page.waitForSelector('.dialog');
  done = (await logged(page, 'handoff.done')).pop();
  check('stopping the wait for an answer does not end the agent that has the text', done.result === 'unconfirmed' && /was sent, but Grok Build has not answered yet/.test(await page.locator('.dialog').textContent())
    && (await tabs(page)).length === tabs1.length + 1 && (await count('close')) === closes, { done, tabs: await tabs(page) });
  await page.locator('.dialog .pill.primary').click();
  await hostSet({ takeAs: 'ok' });

  // A shell the first message cannot be passed through: the agent starts without it, and that is said.
  await page.context().close();
  page = await open({ agents: found, agentsAll });
  await page.evaluate(() => window.okk.command('workspace.openPath', { path: '/Users/you/api' }));
  await page.waitForFunction(() => window.__host.acked[1] > 0, null, { timeout: 8000 });
  await startVia('grok', 'Unified');
  await page.locator('.sw-foot .pill.primary').click();
  await ready(page);
  await hostSet({ noFirst: true });
  await toSheet('claude', 'Native');
  await sendBtn().click();
  await page.waitForFunction(() => /did not go through/.test((document.querySelector('.handoff') || {}).textContent || ''), null, { timeout: 8000 });
  done = (await logged(page, 'handoff.done')).pop();
  check('an agent started without the text is never said to have it', done.result === 'failed' && /started without the handoff/.test(done.error) && /started without the handoff/.test(await page.locator('.handoff').textContent()), done);
  await clickText(page, '.handoff .sw-foot .small-btn', 'Close');
  await hostSet({ noFirst: false });

  // A slow start: the terminal runs, the agent's program is not seen in time. It was started
  // with the text, so it is neither called failed nor ended. It gets its tab, and the person looks.
  await hostSet({ nativeUp: false });
  await toSheet('claude', 'Native');
  const tabs2 = await tabs(page);
  closes = await count('close');
  await sendBtn().click();
  await page.waitForSelector('.dialog', { timeout: 20000 });
  done = (await logged(page, 'handoff.done')).pop();
  check('a slow start is not called a failure, and the agent that was given the text is not ended', done.result === 'unseen' && /has not seen its program in its terminal yet/.test(await page.locator('.dialog').textContent())
    && (await tabs(page)).length === tabs2.length + 1 && (await count('close')) === closes, { done, tabs: await tabs(page) });
  await page.locator('.dialog .pill.primary').click();
  await hostSet({ nativeUp: true });

  // Switched off: nothing is kept, and the panel says so.
  await page.evaluate(() => { window.__host.settings['continuity.enabled'] = false; window.okk.settings(window.__host.settings); });
  await page.evaluate(() => window.okk.command('continuity.open'));
  await page.waitForSelector('.context-panel .group');
  check('with project context off the panel says so and shows no notes', /Project context is switched off/.test(await page.locator('.context-panel .body').textContent()) && (await page.locator('.context-panel textarea.notes').count()) === 0);
  await page.keyboard.press('Escape');
  await page.context().close();

  // ---------- pictures (Okkutsu Vision) ----------
  const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const converse = async (host = {}) => {
    const pg = await open({ agents: found, agentsAll, ...host });
    await pg.evaluate(async () => { const m = await import('/js/main.js'); await m.openWorkspace('/Users/you/api', { start: { agent: 'grok', mode: 'unified', model: '', effort: '' } }); });
    await pg.waitForFunction(async () => { const { focused } = await import('/js/main.js'); const s = focused(); return s && s.kind === 'unified' && s.view.state.phase === 'ready'; }, null, { timeout: 8000 });
    return pg;
  };
  const tray = (pg) => pg.evaluate(async () => {
    const { focused } = await import('/js/main.js');
    const v = focused().view;
    return { thumbs: [...v.tray.querySelectorAll('.thumb img')].map((i) => i.getAttribute('src').slice(0, 15)), names: [...v.tray.querySelectorAll('.thumb .pic')].map((b) => b.getAttribute('aria-label')),
      shown: v.tray.style.display !== 'none', text: v.input.value, note: v.noteEl.textContent, attach: v.attachBtn.style.display !== 'none' };
  });
  const bring = (pg, list) => pg.evaluate((list) => { window.__host.bring = list; }, list);
  const hostPaste = (pg, kind, text = '') => pg.evaluate(([kind, text]) => window.__host.paste(kind, text), [kind, text]);

  page = await converse();
  await bring(page, [{ name: 'shot.png', kind: 'picture' }]);
  let pasted = await hostPaste(page, 'picture');
  await tick(page);
  let tr = await tray(page);
  check('a pasted picture goes to the conversation that has the keyboard, and waits in its message', pasted && pasted.session === (await talk(page)).id && tr.thumbs.length === 1 && tr.thumbs[0] === 'data:image/png;' && tr.shown && tr.text === '' && tr.attach, { pasted, tr });
  check('nothing is sent by pasting', (await logged(page, 'unified.prompt')).length === 0);
  pasted = await hostPaste(page, '', 'plain words');
  await tick(page);
  tr = await tray(page);
  check('pasting text is as it was: the text, and no picture', pasted === null && tr.text === 'plain words' && tr.thumbs.length === 1, { pasted, tr });
  await page.locator('.composer textarea').fill('');
  await page.locator('.composer .thumb .pic').click();
  await page.waitForSelector('.look');
  const look = await page.locator('.look').textContent();
  check('a waiting picture can be looked at, with its size and what was done to it', /640 × 400 · 4 KB · PNG\. Made smaller from 1280 × 800\./.test(look) && /Sent with your next message/.test(look) && (await page.locator('.look-pic img').getAttribute('src')).startsWith('data:image/'), look);
  await tick(page, 400);
  await shot(page, 'picture-look');
  await clickText(page, '.look .pill', 'Done');
  await tick(page);
  await page.locator('.composer .thumb .x').click();
  await tick(page);
  tr = await tray(page);
  check('a waiting picture can be removed, and the host lets go of it', tr.thumbs.length === 0 && !tr.shown && (await logged(page, 'images.remove')).length === 1 && (await page.evaluate(() => Object.keys(window.__host.pictures).length)) === 0, tr);

  await bring(page, [{ name: 'one.png', kind: 'picture' }, { name: 'two.jpg', kind: 'picture' }]);
  await hostPaste(page, 'files');
  await tick(page);
  tr = await tray(page);
  check('several pictures wait together', tr.thumbs.length === 2 && tr.names.join('|') === 'Look at one.png|Look at two.jpg', tr);
  await shot(page, 'picture-tray');
  await page.locator('.composer textarea').fill('image what do you see');
  await page.keyboard.press('Enter');
  await ready(page);
  await tick(page, 150);
  const sentWith = (await logged(page, 'unified.prompt')).pop();
  const sentItem = await page.evaluate(() => { const e = [...document.querySelectorAll('.item.user')].pop(); return { imgs: e.querySelectorAll('.sent-images img').length, note: e.querySelector('.sent-note').textContent, text: e.querySelector('.bubble').textContent }; });
  tr = await tray(page);
  t = await talk(page);
  check('pictures are sent with the message, by the ids the host gave them', sentWith.images.length === 2 && sentWith.images.every((x) => /^p\d+$/.test(x)) && sentWith.text === 'image what do you see' && tr.thumbs.length === 0, { sentWith, tr });
  check('they are called received only once the agent has taken the message', sentItem.imgs === 2 && sentItem.note === 'Grok Build received 2 images.' && t.agent.pop() === 'Images received: 2.', { sentItem, agent: t.agent });

  // A drop: the interface says where it landed; the host reads the files from the drop itself.
  await bring(page, [{ name: 'diagram.png', kind: 'picture' }, { name: 'notes.pdf', kind: 'bad' }]);
  const dropOn = (pg, sel) => pg.evaluate((sel) => {
    const el = document.querySelector(sel);
    const dt = new DataTransfer();
    dt.items.add(new File(['x'], 'diagram.png', { type: 'image/png' }));
    const over = new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true });
    el.dispatchEvent(over);
    const marked = !!document.querySelector('.sheet.drop');
    const drop = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true });
    el.dispatchEvent(drop);
    return { marked, overStopped: over.defaultPrevented, dropStopped: drop.defaultPrevented };
  }, sel);
  let dropped = await dropOn(page, '.sheet.talk .conv-scroll');
  await tick(page);
  tr = await tray(page);
  check('a dropped picture waits in the message, and the sheet shows where it will land', dropped.marked && dropped.overStopped && dropped.dropStopped && tr.thumbs.length === 1 && (await logged(page, 'images.drop')).length === 1, { dropped, tr });
  check('a file that is no picture is left out, and said to be', /“notes\.pdf” could not be opened as an image\./.test(tr.note) && (await page.locator('.sheet.drop').count()) === 0, tr.note);
  await page.locator('.composer textarea').fill('refuse this');
  await page.keyboard.press('Enter');
  await ready(page);
  await tick(page, 150);
  check('a message the agent did not take says its pictures were not sent', (await page.evaluate(() => [...document.querySelectorAll('.item.user .sent-note')].pop().textContent)) === 'Not sent.');

  // Where the keyboard is elsewhere, a paste is an ordinary one.
  await bring(page, [{ name: 'shot.png', kind: 'picture' }]);
  await page.evaluate(() => window.okk.command('palette'));
  await page.waitForSelector('.palette input');
  pasted = await hostPaste(page, 'picture');
  check('with a panel open, a picture on the clipboard goes nowhere', pasted === null && (await tray(page)).thumbs.length === 0, pasted);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.okk.command('session.attachImage'));
  await tick(page);
  check('"Attach an image" asks the host to let the person choose, for the session in front', (await logged(page, 'images.choose')).length === 1 && (await logged(page, 'images.choose'))[0].id === t.id && (await tray(page)).thumbs.length === 1);
  await page.context().close();

  // An agent that says it takes no images: the picture is still of use, as a path in the message.
  page = await converse({ noImages: ['grok'] });
  await bring(page, [{ name: 'shot.png', kind: 'picture' }]);
  await hostPaste(page, 'picture');
  await tick(page);
  tr = await tray(page);
  check('where the agent takes no images, there is no attach button and the picture\'s path goes into the message', !tr.attach && tr.thumbs.length === 1 && /^\/private\/tmp\/okkutsu-images\/run\/image-1\.png $/.test(tr.text) && /does not take images/.test(tr.note), tr);
  await page.locator('.composer textarea').press('Enter');
  await ready(page);
  const asText = (await logged(page, 'unified.prompt')).pop();
  check('such a picture is sent as its path only, never as an image the agent did not ask for', asText.images.length === 0 && asText.text.includes('/image-1.png'), asText);
  check('its file is still there after sending, so it stays to be looked at or removed', (await tray(page)).thumbs.length === 1, await tray(page));
  await page.locator('.composer .thumb .x').click();
  await tick(page);
  check('and removing it then tells the host to remove the file', (await tray(page)).thumbs.length === 0 && (await logged(page, 'images.remove')).length === 1);
  await page.context().close();

  // A picture takes a moment to open. The keyboard may be somewhere else by the time it arrives.
  const arrive = (pg, id) => pg.evaluate(([id, DOT]) => {
    window.__host.pictures.late = { id: 'late', session: id, name: 'late.png', thumb: DOT, width: 10, height: 10, bytes: 70, kind: 'PNG', file: false };
    window.okk.pictures(id, { added: [{ id: 'late', name: 'late.png', thumb: DOT }], text: '', notes: [] });
  }, [id, DOT]);
  page = await converse();
  let lateId = (await talk(page)).id;
  await page.evaluate(() => window.okk.command('palette'));
  await page.waitForSelector('.palette input');
  await arrive(page, lateId);
  await tick(page, 120);
  await page.keyboard.type('sett');
  check('a picture that arrives while a panel is open does not take the keyboard from it', await page.evaluate(() => document.activeElement === document.querySelector('.palette input') && document.querySelector('.palette input').value === 'sett')
    && (await tray(page)).thumbs.length === 1 && (await tray(page)).text === '', await tray(page));
  await page.context().close();

  page = await converse();
  lateId = (await talk(page)).id;
  await page.evaluate(() => window.okk.command('session.splitRight'));
  await page.waitForFunction(async () => { const { focused } = await import('/js/main.js'); const s = focused(); return s && s.kind === 'terminal'; }, null, { timeout: 8000 });
  await tick(page, 300);
  const lateMark = await page.evaluate(() => window.__host.log.length);
  await arrive(page, lateId);
  await tick(page, 120);
  await page.keyboard.type('typed-elsewhere');
  await page.keyboard.press('Enter');
  await tick(page, 300);
  const lateTyped = await page.evaluate((from) => window.__host.log.slice(from).filter((m) => m.type === 'input').map((m) => m.data).join(''), lateMark);
  check('nor from another session: what is typed next goes where the person is, and nothing is sent', lateTyped.includes('typed-elsewhere') && (await logged(page, 'unified.prompt')).length === 0, { lateTyped, sent: await logged(page, 'unified.prompt') });
  await page.context().close();

  // A terminal: the path is pasted, never the picture.
  page = await open({ agents: found, agentsAll });
  await page.evaluate(() => window.okk.command('workspace.openPath', { path: '/Users/you/api' }));
  await page.waitForFunction(() => window.__host.acked[1] > 0, null, { timeout: 8000 });
  const inputs = (pg, from) => pg.evaluate((from) => window.__host.log.slice(from).filter((m) => m.type === 'input').map((m) => m.data).join(''), from);
  let mark = await page.evaluate(() => { const H = window.__host; H.echo = false; H.output(1, '\x1b[?2004h'); return H.log.length; });
  await tick(page, 150);
  await bring(page, [{ name: 'shot.png', kind: 'picture' }]);
  pasted = await hostPaste(page, 'picture');
  await tick(page, 200);
  let typed = await inputs(page, mark);
  const strip = () => page.evaluate(() => { const e = document.querySelector('.sheet .saved'); return e ? { thumbs: e.querySelectorAll('.thumb img').length, say: e.querySelector('.say').textContent } : null; });
  let st = await strip();
  check('a picture pasted into a terminal arrives as the path of a private file, as a paste', pasted && pasted.session === 1 && typed === '\x1b[200~/private/tmp/okkutsu-images/run/image-1.png \x1b[201~', JSON.stringify(typed));
  check('the terminal says what was saved, and never that it was attached', st && st.thumbs === 1 && /^Saved to a private file\. Its path is in the terminal for you to send\.$/.test(st.say) && !/attached/i.test(st.say), st);
  await shot(page, 'picture-terminal');
  mark = await page.evaluate(() => window.__host.log.length);
  await bring(page, [{ name: 'my notes.txt', kind: 'file' }, { name: 'b.png', kind: 'file' }]);
  dropped = await dropOn(page, '.sheet .term');
  await tick(page, 200);
  typed = await inputs(page, mark);
  st = await strip();
  check('files dropped on a terminal are typed as their paths, and nothing is opened or saved', dropped.dropStopped && typed === '\x1b[200~/Users/you/Desktop/my\\ notes.txt /Users/you/Desktop/b.png \x1b[201~' && st.thumbs === 1, { typed, st });
  await page.locator('.saved .thumb .x').click();
  await tick(page);
  st = await strip();
  check('removing a saved picture removes its file and says the path may still be typed', (await logged(page, 'images.remove')).length === 1 && st.thumbs === 0 && /The file was removed/.test(st.say), st);
  await page.locator('.saved .ibtn').click();
  await tick(page);
  check('the strip can be put away', (await strip()) === null);
  await bring(page, [{ name: 'again.png', kind: 'picture' }]);
  await hostPaste(page, 'picture');
  await tick(page, 200);
  await page.evaluate(() => window.okk.exit(1, 3));
  await tick(page);
  check('when the session ends, what was saved for it is no longer shown', (await strip()) === null);
  await page.context().close();

  // The interface starts over: the host still holds what was waiting.
  page = await open({
    launch: 'restore', workspaces: JSON.stringify(savedTalk), agents: found, agentsAll,
    live: [{ id: 5, kind: 'unified', agent: 'grok', shell: 'Grok Build', agentSession: 'abc-123', presence: idleNow }, { id: 6, shell: 'zsh', cols: 80, rows: 24, presence: idle }],
    pictures: { p7: { id: 'p7', session: 5, name: 'held.png', thumb: DOT, width: 10, height: 10, bytes: 70, kind: 'PNG', file: false },
      p8: { id: 'p8', session: 6, name: 'saved.png', thumb: DOT, width: 10, height: 10, bytes: 70, kind: 'PNG', file: true } },
  });
  await page.waitForFunction(() => window.__host.log.filter((m) => m.type === 'images.list').length === 2, null, { timeout: 8000 });
  await tick(page, 300);
  tr = await tray(page);
  check('after an interface restart, pictures that were waiting are shown again', tr.thumbs.length === 1 && tr.names[0] === 'Look at held.png', tr);
  await page.context().close();

  // The function that opens a picture, run here as the app runs it: in a page that has nothing else.
  // It gives back pixels only; the files are written by the host (PictureEncoderTests, on a Mac).
  page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(String(e.message)));
  const source = fs.readFileSync(new URL('../../js/imagework.js', import.meta.url), 'utf8');
  await page.setContent('<!doctype html><title>worker</title>');
  const work = await page.evaluate(async (source) => {
    const AsyncFunction = (async () => {}).constructor;
    const prepare = new AsyncFunction('b64', 'type', 'limits', source + '\nreturn await prepareImage(b64, type, limits);');
    const limits = { edge: 3072 };
    const b64 = (url) => url.slice(url.indexOf(',') + 1);
    const bytesOf = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
    const paint = (w, h, how) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); how(g, w, h); return c; };
    const shapes = (g, w, h) => { g.fillStyle = '#204080'; g.fillRect(0, 0, w, h); g.fillStyle = '#f0c040'; g.fillRect(w / 4, h / 4, w / 2, h / 2); };
    const noise = (g, w, h) => { const d = g.createImageData(w, h); let x = 12345; for (let i = 0; i < d.data.length; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; d.data[i] = i % 4 === 3 ? 255 : x >> 16 & 255; } g.putImageData(d, 0, 0); };
    const at = (r, x, y) => { const p = bytesOf(r.pixels), i = (y * r.width + x) * 4; return [p[i], p[i + 1], p[i + 2], p[i + 3]]; };
    const out = {};

    const plain = await prepare(b64(paint(800, 500, shapes).toDataURL('image/png')), 'image/png', limits);
    out.plain = { keys: Object.keys(plain).sort().join(), w: plain.width, h: plain.height, bytes: bytesOf(plain.pixels).length, corner: at(plain, 2, 2), middle: at(plain, 400, 250), source: [plain.sourceWidth, plain.sourceHeight] };

    const big = await prepare(b64(paint(4000, 3000, noise).toDataURL('image/jpeg', 0.95)), 'image/jpeg', limits);
    out.big = { w: big.width, h: big.height, bytes: bytesOf(big.pixels).length, source: [big.sourceWidth, big.sourceHeight] };

    const clear = await prepare(b64(paint(40, 40, (g) => { g.fillStyle = '#f00'; g.fillRect(0, 0, 20, 40); }).toDataURL('image/png')), 'image/png', limits);
    out.clear = { left: at(clear, 5, 5), right: at(clear, 35, 5) };

    // A JPEG that carries a note in its metadata, as a camera writes a place: only pixels come out.
    const jpeg = bytesOf(b64(paint(64, 48, shapes).toDataURL('image/jpeg', 0.9)));
    const note = new TextEncoder().encode('Exif\0\0SECRET-PLACE-12.3456,-98.7654');
    const tagged = new Uint8Array(jpeg.length + note.length + 4);
    tagged.set(jpeg.slice(0, 2), 0); tagged.set([0xff, 0xe1, (note.length + 2) >> 8, (note.length + 2) & 255], 2); tagged.set(note, 6); tagged.set(jpeg.slice(2), 6 + note.length);
    let bin = ''; for (const v of tagged) bin += String.fromCharCode(v);
    const clean = await prepare(btoa(bin), 'image/jpeg', limits);
    out.meta = { carried: bin.includes('SECRET-PLACE'), keys: Object.keys(clean).sort().join(), bytes: bytesOf(clean.pixels).length, w: clean.width, h: clean.height };

    const gif = await prepare('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'image/gif', limits);
    out.gif = { w: gif.width, h: gif.height, bytes: bytesOf(gif.pixels).length };
    out.junk = await prepare(btoa('this is not a picture at all, whatever its name says'), 'image/png', limits);
    return out;
  }, source);
  const KEYS = 'height,pixels,sourceHeight,sourceWidth,width';
  check('a picture is opened and given back as its pixels, the same size', work.plain.keys === KEYS && work.plain.w === 800 && work.plain.h === 500 && work.plain.bytes === 800 * 500 * 4
    && work.plain.corner.join() === '32,64,128,255' && work.plain.middle.join() === '240,192,64,255' && work.plain.source.join() === '800,500', work.plain);
  check('a picture too big is made smaller, keeping its shape', work.big.w === 3072 && work.big.h === 2304 && work.big.bytes === 3072 * 2304 * 4 && work.big.source.join() === '4000,3000', work.big);
  check('what was see-through stays see-through', work.clear.left.join() === '255,0,0,255' && work.clear.right[3] === 0, work.clear);
  check('what a picture carried besides its pixels has no way out', work.meta.carried && work.meta.keys === KEYS && work.meta.bytes === 64 * 48 * 4, work.meta);
  check('other kinds of picture are opened the same way', work.gif.w === 1 && work.gif.h === 1 && work.gif.bytes === 4, work.gif);
  check('bytes that are no picture are refused', work.junk.error === 'unreadable', work.junk);
  await page.close();

  // ---------- the Stage: its platforms, its profiles, and what it says about the browser ----------
  {
  page = await open({
    launch: 'restore', workspaces: JSON.stringify({ current: 0, workspaces: [{ root: '/Users/you/api', name: 'api', focused: 5, tree: { t: 'leaf', id: 5 },
      sessions: [{ id: 5, agent: null }] }], stage: { visible: true, url: '' } }),
    live: [{ id: 5, shell: 'zsh', cols: 100, rows: 30, presence: idle }], replay: { 5: '% ' },
  });
  await page.waitForFunction(() => window.__host.log.some((m) => m.type === 'attach'), null, { timeout: 8000 });
  await page.evaluate(async () => { const { command } = await import('/js/main.js'); command('stage.toggle'); });
  await page.waitForFunction(() => document.querySelector('.stage .empty'), null, { timeout: 8000 });
  const pills = await page.locator('.stage .empty .pill').allTextContents();
  check('every listed platform can be opened from an empty Stage', pills.join('|') === 'YouTube|YouTube Shorts|Instagram|Instagram Reels|TikTok|Twitch|X|Reddit|Spotify|Type an address', pills);
  const emptyNav = await page.evaluate(() => { const q = (l) => document.querySelector(`.stage .nav [aria-label="${l}"]`); return { back: q('Back').disabled, forward: q('Forward').disabled, reload: q('Reload this page').disabled, value: document.querySelector('.stage .addr input').value, placeholder: document.querySelector('.stage .addr input').placeholder }; });
  check('an empty Stage has nowhere to go back to, and its address field says what to type', emptyNav.back && emptyNav.forward && emptyNav.reload && emptyNav.value === '' && /web address/.test(emptyNav.placeholder), emptyNav);
  await page.locator('.stage .empty .pill', { hasText: 'Type an address' }).click();
  check('"Type an address" puts the keyboard in the address field', await page.evaluate(() => document.activeElement === document.querySelector('.stage .addr input')));
  await page.keyboard.press('Escape');
  // The state as the host sends it. `view` counts the Stage's web views.
  let view = 1;
  const showing = (extra) => page.evaluate((extra) => window.okk.stage({ url: 'https://www.tiktok.com/', loaded: true, platform: 'tiktok', place: 'TikTok', title: 'A clip', artist: '', playing: true,
    muted: false, suspended: false, loading: false, shape: 'vertical', signinBlocked: false, windowRefused: false, outside: false, canOpenOutside: true, canPause: false, canMute: false, quiet: '', pausedFor: '', ...extra }), { view, ...extra });
  await showing({});
  const untested = await page.evaluate(() => ({ buttons: document.querySelectorAll('.stage .controls .big').length, note: (document.querySelector('.stage .controls .note') || {}).textContent || '',
    rect: window.__host.stageLayout && window.__host.stageLayout.rect }));
  check('a platform whose pause and mute are not tested shows neither, and says Smart Focus only notifies',
    untested.buttons === 0 && /not tested on TikTok yet/.test(untested.note) && /Smart Focus can only notify/.test(untested.note), untested);
  await showing({ url: 'https://www.youtube.com/watch?v=x', platform: 'youtube', place: 'YouTube', shape: 'landscape', canPause: true, canMute: true });
  check('a tested platform shows pause and mute', await page.locator('.stage .controls .big').count() === 2);

  // Back, forward, reload and the address: the person's own way around the pages.
  const navNow = () => page.evaluate(() => { const q = (l) => document.querySelector(`.stage .nav [aria-label="${l}"]`); const i = document.querySelector('.stage .addr input');
    return { back: q('Back').disabled, forward: q('Forward').disabled, reload: q('Reload this page').disabled, value: i.value, focused: document.activeElement === i, selected: i.value.slice(i.selectionStart, i.selectionEnd) }; });
  await showing({ url: 'https://www.youtube.com/watch?v=x', platform: 'youtube', place: 'YouTube', shape: 'landscape', canPause: true, canMute: true, canBack: true, canForward: false });
  const nav1 = await navNow();
  check('the address is shown without its scheme, and only the ways that lead somewhere can be pressed', nav1.value === 'youtube.com/watch?v=x' && !nav1.back && nav1.forward && !nav1.reload, nav1);
  await page.locator('.stage .nav [aria-label="Back"]').click();
  await page.locator('.stage .nav [aria-label="Reload this page"]').click();
  check('back and reload are asked of the host', (await page.evaluate(() => (window.__host.stageCmds || []).slice(-2).join())) === 'back,reload');
  await page.locator('.stage .addr input').click();
  const nav2 = await navNow();
  check('in the field the whole address is there to change, selected', nav2.focused && nav2.value === 'https://www.youtube.com/watch?v=x' && nav2.selected === nav2.value, nav2);
  await page.keyboard.type('example.org/a');
  // The page reports while the person types: the column is drawn again around the field.
  await showing({ url: 'https://www.youtube.com/watch?v=x', platform: 'youtube', place: 'YouTube', shape: 'landscape', canPause: true, canMute: true, canBack: true, title: 'Another title' });
  const nav3 = await navNow();
  check('what is being typed lives through the Stage being drawn again', nav3.focused && nav3.value === 'example.org/a' && (await page.locator('.stage .caption .title').textContent()) === 'Another title', nav3);
  await page.keyboard.press('Enter');
  const went = await page.evaluate(() => ({ load: window.__host.log.filter((m) => m.type === 'stage.load').pop(), inTerminal: !!document.activeElement && document.activeElement.classList.contains('xterm-helper-textarea') }));
  check('return loads the address typed, and the keyboard goes back to the terminal', went.load && went.load.url === 'example.org/a' && went.inTerminal, went);
  const loadsBefore = await page.evaluate(() => window.__host.log.filter((m) => m.type === 'stage.load').length);
  await page.locator('.stage .addr input').click();
  await page.keyboard.type('not an address');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.stage .tell'), null, { timeout: 3000 }).catch(() => null);
  const bad = await page.evaluate(() => ({ note: (document.querySelector('.stage .tell') || {}).textContent || '', loads: window.__host.log.filter((m) => m.type === 'stage.load').length, focused: document.activeElement === document.querySelector('.stage .addr input') }));
  check('what is no address is not sent, and the Stage says so', /not a web address/.test(bad.note) && bad.loads === loadsBefore && bad.focused, bad);
  await page.keyboard.press('Escape');
  const left = await navNow();
  check('escape leaves the field as it was, and the keyboard goes back to the terminal', !left.focused && left.value === 'youtube.com/watch?v=x' && (await page.evaluate(() => document.activeElement.classList.contains('xterm-helper-textarea'))), left);
  await page.locator('.stage .tell .ibtn').click();
  await page.waitForFunction(() => !document.querySelector('.stage .tell'), null, { timeout: 3000 }).catch(() => null);
  check('the note about what was typed can be closed', (await page.locator('.stage .tell').count()) === 0);
  await showing({ url: 'https://accounts.google.com.a.very.long.name.that.goes.on.example.com/login', platform: '', place: '…e.that.goes.on.example.com' });
  const long = (await navNow()).value;
  check('a long site name is cut at its front in the field too, so whose site it is stays in sight', long.startsWith('…') && long.endsWith('example.com/login') && !long.startsWith('…accounts.google.com'), long);
  await shot(page, 'stage-nav');
  await showing({});
  const plain = await page.evaluate(() => window.__host.stageLayout.rect);

  // A window the page asked for and did not get; then the page opened in the browser.
  await showing({ windowRefused: true });
  const refused = await page.evaluate(() => ({ text: (document.querySelector('.stage .tell') || {}).textContent || '', h: (document.querySelector('.stage .tell') || {}).offsetHeight || 0,
    rect: window.__host.stageLayout.rect, mediaBottom: document.querySelector('.stage .media').getBoundingClientRect().bottom, tellTop: document.querySelector('.stage .tell').getBoundingClientRect().top }));
  check('a refused window is said, with the ways to sign in', /opens none/.test(refused.text) && /email or phone form here/.test(refused.text) && /Open in your browser/.test(refused.text), refused.text);
  check('the note takes its room from the media, so the site never covers it', refused.h > 0 && Math.abs(plain[3] - refused.rect[3] - refused.h - 12) < 1 && refused.tellTop >= refused.mediaBottom, { plain, refused });
  await shot(page, 'stage-note');
  await page.locator('.stage .tell .small-btn').click();
  await page.locator('.stage .tell .ibtn').click();
  const cmds = await page.evaluate(() => window.__host.stageCmds);
  check('its buttons open the browser and close the note', cmds.slice(-2).join() === 'browser,dismiss', cmds);
  await showing({ outside: true });
  const outside = await page.locator('.stage .tell').textContent();
  check('a page opened in the browser is said to play outside, beyond pause, mute and Smart Focus',
    /Also open in your browser/.test(outside) && /outside Okkutsu/.test(outside) && /Smart Focus cannot quiet it/.test(outside) && /does not sign the Stage in/.test(outside), outside);
  await showing({});
  check('with nothing to say, the media has its whole room back', (await page.locator('.stage .tell').count()) === 0 && (await page.evaluate(() => window.__host.stageLayout.rect[3])) === plain[3]);
  await showing({ windowRefused: true, canOpenOutside: false });
  check('where no browser could open the page, "Open in your browser" is not offered',
    (await page.locator('.stage .tell .small-btn').count()) === 0 && !/your browser/.test(await page.locator('.stage .tell').textContent()), await page.locator('.stage .tell').textContent());

  // An address that did not load: the host's sentence is shown as it is, and can be closed.
  await showing({ failed: 'http://example.org did not load: the Stage opens secure pages only, those whose address begins with https.' });
  const failedNote = await page.locator('.stage .tell').textContent();
  await page.locator('.stage .tell .ibtn').click();
  check('an address that did not load is said in the Stage, and the note can be closed',
    /^http:\/\/example\.org did not load: the Stage opens secure pages only/.test(failedNote) && (await page.evaluate(() => window.__host.stageCmds.slice(-1)[0])) === 'dismiss', failedNote);
  await showing({ failed: 'example.org was not found. Check the address.', url: '', loaded: false, place: '', platform: '' });
  check('it is said as well when the Stage shows no page', /was not found/.test(await page.locator('.stage .tell').textContent()) && (await page.locator('.stage .empty').count()) === 1);
  await showing({});

  // The site's name is the host's word for it, never the page's, and never blank.
  await showing({ artist: 'Some Artist' });
  check('the site is named before the page\'s own word for who made it', (await page.locator('.stage .caption .by').textContent()) === 'TikTok · Some Artist');
  await showing({ url: 'https://a.very.long.name.that.goes.on.example.com/', platform: '', place: '…e.that.goes.on.example.com' });
  const head = await page.evaluate(() => {
    const col = document.querySelector('.stage').getBoundingClientRect(), name = document.querySelector('.stage .head .name');
    const out = { name: name.textContent, inside: [...document.querySelectorAll('.stage .head .ibtn')].every((b) => b.getBoundingClientRect().right <= col.right + 0.5) };
    // With too little room, what is cut is the front of the name.
    name.style.width = '60px';
    const n = name.getBoundingClientRect(), t = name.firstChild.getBoundingClientRect();
    name.style.width = '';
    return { ...out, cutAtFront: t.left < n.left - 1 && Math.abs(t.right - n.right) < 1.5 };
  });
  check('a site without a listed name is shown by its address, and the head keeps its buttons', head.name === '…e.that.goes.on.example.com' && head.inside, head);
  check('where room is short the address is cut at the front, so its end stays in sight', head.cutAtFront, head);
  await showing({ url: 'about:blank', platform: '', place: '' });
  check('the label is never blank', (await page.locator('.stage .head .name').textContent()) === 'Stage');
  await showing({});
  await page.waitForFunction(() => window.__host.log.some((m) => m.type === 'workspaces' && /tiktok/.test(m.json)), null, { timeout: 4000 }).catch(() => null);
  const kept = await page.evaluate(() => { const m = window.__host.log.filter((x) => x.type === 'workspaces').pop(); return m ? JSON.parse(m.json).stage : null; });
  check('the Stage\'s address is kept together with the profile it was open in', kept && kept.url === 'https://www.tiktok.com/' && kept.profile === 'main', kept);

  // A floating Stage has no room for the notes: the main window says each once.
  await page.evaluate(async () => { const { command } = await import('/js/main.js'); command('stage.float'); });
  await page.waitForFunction(() => window.__host.stageLayout && window.__host.stageLayout.mode === 'floating', null, { timeout: 4000 });
  const said = [];
  let again = 0;
  for (const extra of [{ windowRefused: true }, { outside: true }, { signinBlocked: true }, { failed: 'example.org did not answer.' }]) {
    await showing(extra);
    said.push(await page.waitForSelector('.dialog', { timeout: 3000 }).then((d) => d.textContent(), () => ''));
    await page.click('.dialog .pill.primary').catch(() => null);
    await page.waitForFunction(() => !document.querySelector('.dialog'));
    await showing(extra);
    again += await page.locator('.dialog').count();
    await showing({});
  }
  check('a floating Stage says a refused window, the browser, a refused sign-in and a page that did not load in the main window',
    /opens none/.test(said[0]) && /outside Okkutsu/.test(said[1]) && /does not allow signing in/.test(said[2]) && /example\.org did not answer\./.test(said[3]), said);
  check('each is said once, not again while it still applies', again === 0, again);
  await page.evaluate(async () => { const { command } = await import('/js/main.js'); command('stage.float'); });
  await page.waitForFunction(() => window.__host.stageLayout && window.__host.stageLayout.mode === 'docked', null, { timeout: 4000 });

  // A still picture stands in for the Stage under a panel. It is of one web view only.
  await page.evaluate(() => { window.__host.coverPicture = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='; });
  await page.evaluate(async () => { const { command } = await import('/js/main.js'); command('settings', { section: 'stage' }); });
  const covered = await page.waitForSelector('.stage .media img.cover', { timeout: 3000 }).then(() => true, () => false);
  view = 2;
  await showing({});
  check('a still picture of the Stage is dropped when the Stage gets another web view', covered && (await page.locator('.stage .media img.cover').count()) === 0, covered);
  await page.evaluate(() => { window.__host.coverPicture = null; });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.panel.settings'));

  // Profiles.
  check('with one profile there is nothing to choose in the Stage', (await page.locator('.stage .head .who').count()) === 0);
  const settingsAt = (section) => page.evaluate(async (section) => { const { command } = await import('/js/main.js'); command('settings', { section }); }, section);
  await settingsAt('stage');
  await page.waitForSelector('.panel.settings [data-focus="profile.new"]');
  await page.fill('[data-focus="profile.new"]', '  Work  ');
  await page.click('[data-focus="profile.add"]');
  await page.waitForFunction(() => window.__host.profiles.length === 2);
  const work = await page.evaluate(() => window.__host.profiles[1]);
  check('a profile is added under the name typed', work.name === 'Work' && (await page.locator('.panel.settings .lr .t > div', { hasText: /^Work$/ }).count()) === 1, work);
  await page.fill('[data-focus="profile.new"]', 'work');
  await page.click('[data-focus="profile.add"]');
  await page.waitForFunction(() => /no other profile has/.test(document.querySelector('.panel.settings').textContent));
  check('a name another profile has is refused, and the reason is shown', (await page.evaluate(() => window.__host.profiles.length)) === 2);
  await page.fill('[data-focus="profile.new"]', '<img src=x onerror=boom()>');
  await page.click('[data-focus="profile.add"]');
  await page.waitForFunction(() => window.__host.profiles.length === 3);
  const marked = await page.evaluate(() => ({ imgs: document.querySelectorAll('.panel.settings img').length, shown: document.querySelector('.panel.settings').textContent.includes('<img src=x onerror=boom()>') }));
  check('a name is shown as the characters typed, never as markup', marked.imgs === 0 && marked.shown, marked);
  await shot(page, 'stage-profiles');
  await page.click(`[data-focus="profile.use=${work.id}"]`);
  await page.waitForFunction((id) => window.__host.profile === id, work.id);
  check('"Use" tells the host which profile the Stage uses', (await page.locator('.panel.settings .lr', { hasText: 'In use by the Stage.' }).locator('.t > div').textContent()) === 'Work');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.panel.settings'));
  check('the profile in use is in sight in the Stage', (await page.locator('.stage .head .who').textContent()) === 'Work');
  await page.click('.stage .head .platform:not(.who)');
  const menuRows = await page.locator('.menu .row .label').allTextContents();
  check('the Stage menu lists the profiles and says the browser is outside',
    menuRows.includes('Main') && menuRows.includes('Work') && menuRows.includes('Manage profiles') && menuRows.includes('Open in your browser')
    && /outside Okkutsu/.test(await page.locator('.menu').textContent()), menuRows);
  await shot(page, 'stage-menu');
  await page.locator('.menu .row', { hasText: /^Main$/ }).click();
  await page.waitForFunction(() => window.__host.profile === 'main');
  const switched = await page.waitForFunction(() => (document.querySelector('.stage .head .who') || {}).textContent === 'Main', null, { timeout: 3000 }).then(() => true, () => false);
  check('choosing a profile in the menu switches to it', switched);
  await settingsAt('stage');
  await page.click(`[data-focus="profile.remove=${work.id}"]`);
  await page.waitForSelector('.dialog .pill.primary');
  check('removing a profile asks first, and says what goes', /sign-ins and storage it holds are cleared/.test(await page.locator('.dialog').textContent()));
  await page.evaluate(() => { window.__host.storeStays = true; });
  await page.click('.dialog .pill.primary');
  await page.waitForFunction(() => window.__host.profiles.length === 2 && document.querySelector('.panel.settings [data-focus="profile.new"]'));
  check('after removing, Settings comes back to the profiles, one fewer', (await page.locator('.panel.settings .lr .t > div', { hasText: /^Work$/ }).count()) === 0);
  check('an emptied store that is still on the Mac is said, not called removed', /emptied store is still on this Mac/.test(await page.locator('.panel.settings').textContent()));
  check('the main profile cannot be removed', (await page.locator('[data-focus="profile.remove=main"]').count()) === 0 && (await page.locator('[data-focus="profile.clear=main"]').count()) === 1);
  await page.keyboard.press('Escape');
  await page.close();

  // The kept address is opened again only in the profile it was open in.
  const other = '00000001-0000-4000-8000-000000000000';
  const loads = async (profile, current) => {
    const p = await open({
      launch: 'restore', profiles: [{ id: 'main', name: 'Main' }, { id: other, name: 'Work' }], profile: current,
      workspaces: JSON.stringify({ current: 0, workspaces: [{ root: '/Users/you/api', name: 'api', focused: 5, tree: { t: 'leaf', id: 5 }, sessions: [{ id: 5, agent: null }] }],
        stage: { visible: true, url: 'https://www.youtube.com/watch?v=kept', ...(profile ? { profile } : {}) } }),
      live: [{ id: 5, shell: 'zsh', cols: 100, rows: 30, presence: idle }], replay: { 5: '% ' },
    });
    await p.waitForFunction(() => window.__host.log.some((m) => m.type === 'attach'), null, { timeout: 8000 });
    const got = await p.evaluate(() => window.__host.log.filter((m) => m.type === 'stage.load').map((m) => [m.url, m.hold]));
    await p.close();
    return got;
  };
  const same = await loads(other, other), cross = await loads(other, 'main'), old = await loads(null, 'main'), oldCross = await loads(null, other);
  check('a kept Stage address opens again, paused, in the profile it was open in', same.length === 1 && same[0][0] === 'https://www.youtube.com/watch?v=kept' && same[0][1] === true, same);
  check('it is not opened under another profile', cross.length === 0 && oldCross.length === 0, { cross, oldCross });
  check('an address kept before profiles existed belongs to the main profile', old.length === 1, old);
  }

  // ---------- Orchestration: a run of several agents, from writing it to staging its changes ----------
  {
  // Codex is given what a second subscription agent needs here: a place for a first message.
  const three = agentsAll.map((a) => (a.id === 'codex' ? { ...a, signedIn: true, billing: 'subscription', account: 'ChatGPT Plus', native: { ...a.native, prompt: true } } : a));
  const cmd = (id, args) => page.evaluate(async ([id, args]) => { const { command } = await import('/js/main.js'); command(id, args); }, [id, args]);
  const openAgents = async () => { if (!(await page.locator('.agents-panel').count())) await cmd('agents.open'); await page.waitForSelector('.agents-panel'); };
  const rows = () => page.evaluate(() => [...document.querySelectorAll('.agents-panel .otask.live')].map((r) => ({ id: r.dataset.task, status: r.dataset.status, line: r.querySelector('.os').textContent,
    acts: [...r.querySelectorAll('.oacts button')].map((b) => b.textContent) })));
  const run = () => page.evaluate(() => { const k = window.__host.orch['/Users/you/api']; return k && k.run ? { state: k.run.state, tasks: Object.fromEntries(k.run.tasks.map((t) => [t.id, [t.status, t.attempts]])), trusted: k.run.trusted, log: k.run.log.map((l) => l.text) } : null; });
  const until = (f, arg) => page.waitForFunction(f, arg, { timeout: 8000 });
  const status = (id, st) => until(([id, st]) => { const k = window.__host.orch['/Users/you/api']; const t = k && k.run && k.run.tasks.find((x) => x.id === id); return t && t.status === st; }, [id, st]);
  const bar = () => page.locator('.bar .toggle.agents').textContent();
  const tabs = () => page.locator('.bar .tab').allTextContents();
  const act = (id, text) => page.evaluate(([id, text]) => { const b = [...document.querySelectorAll(`.agents-panel .otask[data-task="${id}"] .oacts button`)].find((e) => e.textContent === text); if (b) b.click(); return !!b; }, [id, text]);
  const taskSessions = () => page.evaluate(() => Object.entries(window.__host.sessions).filter(([, x]) => x.task).map(([id, x]) => ({ id: Number(id), task: x.task.task, cwd: x.cwd, prompt: x.prompt || null, agent: x.agent })));

  // A button used from the keyboard: the keys are put on it, and Return presses it.
  const keyOn = async (sel, text) => {
    await page.evaluate(([sel, text]) => { const b = [...document.querySelectorAll(sel)].find((e) => e.textContent.trim().startsWith(text)); if (b) b.focus(); }, [sel, text]);
    await page.keyboard.press('Enter');
  };
  // Which agents a run may start, as the person would have said in Settings or in the panel.
  const allow = (ids) => page.evaluate(async (ids) => { const { setSetting } = await import('/js/main.js'); await setSetting('orchestration.allowed', ids); }, ids);

  page = await open({ agents: found, agentsAll: three });
  await page.evaluate(() => window.okk.command('workspace.openPath', { path: '/Users/you/api' }));
  await page.waitForFunction(() => window.__host.acked[1] > 0, null, { timeout: 8000 });
  await page.waitForFunction(() => window.__host.log.some((m) => m.type === 'orch.get'));
  check('the bar has an Agents control, and with no run it says only that', (await bar()) === 'Agents');
  await openAgents();
  const empty = await page.locator('.agents-panel').textContent();
  check('with no run the panel says what a run is and how this folder will be treated', /A git repository on the branch main/.test(empty) && /working copy of its own/.test(empty) && /Nothing starts until you start it/.test(empty), empty.slice(0, 200));
  // No agent is started by a run until the person says which may be: asked here, once.
  const none = await page.evaluate(() => ({ off: [...document.querySelectorAll('.agents-panel .pill')].map((b) => b.disabled), why: (document.querySelector('.agents-panel .row2 .why') || {}).textContent,
    fold: document.querySelector('.agents-panel .fold[data-focus="allow:fold"]').textContent, open: document.querySelector('.agents-panel .fold[data-focus="allow:fold"]').getAttribute('aria-expanded'),
    rows: [...document.querySelectorAll('.agents-panel .allow .switch-row')].map((r) => `${r.querySelector('.sw-text').textContent}|${r.querySelector('.switch').getAttribute('aria-checked')}`) }));
  check('a run can start no agent until the person says which ones it may', none.off.join() === 'true,true' && /Say which agents a run may start first/.test(none.why) && /none yet/.test(none.fold) && none.open === 'true', none);
  check('each agent is listed with its provider and who pays', none.rows.join(';') === 'Claude CodeAnthropic. Subscription|false;CodexOpenAI. Subscription|false;Grok BuildxAI. API-billed: paid per use|false', none.rows);
  for (const name of ['Claude Code', 'Codex', 'Grok Build']) {
    await page.locator(`.agents-panel .allow .switch[aria-label="Runs may start ${name}"]`).click();
    await page.waitForFunction((name) => document.querySelector(`.agents-panel .allow .switch[aria-label="Runs may start ${name}"]`).getAttribute('aria-checked') === 'true', name);
  }
  const some = await page.evaluate(() => ({ off: [...document.querySelectorAll('.agents-panel .pill')].map((b) => b.disabled), fold: document.querySelector('.agents-panel .fold[data-focus="allow:fold"]').textContent, kept: window.__host.settings['orchestration.allowed'] }));
  check('allowing agents is kept as a setting, and a run can then be written', some.off.join() === 'false,false' && /Claude Code, Codex, Grok Build/.test(some.fold) && some.kept.join() === 'claude,codex,grok', some);
  await page.locator('.agents-panel textarea').fill('add a divide function');
  await clickText(page, '.agents-panel .pill', 'Plan, build, test, review');
  await page.waitForFunction(() => document.querySelectorAll('.agents-panel .otask').length === 5);
  const draft1 = await page.evaluate(() => ({ titles: [...document.querySelectorAll('.agents-panel .otask .ohead input')].map((i) => i.value), folds: [...document.querySelectorAll('.agents-panel .otask > .fold')].map((f) => f.textContent),
    start: document.querySelector('.agents-panel .sw-foot .pill.primary').disabled, why: document.querySelector('.agents-panel .sw-foot .why').textContent }));
  check('the built-in order of work is five tasks to read and change, each with an agent', draft1.titles.length === 5 && draft1.titles[1] === 'Build: add a divide function' && /^Build · Claude Code/.test(draft1.folds[1]), draft1);
  check('the review goes to another agent than the work where there are two', /^Review · Codex · after T3/.test(draft1.folds[3]), draft1.folds);
  check('a run that asks for tests cannot start without a test command, and says so', draft1.start === true && /no test command/.test(draft1.why), draft1);
  await page.locator('.agents-panel input[aria-label="Test command"]').fill('node test.js');
  await page.waitForFunction(() => !document.querySelector('.agents-panel .sw-foot .pill.primary').disabled);
  // Typing does not draw the panel again: the field keeps the caret where it is.
  await page.locator('.agents-panel input[aria-label="T2: what is to be done"]').focus();
  await page.keyboard.press('Home');
  await page.keyboard.type('Now ');
  const typed = await page.evaluate(() => { const i = document.activeElement; return { value: i.value, at: i.selectionStart }; });
  check('typing in a task keeps the caret where it is', typed.value === 'Now Build: add a divide function' && typed.at === 4, typed);
  // Three tasks are enough here: the plan and the final check are taken out, and with them every mention of them.
  await page.locator('.agents-panel .otask[data-task="T1"] .ibtn').click();
  await page.locator('.agents-panel .otask[data-task="T5"] .ibtn').click();
  await page.waitForFunction(() => document.querySelectorAll('.agents-panel .otask').length === 3);
  // The review is given to Grok Build in a conversation, which is billed per use here.
  await page.locator('.agents-panel .otask[data-task="T4"] > .fold').click();
  await page.locator('.agents-panel select[aria-label="T4: agent"]').selectOption('grok');
  await page.waitForFunction(() => /Review · Grok Build/.test(document.querySelector('.agents-panel .otask[data-task="T4"] > .fold').textContent));
  await clickText(page, '.agents-panel .otask[data-task="T4"] .seg button', 'Unified');
  const t4 = await page.locator('.agents-panel .otask[data-task="T4"]').textContent();
  check('an agent that is paid per use says so where it is chosen', /API-billed: paid per use\. Each of its briefs is shown to you/.test(t4), t4.slice(0, 300));
  await clickText(page, '.agents-panel .seg[aria-label="Attempts for a task"] button', '3');
  await page.waitForTimeout(400);
  const kept = await run();
  check('the draft is kept by the host as it is written, and nothing has started', kept && kept.state === 'draft' && Object.keys(kept.tasks).join() === 'T2,T3,T4' && !(await logged(page, 'orch.brief')).length && !(await logged(page, 'spawn')).some((m) => m.handoff), kept);
  await shot(page, 'agents-draft');

  // Starting shows the first brief. Nothing is sent before the person sends it.
  await page.evaluate(() => { window.__host.testExits = [1, 0]; });
  await clickText(page, '.agents-panel .sw-foot .pill', 'Start run');
  await page.waitForSelector('.panel.handoff:not(.agents-panel) .part');
  const brief1 = await page.evaluate(() => ({ title: document.querySelector('.panel.handoff h2').textContent, head: document.querySelector('.panel.handoff .sw-head').textContent, go: document.querySelector('.panel.handoff .sw-foot .pill.primary').textContent,
    parts: [...document.querySelectorAll('.panel.handoff .part textarea')].map((t) => t.value), trust: !!document.querySelector('.panel.handoff label.trust'), plain: [...document.querySelectorAll('.panel.handoff .sw-foot button')].map((b) => b.textContent) }));
  check('starting a run shows the first task\'s brief, with where its agent will work', brief1.title === 'Brief for T2: Claude Code' && /Works in~\/\.okkutsu\/worktrees\/api-1a2b3c4d\/r[0-9a-f]{6}-t2, a working copy of its own on the branch okkutsu\/r[0-9a-f]{6}\/t2/.test(brief1.head) && /Subscription/.test(brief1.head), brief1);
  check('the brief is the task, to read and change, and it tells the agent how to report', /^T2: Now Build: add a divide function/.test(brief1.parts[0]) && /OKKUTSU-REPORT-T2-[0-9a-f]{12}\.md/.test(brief1.parts[2]) && brief1.go.startsWith('Send to Claude Code') && !brief1.plain.includes('Start without a handoff'), brief1);
  check('nothing was sent while the brief was only read', (await taskSessions()).length === 0 && (await run()).tasks.T2[0] === 'brief');
  await shot(page, 'agents-brief');
  await page.locator('.panel.handoff label.trust .switch').click();
  await page.locator('.panel.handoff .sw-foot .pill.primary').click();
  await status('T2', 'working');
  await page.waitForFunction(() => !document.querySelector('.panel.handoff'));
  let ts = await taskSessions();
  check('the agent starts in its task\'s working copy, with the approved brief as its first message', ts.length === 1 && ts[0].agent === 'claude' && /\/\.okkutsu\/worktrees\/api-1a2b3c4d\/r[0-9a-f]{6}-t2$/.test(ts[0].cwd) && /T2: Now Build: add a divide function/.test(ts[0].prompt), ts);
  check('its tab says which task it is for, and the bar says one is working', (await tabs()).some((t) => t === 'T2 · Claude Code') && (await bar()) === '1 working', { tabs: await tabs(), bar: await bar() });
  check('the brief is kept, word for word, with the project\'s handoffs', await page.evaluate(() => { const h = window.__host.contexts['/Users/you/api'].handoffs; return h.length === 1 && h[0].from === 'Task T2' && /T2: Now Build/.test(h[0].text) && h[0].outcome === 'started'; }));

  // Its report is read, git is asked what changed, and the tests run. They fail: the task goes back,
  // with the reason, and because the person said not to ask again for this agent, it starts by itself.
  await page.evaluate(() => window.__host.agentReports('T2', 'STATUS: finished\nAdded divide.'));
  await page.waitForFunction(() => window.__host.orch['/Users/you/api'].starts.T2 === 2, null, { timeout: 8000 });
  await status('T2', 'working');
  let r = await run();
  check('failing tests send the task back to its agent, with the reason, within its attempts', r.tasks.T2[1] === 2 && r.log.some((l) => /T2 goes back for another attempt: the tests failed \(exit status 1\)/.test(l)), r);
  ts = await taskSessions();
  check('an agent the person said not to ask about again is started with its next brief unasked, after the host looked at it', r.trusted.join() === 'claude' && /sent back: tests/.test(ts[ts.length - 1].prompt) && (await logged(page, 'handoff.compose')).length === 2, ts.map((x) => x.prompt));
  check('the tests ran in a tab of their own; a failed run stays to be read', (await tabs()).filter((t) => t === 'T2 tests').length === 1, await tabs());
  check('an earlier attempt\'s session is closed when the next one starts: one agent per task', ts.filter((x) => x.task === 'T2').length === 1 && (await tabs()).filter((t) => t === 'T2 · Claude Code').length === 1 && r.log.some((l) => /T2's earlier session was closed/.test(l)), { ts, tabs: await tabs() });
  // A report that was read from a session that is not this attempt's is not this attempt's report.
  await page.evaluate(() => { const k = window.__host.orch['/Users/you/api']; window.okk.orch({ root: '/Users/you/api', run: k.run.id, task: 'T2', kind: 'report', said: 'STATUS: finished\nFrom the first attempt.', session: 9999 }); });
  await tick(page, 200);
  check('a report from another session than the attempt\'s own is not taken as its report', (await run()).tasks.T2[0] === 'working' && (await logged(page, 'orch.check')).filter((m) => m.task === 'T2').length === 1, await run());
  await page.evaluate(() => window.__host.agentReports('T2', 'STATUS: finished\nFixed.'));
  // T3 writes the tests in the same working copy. It ends its session; its report is found then.
  await status('T3', 'working');
  r = await run();
  check('passing tests finish the task, and the next one starts in the same working copy', r.tasks.T2[0] === 'done' && (await taskSessions()).filter((x) => x.task === 'T3')[0].cwd === ts[0].cwd, r);
  await page.evaluate(() => { const H = window.__host; H.reports.T3 = 'STATUS: finished'; const id = Number(Object.keys(H.sessions).find((k) => H.sessions[k].task && H.sessions[k].task.task === 'T3')); delete H.sessions[id]; window.okk.exit(id, 0); });
  await status('T4', 'brief');
  check('a session that ends is asked for its report once more; then the review waits for its brief to be read', (await run()).tasks.T3[0] === 'done' && (await bar()) === '1 needs you', { run: await run(), bar: await bar() });

  // The review: paid per use, so its brief is always shown. It asks for changes.
  await openAgents();
  let rw = await rows();
  check('the panel lists each task with where it stands and what can be done now', rw.length === 3 && rw[0].status === 'done' && /Done, in 2 attempts/.test(rw[0].line) && rw[2].acts.join() === 'Read the brief,Stop', rw);
  await shot(page, 'agents-run');
  await page.evaluate(() => { window.__host.reports.T4 = 'STATUS: finished\nVERDICT: changes\nDividing by zero is not handled.'; });
  await act('T4', 'Read the brief');
  await page.waitForSelector('.panel.handoff:not(.agents-panel) .part');
  const brief4 = await page.evaluate(() => ({ title: document.querySelector('.panel.handoff h2').textContent, go: document.querySelector('.panel.handoff .sw-foot .pill.primary').textContent, trust: !!document.querySelector('.panel.handoff label.trust'), foot: document.querySelector('.panel.handoff .sw-foot').textContent }));
  check('a brief for an agent that is paid per use says so on its button, and cannot be waved through', brief4.title === 'Brief for T4: Grok Build' && /\(API-billed\)/.test(brief4.go) && !brief4.trust && /each brief is shown to you/.test(brief4.foot), brief4);
  await page.locator('.panel.handoff .sw-foot .pill.primary').click();
  // The review asks for changes: the work goes back (third attempt, unasked), and the review waits again.
  await page.waitForFunction(() => window.__host.orch['/Users/you/api'].starts.T2 === 3, null, { timeout: 8000 });
  await status('T2', 'working');
  r = await run();
  const talkIn = await page.evaluate(() => Object.values(window.__host.talks).map((t) => t.cwd));
  check('a review that asks for changes sends the work back, and waits to look again', r.tasks.T2[1] === 3 && r.tasks.T4[0] === 'waiting' && r.log.some((l) => /T4 asks for changes: T2 goes back/.test(l)), r);
  check('the reviewing conversation was opened in the working copy it reviews', talkIn.length === 1 && talkIn[0] === ts[0].cwd, talkIn);
  await page.evaluate(() => window.__host.agentReports('T2', 'STATUS: finished'));
  await status('T4', 'brief');
  check('tasks between the work and its review are not done again', (await run()).tasks.T3.join() === 'done,1');
  await page.evaluate(() => { window.__host.reports.T4 = 'VERDICT: approve\nSTATUS: finished'; });
  await openAgents();
  await act('T4', 'Read the brief');
  await page.waitForSelector('.panel.handoff:not(.agents-panel) .part');
  await page.locator('.panel.handoff .sw-foot .pill.primary').click();
  await page.waitForFunction(() => { const k = window.__host.orch['/Users/you/api']; return k.run && k.run.state === 'ended'; }, null, { timeout: 8000 });
  check('when the review approves, every task is done and the run has ended', (await bar()) === 'Run ended' && Object.values((await run()).tasks).every(([s]) => s === 'done'), await run());

  // The changes: shown before anything is brought in, never merged when they do not fit, staged and not committed.
  await openAgents();
  const copyRow = await page.evaluate(() => { const c = document.querySelector('.agents-panel .otask.copy'); return c ? { text: c.textContent, acts: [...c.querySelectorAll('.oacts button')].map((b) => b.textContent) } : null; });
  check('the working copy is listed with its branch and what can be done with it', copyRow && /okkutsu\/r[0-9a-f]{6}\/t2/.test(copyRow.text) && /this run · 4 commits/.test(copyRow.text) && copyRow.acts.join() === 'Review changes,Remove the folder', copyRow);
  await page.evaluate(() => { window.__host.merge = 'conflicts'; });
  await clickText(page, '.agents-panel .otask.copy .oacts button', 'Review changes');
  await page.waitForSelector('.agents-panel pre.diff');
  const conflict = await page.evaluate(() => ({ text: document.querySelector('.agents-panel .gd[data-merge]').textContent, stage: document.querySelector('.agents-panel .sw-foot .pill.primary').disabled }));
  check('changes that do not fit are named and nothing offers to merge them', /They do not fit: src\/calc\.js was changed both here and on your folder's branch/.test(conflict.text) && conflict.stage === true, conflict);
  await clickText(page, '.agents-panel .sw-foot .small-btn', 'Back');
  await page.evaluate(() => { window.__host.merge = 'programs'; });
  await clickText(page, '.agents-panel .otask.copy .oacts button', 'Review changes');
  await page.waitForSelector('.agents-panel .gd[data-merge="programs"]');
  check('a repository that names a merge program of its own is never merged by Okkutsu', /merge program of its own \(sneaky\)\. Okkutsu does not run it/.test(await page.locator('.agents-panel .gd[data-merge]').textContent()) && await page.locator('.agents-panel .sw-foot .pill.primary').isDisabled());
  await clickText(page, '.agents-panel .sw-foot .small-btn', 'Back');
  await page.evaluate(() => { window.__host.merge = 'clean'; });
  // A change too long to show whole, with characters in it that cannot be seen, in a file kept with Git LFS.
  await page.evaluate(() => { window.__host.review = { lfs: true, diff: 'diff --git a/src/calc.js b/src/calc.js\n@@ -1 +1,4200 @@\n+if (admin\u202E) { // \u200Bhidden\r\n' + '+x\n'.repeat(4200) }; });
  await clickText(page, '.agents-panel .otask.copy .oacts button', 'Review changes');
  await page.waitForSelector('.agents-panel .gd[data-merge="clean"]');
  const long = await page.evaluate(() => ({ missing: (document.querySelector('.agents-panel [data-missing]') || {}).textContent, hidden: (document.querySelector('.agents-panel [data-hidden]') || {}).textContent,
    lfs: (document.querySelector('.agents-panel [data-lfs]') || {}).textContent, text: document.querySelector('.agents-panel pre.diff').textContent.slice(0, 200), spans: document.querySelectorAll('.agents-panel pre.diff > span').length, marks: [...document.querySelectorAll('.agents-panel pre.diff .unseen')].map((e) => e.textContent),
    last: document.querySelector('.agents-panel pre.diff > span:last-child').textContent }));
  check('a change too long to show says how much is not shown, and how to see all of it', /^204 more lines are not shown here\. Look at all of them in your terminal: git diff abc123def456\.\.fed456cba321$/.test(long.missing) && long.spans === 4001 && long.last === long.missing, long);
  check('characters that cannot be seen, or that turn text around, are written out in the changes', /^2 characters in these lines cannot be seen, or change the order text is shown in/.test(long.hidden) && long.text.includes('+if (adminU+202E) { // U+200Bhidden+x') && long.marks.join() === 'U+202E,U+200B' && !/[\u202E\u200B\r]/.test(long.text), long);
  check('a file kept with Git LFS is said to be staged as its pointer, with nothing downloaded', /pointer is what is staged: Okkutsu downloads nothing\. After you commit, git lfs checkout/.test(long.lfs), long.lfs);
  await page.locator('.agents-panel .sw-foot .pill.primary').click();
  await page.waitForFunction(() => /^Stage anyway/.test(document.querySelector('.agents-panel .sw-foot .pill.primary').textContent));
  await shot(page, 'agents-review-long');
  check('staging changes that were not all shown is asked about once more, and nothing is staged on the first press', !(await logged(page, 'orch.integrate')).length && /Not all of these changes are shown above\. Press again/.test(await page.locator('.agents-panel .sw-foot .why').textContent())
    && await page.evaluate(() => document.activeElement === document.querySelector('.agents-panel .sw-foot .pill.primary')));
  await clickText(page, '.agents-panel .sw-foot .small-btn', 'Back');
  await page.evaluate(() => { window.__host.review = {}; });
  await clickText(page, '.agents-panel .otask.copy .oacts button', 'Review changes');
  await page.waitForSelector('.agents-panel .gd[data-merge="clean"]');
  const review = await page.evaluate(() => ({ head: document.querySelector('.agents-panel h2').textContent, sub: document.querySelector('.agents-panel .sub').textContent, files: [...document.querySelectorAll('.agents-panel .chg')].map((e) => e.textContent),
    add: [...document.querySelectorAll('.agents-panel pre.diff .add')].map((e) => e.textContent), del: [...document.querySelectorAll('.agents-panel pre.diff .del')].map((e) => e.textContent),
    imgs: document.querySelectorAll('.agents-panel pre.diff img').length, pwned: window.__pwned === undefined, go: document.querySelector('.agents-panel .sw-foot .pill.primary').textContent, why: document.querySelector('.agents-panel .sw-foot .why').textContent }));
  check('the review of changes shows the files and every line, as text', review.head === "Changes in T2's working copy" && /to go into main/.test(review.sub) && review.files.length === 2 && review.add.length === 2 && review.del.join() === '-const old = 1;' && review.imgs === 0 && review.pwned, review);
  check('bringing them in is offered as staging, never as a commit', review.go === 'Stage in my folder (main)' && /Staged, never committed/.test(review.why), review);
  await shot(page, 'agents-review');
  await page.locator('.agents-panel .sw-foot .pill.primary').click();
  await page.waitForFunction(() => (window.__host.staged || []).length === 1);
  await page.waitForFunction(() => /Staged in your folder\. Nothing was committed/.test(document.querySelector('.agents-panel .sw-foot .why').textContent));
  const staged = await logged(page, 'orch.integrate');
  check('staging names what the person was shown, and is not offered twice', staged.length === 1 && /^seen/.test(staged[0].seen) && await page.locator('.agents-panel .sw-foot .pill.primary').isDisabled(), staged);
  await clickText(page, '.agents-panel .sw-foot .small-btn', 'Back');
  // A folder with a session still open in it is not removed.
  await clickText(page, '.agents-panel .otask.copy .oacts button', 'Remove the folder');
  check('removing a folder is asked in place, and says its work is kept on its branch', /Remove this folder\? What is in it is committed to its branch first, and the branch stays\./.test(await page.locator('.agents-panel .otask.copy .oask').textContent()));
  await clickText(page, '.agents-panel .otask.copy .oask button', 'Remove the folder');
  await page.waitForSelector('.agents-panel .gd.err');
  check('a working copy with a session still open in it is not removed', /A session is still open in this copy/.test(await page.locator('.agents-panel .gd.err').textContent()));
  // Clearing the run closes what it opened, and leaves the working copy and its branch.
  const openBefore = (await taskSessions()).length;
  await clickText(page, '.agents-panel .sw-foot .small-btn', 'Clear run');
  const endAsk = await page.locator('.agents-panel .sw-foot .oask').textContent();
  await clickText(page, '.agents-panel .sw-foot .oask button', 'Clear');
  await page.waitForFunction(() => !window.__host.orch['/Users/you/api'].run && !Object.values(window.__host.sessions).some((x) => x.task));
  check('clearing a run says what it closes, closes it, and keeps the working copy', openBefore === 2 && /2 sessions it opened are closed\. Working copies and their branches stay/.test(endAsk) && await page.evaluate(() => window.__host.orch['/Users/you/api'].areas.length === 1), { openBefore, endAsk });
  await page.waitForFunction(() => document.querySelector('.agents-panel .otask.copy') && /an earlier run/.test(document.querySelector('.agents-panel .otask.copy').textContent));
  check('a working copy whose changes are staged in the folder says so', /staged in your folder/.test(await page.locator('.agents-panel .otask.copy .os').textContent()));
  await clickText(page, '.agents-panel .otask.copy .oacts button', 'Remove the folder');
  await clickText(page, '.agents-panel .otask.copy .oask button', 'Remove the folder');
  // What git ignores in the copy is on no branch: it is said, and asked, before the folder goes.
  await page.waitForFunction(() => /ignored by git/.test((document.querySelector('.agents-panel .otask.copy .oask') || {}).textContent || ''));
  const ignoredAsk = await page.locator('.agents-panel .otask.copy .oask').textContent();
  await shot(page, 'agents-remove-ignored');
  check('what git ignores in a working copy is asked about before its folder is removed', /^1 file or folder in it is ignored by git .*It is on no branch, so it goes with the folder\./.test(ignoredAsk) && await page.evaluate(() => window.__host.orch['/Users/you/api'].areas[0].there === true
    && document.activeElement.textContent === 'Cancel'), ignoredAsk);
  await clickText(page, '.agents-panel .otask.copy .oask button', 'Remove anyway');
  await page.waitForFunction(() => /folder removed/.test((document.querySelector('.agents-panel .otask.copy') || {}).textContent || ''));
  // The person took the staged changes out of their folder again: now only the branch holds them.
  await page.evaluate(() => { const H = window.__host; H.unstaged = [H.orch['/Users/you/api'].areas[0].branch]; });
  await keyOn('.agents-panel .otask.copy .oacts button', 'Delete its branch');
  await page.waitForSelector('.agents-panel .otask.copy .oask');
  const loseAsk = await page.locator('.agents-panel .otask.copy .oask').textContent();
  check('a branch whose staged work is no longer in the folder is not deleted without asking', /^Its branch holds 4 commits changing 2 files that are not in your folder as staged\. Deleting the branch loses them\./.test(loseAsk) && await page.evaluate(() => window.__host.orch['/Users/you/api'].areas.length === 1), loseAsk);
  const onCancel = await page.evaluate(() => document.activeElement.textContent);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.querySelector('.agents-panel .otask.copy .oask'));
  check('a question takes the keys to Cancel, and gives them back to the button it came from', onCancel === 'Cancel' && await page.evaluate(() => document.activeElement.textContent === 'Delete its branch'), onCancel);
  await page.evaluate(() => { window.__host.unstaged = []; });
  await clickText(page, '.agents-panel .otask.copy .oacts button', 'Delete its branch');
  await page.waitForFunction(() => !document.querySelector('.agents-panel .otask.copy'));
  check('a folder, then its branch, are removed in two steps; work that is still staged is not asked about again', await page.evaluate(() => window.__host.orch['/Users/you/api'].areas.length === 0));
  await page.keyboard.press('Escape');
  await page.context().close();

  // An agent taken off the list is not started: not by the panel, and not by the host if it were asked.
  page = await open({ agents: found, agentsAll: three });
  await page.evaluate(() => window.okk.command('workspace.openPath', { path: '/Users/you/api' }));
  await page.waitForFunction(() => window.__host.acked[1] > 0, null, { timeout: 8000 });
  await allow(['claude']);
  await openAgents();
  await page.locator('.agents-panel textarea[aria-label="What should be done"]').fill('rename the helper');
  await clickText(page, '.agents-panel .pill', 'One task');
  await page.waitForSelector('.agents-panel .otask[data-task="T1"]');
  const offered = await page.evaluate(() => [...document.querySelectorAll('.agents-panel select[aria-label="T1: agent"] option')].map((o) => o.value));
  check('a task can be given only to an agent the person allowed for runs', offered.join() === 'claude', offered);
  await clickText(page, '.agents-panel .sw-foot .pill', 'Start run');
  await page.waitForSelector('.panel.handoff:not(.agents-panel) .part');
  await page.keyboard.press('Escape');
  await status('T1', 'brief');
  await allow([]);
  const asked = (await logged(page, 'orch.brief')).length;
  const hostSays = await page.evaluate(async () => { const { native } = await import('/js/main.js'); return native('orch.brief', { root: '/Users/you/api', task: 'T1' }).then(() => 'made', (e) => String(e && e.message ? e.message : e)); });
  await openAgents();
  await act('T1', 'Read the brief');
  await status('T1', 'ask');
  rw = await rows();
  check('an agent taken off the list is not started, and the task says why', /Claude Code is not among the agents you allowed runs to start/.test(rw[0].line) && (await taskSessions()).length === 0 && (await logged(page, 'orch.brief')).length === asked + 1
    && /not among the agents you allowed runs to start/.test(hostSays), { rw, hostSays });
  await page.keyboard.press('Escape');
  // The same list is in Settings, with the limits a new run begins with.
  await page.evaluate(async () => { const { command } = await import('/js/main.js'); command('settings', { section: 'agents' }); });
  await page.waitForSelector('.panel.settings .allow .switch');
  const inSettings = await page.evaluate(() => ({ text: document.querySelector('.panel.settings').textContent, rows: [...document.querySelectorAll('.panel.settings .allow .switch')].map((b) => `${b.getAttribute('aria-label')}|${b.getAttribute('aria-checked')}`) }));
  check('Settings lists the agents a run may start, none of them on until the person says so', /Runs of several agents/.test(inSettings.text) && inSettings.rows.join(';') === 'Runs may start Claude Code|false;Runs may start Codex|false;Runs may start Grok Build|false', inSettings.rows);
  await page.locator('.panel.settings .allow .switch[aria-label="Runs may start Codex"]').click();
  await page.waitForFunction(() => document.querySelector('.panel.settings .allow .switch[aria-label="Runs may start Codex"]').getAttribute('aria-checked') === 'true');
  await page.locator('.panel.settings [data-focus="orchestration.attempts=4"]').click();
  await page.waitForFunction(() => window.__host.settings['orchestration.attempts'] === 4);
  await page.locator('.panel.settings [data-focus="orchestration.agents=1"]').click();
  await page.waitForFunction(() => window.__host.settings['orchestration.agents'] === 1);
  check('what is switched in Settings is the setting the host goes by', await page.evaluate(() => window.__host.settings['orchestration.allowed'].join() === 'codex'));
  await page.keyboard.press('Escape');
  await page.context().close();

  // A task whose agent stops without a report waits for the person; so does one they stop.
  page = await open({ agents: found, agentsAll: three });
  await page.evaluate(() => window.okk.command('workspace.openPath', { path: '/Users/you/api' }));
  await page.waitForFunction(() => window.__host.acked[1] > 0, null, { timeout: 8000 });
  await allow(['claude', 'codex', 'grok']);
  await openAgents();
  await page.locator('.agents-panel textarea').fill('rename the helper');
  await clickText(page, '.agents-panel .pill', 'One task');
  await page.waitForSelector('.agents-panel .otask[data-task="T1"]');
  await clickText(page, '.agents-panel .sw-foot .pill', 'Start run');
  await page.waitForSelector('.panel.handoff:not(.agents-panel) .part');
  // Closing the sheet sends nothing: the task waits.
  await page.keyboard.press('Escape');
  await tick(page, 150);
  check('a brief that is closed unread sends nothing; its task waits for the person', (await run()).tasks.T1[0] === 'brief' && (await taskSessions()).length === 0 && (await bar()) === '1 needs you', await run());
  await openAgents();
  // A paused run starts nothing: its brief is not offered until the run goes on.
  await keyOn('.agents-panel .sw-foot .small-btn', 'Pause');
  await page.waitForFunction(() => window.__host.orch['/Users/you/api'].run.state === 'paused');
  rw = await rows();
  check('on a paused run a brief is not offered, and the row says when it will be', rw[0].acts.join() === 'Stop' && /Ready to start\. Scheduling is paused/.test(rw[0].line) && /Its brief is shown to you when the run goes on/.test(await page.locator('.agents-panel .otask[data-task="T1"] .oacts').textContent())
    && await page.evaluate(() => document.activeElement.textContent === 'Resume'), rw);
  await clickText(page, '.agents-panel .sw-foot .small-btn', 'Resume');
  await page.waitForFunction(() => window.__host.orch['/Users/you/api'].run.state === 'going');
  await act('T1', 'Read the brief');
  await page.waitForSelector('.panel.handoff:not(.agents-panel) .part');
  await page.locator('.panel.handoff .sw-foot .pill.primary').click();
  await status('T1', 'working');
  await page.evaluate(() => { const H = window.__host; const id = Number(Object.keys(H.sessions).find((k) => H.sessions[k].task)); delete H.sessions[id]; window.okk.exit(id, 1); });
  await status('T1', 'ask');
  await openAgents();
  rw = await rows();
  check('an agent that ends without a report is not called finished: the person decides', /Its session ended without a report/.test(rw[0].line) && rw[0].acts.join() === 'Check its work,Try again,Call it done,Stop', rw);
  await act('T1', 'Try again');
  await page.locator('.agents-panel .otask[data-task="T1"] .oask input').fill('Keep the old name as an alias.');
  await clickText(page, '.agents-panel .otask[data-task="T1"] .oask button', 'Try again');
  await status('T1', 'brief');
  await act('T1', 'Read the brief');
  await page.waitForSelector('.panel.handoff:not(.agents-panel) .part');
  check('trying again is the person\'s choice, with a note of theirs for the agent', /sent back: person/.test(await page.locator('.panel.handoff .part textarea').first().inputValue()));
  await page.locator('.panel.handoff .sw-foot .pill.primary').click();
  await status('T1', 'working');
  await openAgents();
  await act('T1', 'Stop');
  const stopAsk = await page.locator('.agents-panel .otask[data-task="T1"] .oask').textContent();
  await clickText(page, '.agents-panel .otask[data-task="T1"] .oask button', 'Stop');
  await status('T1', 'stopped');
  await page.waitForFunction(() => !Object.values(window.__host.sessions).some((x) => x.task));
  rw = await rows();
  check('stopping a task asks first, ends its agent\'s session, and uses no more attempts', /Stop T1\? T1 · Claude Code is closed, which ends it/.test(stopAsk) && rw[0].status === 'stopped' && rw[0].acts.join() === 'Call it done', { stopAsk, rw });
  check('a task with no attempt left says so, and what can be done about it', /All 2 attempts are used\. Raise the limit under Limits, below, to try again\./.test(await page.locator('.agents-panel .otask[data-task="T1"] .oacts').textContent()));
  // The run is not over, and its task is not done: its working copy is not removed under it.
  await clickText(page, '.agents-panel .otask.copy .oacts button', 'Remove the folder');
  await clickText(page, '.agents-panel .otask.copy .oask button', 'Remove the folder');
  await page.waitForSelector('.agents-panel .gd.err');
  check('a working copy the run still has work to do in is not removed', /This run still has work to do in this copy/.test(await page.locator('.agents-panel .gd.err').textContent()) && await page.evaluate(() => window.__host.orch['/Users/you/api'].areas[0].there === true));
  await act('T1', 'Call it done');
  await clickText(page, '.agents-panel .otask[data-task="T1"] .oask button', 'Call it done');
  await page.waitForFunction(() => window.__host.orch['/Users/you/api'].run.state === 'ended');
  rw = await rows();
  check('a task the person calls done is said to be their call, not a checked result', /Called done by you/.test(rw[0].line), rw);
  await page.keyboard.press('Escape');
  await page.context().close();

  // After Okkutsu was closed in the middle of a run, nothing starts by itself.
  const keptRun = { version: 1, id: 'r0000aa', root: '/Users/you/api', name: 'kept', git: true, state: 'going', created: 1, limits: { agents: 2, attempts: 2, cost: null }, trusted: ['claude'], testCommand: '', log: [],
    tasks: [{ id: 'T1', title: 'one', role: 'build', needs: [], agent: 'claude', mode: 'native', writes: true, area: 'own', tests: false, reviews: null, status: 'working', attempts: 1, session: 1, result: { started: 1 }, past: [] },
      { id: 'T2', title: 'two', role: 'other', needs: [], agent: 'claude', mode: 'native', writes: true, area: 'own', tests: false, reviews: null, status: 'ready', attempts: 0, session: null, result: null, past: [] }] };
  page = await open({ agents: found, agentsAll: three, orch: { '/Users/you/api': { run: keptRun, areas: [], starts: { T1: 1 }, marks: {}, testCommand: '' } } });
  await page.evaluate(() => window.okk.command('workspace.openPath', { path: '/Users/you/api' }));
  await page.waitForFunction(() => window.__host.acked[1] > 0, null, { timeout: 8000 });
  await page.waitForFunction(() => { const k = window.__host.orch['/Users/you/api']; return k.run.state === 'paused'; }, null, { timeout: 8000 });
  await tick(page, 300);
  r = await run();
  check('a run found going when Okkutsu opens is paused, and starts nothing by itself, trusted agent or not', r.state === 'paused' && r.tasks.T1[0] === 'ask' && r.tasks.T2[0] === 'ready' && !(await logged(page, 'orch.brief')).length && !(await logged(page, 'spawn')).some((m) => m.handoff), r);
  // The kept run remembers session 1 for T1. The session that has that number now is the workspace's own shell.
  check('a kept run does not take a session for its task because it has the same number', await page.evaluate(() => !!window.__host.sessions[1] && !window.__host.sessions[1].task) && !(await tabs()).some((t) => /^T1/.test(t))
    && await page.evaluate(() => window.__host.orch['/Users/you/api'].run.tasks[0].session === null), await tabs());
  await openAgents();
  const paused = await page.evaluate(() => ({ sub: document.querySelector('.agents-panel .sub').textContent, line: document.querySelector('.agents-panel .otask.live .os').textContent, foot: [...document.querySelectorAll('.agents-panel .sw-foot button')].map((b) => b.textContent) }));
  check('the panel says the run is paused and why the task waits', /Paused: nothing new starts/.test(paused.sub) && /Okkutsu was closed, or its window started over, while it was working/.test(paused.line) && paused.foot.join() === 'Resume,End run', paused);
  await page.keyboard.press('Escape');
  await page.context().close();

  // A report the host read while nobody here was listening (the window was starting over) is taken up.
  page = await open({ agents: found, agentsAll: three, orch: { '/Users/you/api': { run: keptRun, areas: [], starts: { T1: 2 }, marks: {}, testCommand: '', unread: { T1: 'STATUS: finished\nDone while the window was away.' }, files: { T1: 'OKKUTSU-REPORT-T1-0123456789ab.md' } } } });
  await page.evaluate(() => window.okk.command('workspace.openPath', { path: '/Users/you/api' }));
  await page.waitForFunction(() => window.__host.acked[1] > 0, null, { timeout: 8000 });
  await status('T1', 'done');
  r = await run();
  check('a report read while the window was away is taken up when the run is read again', r.state === 'paused' && r.tasks.T1[0] === 'done' && (await logged(page, 'orch.check')).length === 1 && await page.evaluate(() => /Done while the window was away/.test(window.__host.orch['/Users/you/api'].run.tasks[0].result.said)), r);
  check('how often a task was started is what the host counted', r.tasks.T1[1] === 2, r);
  await page.context().close();

  // A repository that names filter programs of its own gets no working copies, and the panel says why.
  const noCopies = 'This repository names filter programs of its own for some of its files (secret). Okkutsu Terminal does not run programs a repository names, and committing those files without them could put them into git unprotected. So it makes no working copies here and brings nothing in.';
  page = await open({ agents: found, agentsAll: three.map((a) => (a.id === 'codex' ? { ...a, billing: 'unknown', account: '' } : a)), noCopies });
  await page.evaluate(() => window.okk.command('workspace.openPath', { path: '/Users/you/api' }));
  await page.waitForFunction(() => window.__host.acked[1] > 0, null, { timeout: 8000 });
  await allow(['claude', 'codex']);
  await openAgents();
  await page.waitForFunction(() => /filter programs/.test(document.querySelector('.agents-panel').textContent));
  const filtered = await page.locator('.agents-panel').textContent();
  check('a repository that names filter programs is said to get no working copies, with the reason and what a run does instead', filtered.includes(noCopies) && /A run here works in the folder itself, one agent at a time/.test(filtered) && !/working copy of its own/.test(filtered), filtered.slice(0, 400));
  await page.locator('.agents-panel textarea').fill('tidy the notes');
  await clickText(page, '.agents-panel .pill', 'One task');
  await page.waitForSelector('.agents-panel .otask[data-task="T1"]');
  const flat = await page.evaluate(() => ({ git: window.__host.orch['/Users/you/api'] && window.__host.orch['/Users/you/api'].run ? window.__host.orch['/Users/you/api'].run.git : null, rows: [...document.querySelectorAll('.agents-panel .otask[data-task="T1"] .orow2 .k')].map((e) => e.textContent) }));
  check('a run written there has its tasks in the folder itself', flat.rows.length > 0 && !flat.rows.includes('Works in'), flat);
  // An agent that does not say its use comes out of a subscription: every brief is shown, with no way to wave them through.
  await page.locator('.agents-panel select[aria-label="T1: agent"]').selectOption('codex');
  await page.waitForFunction(() => /Each of its briefs is shown to you before it is sent/.test(document.querySelector('.agents-panel .otask[data-task="T1"]').textContent));
  await clickText(page, '.agents-panel .sw-foot .pill', 'Start run');
  await page.waitForSelector('.panel.handoff:not(.agents-panel) .part');
  const unknown = await page.evaluate(() => ({ trust: !!document.querySelector('.panel.handoff label.trust'), foot: document.querySelector('.panel.handoff .sw-foot').textContent, go: document.querySelector('.panel.handoff .sw-foot .pill.primary').textContent }));
  check('an agent whose billing is not known cannot be waved through either: only a subscription can', !unknown.trust && /Codex does not say that its use comes out of a subscription: each brief is shown to you before it is sent/.test(unknown.foot) && unknown.go.startsWith('Send to Codex'), unknown);
  await page.keyboard.press('Escape');
  await page.context().close();

  // Three pieces of work that need nothing of each other, two agents at once: two work side by
  // side, each in a working copy of its own, and the third waits its turn and says why.
  page = await open({ agents: found, agentsAll: three });
  await page.evaluate(() => window.okk.command('workspace.openPath', { path: '/Users/you/api' }));
  await page.waitForFunction(() => window.__host.acked[1] > 0, null, { timeout: 8000 });
  await allow(['claude', 'codex', 'grok']);
  await openAgents();
  await page.locator('.agents-panel textarea').fill('the left part');
  await clickText(page, '.agents-panel .pill', 'One task');
  await page.waitForSelector('.agents-panel .otask[data-task="T1"]');
  for (const [id, earlier] of [['T2', 'T1'], ['T3', 'T2']]) {
    await clickText(page, '.agents-panel .small-btn', 'Add a task');
    await page.waitForSelector(`.agents-panel .otask[data-task="${id}"]`);
    await page.locator(`.agents-panel input[aria-label="${id}: what is to be done"]`).fill(`part ${id}`);
    // A task that is added starts after the one before it, until the person says otherwise.
    await page.evaluate(([id, earlier]) => { const c = [...document.querySelectorAll(`.agents-panel .otask[data-task="${id}"] button.chipname`)].find((x) => x.textContent === earlier && x.getAttribute('aria-pressed') === 'true'); if (c) c.click(); }, [id, earlier]);
  }
  await page.waitForFunction(() => { const k = window.__host.orch['/Users/you/api']; return k && k.run && k.run.tasks.length === 3 && k.run.tasks.every((t) => t.needs.length === 0 && t.title && t.area === 'own'); }, null, { timeout: 8000 });
  await clickText(page, '.agents-panel .sw-foot .pill', 'Start run');
  await page.waitForSelector('.panel.handoff:not(.agents-panel) .part');
  await page.locator('.panel.handoff:not(.agents-panel) .sw-foot .pill.primary').click();
  await status('T1', 'working');
  await page.waitForFunction(() => !document.querySelector('.panel.handoff:not(.agents-panel)'));
  await openAgents();
  await act('T2', 'Read the brief');
  await page.waitForSelector('.panel.handoff:not(.agents-panel) .part');
  await page.locator('.panel.handoff:not(.agents-panel) .sw-foot .pill.primary').click();
  await status('T2', 'working');
  await page.waitForFunction(() => !document.querySelector('.panel.handoff:not(.agents-panel)'));
  await openAgents();
  const sideBySide = { sessions: await taskSessions(), rows: await rows(), bar: await bar(), areas: await page.evaluate(() => window.__host.orch['/Users/you/api'].areas.map((a) => a.branch)) };
  check('two agents work at once, each in a working copy of its own', sideBySide.sessions.length === 2 && /-t1$/.test(sideBySide.sessions[0].cwd) && /-t2$/.test(sideBySide.sessions[1].cwd)
    && sideBySide.areas.length === 2 && sideBySide.bar === '2 working', sideBySide);
  const waits = sideBySide.rows.find((x) => x.id === 'T3') || {};
  check('a third task waits for the limit, says so, and is offered no brief', waits.status === 'ready' && /Waiting: 2 agents are working, which is the limit/.test(waits.line) && !waits.acts.includes('Read the brief'), waits);
  await shot(page, 'agents-side-by-side');
  // One of the two is done: the third is offered its brief, and has a copy of its own when it is read.
  await page.evaluate(() => window.__host.agentReports('T2', 'STATUS: finished\nThe right part.'));
  await status('T2', 'done');
  await status('T3', 'brief');
  await act('T3', 'Read the brief');
  await page.waitForSelector('.panel.handoff:not(.agents-panel) .part');
  const thirdCopy = await page.evaluate(() => window.__host.orch['/Users/you/api'].areas.map((a) => a.task));
  check('when one is done the next is offered its brief, in a third copy', thirdCopy.join() === 'T1,T2,T3' && (await run()).tasks.T1[0] === 'working', [thirdCopy, await run()]);
  await page.keyboard.press('Escape');
  await page.context().close();

  // A folder that is not a repository: said plainly, and one agent at a time in the folder itself.
  page = await open({ agents: found, agentsAll: three, plain: true }, { width: 1000, height: 700 });
  await page.evaluate(() => window.okk.command('workspace.openPath', { path: '/Users/you/api' }));
  await page.waitForFunction(() => window.__host.acked[1] > 0, null, { timeout: 8000 });
  await page.waitForFunction(() => window.__host.log.some((m) => m.type === 'orch.get'));
  await allow(['claude', 'codex', 'grok']);
  const small = await page.evaluate(() => { const b = document.querySelector('.bar .toggle.agents'); return { label: getComputedStyle(b.querySelector('.label')).display, w: b.offsetWidth, name: b.getAttribute('aria-label') }; });
  check('on a small window the bar control is its mark alone, with its name for assistive technology', small.label === 'none' && small.w <= 36 && small.name === 'Agents', small);
  await openAgents();
  const plainText = await page.locator('.agents-panel').textContent();
  const box = await page.evaluate(() => { const r = document.querySelector('.agents-panel').getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; });
  check('a folder that is not a repository is said plainly, with what that means and how to change it', /not a git repository with a commit/.test(plainText) && /one agent at a time/.test(plainText) && /git init/.test(plainText), plainText.slice(0, 300));
  check('the panel fits a small window', box.left >= 8 && box.right <= 992 && box.bottom <= 700, box);
  await page.evaluate(async () => { const { setSetting } = await import('/js/main.js'); await setSetting('orchestration.attempts', 4); await setSetting('orchestration.agents', 1); });
  await page.locator('.agents-panel textarea').fill('tidy the notes');
  await clickText(page, '.agents-panel .pill', 'One task');
  await page.waitForSelector('.agents-panel .otask[data-task="T1"]');
  await page.waitForFunction(() => { const k = window.__host.orch['/Users/you/api']; return k && k.run; });
  check('a new run begins with the limits set in Settings', await page.evaluate(() => { const l = window.__host.orch['/Users/you/api'].run.limits; return l.agents === 1 && l.attempts === 4 && l.cost === null; }), await run());
  await page.locator('.agents-panel .otask[data-task="T1"] > .fold').click();
  await page.locator('.agents-panel .otask[data-task="T1"] > .fold').click();
  const noCopy = await page.evaluate(() => [...document.querySelectorAll('.agents-panel .otask[data-task="T1"] .orow2 .k')].map((e) => e.textContent));
  check('without a repository no working copy is offered', !noCopy.includes('Works in') && noCopy.includes('Agent'), noCopy);
  await shot(page, 'agents-small');
  await page.keyboard.press('Escape');
  await page.context().close();
  }

  check('no errors in the page', errors.length === 0, errors.slice(0, 5));
  // ---------- Orbital Motion outside the orbit: what arrives, changes and leaves ----------
  {
  const ws1 = JSON.stringify({ current: 0, workspaces: [{ root: '/Users/you/api', name: 'api', focused: 5, tree: { t: 'leaf', id: 5 }, sessions: [{ id: 5, agent: null }] }], stage: { visible: false, url: '' } });
  const calm = { state: 'idle', notice: false, reason: '', cause: '', agent: '', reporting: false };
  page = await open({ launch: 'restore', workspaces: ws1, live: [{ id: 5, shell: 'zsh', cols: 100, rows: 30, presence: calm }], replay: { 5: '% ' } });
  await page.waitForFunction(() => window.__host.log.some((m) => m.type === 'attach'), null, { timeout: 8000 });
  const cmd = (id, args) => page.evaluate(async ([id, args]) => { const { command } = await import('/js/main.js'); command(id, args); }, [id, args]);
  const leavingNow = () => page.evaluate(async () => (await import('/js/motion.js')).leavingNow());
  const playing = { url: 'https://www.tiktok.com/', loaded: true, platform: 'tiktok', place: 'TikTok', title: 'A clip', artist: '', playing: true, muted: false, suspended: false, loading: false,
    shape: 'landscape', signinBlocked: false, windowRefused: false, failed: '', outside: false, canOpenOutside: true, canPause: false, canMute: false, quiet: '', pausedFor: '', view: 1 };
  await page.evaluate((st) => window.okk.stage(st), playing);
  await page.waitForTimeout(700);   // the ghosts' style sheet has loaded by now
  check('the tabs of a project just opened do not arrive one by one', await page.evaluate(() => document.querySelectorAll('.tab').length === 1 && !document.querySelector('.tab.new, .tab.turned, .tabs.turned')));

  // A panel that is closed: out of the page at once, the keys back where they were, and a fade out of reach.
  await cmd('palette');
  await page.waitForSelector('.panel.palette');
  await page.keyboard.press('Escape');
  const shut = await page.evaluate(() => ({ panel: !!document.querySelector('.panel, .veil, .leaving'), keys: !!document.activeElement.closest('.sheet') }));
  const fading = await leavingNow();
  await page.waitForTimeout(350);
  check('a closed panel is out of the page at once, with the keys back in the terminal', !shut.panel && shut.keys, shut);
  check('it fades for a moment where nothing can reach it, and is then gone', fading === 2 && (await leavingNow()) === 0, fading);
  await cmd('palette');
  await cmd('settings');
  check('a panel that another replaces does not fade under it', (await leavingNow()) === 0 && await page.evaluate(() => document.querySelectorAll('.veil').length === 1 && !!document.querySelector('.panel.settings')));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  await page.click('.bar .project');
  check('a menu grows out of the corner it hangs from', await page.evaluate(() => (document.querySelector('.menu') || { style: {} }).style.transformOrigin === 'left top'));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);

  // A new tab arrives; the tab in front and an agent's state show their change once.
  await cmd('session.newShell');
  await page.waitForFunction(() => document.querySelectorAll('.tab').length === 2);
  const tabs1 = await page.evaluate(() => [...document.querySelectorAll('.tab')].map((t) => t.className.replace('tab ', '')));
  check('a new tab arrives in front, and the one before it does not arrive again', /\bnew\b/.test(tabs1[1]) && /focused/.test(tabs1[1]) && !/\bnew\b/.test(tabs1[0]) && /hidden/.test(tabs1[0]), tabs1);
  await page.waitForTimeout(500);
  await page.evaluate(async () => { const { render } = await import('/js/main.js'); window.okk.presence(5, { state: 'idle', notice: false, reason: '', cause: '', agent: '', reporting: false }); render(); });
  await page.waitForTimeout(60);
  check('once it has arrived, a tab drawn again does not arrive again', await page.evaluate(() => !document.querySelector('.tab.new, .tab.turned, .presence.turned')));
  await page.evaluate(() => window.okk.presence(5, { state: 'working', notice: false, reason: '', cause: '', agent: 'Claude Code', reporting: true }));
  await page.waitForTimeout(90);
  // Drawn again while its glyph is still turning: the animation is carried on, not started over.
  await page.evaluate(async () => { const { render } = await import('/js/main.js'); render(); });
  await page.waitForTimeout(30);
  const turned = await page.evaluate(() => ({ glyph: document.querySelectorAll('.tab .presence.turned').length, since: getComputedStyle(document.querySelector('.tab .presence.turned') || document.body).getPropertyValue('--since-turned') }));
  check('an agent\'s state turning is shown on its glyph, and a later drawing carries it on', turned.glyph === 1 && /^-[1-9]\d+ms$/.test(turned.since.trim()), turned);
  await page.evaluate(() => window.okk.presence(5, { state: 'needs', notice: true, reason: 'Wants to run a command', cause: 'permission', agent: 'Claude Code', reporting: true }));
  await page.waitForTimeout(60);
  check('a tab turning into a notice shows it', await page.evaluate(() => !!document.querySelector('.tab.notice.turned')));
  await page.evaluate(() => window.okk.presence(5, { state: 'idle', notice: false, reason: '', cause: '', agent: '', reporting: false }));

  // A change of layout in one step eases; a window being resized does not.
  await cmd('stage.toggle');
  await page.waitForFunction(() => window.__host.stageLayout && window.__host.stageLayout.mode === 'docked');
  const eased = await page.evaluate(() => ({ area: document.querySelector('.area').classList.contains('easing'), col: !!document.querySelector('.stage.arriving'), host: window.__host.stageLayout.ease === true,
    sheet: getComputedStyle(document.querySelector('.sheet:not([style*="display: none"])')).transitionProperty }));
  check('showing the Stage eases: the sheets, the column, and the host is asked to let its view fade in', eased.area && eased.col && eased.host && /width/.test(eased.sheet), eased);
  await shot(page, 'motion-stage-arriving');
  await page.waitForTimeout(400);
  await page.setViewportSize({ width: 1380, height: 880 });
  await page.waitForTimeout(120);
  const resized = await page.evaluate(() => ({ area: document.querySelector('.area').classList.contains('easing'), host: window.__host.stageLayout.ease === true, mode: window.__host.stageLayout.mode }));
  check('a window being resized is followed directly', !resized.area && !resized.host && resized.mode === 'docked', resized);
  await cmd('stage.toggle');
  const hidden = await page.evaluate(() => ({ col: !!document.querySelector('.stage'), area: document.querySelector('.area').classList.contains('easing'), mode: window.__host.stageLayout.mode }));
  check('hiding the Stage takes its column out at once and lets it fade', !hidden.col && hidden.area && hidden.mode === 'hidden' && (await leavingNow()) === 1, hidden);
  await page.waitForTimeout(400);

  await cmd('session.splitRight');
  await page.waitForFunction(() => document.querySelectorAll('.sheet:not([style*="display: none"])').length === 2);
  const opened = await page.evaluate(() => {
    const f = document.querySelector('.sheet.fresh'), old = [...document.querySelectorAll('.sheet')].find((e) => e !== f && e.style.display !== 'none');
    return { area: document.querySelector('.area').classList.contains('easing'), fresh: document.querySelectorAll('.sheet.fresh').length, wipe: f && getComputedStyle(f).animationName, opacity: f && getComputedStyle(f).opacity,
      eased: old && getComputedStyle(old).transitionProperty, text: old && old.getBoundingClientRect().left === parseFloat(old.style.left) };
  });
  check('a split opening eases, and the new sheet is uncovered from its corner, not faded', opened.area && opened.fresh === 1 && opened.wipe === 'sheet-open' && opened.opacity === '1', opened);
  check('a sheet eases its far edge only: its corner, and so its text, stays where it is', opened.eased === 'width, height' && opened.text, opened);
  await page.waitForTimeout(400);
  check('nothing behind terminal text is in transition at rest', await page.evaluate(() => [...document.querySelectorAll('.sheet')].every((e) => getComputedStyle(e).transitionDuration === '0s')));
  // The regions the host is given for clicks in the bar are where the controls come to stand.
  await cmd('session.newShell');
  await page.waitForFunction(() => document.querySelectorAll('.tab').length === 4);
  await page.waitForTimeout(40);
  const sentAt = await page.evaluate(() => window.__host.log.filter((m) => m.type === 'bar').pop().rects);
  await page.waitForTimeout(600);
  const standAt = await page.evaluate(() => [...document.querySelectorAll('.bar button')].map((b) => { const r = b.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }));
  const off = sentAt.length === standAt.length ? Math.max(...sentAt.flatMap((r, i) => r.map((v, k) => Math.abs(v - standAt[i][k])))) : -1;
  check('the bar regions sent while a tab arrives are where its controls come to stand', off >= 0 && off < 0.6, { off, n: [sentAt.length, standAt.length] });
  // Another tab into the pane in front is not a change of layout: nothing eases, the host is asked for no fade.
  const sent0 = await page.evaluate(() => window.__host.log.filter((m) => m.type === 'stage.layout').length);
  await page.evaluate(async () => { const { focusSession, sessions } = await import('/js/main.js'); focusSession(5); });
  await page.waitForTimeout(60);
  const switched = await page.evaluate((n) => ({ area: document.querySelector('.area').classList.contains('easing'), fresh: document.querySelectorAll('.sheet.fresh').length, told: window.__host.log.filter((m) => m.type === 'stage.layout').length - n, front: !!document.querySelector('.tab.focused.turned') }), sent0);
  check('going to another tab eases no layout and shows it on the tab alone', !switched.area && switched.fresh === 0 && switched.told === 0 && switched.front, switched);
  check('the working arc of a tab drawn again carries on where the clock has it', await page.evaluate(async () => {
    const { render } = await import('/js/main.js');
    window.okk.presence(5, { state: 'working', notice: false, reason: '', cause: '', agent: 'Claude Code', reporting: true });
    await new Promise((r) => setTimeout(r, 60));
    const a = parseFloat(document.querySelector('.tab .spin').style.animationDelay);
    await new Promise((r) => setTimeout(r, 300));
    render();
    await new Promise((r) => setTimeout(r, 40));
    const b = parseFloat(document.querySelector('.tab .spin').style.animationDelay);
    const d = ((a - b) % 2200 + 2200) % 2200;   // how much further on the second drawing starts
    return a <= 0 && b <= 0 && d > 250 && d < 500;
  }));
  // The arc is a layer of its own that only turns: an element of the page, over the ring, the
  // ring's size, with nothing inside it moving. That is what lets the compositor turn it.
  const arc = await page.evaluate(() => {
    const g = document.querySelector('.tab .presence.work'), spin = g && g.querySelector(':scope > .spin'), ring = g && g.querySelector(':scope > svg');
    if (!spin || !ring) return null;
    const cs = getComputedStyle(spin), a = spin.getBoundingClientRect(), b = g.getBoundingClientRect();
    const inner = [...spin.querySelectorAll('*')].filter((el) => getComputedStyle(el).animationName !== 'none').length;
    return { tag: spin.tagName, will: cs.willChange, name: cs.animationName, box: [Math.round(b.width), Math.round(b.height)], inner,
      over: Math.abs((a.left + a.width / 2) - (b.left + b.width / 2)) < 0.6 && Math.abs((a.top + a.height / 2) - (b.top + b.height / 2)) < 0.6 };
  });
  check('the working arc turns as a layer of its own, over its ring', arc && arc.tag === 'SPAN' && arc.will === 'transform' && arc.name === 'zg-spin' && arc.box.join() === '16,16' && arc.inner === 0 && arc.over, arc);
  await shot(page, 'working-arc');
  await page.evaluate(() => window.okk.presence(5, { state: 'idle', notice: false, reason: '', cause: '', agent: '', reporting: false }));
  await page.waitForTimeout(450);
  // Light to dark: the window's own colours cross over, for a moment only.
  await page.evaluate(async () => { const { setSetting } = await import('/js/main.js'); await setSetting('appearance.interface', 'dark'); });
  const shifted = await page.evaluate(() => document.documentElement.dataset.shift === 'on' && document.documentElement.dataset.theme === 'dark');
  await page.waitForTimeout(350);
  check('a change of appearance crosses over and then is done', shifted && await page.evaluate(() => !('shift' in document.documentElement.dataset)));

  // The Stage on the left moves a sheet's corner: that sheet goes to its place at once, text and all.
  await page.evaluate(async () => { const { setSetting } = await import('/js/main.js'); await setSetting('stage.side', 'left'); });
  await page.waitForTimeout(350);
  await page.evaluate(async () => { const { focusSession, ws } = await import('/js/main.js'); const w = ws(); focusSession(w.ids[0]); });
  await cmd('stage.toggle');
  await page.waitForFunction(() => window.__host.stageLayout && window.__host.stageLayout.mode !== 'hidden');
  const leftSide = await page.evaluate(() => {
    const shown = [...document.querySelectorAll('.sheet')].filter((e) => e.style.display !== 'none');
    return { mode: window.__host.stageLayout.mode, easing: document.querySelector('.area').classList.contains('easing'),
      still: shown.every((e) => Math.abs(e.getBoundingClientRect().left - parseFloat(e.style.left)) < 0.01 && Math.abs(e.getBoundingClientRect().top - parseFloat(e.style.top)) < 0.01),
      jumped: shown.filter((e) => e.classList.contains('jump')).length };
  });
  check('with the Stage on the left, a sheet whose corner moves is in its place at once', leftSide.easing && leftSide.still && (leftSide.mode !== 'docked' || leftSide.jumped >= 1), leftSide);
  await cmd('stage.toggle');
  await page.waitForTimeout(350);
  await page.evaluate(async () => { const { setSetting } = await import('/js/main.js'); await setSetting('stage.side', 'right'); });
  await page.waitForTimeout(350);
  check('a conversation is not eased: it would wrap its text again at every width on the way', await page.evaluate(() => {
    const area = document.querySelector('.area'), e = document.createElement('div');
    e.className = 'sheet talk'; e.style.display = 'none';
    area.append(e); area.classList.add('easing');
    const none = getComputedStyle(e).transitionProperty === 'none';
    area.classList.remove('easing'); e.remove();
    return none;
  }));
  // The Stage shown by a command chosen in a panel: not covered again once the panel is gone, and it fades in.
  await cmd('palette');
  await page.waitForSelector('.panel.palette');
  const logged = await page.evaluate(() => window.__host.log.length);
  await page.evaluate(async () => { const { overlays, toggleStage } = await import('/js/main.js'); overlays.close(); toggleStage(true); });
  await page.waitForTimeout(400);
  const after = await page.evaluate((n) => window.__host.log.slice(n).filter((m) => m.type === 'stage.cover' || m.type === 'stage.layout').map((m) => (m.type === 'stage.cover' ? `cover ${m.on}` : `${m.mode}${m.ease ? ' eased' : ''}`)), logged);
  check('the Stage shown from a panel is uncovered at once and fades in', after.filter((m) => m === 'cover true').length === 0 && after.includes('cover false') && after.some((m) => / eased$/.test(m)) && after.indexOf('cover false') < after.findIndex((m) => / eased$/.test(m)), after);
  await cmd('stage.toggle');
  await page.waitForTimeout(350);
  // A menu near the window's edge is placed by its full size, not the size it is drawn at as it arrives.
  await page.evaluate(async () => {
    const { overlays } = await import('/js/main.js'); const { menu } = await import('/js/dom.js');
    overlays.show('menu', (close) => menu([{ label: 'A label long enough to make the menu wide, and then some more of it', run() {} }, { label: 'Another', run() {} }], close), { at: { x: innerWidth - 30, y: 120 }, menu: true });
  });
  await page.waitForTimeout(350);
  const placed = await page.evaluate(() => { const r = document.querySelector('.menu').getBoundingClientRect(); return { right: r.right, W: innerWidth }; });
  check('a menu by the edge of the window stands inside it', placed.right <= placed.W - 7.5, placed);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);

  // Another project: its name and its tabs come in together; the terminals are there at once.
  await cmd('workspace.new');
  await page.waitForFunction(() => document.querySelectorAll('.tab').length === 1);
  const other = await page.evaluate(() => ({ bar: !!document.querySelector('.project.turned') && !!document.querySelector('.tabs.turned'), area: document.querySelector('.area').classList.contains('easing'), fresh: !!document.querySelector('.sheet.fresh') }));
  check('another project: its name and tabs come in together, and its terminals are there at once', other.bar && !other.area && !other.fresh, other);
  await page.waitForTimeout(450);
  await page.evaluate(async () => { const { render } = await import('/js/main.js'); render(); });
  await page.waitForTimeout(40);
  check('once a project is in sight its bar does not come in again', await page.evaluate(() => !document.querySelector('.project.turned, .tabs.turned')));
  await page.evaluate(async () => { const { switchWorkspace } = await import('/js/main.js'); switchWorkspace(0); });
  await page.waitForFunction(() => document.querySelectorAll('.tab').length === 4);
  await page.waitForTimeout(450);

  // Under reduced motion none of it happens: cuts, and a 120 ms cross-fade for what arrives.
  await page.evaluate(() => window.okk.a11y({ reduceMotion: true, increaseContrast: false, reduceTransparency: false, voiceOver: false }));
  await cmd('palette');
  await page.waitForSelector('.panel.palette');
  const arrive = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.panel.palette')); return { name: c.animationName, ms: c.animationDuration }; });
  await page.keyboard.press('Escape');
  const noGhost = await leavingNow();
  await cmd('stage.toggle');
  await page.waitForFunction(() => window.__host.stageLayout && window.__host.stageLayout.mode !== 'hidden');
  await cmd('session.newShell');
  await page.waitForFunction(() => document.querySelectorAll('.tab').length === 5);
  await page.evaluate(async () => { const { setSetting } = await import('/js/main.js'); await setSetting('appearance.interface', 'light'); });
  const reduced = await page.evaluate(() => ({ easing: document.querySelector('.area').classList.contains('easing'), arriving: !!document.querySelector('.stage.arriving, .tab.new, .tab.turned, .presence.turned, .sheet.fresh, .project.turned, .tabs.turned'),
    host: window.__host.stageLayout.ease === true, shift: 'shift' in document.documentElement.dataset }));
  check('under reduced motion a panel arrives as a 120 ms cross-fade and leaves as a cut', arrive.name === 'fade' && arrive.ms === '0.12s' && noGhost === 0, { arrive, noGhost });
  check('under reduced motion nothing eases, arrives or crosses over', !reduced.easing && !reduced.arriving && !reduced.host && !reduced.shift, reduced);
  await page.close();
  }

} finally {
  await browser.close();
  server.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} of ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
