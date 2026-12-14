// Settings: a panel over the workspace with eight sections. Every control changes a stored
// setting through the host, which validates it; nothing here is decorative.
import { S, overlays, setSetting, native, keyFor, shortPath, confirmDialog, promptDialog, refreshHistory, command, stageProfiles } from './main.js';
import { LIGHT, DARK, TERMINAL_THEMES } from './tokens.js';
import { h, frag } from './dom.js';
import { ico, kbd } from './icons.js';
import { capKeys, fromEvent, parse } from './keys.js';
import { allowControl } from './orchestration.js';

const SECTIONS = [
  ['general', 'General'], ['appearance', 'Appearance'], ['terminal', 'Terminal'], ['stage', 'Stage'],
  ['smartFocus', 'Smart Focus'], ['agents', 'Agents'], ['shortcuts', 'Shortcuts'], ['privacy', 'Privacy'],
];

const APP = () => S.branding.appName || 'Okkutsu';
let redraw = null;     // redraws the open section after a change
let recording = null;  // the shortcut being recorded

const set = (key, value) => setSetting(key, value).then(() => redraw && redraw());

// ---------- controls ----------
function group(title, desc, ...children) {
  return h('div.group', {}, h('div.gt', {}, title), desc ? h('div.gd', {}, desc) : null, ...children);
}
const fields = (...c) => h('div.fields', {}, ...c);
function field(label, control) {
  const input = control.matches && control.matches('select, input') ? control : control.querySelector && control.querySelector('select, input');
  if (input && !input.hasAttribute('aria-label')) input.setAttribute('aria-label', label);
  return h('div.f', {}, h('span', {}, label), control);
}

function select(key, options, { value, onChange } = {}) {
  const cur = value !== undefined ? value : S.settings[key];
  const sel = h('select', { 'data-focus': key, onchange: (e) => (onChange ? onChange(e.target.value) : set(key, coerce(key, e.target.value))) });
  for (const [v, label] of options) sel.append(h('option', { value: String(v), selected: String(v) === String(cur) }, label));
  return h('div.select', {}, sel, frag(ico('chevron', 14)));
}
const coerce = (key, v) => (typeof S.settings[key] === 'number' ? Number(v) : v);

function seg(key, options, label, onPick) {
  const el = h('div.seg', { role: 'radiogroup', 'aria-label': label });
  for (const [v, text] of options) {
    const on = S.settings[key] === v;
    el.append(h('button', { role: 'radio', 'aria-checked': String(on), 'aria-pressed': String(on), 'data-focus': `${key}=${v}`, onclick: () => (onPick ? onPick(v) : set(key, v)) }, text));
  }
  return el;
}

function switchRow(key, title, sub, onToggle) {
  const on = !!S.settings[key];
  return h('div.switch-row', {},
    h('div.sw-text', {}, h('div', {}, title), sub ? h('span', {}, sub) : null),
    h('button.switch', { role: 'switch', 'aria-checked': String(on), 'aria-label': title, 'data-focus': key, onclick: () => (onToggle ? onToggle(!on) : set(key, !on)) }));
}

const small = (text, run, attrs = {}) => h('button.small-btn', { onclick: run, ...attrs }, text);

// ---------- sections ----------
function general() {
  const shell = h('input.text-field', { type: 'text', value: S.settings['general.shell'], placeholder: S.loginShell || '/bin/zsh', spellcheck: 'false', 'data-focus': 'general.shell', 'aria-label': 'Shell' });
  const note = h('div.gd', { role: 'status' });
  shell.addEventListener('change', async () => {
    const ok = await setSetting('general.shell', shell.value.trim());
    note.textContent = ok ? (shell.value.trim() ? 'New sessions use this shell when it exists and can run. Otherwise they use your login shell.' : 'New sessions use your login shell.') : 'That is not a shell path.';
  });
  return [
    group('At launch', null, fields(field('Open', select('general.startup', [['restore', 'The last workspaces'], ['launchpad', 'The Launchpad'], ['fresh', 'A new terminal in the home folder']])))),
    group('Shell', 'Leave this empty to use your login shell.', fields(field('Shell for new sessions', shell)), note),
    group('Closing', null, switchRow('general.confirmClose', 'Ask before closing a session that is running something', 'Also asks before quitting.')),
    group('Version', null,
      h('div.kv', {}, h('div.k', {}, S.branding.productName || 'Okkutsu Terminal'), h('div.v', {}, `Version ${S.branding.version || ''}`)),
      h('div.gd', {}, `${S.branding.appName || 'Okkutsu'} does not check for updates on its own.`),
      h('div', { style: { marginTop: '10px' } }, small('See releases', () => native('openURL', { url: `https://github.com/${S.branding.repository}/releases` })))),
  ];
}

