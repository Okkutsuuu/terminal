// Palette matching: every typed character appears in order. Matches at the start of a word and
// runs of consecutive characters rank higher. Returns -1 for no match.
export function score(query, text) {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const t = text.toLowerCase();
  if (t.includes(q)) return 1000 - t.indexOf(q) + (t.startsWith(q) ? 200 : 0);
  let s = 0, ti = 0, run = 0;
  for (const ch of q) {
    if (ch === ' ') { run = 0; continue; }
    const i = t.indexOf(ch, ti);
    if (i < 0) return -1;
    const wordStart = i === 0 || /[\s\-_/.]/.test(t[i - 1]);
    run = i === ti ? run + 1 : 0;
    s += 1 + run * 3 + (wordStart ? 8 : 0) - Math.min(i - ti, 10) * 0.3;
    ti = i + 1;
  }
  return s;
}

export function rank(query, items, key = (x) => x.title) {
  if (!query.trim()) return items;
  return items
    .map((it, i) => ({ it, i, s: Math.max(score(query, key(it)), it.keywords ? score(query, it.keywords) - 5 : -1) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.it);
}
