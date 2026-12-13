'use strict';
// Generates the Zero Gravity prototypes, light and dark, from one description.
//   node gen.js <outDir>            pages any browser opens, plus index.html
//   node gen.js <outDir> --canvas   the same screens as design-canvas artboards (.dc.html)
const fs = require('fs');
const path = require('path');
const L = require('./lib');
const A = require('./art');
const { UI, MONO, LIGHT, DARK, esc, nb, ico, kbd, presence, mark, page, topbar, iconButton, stageToggle, paletteButton, sheet, colsFor, claudeBody, codexBody } = L;

const OUT = process.argv[2];
if (!OUT || OUT.startsWith('--')) { console.error('usage: node gen.js <outDir> [--canvas]'); process.exit(1); }
const CANVAS = process.argv.includes('--canvas');
L.setFormat(CANVAS ? 'canvas' : 'plain');
const EXT = CANVAS ? '.dc.html' : '.html';

const PROJECT = 'harbor-api';

// ---------- shared pieces ----------
function pill(t, o) {
  // kind: 'primary' (ink) | 'tonal'
  const primary = o.kind === 'primary';
  const pad = o.keys ? '0 8px 0 16px' : '0 16px';
  return `<button style="height: ${o.h || 36}px; padding: ${o.icon ? pad.replace(/16px$/, '14px').replace('0 8px 0 16px', '0 8px 0 12px') : pad}; border-radius: 999px; display: flex; align-items: center; gap: 8px; flex: none; font-size: 14px; font-weight: 500; background: ${primary ? t.inv : t.tonal}; color: ${primary ? t.invText : t.text}">${o.icon ? ico(o.icon, primary ? t.invText : t.icon) : ''}<span>${esc(o.label)}</span>${o.keys ? kbd(t, o.keys, primary ? 'inv' : 'plain') : ''}</button>`;
}

const TABS = {
  working: [{ label: 'Claude Code', state: 'working', mode: 'focused' }, { label: 'zsh', state: 'idle', mode: 'hidden' }],
};

function nowPlaying(t) {
  return `<div style="height: 32px; padding: 0 12px 0 4px; border-radius: 10px; background: ${t.tonal}; display: flex; align-items: center; gap: 8px; font-size: 13px; margin-right: 4px; flex: none"><button aria-label="Pause" style="width: 24px; height: 24px; border-radius: 50%; display: flex; align-items: center; justify-content: center; background: ${t.tonal2}">${ico('pause', t.text, 12)}</button><span style="font-weight: 500">Lofi for late commits</span><span style="color: ${t.text2}">playing in Chrome</span>${ico('external', t.icon, 14)}</div>`;
}

// The Stage has no panel of its own: the media floats on the window canvas
// with a platform switcher above it and its controls below.
function stagePane(t, uid, o) {
  const gap = o.gap || 16;
  const art = o.kind === 'vertical' ? A.stillTrails(uid, o.w, o.mediaH) : A.stillRidge(uid, o.w, o.mediaH);
  const head = `<div style="display: flex; align-items: center; gap: 4px"><button aria-label="Platform: YouTube. Switch platform" style="height: 32px; padding: 0 8px 0 12px; border-radius: 10px; background: ${t.tonal}; display: flex; align-items: center; gap: 6px; font-size: 13.5px; font-weight: 500">YouTube${ico('chevron', t.icon, 14)}</button><div style="flex: 1"></div>${iconButton(t, 'float', 'Float the Stage above other windows')}${iconButton(t, 'hide', 'Hide the Stage')}</div>`;
  const media = `<div style="width: ${o.w}px; height: ${o.mediaH}px; border-radius: 16px; overflow: hidden; background: #0C1226; box-shadow: ${t.shadowMedia};${o.paused ? ' filter: saturate(0.55) brightness(0.86);' : ''}">${art}</div>`;
  const caption = `<div style="display: flex; flex-direction: column; gap: 4px"><div style="font-size: 15px; line-height: 22px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">${esc(o.title)}</div><div style="display: flex; align-items: center; gap: 6px; font-size: 13px; line-height: 18px; color: ${t.text2}"><span>${esc(o.by)}</span><span style="flex: 1"></span>${ico('window', t.icon, 14)}<span>${o.paused ? 'Paused in Stage' : 'Playing in Stage'}</span></div></div>`;
  const controls = o.paused
    ? `<div style="display: flex; align-items: center; gap: 12px"><button aria-label="Play" style="width: 40px; height: 40px; border-radius: 50%; background: ${t.tonal2}; display: flex; align-items: center; justify-content: center; flex: none">${ico('play', t.text, 16)}</button><div style="display: flex; flex-direction: column"><span style="font-size: 13.5px; line-height: 20px; font-weight: 500">Paused for ${esc(o.pausedFor)}</span><span style="font-size: 13px; line-height: 18px; color: ${t.text2}">Press play when you are done.</span></div></div>`
    : `<div style="display: flex; align-items: center; gap: 4px"><button aria-label="Pause" style="width: 40px; height: 40px; border-radius: 50%; background: ${t.tonal2}; display: flex; align-items: center; justify-content: center; flex: none">${ico('pause', t.text, 16)}</button>${iconButton(t, 'volume', 'Mute', { size: 40, round: true, color: t.text })}<div style="flex: 1"></div><button aria-pressed="true" style="height: 32px; padding: 0 12px 0 10px; border-radius: 999px; box-shadow: inset 0 0 0 1px ${t.line2}; display: flex; align-items: center; gap: 8px; font-size: 13px; color: ${t.text2}">${mark(t.signal, 16)}<span>Smart Focus on</span></button></div>`;
  return `<div style="position: absolute; left: ${o.x}px; top: ${o.top}px; width: ${o.w}px; display: flex; flex-direction: column; gap: ${gap}px">${head}${media}${caption}${controls}</div>`;
}