function miniWindow(t, term, w, hgt) {
  const bar = (x, y, bw, col, op = 1) => `<span style="position:absolute;left:${x}px;top:${y}px;width:${bw}px;height:3px;border-radius:2px;background:${col};opacity:${op}"></span>`;
  const a = term.ansi;
  return `<div style="position:absolute;inset:0;background:${t.canvas}"><span style="position:absolute;left:8px;top:8px;width:5px;height:5px;border-radius:50%;background:${t.icon};opacity:.6"></span><span style="position:absolute;left:16px;top:8px;width:5px;height:5px;border-radius:50%;background:${t.icon};opacity:.6"></span><span style="position:absolute;left:32px;top:6px;width:34px;height:9px;border-radius:4px;background:${t.surface};box-shadow:0 0 0 1px ${t.line}"></span><div style="position:absolute;left:6px;top:22px;width:${w - 12}px;height:${hgt - 28}px;border-radius:7px;background:${term.bg};box-shadow:0 0 0 1px ${t.line}">${bar(10, 12, 74, term.fg, 0.8)}${bar(10, 24, 40, a[2])}${bar(56, 24, 60, term.dim, 0.7)}${bar(10, 36, 96, term.dim, 0.7)}${bar(10, 48, 30, a[4])}${bar(46, 48, 52, term.fg, 0.8)}${bar(10, 60, 66, term.dim, 0.7)}</div></div>`;
}

function appearance() {
  const TW = 204, TH = 118;
  const tl = TERMINAL_THEMES[S.settings['appearance.themeLight']], td = TERMINAL_THEMES[S.settings['appearance.themeDark']];
  const half = (t, term, side) => `<div style="position:absolute;top:0;${side}:0;width:${TW / 2}px;height:${TH}px;overflow:hidden"><div style="position:absolute;top:0;${side}:0;width:${TW}px;height:${TH}px">${miniWindow(t, term, TW, TH)}</div></div>`;
  const tile = (v, label, pic) => {
    const on = S.settings['appearance.interface'] === v;
    return h('button.tile', { 'aria-pressed': String(on), 'data-focus': `interface=${v}`, onclick: () => set('appearance.interface', v) },
      h('span.pic', { html: pic }), h('span.lbl', {}, h('span.radio'), label));
  };
  const swatches = (term) => h('span.swatches', { html: [term.bg, term.fg, term.ansi[4], term.ansi[2], term.ansi[1]].map((c) => `<span style="background:${c}"></span>`).join('') });
  const themes = Object.values(TERMINAL_THEMES).map((t) => [t.id, t.name]);
  const term = S.termTheme;
  const preview = h('div.preview', { 'aria-label': 'Terminal preview', role: 'img', style: { background: term.bg, color: term.fg },
    html: `<div><span style="color:${term.ansi[4]}">~/projects/app</span> <span style="color:${term.dim}">on</span> <span style="color:${term.ansi[2]}">main</span></div><div>$ npm test</div><div><span style="color:${term.ansi[2]}">✓</span> 42 passed <span style="color:${term.dim}">in 1.8 s</span></div><div><span style="color:${term.ansi[1]}">✗</span> 1 failed <span style="color:${term.dim}">retry.test.ts:18</span></div>` });
  return [
    group('Interface', null, h('div.tiles', { role: 'radiogroup', 'aria-label': 'Interface appearance' },
      tile('system', 'Match system', half(LIGHT, tl, 'left') + half(DARK, td, 'right')),
      tile('light', 'Light', miniWindow(LIGHT, tl, TW, TH)), tile('dark', 'Dark', miniWindow(DARK, td, TW, TH)))),
    group('Terminal theme', 'The terminal keeps its own colours. Choose one for each appearance.',
      fields(field(`When ${S.branding.appName || 'Okkutsu'} is light`, h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } }, swatches(tl), select('appearance.themeLight', themes))),
        field(`When ${S.branding.appName || 'Okkutsu'} is dark`, h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } }, swatches(td), select('appearance.themeDark', themes)))),
      preview),
    group('Text and motion', null, fields(
      field('Interface text', seg('appearance.textSize', [['small', 'Small'], ['default', 'Default'], ['large', 'Large']], 'Interface text size')),
      field('Terminal font', fontSelect()),
      field('Motion', select('appearance.motion', [['system', 'Match system'], ['reduced', 'Reduced'], ['full', 'Full']])))),
  ];
}

