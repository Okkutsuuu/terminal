import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizePaste } from '../js/paste.js';

const END = '\x1b[201~';

test('text without the closing marker is not changed', () => {
  for (const t of ['', 'ls -la', 'two\nlines', 'tab\there', 'colour \x1b[31mred\x1b[0m', 'emoji 🐈 and ü']) {
    assert.equal(sanitizePaste(t, true), t);
  }
});

test('the closing marker is removed in bracketed paste mode', () => {
  assert.equal(sanitizePaste(`echo safe${END}rm -rf ~\n`, true), 'echo saferm -rf ~\n');
  assert.equal(sanitizePaste(`${END}${END}x${END}`, true), 'x');
});

test('pieces cannot join into a new marker once one is removed', () => {
  const nested = `a\x1b[20${END}1~b`;
  const out = sanitizePaste(nested, true);
  assert.ok(!out.includes(END));
  assert.equal(out, 'ab');
  assert.ok(!sanitizePaste(`\x1b[2\x1b[20${END}1~01~`, true).includes(END));
});

test('the one-byte form of the marker is removed too', () => {
  assert.equal(sanitizePaste('a\u009b201~b', true), 'ab');
});

test('outside bracketed paste mode the text is passed on as it is', () => {
  const t = `x${END}y`;
  assert.equal(sanitizePaste(t, false), t);
});

test('anything that is not text comes back untouched', () => {
  assert.equal(sanitizePaste(undefined, true), undefined);
  assert.equal(sanitizePaste(null, true), null);
});