// ---------- 1. Launchpad ----------
function scrLaunchpad(t) {
  const C = { cx: 1052, cy: 452 };
  const agents = [['Claude Code', 264, 208], ['Codex', 340, 318], ['OpenCode', 226, 78]];
  const satellites = agents.map(([label, a, deg]) => {
    const [px, py] = A.orbitPoint(C, a, deg);
    return `<button aria-label="Start ${label}" style="position: absolute; left: ${px - 19}px; top: ${py - 18}px; height: 36px; padding: 0 14px 0 11px; border-radius: 999px; background: ${t.raised}; box-shadow: 0 0 0 1px ${t.line}, ${t.shadowSheet}, 0 8px 24px rgba(${t.name === 'light' ? '34,35,38,0.08' : '0,0,0,0.35'}); display: flex; align-items: center; gap: 8px; font-size: 13.5px; font-weight: 500">${presence(t, 'done', { color: t.signal })}<span>${label}</span></button>`;
  }).join('');
  const projects = [
    ['1', 'harbor-api', '~/code/harbor/api', '38 minutes ago'],
    ['2', 'harbor-web', '~/code/harbor/web', 'Yesterday'],
    ['3', 'dotfiles', '~/dotfiles', '3 days ago'],
    ['4', 'field-notes', '~/writing/field-notes', 'Last week'],
  ];
  const rows = projects.map(([k, name, where, when], i) => `<div style="display: flex; flex-direction: column;${i ? ` box-shadow: inset 0 1px 0 ${t.line};` : ''}"><button style="height: 48px; margin: 0 -10px; padding: 0 10px; border-radius: 10px; display: flex; align-items: center; gap: 14px">${kbd(t, [k])}<span style="width: 132px; font-size: 14px; font-weight: 500">${name}</span><span style="flex: 1; font-size: 13.5px; color: ${t.text2}">${where}</span><span style="font-size: 13.5px; color: ${t.text2}; font-variant-numeric: tabular-nums">${when}</span></button></div>`).join('');
  const body = `
${A.orbitField(t, C, { uid: `lp-${t.name}`, fade: { x0: 594, x1: 900, y1: 522, top: 0.62 } })}
${satellites}
<div style="position: absolute; left: ${C.cx - 180}px; top: 752px; width: 360px; text-align: center; font-size: 13.5px; color: ${t.text2}">Three agents found on this Mac. Pick one to start.</div>
${topbar(t, { launchpad: true, right: [paletteButton(t), iconButton(t, 'sliders', 'Settings')] })}
<div style="position: absolute; left: 96px; top: 116px; width: 544px; display: flex; flex-direction: column">
<div style="display: flex; align-items: center; gap: 10px; height: 32px">${mark(t.text, 30, t.signal)}<span style="font-size: 24px; line-height: 32px; font-weight: 600; letter-spacing: -0.02em">Okkutsu</span></div>
<div style="margin-top: 8px; font-size: 15px; line-height: 22px; color: ${t.text2}">The terminal for the AI generation.</div>
<h1 style="margin: 48px 0 0; font-size: 56px; line-height: 58px; font-weight: 500; letter-spacing: -0.035em"><span style="display: block">Pick up where</span><span style="display: block">you left off.</span></h1>
<div style="margin-top: 36px; height: 80px; box-sizing: border-box; padding: 0 16px 0 18px; border-radius: 16px; background: ${t.raised}; box-shadow: 0 0 0 1px ${t.line}, ${t.shadowSheet}; display: flex; align-items: center; gap: 14px">${presence(t, 'idle', { size: 18 })}<div style="flex: 1; display: flex; flex-direction: column; gap: 2px"><span style="font-size: 15px; line-height: 22px; font-weight: 500">Claude Code in harbor-api</span><span style="font-size: 13.5px; line-height: 20px; color: ${t.text2}">Fixing the flaky retry test. Stopped 38 minutes ago.</span></div>${pill(t, { kind: 'primary', label: 'Resume', keys: ['return'], h: 40 })}</div>
<div style="margin-top: 36px; font-size: 13.5px; line-height: 20px; font-weight: 500; color: ${t.text2}">Recent projects</div>
<div style="margin-top: 6px; display: flex; flex-direction: column">${rows}</div>
<div style="margin-top: 22px; display: flex; gap: 8px">${pill(t, { kind: 'tonal', label: 'New workspace', icon: 'plus', keys: ['cmd', 'N'] })}${pill(t, { kind: 'tonal', label: 'Open folder', icon: 'folder', keys: ['cmd', 'O'] })}</div>
</div>`;
  return page({ title: 'Okkutsu Launchpad', t, body });
}

