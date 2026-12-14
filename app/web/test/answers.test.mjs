import test from 'node:test';
import assert from 'node:assert/strict';
import { choicesOn, towardsYes } from '../js/selftest-answers.js';

test('a numbered question with yes first: Return at once', () => {
  const c = choicesOn(' Do you want to make this edit to calc.js?\n ❯ 1. Yes\n   2. Yes, allow all edits during this session (shift+tab)\n   3. No, and tell Claude what to do differently (esc)\n');
  assert.deepEqual(c.map((x) => x.on), [true, false, false]);
  assert.deepEqual(towardsYes(c), { press: 'return', text: 'Yes' });
});

test('the question about trusting a folder, without numbers and with "No, exit" first: down, then Return', () => {
  const before = choicesOn(' Do you trust the files in this folder?\n\n > No, exit\n   Yes, I trust this folder\n');
  assert.deepEqual(before, [{ on: true, text: 'No, exit' }, { on: false, text: 'Yes, I trust this folder' }]);
  assert.deepEqual(towardsYes(before), { press: 'down' });
  const after = choicesOn(' Do you trust the files in this folder?\n\n   No, exit\n ❯ Yes, I trust this folder\n');
  assert.deepEqual(towardsYes(after), { press: 'return', text: 'Yes, I trust this folder' });
});

test('in a box, with yes second and the pointer below it: up', () => {
  const c = choicesOn('│ Do you trust the files in this folder?   │\n│   1. No, exit                            │\n│   2. Yes, proceed                        │\n│ ❯ 3. No, and tell me more                │\n');
  assert.deepEqual(c.map((x) => x.text), ['No, exit', 'Yes, proceed', 'No, and tell me more']);
  assert.deepEqual(towardsYes(c), { press: 'up' });
});

test('never an answer that allows more than was asked, and nothing without a pointer', () => {
  assert.deepEqual(towardsYes(choicesOn(' ❯ 1. Yes, allow all edits during this session\n   2. No\n')), { press: null });
  assert.deepEqual(towardsYes(choicesOn(' ❯ Yes, and don\'t ask again for this folder\n   No\n')), { press: null });
  assert.deepEqual(towardsYes(choicesOn('   Yes\n   No\n')), { press: null });
  assert.deepEqual(towardsYes(choicesOn(' > Yes\n > No\n')), { press: null });
  assert.deepEqual(towardsYes(choicesOn('Yesterday the tests passed.\nNothing to choose here.\n')), { press: null });
});
