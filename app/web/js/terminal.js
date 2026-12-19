// One terminal engine (xterm.js) per session, drawn on its sheet. The engine is the real one:
// everything the program writes is rendered as written.
import { sheetGrid } from './layout.js';
import { xtermTheme } from './tokens.js';
import { sanitizePaste } from './paste.js';

const FONTS = {
  jetbrains: '"JetBrains Mono", ui-monospace, "SF Mono", Menlo, monospace',
  sfmono: 'ui-monospace, "SF Mono", Menlo, monospace',
  menlo: 'Menlo, ui-monospace, monospace',
};

/// What Shift-Return sends to an agent's own interface: the bytes of Option-Return.
export const SOFT_RETURN = '\x1b\r';

export class TerminalView {
  constructor({ id, settings, theme, screenReader, onInput, onResize, onTouch, onLink, softReturn }) {
    this.id = id;
    this.onInput = onInput;
    this.onResize = onResize;
    this.onTouch = onTouch;
    this.theme = theme;
    this.resting = false;
    this.el = document.createElement('div');
    this.el.className = 'term';
    this.cell = { w: 8.4, h: 22 };
    this.size = { cols: 0, rows: 0 };
    const s = settings;
    this.term = new Terminal({
      fontFamily: FONTS[s['terminal.font']] || FONTS.jetbrains,
      fontSize: s['terminal.fontSize'],
      lineHeight: 1,
      scrollback: s['terminal.scrollback'],
      cursorStyle: s['terminal.cursor'],
      cursorBlink: s['terminal.cursorBlink'],
      cursorInactiveStyle: 'outline',
      macOptionIsMeta: s['terminal.optionAsMeta'],
      macOptionClickForcesSelection: true,
      allowTransparency: true,
      allowProposedApi: true,
      drawBoldTextInBrightColors: false,
      minimumContrastRatio: 1,
      theme: xtermTheme(theme),
      // The text copy of the screen that VoiceOver reads is kept only while VoiceOver is on.
      screenReaderMode: !!screenReader,
    });
    this.search = new SearchAddon.SearchAddon();
    this.term.loadAddon(this.search);
    this.term.loadAddon(new Unicode11Addon.Unicode11Addon());
    this.term.unicode.activeVersion = '11';
    // Links open in the person's browser with Command-click, as in Terminal.
    this.term.loadAddon(new WebLinksAddon.WebLinksAddon((e, uri) => { if (e.metaKey) onLink(uri); }));
    // Okkutsu's own shortcuts all use Command. They are left to the menu bar; every other key
    // belongs to the terminal.
    this.term.attachCustomKeyEventHandler((e) => {
      if (e.type === 'keydown') this.onTouch();
      // Shift-Return in an agent's own interface is a new line in the message, not "send". The
      // terminal engine has one Return for both, so the agent is sent what its own terminal
      // setup binds the key to: Escape, then Return. A shell gets a plain Return, as ever.
      if (e.key === 'Enter' && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && softReturn && softReturn()) {
        if (e.type === 'keydown') this.onInput(SOFT_RETURN, false);
        return false;
      }
      return !e.metaKey;
    });
    this.term.onData((d) => this.onInput(d, false));
    this.term.onBinary((d) => this.onInput(d, true));
    this.opened = false;
  }