// ---------- 2. Terminal only ----------
function scrTerminal(t) {
  const w = 1424;
  const body = topbar(t, { project: PROJECT, tabs: TABS.working, right: [stageToggle(t, false), paletteButton(t)] })
    + sheet(t, { x: 8, w, inner: claudeBody(t, colsFor(w), 'working') });
  return page({ title: 'Okkutsu workspace, terminal only', t, body });
}

// ---------- 3. Workspace with a landscape Stage ----------
function scrStageWide(t, o = {}) {
  const sw = 832;
  const tabs = o.notice
    ? [{ label: 'Claude Code', mode: 'notice', reason: 'Wants to run a command', keys: ['cmd', '1'] }, { label: 'zsh', state: 'idle', mode: 'hidden' }]
    : TABS.working;
  const body = topbar(t, { project: PROJECT, tabs, right: [stageToggle(t, true), paletteButton(t)] })
    + sheet(t, { x: 8, w: sw, inner: claudeBody(t, colsFor(sw), o.notice ? 'permission' : 'working') })
    + stagePane(t, `${o.notice ? 'sf' : 'sw'}-${t.name}`, { x: 864, w: 560, mediaH: 315, top: 214, kind: 'landscape', title: 'Night hike above the clouds, full ambient walk', by: 'Trail Hours', paused: o.notice, pausedFor: 'Claude Code' });
  return page({ title: o.notice ? 'Okkutsu Smart Focus notice' : 'Okkutsu workspace with a landscape Stage', t, body });
}

// ---------- 4. Workspace with a vertical Stage ----------
function scrStageTall(t) {
  const sw = 1032;
  const body = topbar(t, { project: PROJECT, tabs: TABS.working, right: [stageToggle(t, true), paletteButton(t)] })
    + sheet(t, { x: 8, w: sw, inner: claudeBody(t, colsFor(sw), 'working') })
    + stagePane(t, `st-${t.name}`, { x: 1064, w: 360, mediaH: 640, top: 70, gap: 14, kind: 'vertical', title: 'Four hours of sky in forty seconds', by: 'Slow Shutter', });
  return page({ title: 'Okkutsu workspace with a vertical Stage', t, body });
}

// ---------- 5. Several sessions ----------
function scrSessions(t) {
  const w = 708;
  const tabs = [
    { label: 'Claude Code', state: 'working', mode: 'focused' },
    { label: 'Codex', state: 'done', mode: 'visible' },
    { label: 'zsh', state: 'idle', mode: 'hidden' },
  ];
  const body = topbar(t, { project: PROJECT, tabs, right: [nowPlaying(t), stageToggle(t, false), paletteButton(t)] })
    + sheet(t, { x: 8, w, inner: claudeBody(t, colsFor(w), 'working') })
    + sheet(t, { x: 724, w, rest: true, inner: codexBody(t, colsFor(w)) });
  return page({ title: 'Okkutsu workspace with several sessions', t, body });
}

