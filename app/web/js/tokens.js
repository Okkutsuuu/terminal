// Zero Gravity tokens. The source of truth is design/prototype/lib.js; these values are copied
// from it unchanged.

export const LIGHT = {
  name: 'light',
  canvas: '#F7F7F5', surface: '#FFFFFF', raised: '#FFFFFF', sunken: '#EAEAE7',
  text: '#222326', text2: '#62636A', icon: '#717278',
  line: 'rgba(34,35,38,0.09)', line2: 'rgba(34,35,38,0.16)',
  tonal: 'rgba(34,35,38,0.055)', tonal2: 'rgba(34,35,38,0.09)',
  blue: '#A7B7DF', sage: '#A9C9BA', signal: '#3F5BAA', ok: '#2E6B54',
  inv: '#222326', invText: '#F7F7F5', invText2: '#C3C4CA', invTonal: 'rgba(255,255,255,0.14)',
  shadowSheet: '0 1px 2px rgba(34,35,38,0.04)',
  shadowFloat: '0 24px 60px rgba(34,35,38,0.16), 0 3px 10px rgba(34,35,38,0.06)',
  shadowMedia: '0 18px 44px rgba(34,35,38,0.18), 0 2px 8px rgba(34,35,38,0.08)',
  shadowPill: '0 8px 24px rgba(34,35,38,0.08)',
  veil: 'rgba(247,247,245,0.66)', veilSolid: '#F7F7F5',
  windowEdge: 'rgba(34,35,38,0.12)',
  orbit: {
    cols: [['#A7B7DF', 0.34], ['#8E9FD0', 0.2], ['#A9C9BA', 0.26], ['#86B09C', 0.12], ['#222326', 0.05], ['#C9CAD0', 0.03]],
    alpha: 1,
  },
};

export const DARK = {
  name: 'dark',
  canvas: '#18191B', surface: '#222326', raised: '#2B2C30', sunken: '#313237',
  text: '#ECECE9', text2: '#A6A7AE', icon: '#8D8E96',
  line: 'rgba(255,255,255,0.08)', line2: 'rgba(255,255,255,0.15)',
  tonal: 'rgba(255,255,255,0.07)', tonal2: 'rgba(255,255,255,0.11)',
  blue: '#A7B7DF', sage: '#A9C9BA', signal: '#A7B7DF', ok: '#A9C9BA',
  inv: '#ECECE9', invText: '#222326', invText2: '#56575E', invTonal: 'rgba(34,35,38,0.10)',
  shadowSheet: '0 1px 2px rgba(0,0,0,0.25)',
  shadowFloat: '0 28px 70px rgba(0,0,0,0.55), 0 3px 12px rgba(0,0,0,0.35)',
  shadowMedia: '0 20px 50px rgba(0,0,0,0.5), 0 2px 8px rgba(0,0,0,0.3)',
  shadowPill: '0 8px 24px rgba(0,0,0,0.35)',
  veil: 'rgba(24,25,27,0.68)', veilSolid: '#18191B',
  windowEdge: 'rgba(255,255,255,0.10)',
  orbit: {
    cols: [['#A7B7DF', 0.34], ['#7F92CB', 0.18], ['#A9C9BA', 0.26], ['#7FAF98', 0.12], ['#ECECE9', 0.07], ['#5A5B63', 0.03]],
    alpha: 0.92,
  },
};

// Terminal themes. Each appearance has one assigned; either can be assigned to either.
export const TERMINAL_THEMES = {
  paper: {
    id: 'paper', name: 'Paper',
    bg: '#FFFFFF', fg: '#222326', dim: '#62636A', cursor: '#222326', cursorText: '#FFFFFF',
    selection: '#DCE2F0', rest: '#FBFBFA',
    ansi: ['#222326', '#B0443A', '#2E6B54', '#8B6418', '#3F5BAA', '#7A4D9B', '#2A6C7F', '#62636A',
      '#717278', '#C63D30', '#1F7A58', '#9A6A00', '#3450C4', '#8E44B8', '#177A92', '#3B3C41'],
  },
  graphite: {
    id: 'graphite', name: 'Graphite',
    bg: '#222326', fg: '#E4E4E1', dim: '#A0A1A8', cursor: '#E4E4E1', cursorText: '#222326',
    selection: '#454A56', rest: '#1E1F22',
    ansi: ['#18191B', '#E5A49B', '#A9C9BA', '#DBC48C', '#A7B7DF', '#C9B0DE', '#9FCBD6', '#C9CACF',
      '#8D8E96', '#F0B8B0', '#BFDCCD', '#E8D5A4', '#BECBEC', '#D9C5EA', '#B7DCE5', '#F4F4F1'],
  },
};

export function xtermTheme(t) {
  const n = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];
  const theme = {
    // The sheet paints the background, so a resting split can change tone without a redraw.
    background: '#00000000', foreground: t.fg, cursor: t.cursor, cursorAccent: t.cursorText,
    selectionBackground: t.selection, selectionInactiveBackground: t.selection,
  };
  n.forEach((name, i) => {
    theme[name] = t.ansi[i];
    theme['bright' + name[0].toUpperCase() + name.slice(1)] = t.ansi[i + 8];
  });
  return theme;
}

/// CSS custom properties for one appearance.
export function cssVars(t, term) {
  return {
    '--canvas': t.canvas, '--surface': t.surface, '--raised': t.raised, '--sunken': t.sunken,
    '--text': t.text, '--text2': t.text2, '--icon': t.icon, '--line': t.line, '--line2': t.line2,
    '--tonal': t.tonal, '--tonal2': t.tonal2, '--signal': t.signal, '--ok': t.ok,
    '--inv': t.inv, '--inv-text': t.invText, '--inv-text2': t.invText2, '--inv-tonal': t.invTonal,
    '--shadow-sheet': t.shadowSheet, '--shadow-float': t.shadowFloat, '--shadow-media': t.shadowMedia,
    '--shadow-pill': t.shadowPill, '--veil': t.veil, '--veil-solid': t.veilSolid,
    '--field': t.name === 'light' ? t.surface : t.sunken,
    '--kbd': t.name === 'light' ? t.surface : t.sunken,
    '--nav': t.name === 'light' ? t.canvas : 'rgba(0,0,0,0.14)',
    '--seg-on': t.name === 'light' ? t.surface : t.raised,
    '--term-bg': term.bg, '--term-rest': term.rest, '--term-fg': term.fg, '--term-dim': term.dim,
  };
}
