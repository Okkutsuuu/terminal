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
  const o1 = await orbit();
  check('launchpad shows the orbit on a canvas', o1 && o1.ink > 2000, o1);
  check('one pill per agent, Grok Build among them', (await page.locator('.launchpad .sat').allTextContents()).join('|') === 'Claude Code|Grok Build');
  await page.waitForTimeout(450);
  const o2 = await orbit();
  check('the orbit moves', o1 && o2 && o1.sum !== o2.sum);
  await shot(page, 'launchpad');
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
  await page.waitForTimeout(450);
  const o6 = await orbit();
  check('the orbit stands still under reduced motion', o5 && o6 && o5.sum === o6.sum && o5.ink > 2000);
  await page.evaluate(() => window.okk.a11y({ reduceMotion: false, increaseContrast: false, reduceTransparency: false, voiceOver: false }));

  // ---------- a session: output is drawn and acknowledged ----------
  await page.evaluate(() => window.okk.command('workspace.new'));
  await page.waitForFunction(() => window.__host.acked[1] > 0, null, { timeout: 8000 });
  check('leaving the Launchpad removes the orbit', await page.evaluate(() => !document.querySelector('canvas.orbit')));
  await page.evaluate(() => window.__host.output(1, 'héllo wörld ✓\r\n'));
  await page.waitForFunction(() => window.__host.acked[1] === window.__host.sent[1], null, { timeout: 5000 });
  check('output is drawn', (await text(page, 1)).includes('héllo wörld ✓'));
  check('every byte drawn is acknowledged, counted in bytes', await page.evaluate(() => window.__host.acked[1] === window.__host.sent[1]));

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

  check('no errors in the page', errors.length === 0, errors.slice(0, 5));
} finally {
  await browser.close();
  server.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} of ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