// ---------- 7. Settings ----------
function miniWindow(theme, w, h) {
  // a tiny abstract of the app in one appearance
  const bar = (x, y, bw, col, op = 1) => `<span style="position: absolute; left: ${x}px; top: ${y}px; width: ${bw}px; height: 3px; border-radius: 2px; background: ${col}; opacity: ${op}"></span>`;
  return `<div style="position: absolute; inset: 0; background: ${theme.canvas}"><span style="position: absolute; left: 8px; top: 8px; width: 5px; height: 5px; border-radius: 50%; background: ${theme.icon}; opacity: 0.6"></span><span style="position: absolute; left: 16px; top: 8px; width: 5px; height: 5px; border-radius: 50%; background: ${theme.icon}; opacity: 0.6"></span><span style="position: absolute; left: 32px; top: 6px; width: 34px; height: 9px; border-radius: 4px; background: ${theme.surface}; box-shadow: 0 0 0 1px ${theme.line}"></span><div style="position: absolute; left: 6px; top: 22px; width: ${w - 12}px; height: ${h - 28}px; border-radius: 7px; background: ${theme.term.bg}; box-shadow: 0 0 0 1px ${theme.line}">${bar(10, 12, 74, theme.term.fg, 0.8)}${bar(10, 24, 40, theme.term.green)}${bar(56, 24, 60, theme.term.dim, 0.7)}${bar(10, 36, 96, theme.term.dim, 0.7)}${bar(10, 48, 30, theme.term.blue)}${bar(46, 48, 52, theme.term.fg, 0.8)}${bar(10, 60, 66, theme.term.dim, 0.7)}</div></div>`;
}
function settingsPanel(t) {
  const nav = ['General', 'Appearance', 'Terminal', 'Stage', 'Smart Focus', 'Agents', 'Shortcuts', 'Privacy'];
  const navHtml = nav.map((n) => `<button${n === 'Appearance' ? ' aria-current="page"' : ''} style="height: 34px; padding: 0 12px; border-radius: 10px; display: flex; align-items: center; font-size: 14px;${n === 'Appearance' ? ` background: ${t.tonal2}; font-weight: 500;` : ` color: ${t.text2};`}">${n}</button>`).join('');
  const TW = 204, TH = 118;
  const tile = (label, inner, on) => `<button aria-pressed="${on ? 'true' : 'false'}" style="display: flex; flex-direction: column; gap: 10px; width: ${TW}px"><span style="position: relative; display: block; width: ${TW}px; height: ${TH}px; border-radius: 10px; overflow: hidden; box-shadow: ${on ? `0 0 0 2px ${t.raised}, 0 0 0 4px ${t.text}` : `0 0 0 1px ${t.line2}`}">${inner}</span><span style="display: flex; align-items: center; gap: 8px; font-size: 13.5px;${on ? ' font-weight: 500;' : ''}"><span style="width: 14px; height: 14px; border-radius: 50%; box-sizing: border-box; ${on ? `background: ${t.text}; box-shadow: inset 0 0 0 3.5px ${t.raised}, 0 0 0 1.5px ${t.text}` : `box-shadow: inset 0 0 0 1.5px ${t.icon}`}"></span>${label}</span></button>`;
  const half = (theme, side) => `<div style="position: absolute; top: 0; ${side}: 0; width: ${TW / 2}px; height: ${TH}px; overflow: hidden"><div style="position: absolute; top: 0; ${side}: 0; width: ${TW}px; height: ${TH}px">${miniWindow(theme, TW, TH)}</div></div>`;
  const tiles = tile('Match system', half(LIGHT, 'left') + half(DARK, 'right'), true) + tile('Light', miniWindow(LIGHT, TW, TH), false) + tile('Dark', miniWindow(DARK, TW, TH), false);
  const sw = (theme) => [theme.term.bg, theme.term.fg, theme.term.blue, theme.term.green, theme.term.red].map((c) => `<span style="width: 12px; height: 12px; border-radius: 50%; background: ${c}; box-shadow: 0 0 0 1px ${t.line2}; margin-left: -3px"></span>`).join('');
  const select = (label, value, lead = '') => `<div style="flex: 1; display: flex; flex-direction: column; gap: 6px; min-width: 0"><span style="font-size: 13px; line-height: 18px; color: ${t.text2}">${label}</span><button style="height: 38px; padding: 0 10px 0 12px; border-radius: 10px; box-shadow: inset 0 0 0 1px ${t.line2}; background: ${t.name === 'light' ? t.surface : t.sunken}; display: flex; align-items: center; gap: 10px; font-size: 14px">${lead}<span style="flex: 1">${value}</span>${ico('chevron', t.icon, 14)}</button></div>`;
  const seg3 = ['Small', 'Default', 'Large'].map((s) => `<button aria-pressed="${s === 'Default'}" style="flex: 1; height: 30px; border-radius: 7px; display: flex; align-items: center; justify-content: center; font-size: 13.5px;${s === 'Default' ? ` background: ${t.name === 'light' ? t.surface : t.raised}; box-shadow: 0 0 0 1px ${t.line}, ${t.shadowSheet}; font-weight: 500;` : ` color: ${t.text2};`}">${s}</button>`).join('');
  const tt = t.term;
  const preview = `<div style="margin-top: 12px; border-radius: 10px; background: ${tt.bg}; box-shadow: inset 0 0 0 1px ${t.line2}; padding: 12px 16px; font-family: ${MONO}; font-size: 13px; line-height: 20px; color: ${tt.fg}"><div style="white-space: nowrap"><span style="color: ${tt.blue}">${nb('~/code/harbor/api')}</span><span style="color: ${tt.dim}">${nb(' on ')}</span><span style="color: ${tt.magenta}">main</span></div><div style="white-space: nowrap"><span style="color: ${tt.green}">→</span>${nb(' pnpm test ')}<span style="color: ${tt.dim}">${nb('  6 passed in 1.9s')}</span></div></div>`;
  const group = (title, inner, mt = 30) => `<div style="margin-top: ${mt}px"><div style="font-size: 13.5px; line-height: 20px; font-weight: 500">${title}</div>${inner}</div>`;
  return `<div role="dialog" aria-label="Settings" style="position: absolute; left: 240px; top: 126px; width: 960px; height: 648px; border-radius: 18px; background: ${t.raised}; box-shadow: 0 0 0 1px ${t.line2}, ${t.shadowFloat}; display: flex; overflow: hidden">
<div style="width: 212px; box-sizing: border-box; padding: 22px 12px; display: flex; flex-direction: column; gap: 2px; background: ${t.name === 'light' ? t.canvas : 'rgba(0,0,0,0.14)'}; box-shadow: inset -1px 0 0 ${t.line}"><div style="padding: 0 12px 12px; font-size: 13.5px; line-height: 20px; color: ${t.text2}">Settings</div>${navHtml}</div>
<div style="flex: 1; box-sizing: border-box; padding: 26px 36px 0; position: relative">
<div style="position: absolute; right: 16px; top: 16px">${iconButton(t, 'close', 'Close settings')}</div>
<h2 style="margin: 0; font-size: 22px; line-height: 28px; font-weight: 500; letter-spacing: -0.01em">Appearance</h2>
${group('Interface', `<div style="margin-top: 12px; display: flex; gap: 20px">${tiles}</div>`, 22)}
${group('Terminal theme', `<div style="margin-top: 2px; font-size: 13.5px; line-height: 20px; color: ${t.text2}">The terminal keeps its own colours. Choose one for each appearance.</div><div style="margin-top: 12px; display: flex; gap: 20px">${select('When Okkutsu is light', 'Paper', `<span style="display: flex; padding-left: 3px">${sw(LIGHT)}</span>`)}${select('When Okkutsu is dark', 'Graphite', `<span style="display: flex; padding-left: 3px">${sw(DARK)}</span>`)}</div>${preview}`)}
${group('Text and motion', `<div style="margin-top: 12px; display: flex; gap: 20px"><div style="flex: 1; display: flex; flex-direction: column; gap: 6px"><span style="font-size: 13px; line-height: 18px; color: ${t.text2}">Interface text</span><div style="height: 38px; box-sizing: border-box; padding: 4px; border-radius: 10px; background: ${t.tonal}; display: flex; gap: 2px">${seg3}</div></div>${select('Terminal font', 'JetBrains Mono, 14')}${select('Motion', 'Match system')}</div>`)}
</div>
</div>`;
}
function scrSettings(t) {
  const w = 1424;
  const body = topbar(t, { project: PROJECT, tabs: TABS.working, right: [stageToggle(t, false), paletteButton(t)] })
    + sheet(t, { x: 8, w, inner: claudeBody(t, colsFor(w), 'working', { focused: false }) })
    + `<div aria-hidden="true" style="position: absolute; inset: 0; background: ${t.veil}"></div>`
    + settingsPanel(t);
  return page({ title: 'Okkutsu settings, appearance', t, body });
}