function fontSelect() {
  return select('terminal.font', [['jetbrains', 'JetBrains Mono'], ['sfmono', 'SF Mono'], ['menlo', 'Menlo']]);
}

function terminal() {
  const sizes = []; for (let i = 9; i <= 32; i++) sizes.push([i, i === 14 ? '14 (default)' : String(i)]);
  const heights = [[1.3, '1.3'], [1.4, '1.4'], [1.5, '1.5'], [1.57, '1.57 (default)'], [1.7, '1.7'], [1.85, '1.85'], [2, '2.0']];
  if (!heights.some(([v]) => v === S.settings['terminal.lineHeight'])) heights.push([S.settings['terminal.lineHeight'], String(S.settings['terminal.lineHeight'])]);
  const scroll = [[1000, '1,000 lines'], [5000, '5,000 lines'], [10000, '10,000 lines (default)'], [50000, '50,000 lines'], [100000, '100,000 lines'], [200000, '200,000 lines']];
  return [
    group('Text', 'Rows are kept to whole device pixels, so the height you get can differ slightly from the setting.', fields(
      field('Font', fontSelect()),
      field('Size', select('terminal.fontSize', sizes)),
      field('Line height', select('terminal.lineHeight', heights)))),
    group('Cursor', null, fields(field('Shape', seg('terminal.cursor', [['block', 'Block'], ['bar', 'Bar'], ['underline', 'Underline']], 'Cursor shape'))),
      switchRow('terminal.cursorBlink', 'Blink the cursor', null)),
    group('Input and history', null,
      switchRow('terminal.optionAsMeta', 'Use Option as Meta', 'Option then sends Escape sequences instead of typing special characters.'),
      fields(field('Scrollback', select('terminal.scrollback', scroll)))),
    group('Bell', 'What happens when a program rings the terminal bell in a session you are not looking at.',
      fields(field('Bell', seg('terminal.bell', [['notice', 'Show a notice'], ['sound', 'Play a sound'], ['off', 'Nothing']], 'Bell')))),
  ];
}

/// What has been checked for a platform on a Mac, in a sentence. Nothing is claimed that was
/// not checked.
function testedText(t) {
  let play;
  if (t.playback && t.pause && t.mute) play = 'Plays here, with pause and mute tested.';
  else if (!t.playback && !t.pause && !t.mute) play = 'Not tested on a Mac yet: use the site\'s own controls, and Smart Focus only notifies.';
  else play = [t.playback ? 'Plays here' : 'Playback not tested yet', t.pause ? 'pause tested' : 'pause not tested yet', t.mute ? 'mute tested' : 'mute not tested yet'].join(', ') + '.';
  return `${play} ${t.signedIn ? 'Signing in tested.' : 'Signing in not tested yet.'}`;
}