  /// Open into the DOM. The WebGL renderer is used where it works; the DOM renderer otherwise.
  open() {
    if (this.opened) return;
    this.term.open(this.el);
    this.opened = true;
    this.renderer = 'dom';
    try {
      const gl = new WebglAddon.WebglAddon();
      gl.onContextLoss(() => { gl.dispose(); this.renderer = 'dom'; });
      this.term.loadAddon(gl);
      this.renderer = 'webgl';
    } catch (e) { /* the DOM renderer stays */ }
    this.el.addEventListener('mousedown', () => this.onTouch(true));
    // Every paste goes through paste() below, including one the page starts itself.
    this.el.addEventListener('paste', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const text = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
      if (text) this.paste(text);
    }, true);
    this.calibrate();
  }

  /// Rows are a whole number of device pixels tall and as close as possible to the setting:
  /// 14 px text on 22 px rows by default. xterm.js multiplies the font's own height, so the
  /// multiplier is worked out from the measured glyph.
  calibrate(rowHeight) {
    const core = this.term._core;
    const dims = core && core._renderService && core._renderService.dimensions;
    const dpr = window.devicePixelRatio || 1;
    const want = rowHeight || this.rowHeight || 22;
    this.rowHeight = want;
    if (dims && dims.device && dims.device.char && dims.device.char.height > 0) {
      const target = Math.round(want * dpr);
      const lh = (target + 0.5) / dims.device.char.height;
      if (Math.abs(this.term.options.lineHeight - lh) > 1e-6) this.term.options.lineHeight = lh;
    } else {
      this.term.options.lineHeight = want / (this.term.options.fontSize * 1.32);
    }
    this.measure();
  }

  measure() {
    const core = this.term._core;
    const c = core && core._renderService && core._renderService.dimensions && core._renderService.dimensions.css.cell;
    if (c && c.width > 0 && c.height > 0) this.cell = { w: c.width, h: c.height };
  }

  /// Fit the grid to the sheet's size, with the sheet padding rules.
  fit(w, h) {
    if (!this.opened || w <= 0 || h <= 0) return;
    this.measure();
    const g = sheetGrid(w, h, this.cell);
    this.el.style.left = g.padX + 'px';
    this.el.style.top = g.padTop + 'px';
    this.el.style.width = Math.ceil(g.cols * this.cell.w) + 'px';
    this.el.style.height = Math.ceil(g.rows * this.cell.h) + 'px';
    if (g.cols !== this.term.cols || g.rows !== this.term.rows) this.term.resize(g.cols, g.rows);
    if (g.cols !== this.size.cols || g.rows !== this.size.rows) {
      this.size = { cols: g.cols, rows: g.rows };
      this.onResize(g.cols, g.rows);
    }
    this.grid = g;
  }

  /// `done` runs once the terminal engine has taken the data in.
  write(data, done) { this.term.write(data, done); }
  setScreenReader(on) { if (this.term.options.screenReaderMode !== !!on) this.term.options.screenReaderMode = !!on; }
  focus() { this.term.focus(); }
  blur() { this.term.blur(); }
  setTheme(t) { this.theme = t; this.term.options.theme = xtermTheme(t, this.resting); }
  /// A sheet at rest beside the focused one is painted in the theme's resting tone, and the
  /// engine is told so: what it blends with is always what the sheet shows (tokens.js).
  setResting(on) {
    if (this.resting === !!on) return;
    this.resting = !!on;
    this.term.options.theme = xtermTheme(this.theme, this.resting);
  }

  apply(s) {
    const o = this.term.options;
    const font = FONTS[s['terminal.font']] || FONTS.jetbrains;
    let remeasure = false;
    if (o.fontFamily !== font) { o.fontFamily = font; remeasure = true; }
    if (o.fontSize !== s['terminal.fontSize']) { o.fontSize = s['terminal.fontSize']; remeasure = true; }
    const row = Math.round(s['terminal.fontSize'] * s['terminal.lineHeight']);
    if (row !== this.rowHeight) remeasure = true;
    if (o.scrollback !== s['terminal.scrollback']) o.scrollback = s['terminal.scrollback'];
    if (o.cursorStyle !== s['terminal.cursor']) o.cursorStyle = s['terminal.cursor'];
    if (o.cursorBlink !== s['terminal.cursorBlink']) o.cursorBlink = s['terminal.cursorBlink'];
    if (o.macOptionIsMeta !== s['terminal.optionAsMeta']) o.macOptionIsMeta = s['terminal.optionAsMeta'];
    if (remeasure && this.opened) { o.lineHeight = 1; this.calibrate(row); }
    else this.rowHeight = row;
    return remeasure;
  }

  hasSelection() { return this.term.hasSelection(); }
  selection() { return this.term.getSelection(); }
  selectAll() { this.term.selectAll(); }
  paste(text) { this.term.paste(sanitizePaste(text, this.term.modes.bracketedPasteMode)); }
  clear() { this.term.clear(); }
  dispose() { this.term.dispose(); this.el.remove(); }
}