// ---------- 8. Command palette ----------
function palettePanel(t) {
  const row = (icon, label, keys, on) => `<button style="height: 38px; padding: 0 10px 0 12px; border-radius: 10px; display: flex; align-items: center; gap: 12px; font-size: 14px;${on ? ` background: ${t.tonal2};` : ''}"><span style="width: 16px; display: flex; justify-content: center">${icon}</span><span style="flex: 1">${label}</span>${keys ? kbd(t, keys) : ''}</button>`;
  const head = (s) => `<div style="padding: 12px 12px 4px; font-size: 13px; line-height: 18px; color: ${t.text2}">${s}</div>`;
  const I = (n) => ico(n, t.icon);
  const flip = t.name === 'light' ? row(I('moon'), 'Switch to the dark appearance') : row(I('sun'), 'Switch to the light appearance');
  return `<div role="dialog" aria-label="Command palette" style="position: absolute; left: 390px; top: 124px; width: 660px; border-radius: 18px; background: ${t.raised}; box-shadow: 0 0 0 1px ${t.line2}, ${t.shadowFloat}; display: flex; flex-direction: column; overflow: hidden">
<div style="height: 56px; box-sizing: border-box; padding: 0 16px 0 20px; display: flex; align-items: center; gap: 12px; box-shadow: inset 0 -1px 0 ${t.line}">${ico('search', t.icon, 18)}<span style="flex: 1; display: flex; align-items: center; gap: 1px; font-size: 16px; color: ${t.text2}"><span class="zg-m" style="width: 1.5px; height: 20px; background: ${t.text}; animation: zg-blink 1.2s steps(1) infinite"></span><span style="padding-left: 2px">Search commands, sessions and projects</span></span>${kbd(t, ['esc'])}</div>
<div style="padding: 0 8px 8px; display: flex; flex-direction: column">
${head('Sessions')}
${row(presence(t, 'working'), 'Go to Claude Code', ['cmd', '1'], true)}
${row(presence(t, 'idle'), 'Go to zsh', ['cmd', '2'])}
${row(I('plus'), 'New session', ['cmd', 'T'])}
${head('Stage')}
${row(I('stage'), 'Show the Stage', ['cmd', '\\'])}
${row(I('float'), 'Float the Stage above other windows', ['shift', 'cmd', '\\'])}
${row(I('external'), 'Open a link in the Stage')}
${head('Workspace')}
${row(I('folder'), 'Open folder', ['cmd', 'O'])}
${row(I('split'), 'Split right', ['cmd', 'D'])}
${flip}
${row(I('sliders'), 'Settings', ['cmd', ','])}
</div>
<div style="height: 40px; box-sizing: border-box; padding: 0 20px; display: flex; align-items: center; gap: 18px; font-size: 13px; color: ${t.text2}; box-shadow: inset 0 1px 0 ${t.line}"><span style="display: flex; align-items: center; gap: 6px">${kbd(t, ['up'])}${kbd(t, ['down'])}Move</span><span style="display: flex; align-items: center; gap: 6px">${kbd(t, ['return'])}Run</span></div>
</div>`;
}
function scrPalette(t) {
  const w = 1424;
  const body = topbar(t, { project: PROJECT, tabs: TABS.working, right: [stageToggle(t, false), paletteButton(t)] })
    + sheet(t, { x: 8, w, inner: claudeBody(t, colsFor(w), 'working', { focused: false }) })
    + `<div aria-hidden="true" style="position: absolute; inset: 0; background: ${t.veil}"></div>`
    + palettePanel(t);
  return page({ title: 'Okkutsu command palette', t, body });
}