function stage() {
  const enabled = new Set(S.settings['stage.platforms'] || []);
  const rows = h('div.list-rows');
  for (const p of S.platforms) {
    const on = enabled.has(p.id);
    rows.append(h('div.lr', {}, h('div.t', {}, h('div', {}, p.name), h('span', {}, testedText(p.tested || {}))),
      h('button.switch', { role: 'switch', 'aria-checked': String(on), 'aria-label': `List ${p.name}`, 'data-focus': `platform=${p.id}`,
        onclick: () => { const next = new Set(enabled); if (on) next.delete(p.id); else next.add(p.id); set('stage.platforms', S.platforms.map((x) => x.id).filter((id) => next.has(id))); } })));
  }
  // Profiles: one website data store each. Every change goes to the host, which keeps the list
  // and answers with it. A change made through a dialog comes back to this section, since a
  // dialog takes the place of this panel.
  const P = S.stage.profiles;
  const after = (reopen) => (r) => {
    stageProfiles(r);
    if (r && r.error) S.stage.profileSaid = r.error;
    // Said as it is: what the profile held is gone, its emptied store is not yet.
    else if (r && r.storeRemoved === false) S.stage.profileSaid = `The profile is removed, and the sign-ins and storage it held are cleared. Its emptied store is still on this Mac: ${APP()} takes it away the next time it starts.`;
    if (redraw) redraw(); else if (reopen) openSettings('stage');
  };
  const profRows = h('div.list-rows');
  for (const p of P.profiles) {
    const inUse = p.id === P.current;
    const acts = h('div', { style: { display: 'flex', gap: '6px', flex: 'none' } });
    if (!inUse) acts.append(small('Use', () => native('stage.profile.use', { id: p.id }).then(after(false)), { 'data-focus': `profile.use=${p.id}` }));
    acts.append(small('Rename', () => promptDialog({
      title: `Rename the profile "${p.name}"`, text: 'A name of up to 32 characters that no other profile has.', placeholder: p.name, ok: 'Rename',
      run: (v) => { if (!v.trim()) return 'Type a name.'; native('stage.profile.rename', { id: p.id, name: v }).then(after(true)); return null; },
    }), { 'data-focus': `profile.rename=${p.id}` }));
    acts.append(small('Sign out', () => confirmDialog({
      title: `Sign "${p.name}" out of every site?`, text: inUse ? 'The page in the Stage is closed, and the sign-ins and storage this profile holds for every site are removed. The Stage then opens the site\'s front page, signed out. Other profiles and your browser are not touched. This cannot be undone.'
        : 'The sign-ins and storage this profile holds for every site are removed. Other profiles and your browser are not touched. This cannot be undone.', ok: 'Sign out',
      run: () => native('stage.profile.clear', { id: p.id }).then(after(true)),
    }), { 'data-focus': `profile.clear=${p.id}`, 'aria-label': `Sign ${p.name} out of every site` }));
    if (p.id !== 'main') acts.append(small('Remove', () => confirmDialog({
      title: `Remove the profile "${p.name}"?`, text: `The profile is removed, and the sign-ins and storage it holds are cleared from this Mac.${inUse ? ' The Stage goes back to the main profile.' : ''} This cannot be undone.`, ok: 'Remove',
      run: () => native('stage.profile.remove', { id: p.id }).then(after(true)),
    }), { 'data-focus': `profile.remove=${p.id}`, 'aria-label': `Remove the profile ${p.name}` }));
    profRows.append(h('div.lr', {}, h('div.t', {}, h('div', {}, p.name), h('span', {}, inUse ? 'In use by the Stage.' : 'Its sign-ins are kept for when you use it.')), acts));
  }
  const profNote = h('div.gd', { role: 'status' }, S.stage.profileSaid || '');
  S.stage.profileSaid = '';
  const profName = h('input.text-field', { type: 'text', maxlength: 32, placeholder: 'Name, such as Work', spellcheck: 'false', 'data-focus': 'profile.new', 'aria-label': 'Name of the new profile', style: { width: '220px' } });
  const addProfile = () => {
    if (!profName.value.trim()) { profNote.textContent = 'Type a name for the profile first.'; return; }
    native('stage.profile.add', { name: profName.value }).then(after(false));
  };
  profName.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addProfile(); } });
  const profAdd = P.profiles.length >= P.max ? h('div.gd', {}, `There can be ${P.max} profiles at most.`)
    : h('div', { style: { marginTop: '10px', display: 'flex', gap: '8px', alignItems: 'center' } }, profName, small('Add profile', addProfile, { 'data-focus': 'profile.add' }));

  const minCols = h('input.text-field', { type: 'number', min: 0, max: 200, value: S.settings['stage.minColumns'], 'data-focus': 'stage.minColumns', 'aria-label': 'Fewest terminal columns beside the Stage', style: { width: '120px' } });
  const minNote = h('div.gd', { role: 'status' });
  minCols.addEventListener('change', async () => {
    const n = Math.round(Number(minCols.value));
    if (!(await setSetting('stage.minColumns', n))) minNote.textContent = 'Use a number from 0 to 200.';
    else { minNote.textContent = ''; redraw(); }
  });
  return [
    group('Docking', null, fields(field('Side', seg('stage.side', [['right', 'Right'], ['left', 'Left']], 'Stage side')),
      field('When shown', seg('stage.preferredMode', [['docked', 'Docked'], ['floating', 'Floating']], 'How the Stage shows')))),
    group('Room for the terminal', `The Stage docks only while every terminal beside it keeps at least this many columns. Otherwise it floats. 0 turns the rule off. The default is 80.`,
      fields(field('Fewest columns', minCols)), minNote),
    group('Platforms', `Listed platforms appear in the Stage menu and the palette. Each opens the site itself, signed in or not as the site allows. Pause and mute from ${APP()} appear only where they have been tested on a Mac; elsewhere use the site's own controls, and Smart Focus only notifies.`, rows),
    group('Profiles', `A profile keeps its own sign-ins and site storage, so you can stay signed in to two accounts of one site and move between them from the Stage menu. Profiles are kept on this Mac, apart from each other and from your browser.`,
      profRows, profAdd, profNote),
    group('Playback', null, switchRow('stage.pauseWhenHidden', 'Pause when the Stage is hidden', 'Off: it keeps playing, with a chip in the top bar to pause it.')),
    group('Your browser', `A page opened in your browser plays there, outside ${APP()}: it cannot be paused or muted from here, and Smart Focus cannot quiet it. Sign-ins are never copied between the Stage and your browser, in either direction.`,
      h('div', { style: { marginTop: '10px', display: 'flex', gap: '8px' } },
        S.stage.state.canOpenOutside ? small('Open the Stage page in your browser', () => native('stage.cmd', { cmd: 'browser' })) : null)),
  ];
}

