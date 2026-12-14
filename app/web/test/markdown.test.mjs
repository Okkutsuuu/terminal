// What an agent writes in Unified Mode is read into plain blocks. Nothing it writes becomes HTML.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, inline, safeURL } from '../js/markdown.js';

test('paragraphs, headings, rules and quotes', () => {
  const b = parse('# Title\n\nFirst line\nsecond line\n\n---\n\n> quoted\n> more');
  assert.deepEqual(b.map((x) => x.t), ['h', 'p', 'rule', 'quote']);
  assert.equal(b[0].level, 1);
  assert.deepEqual(b[1].inl, ['First line\nsecond line']);
  assert.deepEqual(b[3].inl, ['quoted\nmore']);
});

test('a code block keeps its text exactly, and one still being written is shown so far', () => {
  const b = parse('Before\n```sh\nnpm test -- --watch\n  <b>not html</b>\n```\nAfter');
  assert.deepEqual(b.map((x) => x.t), ['p', 'code', 'p']);
  assert.equal(b[1].lang, 'sh');
  assert.equal(b[1].text, 'npm test -- --watch\n  <b>not html</b>');
  const open = parse('```js\nconst a = 1;\n**not bold**');
  assert.deepEqual(open, [{ t: 'code', lang: 'js', text: 'const a = 1;\n**not bold**' }]);
});

test('lists, with wrapped lines and nesting', () => {
  const b = parse('- one\n- two\n  wrapped\n  - inner\n\n3. three\n4. four');
  assert.equal(b.length, 2);
  assert.equal(b[0].ordered, false);
  assert.deepEqual(b[0].items.map((i) => [i.level, i.inl[0]]), [[0, 'one'], [0, 'two\nwrapped'], [1, 'inner']]);
  assert.equal(b[1].ordered, true);
  assert.equal(b[1].start, 3);
});

test('a table is kept as written', () => {
  const b = parse('| a | b |\n|---|---|\n| 1 | 2 |\n\nafter');
  assert.deepEqual(b.map((x) => x.t), ['pre', 'p']);
  assert.equal(b[0].text, '| a | b |\n|---|---|\n| 1 | 2 |');
});

test('inline code, bold, italic and what is left alone', () => {
  assert.deepEqual(inline('run `npm test` now'), ['run ', { t: 'code', text: 'npm test' }, ' now']);
  assert.deepEqual(inline('a **bold** b'), ['a ', { t: 'b', inl: ['bold'] }, ' b']);
  assert.deepEqual(inline('an *italic* word'), ['an ', { t: 'i', inl: ['italic'] }, ' word']);
  assert.deepEqual(inline('snake_case_name stays'), ['snake_case_name stays']);
  assert.deepEqual(inline('2 * 3 * 4'), ['2 * 3 * 4']);
  assert.deepEqual(inline('an unclosed `tick and **star'), ['an unclosed `tick and **star']);
  assert.deepEqual(inline('`` a ` b ``'), [{ t: 'code', text: 'a ` b' }]);
  assert.deepEqual(inline('\\*not italic\\*'), ['*not italic*']);
});

test('links: only http and https, never anything that could run', () => {
  assert.deepEqual(inline('see [the docs](https://example.com/a?b=1) here'), ['see ', { t: 'a', text: 'the docs', url: 'https://example.com/a?b=1' }, ' here']);
  assert.deepEqual(inline('go to https://example.com/x. Then'), ['go to ', { t: 'a', text: 'https://example.com/x', url: 'https://example.com/x' }, '. Then']);
  for (const bad of ['javascript:alert(1)', 'okkutsu://app/index.html', 'file:///etc/passwd', 'data:text/html,x', 'https://a b', 'HTTPS://ok.example" onclick="x']) {
    const out = inline(`[click](${bad})`);
    assert.ok(out.every((x) => typeof x === 'string' || x.t !== 'a' || safeURL(x.url)), bad);
    assert.ok(!out.some((x) => x.t === 'a' && !/^https?:\/\//i.test(x.url)), bad);
  }
  assert.equal(safeURL('javascript:alert(1)'), false);
  assert.equal(safeURL('https://example.com'), true);
});

test('markup is text, whatever it says', () => {
  const b = parse('<img src=x onerror=alert(1)>\n\n<script>alert(1)</script>');
  assert.deepEqual(b, [{ t: 'p', inl: ['<img src=x onerror=alert(1)>'] }, { t: 'p', inl: ['<script>alert(1)</script>'] }]);
});

test('long and odd input ends, and quickly', () => {
  const started = Date.now();
  parse('*'.repeat(20000));
  parse('['.repeat(20000));
  parse('`'.repeat(20001));
  parse(('- item\n').repeat(5000));
  parse('_'.repeat(5000) + 'a');
  assert.ok(Date.now() - started < 2000, `took ${Date.now() - started} ms`);
});