// ---------- 9. Floating Stage ----------
function scrFloat(t) {
  const w = 1424, fw = 360, fh = 202;
  const card = `<div style="position: absolute; left: ${1440 - 24 - fw}px; top: 68px; width: ${fw}px; border-radius: 16px; overflow: hidden; background: ${t.raised}; box-shadow: 0 0 0 1px ${t.line2}, ${t.shadowFloat}"><div style="width: ${fw}px; height: ${fh}px; background: #0C1226">${A.stillRidge(`fl-${t.name}`, fw, fh)}</div><div style="height: 44px; box-sizing: border-box; padding: 0 6px 0 6px; display: flex; align-items: center; gap: 2px">${iconButton(t, 'pause', 'Pause', { color: t.text })}<span style="flex: 1; min-width: 0; padding: 0 6px; font-size: 13px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">Night hike above the clouds, full ambient walk</span>${iconButton(t, 'dock', 'Dock the Stage beside the terminal')}${iconButton(t, 'close', 'Hide the Stage')}</div></div>`;
  const body = topbar(t, { project: PROJECT, tabs: TABS.working, right: [stageToggle(t, true), paletteButton(t)] })
    + sheet(t, { x: 8, w, inner: claudeBody(t, colsFor(w), 'working') })
    + card;
  return page({ title: 'Okkutsu workspace with a floating Stage', t, body });
}


// ---------- 10. Compact window ----------
// Below the width where docking would squeeze the terminal under 80 columns,
// the Stage floats instead, labels collapse to icons and extra tabs fold away.
function scrCompact(t) {
  const W = 1024, H = 680, sw = W - 16, fw = 280, fh = 158;
  const bar = `<div style="position: absolute; left: 0; top: 0; right: 0; height: 52px; box-sizing: border-box; display: flex; align-items: center; padding: 0 12px 0 20px">${L.lights()}<button aria-label="Project: ${PROJECT}. Switch project" style="height: 32px; padding: 0 6px 0 8px; border-radius: 10px; display: flex; align-items: center; gap: 4px; flex: none">${mark(t.text, 18, t.signal)}${ico('chevron', t.icon, 14)}</button><div style="display: flex; align-items: center; gap: 4px; margin-left: 6px">${L.tab(t, { label: 'Claude Code', state: 'working', mode: 'focused' })}<button aria-label="2 more sessions" style="height: 32px; padding: 0 8px 0 10px; border-radius: 10px; display: flex; align-items: center; gap: 6px; font-size: 13.5px; color: ${t.text2}">${presence(t, 'done')}<span>2 more</span>${ico('chevron', t.icon, 14)}</button></div><div style="flex: 1"></div><div style="display: flex; align-items: center; gap: 2px">${iconButton(t, 'stage', 'Stage', { color: t.text, bg: t.tonal2 })}${iconButton(t, 'search', 'Open the command palette')}</div></div>`;
  const card = `<div style="position: absolute; left: ${W - 20 - fw}px; top: 64px; width: ${fw}px; border-radius: 16px; overflow: hidden; background: ${t.raised}; box-shadow: 0 0 0 1px ${t.line2}, ${t.shadowFloat}"><div style="width: ${fw}px; height: ${fh}px; background: #0C1226">${A.stillRidge(`cp-${t.name}`, fw, fh)}</div><div style="height: 40px; box-sizing: border-box; padding: 0 4px; display: flex; align-items: center; gap: 2px">${iconButton(t, 'pause', 'Pause', { color: t.text })}<span style="flex: 1; min-width: 0; padding: 0 4px; font-size: 13px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">Night hike above the clouds</span>${iconButton(t, 'close', 'Hide the Stage')}</div></div>`;
  const body = bar + sheet(t, { x: 8, w: sw, h: H - 60, bottom: true, inner: claudeBody(t, colsFor(sw), 'working') }) + card;
  return page({ title: 'Okkutsu in a compact window', t, body, w: W, h: H });
}