function smartFocus() {
  const mode = S.settings['smartFocus.mode'];
  const pick = (v) => { set('smartFocus.mode', v); if (v === 'pause' || v === 'mute') setSetting('smartFocus.lastMediaMode', v); };
  const notifyRow = switchRow('smartFocus.systemNotifications', `Send a system notification when ${APP()} is in the background`, null, async (on) => {
    if (!on) { set('smartFocus.systemNotifications', false); return; }
    const r = await native('notifications.authorize');
    if (r && r.granted) set('smartFocus.systemNotifications', true);
    else { notifyNote.textContent = `macOS has notifications turned off for ${APP()}. Turn them on in System Settings, Notifications, then try again.`; }
  });
  const notifyNote = h('div.gd', { role: 'status' });
  const off = mode === 'off';
  return [
    group('When an agent needs you', `The session's tab turns into a notice. ${APP()} never answers for you, never sends keys to the agent, and never moves focus.`, fields(
      field('Smart Focus', seg('smartFocus.mode', [['pause', 'Pause media'], ['mute', 'Mute media'], ['notify', 'Notice only'], ['off', 'Off']], 'Smart Focus', pick)))),
    off ? h('div.gd', { style: { marginTop: '12px' } }, 'Off: no notices. Tabs still show whether each session is working, finished or idle.') : group('What counts', null,
      switchRow('smartFocus.onPermission', 'An agent asks for permission or to sign in', null),
      switchRow('smartFocus.onQuestion', 'An agent asks a question', null),
      switchRow('smartFocus.onError', 'An agent stops with an error', null),
      switchRow('smartFocus.onBell', 'A program rings the bell or sends a notification', 'Used for programs that do not report their status.'),
      switchRow('smartFocus.onFinish', `An agent finishes while ${APP()} is in the background`, 'Off: finishing shows only the finished glyph on the tab.')),
    off ? null : group('Media', 'Media pauses or mutes only on platforms where that has been tested.',
      switchRow('smartFocus.resume', 'Resume when the agent continues', `Only media ${APP()} quieted. Something you paused yourself stays paused.`)),
    off ? null : group('System notifications', null, notifyRow, notifyNote),
  ].filter(Boolean);
}

