'use strict';
// Checks the canvas artboards for the things that fail silently on the design canvas:
// unclosed elements, unquoted attributes, undecorated SVG, unlabeled icon buttons, outside requests.
//   node gen.js <dir> --canvas && node lint.js <dir>
const fs = require('fs'), path = require('path');
const dir = process.argv[2];
if (!dir) { console.error('usage: node lint.js <dir>'); process.exit(1); }
const VOID = new Set(['link', 'meta', 'br', 'img', 'input', 'hr']);
let bad = 0;
for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.dc.html')).sort()) {
  const html = fs.readFileSync(path.join(dir, f), 'utf8');
  const problems = [];
  if (!html.includes('<script src="./support.js"></script>')) problems.push('support.js line missing');
  const a = html.indexOf('<x-dc>'), b = html.lastIndexOf('</x-dc>');
  let frag = html.slice(a, b + 7);
  // drop style bodies so braces and selectors are not read as tags
  frag = frag.replace(/<style>[\s\S]*?<\/style>/g, '<style></style>');
  const stack = [];
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[a-zA-Z_:][-a-zA-Z0-9_:.]*(?:=(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>/g;
  let m, n = 0;
  while ((m = re.exec(frag))) {
    n++;
    const [, close, name, attrs, selfClose] = m;
    if (close) {
      const top = stack.pop();
      if (top !== name) { problems.push(`closing </${name}> but open <${top}> near ${m.index}`); break; }
      continue;
    }
    // every attribute must be quoted (boolean attributes are not used)
    const ar = /\s+([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:=("[^"]*"|'[^']*'|[^\s"'>]+))?/g;
    let am;
    while ((am = ar.exec(attrs))) {
      if (am[2] === undefined) problems.push(`attribute without a value: ${am[1]} on <${name}>`);
      else if (!/^["']/.test(am[2])) problems.push(`unquoted attribute ${am[1]} on <${name}>`);
    }
    if (name === 'svg' && !/aria-hidden="true"|role="img"/.test(attrs)) problems.push('svg without aria-hidden or role');
    if (selfClose) problems.push(`self-closing <${name}/>`);
    if (!VOID.has(name)) stack.push(name);
  }
  if (stack.length) problems.push(`left open: ${stack.join(' > ')}`);
  // a "<" that the tokenizer did not consume means malformed markup
  const leftovers = frag.replace(re, '').match(/<[^>]{0,40}/g);
  if (leftovers) problems.push(`unparsed "<": ${leftovers.slice(0, 3).join(' | ')}`);
  // icon-only buttons need a label
  const br = /<button([^>]*)>([\s\S]*?)<\/button>/g;
  let bm;
  while ((bm = br.exec(frag))) {
    const text = bm[2].replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').replace(/&#160;/g, ' ').trim();
    if (!text && !/aria-label="[^"]+"/.test(bm[1])) problems.push(`icon-only button without aria-label near ${bm.index}`);
  }
  if (/<iframe|<object|<embed|onclick=|innerHTML/i.test(frag)) problems.push('forbidden element or handler');
  const urls = [...html.matchAll(/(?:src|href)="(https?:[^"]+)"/g)].map((x) => x[1]).filter((u) => !u.startsWith('https://fonts.googleapis.com/css2'));
  if (urls.length) problems.push(`network reference: ${urls.join(', ')}`);
  if (/url\(\s*['"]?(?!#)/.test(html.replace(/url\(#/g, ''))) problems.push('url() that is not a local id');
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${f.padEnd(34)} ${n} tags${problems.length ? '\n     ' + problems.slice(0, 6).join('\n     ') : ''}`);
  if (problems.length) bad++;
}
process.exit(bad ? 1 : 0);