// ---------- 11. Foundations ----------
function foundationsHalf(t, x) {
  // In the dark appearance the two decorative colours are the signal and settled colours,
  // so the dark half shows the raised surface instead of repeating them.
  const chips = (t.name === 'light'
    ? [['Canvas', t.canvas], ['Surface', t.surface], ['Sunken', t.sunken], ['Ink', t.text], ['Muted', t.text2], ['Signal', t.signal], ['Settled', t.ok], ['Blue', t.blue], ['Sage', t.sage]]
    : [['Canvas', t.canvas], ['Surface', t.surface], ['Raised', t.raised], ['Sunken', t.sunken], ['Ink', t.text], ['Muted', t.text2], ['Signal', t.signal], ['Settled', t.ok]]
  ).map(([n, c]) => `<div style="width: 60px; display: flex; flex-direction: column; gap: 8px"><span style="width: 60px; height: 60px; border-radius: 14px; background: ${c}; box-shadow: inset 0 0 0 1px ${t.line2}"></span><span style="display: flex; flex-direction: column"><span style="font-size: 13px; line-height: 18px; font-weight: 500">${n}</span><span style="font-size: 12px; line-height: 16px; color: ${t.text2}">${c}</span></span></div>`).join('');
  const spec = (sample, label) => `<div style="display: flex; align-items: baseline; gap: 16px">${sample}<span style="flex: 1"></span><span style="font-size: 13px; line-height: 18px; color: ${t.text2}; white-space: nowrap">${label}</span></div>`;
  const tt = t.term;
  const type = [
    spec(`<span style="font-size: 56px; line-height: 58px; font-weight: 500; letter-spacing: -0.035em">Pick up where</span>`, 'Display, Geist 500, 56 on 58'),
    spec(`<span style="font-size: 22px; line-height: 28px; font-weight: 500; letter-spacing: -0.01em">Appearance</span>`, 'Title, Geist 500, 22 on 28'),
    spec(`<span style="font-size: 14px; line-height: 20px">The terminal keeps its own colours.</span>`, 'Body, Geist 400, 14 on 20'),
    spec(`<span style="font-size: 13px; line-height: 18px; color: ${t.text2}">Stopped 38 minutes ago.</span>`, 'Caption, Geist 400, 13 on 18'),
    spec(`<span style="font-family: ${MONO}; font-size: 14px; line-height: 22px; padding: 4px 10px; border-radius: 8px; background: ${tt.bg}; color: ${tt.fg}; box-shadow: inset 0 0 0 1px ${t.line}"><span style="color: ${tt.green}">→</span>${nb(' pnpm test ')}<span style="color: ${tt.dim}">${nb(' 6 passed')}</span></span>`, 'Terminal, JetBrains Mono 400, 14 on 22'),
  ].join('');
  const pres = [['idle', 'Idle'], ['working', 'Working'], ['done', 'Finished'], ['needs', 'Needs you']].map(([s, n]) => `<span style="display: flex; align-items: center; gap: 8px; font-size: 13.5px">${presence(t, s, { size: 20 })}${n}</span>`).join('');
  const radii = [[6, 'Key'], [10, 'Control'], [14, 'Sheet'], [16, 'Media'], [18, 'Panel']].map(([r, n]) => `<span style="display: flex; align-items: center; gap: 8px; font-size: 13px; color: ${t.text2}"><span style="width: 34px; height: 34px; border-radius: ${r}px; box-shadow: inset 0 0 0 1.5px ${t.icon}"></span>${n} ${r}</span>`).join('');
  const label = (s) => `<div style="font-size: 13.5px; line-height: 20px; font-weight: 500; color: ${t.text2}">${s}</div>`;
  return `<div style="position: absolute; left: ${x}px; top: 0; width: 720px; height: 900px; box-sizing: border-box; padding: 44px 48px; background: ${t.canvas}; color: ${t.text}; display: flex; flex-direction: column; gap: 30px">
<div style="display: flex; align-items: center; gap: 10px">${mark(t.text, 26, t.signal)}<span style="font-size: 20px; line-height: 28px; font-weight: 600; letter-spacing: -0.02em">Okkutsu</span><span style="flex: 1"></span><span style="font-size: 13.5px; color: ${t.text2}">Zero Gravity, ${t.name} appearance</span></div>
<div style="display: flex; flex-direction: column; gap: 12px">${label('Colour')}<div style="display: flex; gap: 10px">${chips}</div></div>
<div style="display: flex; flex-direction: column; gap: 12px">${label('Type')}${type}</div>
<div style="display: flex; flex-direction: column; gap: 12px">${label('Session presence, one shape in four states')}<div style="display: flex; gap: 28px">${pres}</div></div>
<div style="display: flex; flex-direction: column; gap: 12px">${label('Controls')}<div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap">${L.tab(t, { label: 'Claude Code', state: 'working', mode: 'focused' })}${L.tab(t, { label: 'zsh', state: 'idle', mode: 'hidden' })}${pill(t, { kind: 'primary', label: 'Resume', keys: ['return'] })}${pill(t, { kind: 'tonal', label: 'Open folder', icon: 'folder', keys: ['cmd', 'O'] })}</div><div style="display: flex">${L.tab(t, { label: 'Claude Code', mode: 'notice', reason: 'Wants to run a command', keys: ['cmd', '1'] })}</div></div>
<div style="display: flex; flex-direction: column; gap: 12px">${label('Corner radius')}<div style="display: flex; gap: 22px">${radii}</div></div>
</div>`;
}
function scrFoundations() {
  return page({ title: 'Okkutsu Zero Gravity foundations', t: LIGHT, body: foundationsHalf(LIGHT, 0) + foundationsHalf(DARK, 720) });
}