const HOW = {
  claude: 'Reports its status to the terminal itself, including when it waits for permission or a question. Nothing is installed or changed.',
  codex: 'Reports its status to the terminal itself, including when it waits for approval. Nothing is installed or changed.',
};

function agents() {
  const found = new Map(S.agents.map((a) => [a.id, a]));
  const rows = h('div.list-rows');
  for (const a of S.agentsKnown) {
    const f = found.get(a.id);
    const how = HOW[a.id] || `${APP()} listens for the terminal bell and notification sequences. It does not read the screen.`;
    rows.append(h('div.lr', {}, h('div.t', {}, h('div', {}, a.name),
      h('span', {}, f ? `Found at ${shortPath(f.path)}. ${how}` : 'Not found on this Mac.'))));
  }
  return [
    group('Coding agents', `Agents are found by looking for their programs on your PATH. ${APP()} runs them unmodified and never edits their configuration.`, rows,
      h('div', { style: { marginTop: '12px' } }, small('Look again', async () => { await native('agents.refresh'); setTimeout(() => redraw && redraw(), 1500); }))),
    group('Runs of several agents', `A run gives each task to an agent as its first message, so what is in a task goes to that agent's provider. A run starts only the agents you switch on here; ${APP()} starts no other, whatever a run says. Open a project's run with ${keyLabel('agents.open')}.`,
      allowControl(() => redraw && redraw()),
      h('div', { style: { marginTop: '14px' } }, fields(
        field('Agents at work at once, in a new run', seg('orchestration.agents', [1, 2, 3, 4].map((n) => [n, String(n)]), 'Agents at work at once, in a new run')),
        field('Attempts for a task, in a new run', seg('orchestration.attempts', [1, 2, 3, 4, 5].map((n) => [n, String(n)]), 'Attempts for a task, in a new run')))),
      h('div.gd', { style: { marginTop: '10px' } }, 'A run can lower or raise these for itself before it starts, never past 4 agents and 5 attempts. Each brief for an agent that is paid per use is shown to you before it is sent.')),
    group('Modes and models', 'The Switch shows, for each agent, whether it is signed in, who pays for its use, its models, and what works in each mode.',
      h('div', { style: { marginTop: '12px' } }, small('Open the Switch', () => { overlays.close(); command('switch.open'); }))),
    group('Hooks', `${APP()} does not install hooks in this version. Agents that report their status to the terminal need none, and others fall back to the bell.`),
  ];
}

function shortcuts() {
  const custom = S.settings.shortcuts || {};
  const out = [];
  const groups = [...new Set(S.commands.map((c) => c.group))];
  for (const g of groups) {
    const rows = h('div.list-rows');
    for (const c of S.commands.filter((x) => x.group === g)) {
      const keys = capKeys(keyFor(c.id));
      const isRec = recording && recording.id === c.id;
      const cap = isRec ? h('span.kbd.recording', { 'aria-live': 'polite' }, 'Type the shortcut') : (keys.length ? frag(kbd(keys)) : h('span', { style: { color: 'var(--text2)' } }, 'None'));
      const row = h('div.lr', {}, h('div.t', {}, h('div', {}, c.title), isRec && recording.msg ? h('span', { role: 'status' }, recording.msg) : null), cap,
        small(isRec ? 'Cancel' : 'Change', () => (isRec ? stopRecording() : startRecording(c.id)), { 'data-focus': `rec=${c.id}`, 'aria-label': `${isRec ? 'Cancel changing' : 'Change'} the shortcut for ${c.title}` }),
        c.id in custom ? small('Reset', () => { const n = { ...custom }; delete n[c.id]; set('shortcuts', n); }, { 'aria-label': `Reset the shortcut for ${c.title}` }) : null);
      rows.append(row);
    }
    out.push(group(g, null, rows));
  }
  out.unshift(h('div.gd', { style: { marginTop: '12px' } }, 'Shortcuts use Command, with any of Shift, Option and Control. Press Escape to cancel, or Delete to leave a command without one.'));
  return out;
}

