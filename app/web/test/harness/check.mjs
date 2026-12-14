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

  check('no errors in the page', errors.length === 0, errors.slice(0, 5));
} finally {
  await browser.close();
  server.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} of ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
