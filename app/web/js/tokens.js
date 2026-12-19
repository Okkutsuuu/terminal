// Colour tokens (DESIGN.md 21, D-053). The interface is drawn the way a printed page is: one
// page colour, four greys of ink, hairlines in two weights, and one blue. Nothing is filled,
// shaded or rounded. Light is the page; dark is the same page with the ink and the paper
// changed over.

export const ACCENT = '#1747FF';

export const LIGHT = {
  name: 'light',
  canvas: '#FAFAF8', surface: '#FAFAF8', raised: '#FFFFFF', sunken: '#F2F2EF',
  text: '#171817', text2: '#575A57', icon: '#696C6A',
  line: '#E2E3DF', line2: '#C9CBC7',
  tonal: 'rgba(23,24,23,0.045)', tonal2: 'rgba(23,24,23,0.08)',
  signal: ACCENT, ok: ACCENT,
  // The one filled thing: what waits on the person, and what is selected. White on the blue.
  inv: ACCENT, invText: '#FFFFFF', invText2: 'rgba(255,255,255,0.8)', invTonal: 'rgba(255,255,255,0.18)',
  veil: 'rgba(250,250,248,0.84)', veilSolid: '#FAFAF8',
  // The figure on the Launchpad: grains of the ink, pale, and a few of the blue.
  orbit: { cols: [['#171817', 0.988], [ACCENT, 0.012]], alpha: 0.5 },
};

export const DARK = {
  name: 'dark',
  canvas: '#0B0C0B', surface: '#0B0C0B', raised: '#111211', sunken: '#171817',
  text: '#F2F2EE', text2: '#A6A9A4', icon: '#878A85',
  line: '#222422', line2: '#3B3E3B',
  tonal: 'rgba(242,242,238,0.055)', tonal2: 'rgba(242,242,238,0.10)',
  // The blue as text and as a line is lighter on the dark page, so it reads as well there.
  signal: '#6685FF', ok: '#6685FF',
  inv: ACCENT, invText: '#FFFFFF', invText2: 'rgba(255,255,255,0.8)', invTonal: 'rgba(255,255,255,0.18)',
  veil: 'rgba(11,12,11,0.84)', veilSolid: '#0B0C0B',
  orbit: { cols: [['#F2F2EE', 0.988], ['#6685FF', 0.012]], alpha: 0.46 },
};

// Terminal themes. Each appearance has one assigned; any can be assigned to either. What is
// selected is white on the blue, in every theme, as it is everywhere else in the window.
export const TERMINAL_THEMES = {
  paper: {
    id: 'paper', name: 'Paper',
    bg: '#FAFAF8', fg: '#171817', dim: '#696C6A', cursor: '#171817', cursorText: '#FAFAF8',
    selection: ACCENT, selectionText: '#FFFFFF', rest: '#F4F4F1',
    ansi: ['#171817', '#B5362B', '#1F6F4F', '#8A6100', '#1747FF', '#7A3FA0', '#0F6C80', '#575A57',
      '#696C6A', '#D2392B', '#17805A', '#A07000', '#3D63FF', '#9148BD', '#127F96', '#171817'],
  },
  ink: {
    id: 'ink', name: 'Ink',
    bg: '#0B0C0B', fg: '#E9E9E5', dim: '#8F928D', cursor: '#F2F2EE', cursorText: '#0B0C0B',
    selection: ACCENT, selectionText: '#FFFFFF', rest: '#121312',
    ansi: ['#1B1C1B', '#F0736A', '#7BD4A0', '#E8C56B', '#7C97FF', '#C59BF0', '#6CCBDD', '#CFD1CB',
      '#6F726E', '#FF918A', '#9BE6B8', '#F5D98C', '#9DB1FF', '#D8B8FA', '#92DEEC', '#F7F7F3'],
  },
  midnight: {
    id: 'midnight', name: 'Midnight',
    bg: '#0A0F1F', fg: '#D9DEEE', dim: '#8C95B2', cursor: '#EEF1FA', cursorText: '#0A0F1F',
    selection: ACCENT, selectionText: '#FFFFFF', rest: '#0F1527',
    ansi: ['#1C2238', '#FF7A7A', '#5FE3B0', '#FFD166', '#7AA7FF', '#C79BFF', '#5CD8F2', '#C5CBDF',
      '#66708F', '#FF9C9C', '#8CF0CB', '#FFE08F', '#A3C2FF', '#DAB9FF', '#8EE6F7', '#F4F6FB'],
  },
  graphite: {
    id: 'graphite', name: 'Graphite',
    bg: '#222326', fg: '#E4E4E1', dim: '#A0A1A8', cursor: '#E4E4E1', cursorText: '#222326',
    selection: ACCENT, selectionText: '#FFFFFF', rest: '#1E1F22',
    ansi: ['#18191B', '#E5A49B', '#A9C9BA', '#DBC48C', '#A7B7DF', '#C9B0DE', '#9FCBD6', '#C9CACF',
      '#8D8E96', '#F0B8B0', '#BFDCCD', '#E8D5A4', '#BECBEC', '#D9C5EA', '#B7DCE5', '#F4F4F1'],
  },
};

/// The colours the terminal engine draws with. `resting` is a sheet that is not the focused one
/// of several: it is painted in the theme's resting tone.
///
/// The sheet paints the background, so the engine's own is see-through. It is still the sheet's
/// real colour, with no opacity, and never plain "transparent": the engine uses that colour
/// wherever it needs to know what is behind the text. It blends dim text with it, draws inverse
/// text in it, and reports it to a program that asks (OSC 11). Told "transparent black", it drew
/// a black block behind every dim or inverse cell and told programs the terminal was black
/// (D-054).
export function xtermTheme(t, resting = false) {
  const n = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];
  const theme = {
    background: clear(resting ? t.rest : t.bg), foreground: t.fg, cursor: t.cursor, cursorAccent: t.cursorText,
    selectionBackground: t.selection, selectionInactiveBackground: t.selection, selectionForeground: t.selectionText,
  };
  n.forEach((name, i) => {
    theme[name] = t.ansi[i];
    theme['bright' + name[0].toUpperCase() + name.slice(1)] = t.ansi[i + 8];
  });
  return theme;
}

/// A colour written `#RRGGBB`, with no opacity: `#RRGGBB00`.
export function clear(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`not a colour of six digits: ${hex}`);
  return hex + '00';
}

/// CSS custom properties for one appearance.
export function cssVars(t, term) {
  return {
    '--canvas': t.canvas, '--surface': t.surface, '--raised': t.raised, '--sunken': t.sunken,
    '--text': t.text, '--text2': t.text2, '--icon': t.icon, '--line': t.line, '--line2': t.line2,
    '--tonal': t.tonal, '--tonal2': t.tonal2, '--signal': t.signal, '--ok': t.ok, '--attn': t.signal,
    '--inv': t.inv, '--inv-text': t.invText, '--inv-text2': t.invText2, '--inv-tonal': t.invTonal,
    '--veil': t.veil, '--veil-solid': t.veilSolid,
    '--term-bg': term.bg, '--term-rest': term.rest, '--term-fg': term.fg, '--term-dim': term.dim,
  };
}