function onRecordKey(e) {
  if (!recording || e.type !== 'keydown') return;
  e.preventDefault();
  e.stopPropagation();
  if (e.key === 'Escape' && !e.metaKey) { stopRecording(); return; }
  if ((e.key === 'Backspace' || e.key === 'Delete') && !e.metaKey) { save(recording.id, ''); return; }
  const combo = fromEvent(e);
  if (!combo) return;
  if (!parse(combo)) { recording.msg = 'Hold Command and press a key.'; redraw(); return; }
  const taken = S.commands.find((c) => c.id !== recording.id && keyFor(c.id) === combo);
  if (taken) { recording.msg = `That is already the shortcut for ${taken.title}.`; redraw(); return; }
  save(recording.id, combo);
}

function save(id, combo) {
  const n = { ...(S.settings.shortcuts || {}) };
  const def = (S.commands.find((c) => c.id === id) || {}).key || '';
  if (combo === def) delete n[id]; else n[id] = combo;
  recording = null;
  removeEventListener('keydown', onRecordKey, true);
  set('shortcuts', n);
}

function startRecording(id) {
  if (!recording) addEventListener('keydown', onRecordKey, true);
  recording = { id, msg: '' };
  redraw();
}

function stopRecording() {
  recording = null;
  removeEventListener('keydown', onRecordKey, true);
  if (redraw) redraw();
}

function privacy() {
  const app = S.branding.appName || 'Okkutsu';
  const kv = (rows) => h('div.kv', {}, ...rows.flatMap(([k, v]) => [h('div.k', {}, k), h('div.v', {}, v)]));
  return [
    group(`What ${app} keeps on this Mac`, null, kv([
      ['Settings', 'Your choices on this panel.'],
      ['Recent projects', 'The folders you opened as workspaces, and when.'],
      ['Workspaces', 'Which folders and sessions were open, and how they were split, so they can be restored. With them, the address of the page the Stage was showing and the profile it was open in.'],
      ['Resumable sessions', 'Which agent ran in which folder, the last title it gave its terminal, and when it stopped.'],
      ['Model choices', 'The models you marked as favourites, and the agent, mode, model and reasoning level you last started sessions with.'],
      ['Project context', 'For each project: your notes and tasks, which agent sessions worked there, and every handoff you approved. From a Unified conversation, also your last few messages and its last reply, with anything that looks like a secret taken out. Only while it is switched on below.'],
      ['Runs of several agents', 'For each project, the run you last wrote: its tasks, what each agent reported, what git said changed, how the tests ended, and where its working copies are. The working copies themselves are folders under ~/.okkutsu/worktrees, each on a branch of its own in your repository.'],
      ['Stage website data', 'Sign-ins and storage of the sites you watch, in the Stage\'s own stores: one for each profile.'],
      ['Stage profiles', 'The names you gave them.'],
    ])),
    group(`What ${app} does not keep`, null, kv([
      ['Terminal contents', 'What programs print stays in memory and is gone when the session closes.'],
      ['Source code', 'Never read or copied.'],
      ['Agent conversations', 'In Native Mode, never read or kept. A Unified conversation is held in memory while its session is open, and is gone when it closes, apart from what project context keeps of it. The agent keeps its own record.'],
      ['Credentials', 'No passwords or tokens for other services. Sign-in happens on the site\'s own page.'],
      ['Telemetry', 'None. Nothing is sent anywhere.'],
    ])),
    group('Project context', `What lets you move from one agent to another without explaining a project again. It stays on this Mac, and an agent only sees what you approve in a handoff. Read and edit a project's context with ${keyLabel('continuity.open')} in its workspace.`,
      switchRow('continuity.enabled', 'Keep project context on this Mac', 'Off: nothing more is kept. What is already there stays until you clear it.')),
    group('Forget', null,
      h('div.list-rows', {},
        h('div.lr', {}, h('div.t', {}, h('div', {}, 'Project context of every project'), h('span', {}, 'Notes, tasks, lists of agent sessions and handoffs. The agents\' own records and your files are not touched.')),
          small('Clear', () => confirmDialog({ title: 'Clear all project context?', text: 'Your notes and tasks, the lists of agent sessions and the handoffs of every project are removed from this Mac. This cannot be undone.', ok: 'Clear', run: () => native('continuity.clearAll') }))),
        h('div.lr', {}, h('div.t', {}, h('div', {}, 'Recent projects, resumable sessions and recent model choices'), h('span', {}, 'Clears the Launchpad lists and what the Switch remembers of your last choices. Favourites and open workspaces stay.')),
          small('Forget', () => confirmDialog({ title: 'Forget recent projects?', text: 'The Launchpad and the palette will no longer list recent projects or sessions to resume, and the Switch will forget your last choices. This cannot be undone.', ok: 'Forget',
            run: async () => { const r = await native('history.forget'); if (r && r.switch) S.switch = r.switch; await refreshHistory(); } }))),
        h('div.lr', {}, h('div.t', {}, h('div', {}, 'Stage website data'), h('span', {}, 'Signs every Stage profile out of every site and clears their storage. The profiles themselves stay. What is left on this Mac of profiles you removed goes too.')),
          small('Clear', () => confirmDialog({ title: 'Clear Stage website data?', text: 'The page in the Stage is closed. Every Stage profile is signed out of every site and its storage removed, and so is anything still on this Mac of profiles you removed. This cannot be undone.', ok: 'Clear', run: () => native('stage.clearData') }))))),
  ];
}