// ---------- write ----------
// name, title for the index, builder
const screens = [
  ['Launchpad', 'Launchpad', scrLaunchpad],
  ['Terminal', 'Terminal only', scrTerminal],
  ['Stage-Landscape', 'Stage, landscape video', (t) => scrStageWide(t)],
  ['Stage-Vertical', 'Stage, vertical video', scrStageTall],
  ['Sessions', 'Two sessions side by side', scrSessions],
  ['Smart-Focus', 'Smart Focus notice', (t) => scrStageWide(t, { notice: true })],
  ['Settings', 'Settings, appearance', scrSettings],
  ['Palette', 'Command palette', scrPalette],
  ['Stage-Floating', 'Stage, floating', scrFloat],
  ['Compact', 'Compact window', scrCompact, 1024, 680],
];
const manifest = [];
fs.mkdirSync(OUT, { recursive: true });
function emit(file, html, w, h) {
  // the canvas reads a double brace in an artboard as a hole to fill
  const tpl = html.slice(html.indexOf('<x-dc>'), html.indexOf('</x-dc>'));
  if (tpl.includes('{{') || tpl.includes('}}')) throw new Error(`${file}: the template contains a double brace`);
  fs.writeFileSync(path.join(OUT, file), html);
  manifest.push({ file, w, h, bytes: html.length });
}
for (const [name, , fn, w = 1440, h = 900] of screens) {
  for (const [suffix, t] of [['Light', LIGHT], ['Dark', DARK]]) emit(`${name}-${suffix}${EXT}`, fn(t), w, h);
}
emit(`Foundations${EXT}`, scrFoundations(), 1440, 900);
fs.writeFileSync(path.join(OUT, 'zg-manifest.json'), JSON.stringify(manifest, null, 2));

// An index of the plain pages. Its thumbnails are the screenshots in design/previews,
// reached by the relative path given as --previews (default ../../previews).
if (!CANVAS) {
  const at = process.argv.indexOf('--previews');
  const prev = at > 0 ? process.argv[at + 1] : '../../previews';
  const shot = (name, label) => `<a href="./${name}.html"><img src="${prev}/${name}.png" alt="${esc(label)}" loading="lazy"><span>${esc(label)}</span></a>`;
  const rows = screens.map(([name, title]) => `<section><h2>${esc(title)}</h2><div class="pair">${shot(`${name}-Light`, `${title}, light`)}${shot(`${name}-Dark`, `${title}, dark`)}</div></section>`).join('\n')
    + `\n<section><h2>Foundations</h2><div class="pair">${shot('Foundations', 'Colour, type, presence, controls and radii in both appearances')}</div></section>`;
  fs.writeFileSync(path.join(OUT, 'index.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Okkutsu, Zero Gravity prototypes</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&display=swap">
<style>
:root { --canvas: ${LIGHT.canvas}; --text: ${LIGHT.text}; --text2: ${LIGHT.text2}; --line: ${LIGHT.line2}; --signal: ${LIGHT.signal}; }
@media (prefers-color-scheme: dark) { :root { --canvas: ${DARK.canvas}; --text: ${DARK.text}; --text2: ${DARK.text2}; --line: ${DARK.line2}; --signal: ${DARK.signal}; } }
body { margin: 0; background: var(--canvas); color: var(--text); font-family: ${UI}; font-size: 15px; line-height: 22px; -webkit-font-smoothing: antialiased; }
main { max-width: 1180px; margin: 0 auto; padding: 72px 32px 96px; }
h1 { margin: 0; font-size: 40px; line-height: 44px; font-weight: 500; letter-spacing: -0.03em; }
p { margin: 14px 0 0; max-width: 62ch; color: var(--text2); }
section { margin-top: 56px; }
h2 { margin: 0 0 14px; font-size: 17px; line-height: 24px; font-weight: 500; }
.pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
a { color: inherit; text-decoration: none; display: flex; flex-direction: column; gap: 8px; border-radius: 12px; }
a:focus-visible { outline: 2px solid var(--signal); outline-offset: 4px; }
img { display: block; width: 100%; height: auto; border-radius: 10px; box-shadow: 0 0 0 1px var(--line); }
span { font-size: 13.5px; line-height: 20px; color: var(--text2); }
@media (max-width: 720px) { .pair { grid-template-columns: 1fr; } main { padding: 48px 20px 72px; } h1 { font-size: 32px; line-height: 36px; } }
</style>
</head>
<body>
<main>
<h1>Zero Gravity prototypes</h1>
<p>Every screen opens as a live page, where the orbit turns, working sessions spin and the caret blinks. The pictures here are stills of the same pages.</p>
${rows}
</main>
</body>
</html>
`);
}
console.log(manifest.map((m) => `${m.file}  ${(m.bytes / 1024).toFixed(1)} KB`).join('\n'));
