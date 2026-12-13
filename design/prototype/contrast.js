'use strict';
// Prints the WCAG contrast ratio of every colour pair the design relies on.
// Usage: node contrast.js            plain list, pairs under their threshold are marked
//        node contrast.js --md       the tables DESIGN.md quotes
const { LIGHT, DARK } = require('./lib');
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const [x, y] = [lum(hex(a)), lum(hex(b))].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// a translucent colour laid over an opaque one
const over = (rgba, base) => {
  const m = rgba.match(/rgba\((\d+),(\d+),(\d+),([\d.]+)\)/); const b = hex(base); const a = Number(m[4]);
  return '#' + [1, 2, 3].map((i) => Math.round(a * Number(m[i]) + (1 - a) * b[i - 1]).toString(16).padStart(2, '0')).join('').toUpperCase();
};
const ANSI = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white', 'bright black', 'bright red', 'bright green', 'bright yellow', 'bright blue', 'bright magenta', 'bright cyan', 'bright white'];

function pairs(t) {
  const tm = t.term;
  const ui = [
    ['Text on canvas', t.text, t.canvas, 4.5], ['Text on surface', t.text, t.surface, 4.5], ['Text on raised', t.text, t.raised, 4.5], ['Text on sunken', t.text, t.sunken, 4.5],
    ['Muted text on canvas', t.text2, t.canvas, 4.5], ['Muted text on surface', t.text2, t.surface, 4.5], ['Muted text on raised', t.text2, t.raised, 4.5], ['Muted text on sunken', t.text2, t.sunken, 4.5],
    ['Signal on canvas', t.signal, t.canvas, 4.5], ['Signal on surface', t.signal, t.surface, 4.5], ['Settled on canvas', t.ok, t.canvas, 4.5], ['Settled on surface', t.ok, t.surface, 4.5],
    ['Icon on canvas', t.icon, t.canvas, 3], ['Icon on surface', t.icon, t.surface, 3], ['Icon on raised', t.icon, t.raised, 3],
    ['Notice title on ink', t.invText, t.inv, 4.5], ['Notice reason on ink', t.invText2, t.inv, 4.5],
  ];
  const add = over(tm.add, tm.bg), del = over(tm.del, tm.bg);
  const term = [
    ['Foreground on sheet', tm.fg, tm.bg, 4.5], ['Dim on sheet', tm.dim, tm.bg, 4.5], ['Foreground on resting sheet', tm.fg, tm.rest, 4.5], ['Dim on resting sheet', tm.dim, tm.rest, 4.5],
    [`Foreground on added row ${add}`, tm.fg, add, 4.5], [`Dim on added row ${add}`, tm.dim, add, 4.5], [`Foreground on removed row ${del}`, tm.fg, del, 4.5], [`Dim on removed row ${del}`, tm.dim, del, 4.5],
    [`Foreground on selection ${tm.selection}`, tm.fg, tm.selection, 4.5], ['Cursor text on cursor', tm.cursorText, tm.caret, 4.5],
  ];
  // ANSI black is a background colour on a dark sheet and is not expected to read as text there
  const ansi = tm.ansi.map((c, i) => [`${i} ${ANSI[i]}`, c, tm.bg, (t.name === 'dark' && i === 0) ? 0 : 4.5]);
  return { ui, term, ansi };
}

const md = process.argv.includes('--md');
let failures = 0;
for (const t of [LIGHT, DARK]) {
  const P = pairs(t);
  for (const [group, rows] of [['interface', P.ui], [`terminal theme ${t.term.name}`, P.term], [`${t.term.name} ANSI colours on ${t.term.bg}`, P.ansi]]) {
    console.log(md ? `\n**${t.name[0].toUpperCase() + t.name.slice(1)} appearance, ${group}**\n\n| Pair | Colours | Ratio | Needs |\n|---|---|---|---|` : `\n${t.name} / ${group}`);
    for (const [n, a, b, need] of rows) {
      const r = ratio(a, b), bad = need && r < need;
      if (bad) failures++;
      console.log(md ? `| ${n} | \`${a}\` on \`${b}\` | ${r.toFixed(2)} | ${need ? need + ':1' : 'not text'} |` : `  ${n.padEnd(40)} ${a} on ${b}  ${r.toFixed(2)}${bad ? `   <-- below ${need}` : ''}`);
    }
  }
}
// the muted value the brief started from, for the record
const brief = [['#717278 on canvas #F7F7F5', '#717278', '#F7F7F5'], ['#717278 on secondary surface #EAEAE7', '#717278', '#EAEAE7'], ['#717278 on white', '#717278', '#FFFFFF']];
console.log(md ? '\n**The brief\'s starting muted text colour**\n\n| Pair | Ratio |\n|---|---|' : '\nbrief muted');
for (const [n, a, b] of brief) console.log(md ? `| ${n} | ${ratio(a, b).toFixed(2)} |` : `  ${n.padEnd(40)} ${ratio(a, b).toFixed(2)}`);
if (!md) console.log(failures ? `\n${failures} pair(s) below their threshold` : '\nall pairs meet their threshold');
process.exit(failures ? 1 : 0);