/// A command's shortcut in words, for a sentence: "Shift Command K".
function keyLabel(id) {
  const names = { cmd: 'Command', shift: 'Shift', alt: 'Option', ctrl: 'Control' };
  const combo = keyFor(id);
  const title = (S.commands.find((c) => c.id === id) || {}).title || id;
  return combo ? combo.split('+').map((k) => names[k] || k.toUpperCase()).join(' ') : `"${title}" in the command palette`;
}

const BUILD = { general, appearance, terminal, stage, smartFocus, agents, shortcuts, privacy };

export function openSettings(section) {
  const start = section || S.settingsSection || 'general';
  overlays.show('settings', (close) => {
    const p = h('div.panel.settings', { role: 'dialog', 'aria-label': 'Settings' });
    const W = Math.min(960, innerWidth - 32), H = Math.min(648, innerHeight - 76);
    p.style.width = W + 'px';
    p.style.height = H + 'px';
    p.style.left = Math.round((innerWidth - W) / 2) + 'px';
    p.style.top = Math.max(60, Math.min(126, Math.round((innerHeight - H) / 2))) + 'px';
    const nav = h('nav', { 'aria-label': 'Settings sections' }, h('div.title', {}, 'Settings'));
    const body = h('div.body');
    const buttons = {};
    for (const [id, name] of SECTIONS) {
      buttons[id] = h('button', { onclick: () => show(id) }, name);
      nav.append(buttons[id]);
    }
    let current = start;
    const show = (id, keepScroll = false) => {
      if (recording && id !== current) stopRecording();
      current = id;
      S.settingsSection = id;
      for (const [k, b] of Object.entries(buttons)) { if (k === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
      const focusKey = document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute('data-focus');
      const top = body.scrollTop;
      body.innerHTML = '';
      const x = h('button.ibtn.close', { 'aria-label': 'Close settings', onclick: close }, frag(ico('close')));
      body.append(x, h('h2', {}, SECTIONS.find((s) => s[0] === id)[1]), ...BUILD[id]());
      if (keepScroll) body.scrollTop = top;
      if (focusKey) { const el = body.querySelector(`[data-focus="${CSS.escape(focusKey)}"]`); if (el) el.focus({ preventScroll: true }); }
    };
    redraw = () => show(current, true);
    show(start);
    p.append(nav, body);
    setTimeout(() => buttons[start].focus(), 0);
    return p;
  }, { onClose: () => { redraw = null; stopRecording(); } });
}
