import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, format, capKeys, fromEvent } from '../js/keys.js';
import { score, rank } from '../js/fuzzy.js';

test('shortcuts parse into a fixed modifier order', () => {
  assert.deepEqual(parse('cmd+shift+p'), { mods: ['shift', 'cmd'], key: 'p' });
  assert.equal(format(parse('cmd+alt+left')), 'alt+cmd+left');
  assert.equal(format(parse('cmd++')), 'cmd++');
});

test('a shortcut without Command, or with an unknown key, is refused', () => {
  assert.equal(parse('shift+p'), null);
  assert.equal(parse('cmd+hyper+p'), null);
  assert.equal(parse('cmd+f13'), null);
  assert.equal(parse(''), null);
});

test('key caps show = as +', () => {
  assert.deepEqual(capKeys('cmd+='), ['cmd', '+']);
});

test('a key event becomes a shortcut, read from the physical key', () => {
  const ev = (o) => ({ key: '', code: '', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...o });
  assert.equal(fromEvent(ev({ key: '}', code: 'BracketRight', shiftKey: true, metaKey: true })), 'shift+cmd+]');
  assert.equal(fromEvent(ev({ key: 'ArrowLeft', code: 'ArrowLeft', altKey: true, metaKey: true })), 'alt+cmd+left');
  assert.equal(fromEvent(ev({ key: 'Meta', code: 'MetaLeft', metaKey: true })), null);
});

test('fuzzy matching needs every character in order', () => {
  assert.equal(score('xyz', 'New shell'), -1);
  assert.ok(score('nsh', 'New shell') > 0);
  assert.equal(score('', 'anything'), 0);
});

test('a substring at the start ranks above a scattered match', () => {
  const items = [{ title: 'Toggle the Stage' }, { title: 'Stage on the left' }];
  assert.equal(rank('stage', items)[0].title, 'Stage on the left');
});

test('keywords match too, a little below titles', () => {
  const items = [{ title: 'Settings', keywords: 'preferences' }, { title: 'Split right' }];
  assert.deepEqual(rank('pref', items).map((x) => x.title), ['Settings']);
});

test('an empty query keeps the original order', () => {
  const items = [{ title: 'b' }, { title: 'a' }];
  assert.equal(rank('  ', items), items);
});
