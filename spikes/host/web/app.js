// Interface side of the spike: one xterm.js terminal wired to one native PTY session.
'use strict';
const params = new URLSearchParams(location.search);
const native = (msg) => window.webkit.messageHandlers.okkutsu.postMessage(msg);

const term = new Terminal({
  fontFamily: '"JetBrains Mono", ui-monospace, Menlo, monospace',
  fontSize: 14,
  lineHeight: 22 / 14,
  scrollback: 10000,
  allowProposedApi: true,
  macOptionIsMeta: false,
  theme: { background: '#FFFFFF', foreground: '#222326', cursor: '#222326', cursorAccent: '#FFFFFF', selectionBackground: '#DCE2F0' },
});
const fit = new FitAddon.FitAddon();
term.loadAddon(fit);
term.loadAddon(new Unicode11Addon.Unicode11Addon());
term.unicode.activeVersion = '11';
term.open(document.getElementById('term'));

let renderer = 'dom';
try {
  const gl = new WebglAddon.WebglAddon();
  gl.onContextLoss(() => { gl.dispose(); renderer = 'dom (webgl context lost)'; });
  term.loadAddon(gl);
  renderer = 'webgl';
} catch (e) { renderer = 'dom (webgl failed: ' + e.message + ')'; }
fit.fit();

// Hooks the self-test reads. In the product these feed presence and Smart Focus.
const stats = { bytes: 0, chunks: 0, firstOutputAt: null, sync2026On: 0, parsedAt: 0 };
const outputTaps = new Set();
const dataTaps = new Set();

const decode = (b64) => Uint8Array.fromBase64 ? Uint8Array.fromBase64(b64) : Uint8Array.from(atob(b64), c => c.charCodeAt(0));
let sessionId = null;
window.okk = {
  out(id, b64) {
    if (id !== sessionId) return;
    const bytes = decode(b64);
    const now = performance.now();
    if (stats.firstOutputAt === null) stats.firstOutputAt = now;
    stats.bytes += bytes.length; stats.chunks++;
    for (const tap of outputTaps) tap(bytes, now);
    term.write(bytes, () => { stats.parsedAt = performance.now(); });
  },
  exit(id, code) { if (id === sessionId) { term.write(`\r\n[process exited with ${code}]\r\n`); okk.onExit && okk.onExit(code); } },
};

term.onData((d) => {
  for (const tap of dataTaps) if (tap(d) === false) return; // a tap may swallow terminal replies
  native({ type: 'input', id: sessionId, data: d });
});
term.onResize(({ cols, rows }) => native({ type: 'resize', id: sessionId, cols, rows }));
new ResizeObserver(() => fit.fit()).observe(document.getElementById('sheet'));

(async () => {
  const spawnAt = performance.now();
  const r = await native({ type: 'spawn', cols: term.cols, rows: term.rows, cwd: params.get('cwd') || undefined });
  sessionId = r.id;
  const core = term._core; // private, read only for the cell-size measurement in the spike
  const cell = core && core._renderService && core._renderService.dimensions && core._renderService.dimensions.css.cell;
  native({ type: 'ready', renderer, cols: term.cols, rows: term.rows, dpr: devicePixelRatio,
           cell: cell ? { w: +cell.width.toFixed(3), h: +cell.height.toFixed(3) } : null,
           fontResolved: getComputedStyle(document.querySelector('.xterm-rows') || document.body).fontFamily,
           shell: r.shell, userAgent: navigator.userAgent });
  window.selfTestSpawnAt = spawnAt;
  if (!params.get('selftest')) term.focus();
})();
