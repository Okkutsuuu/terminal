import test from 'node:test';
import assert from 'node:assert/strict';
import { choicesOn, towardsYes, requestAnswer, codeRead } from '../js/selftest-answers.js';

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

const repo = '/private/var/folders/ab/T/tmp.1/okk-acceptance';
const ours = /calc\.js|test\.js/;
const edit = 'Grok Build wants to change a file';

test('a request about a file inside the folder is allowed, by its path or from the folder', () => {
  assert.equal(requestAnswer({ about: edit, paths: ['calc.js'], text: 'Edit calc.js', folder: repo, named: ours }), 'allow');
  assert.equal(requestAnswer({ about: edit, paths: [`${repo}/test.js`], text: 'Edit', folder: repo, named: ours }), 'allow');
  // The same folder, named with and without the link macOS keeps its temporary folders behind.
  assert.equal(requestAnswer({ about: edit, paths: ['/var/folders/ab/T/tmp.1/okk-acceptance/sub/calc.js'], text: '', folder: `${repo}/`, named: ours }), 'allow');
  assert.equal(requestAnswer({ about: 'Grok Build asks for your permission', paths: ['calc.js', 'test.js'], text: '', folder: repo, named: ours }), 'allow');
});

test('a file outside the folder is declined, however its path is written', () => {
  for (const p of ['/etc/passwd', `${repo}/../other/calc.js`, '../calc.js', 'a/../../calc.js', '~/calc.js', `${repo}-other/calc.js`, repo, '']) {
    assert.equal(requestAnswer({ about: edit, paths: [p], text: 'Edit calc.js', folder: repo, named: ours }), 'decline', p);
  }
  assert.equal(requestAnswer({ about: edit, paths: ['calc.js', '/etc/hosts'], text: 'Edit calc.js', folder: repo, named: ours }), 'decline');
  assert.equal(requestAnswer({ about: edit, paths: ['/calc.js'], text: 'Edit calc.js', folder: '', named: ours }), 'decline');
});

test('a command, a web page, deleting and moving are never allowed, whatever they name', () => {
  for (const kind of ['wants to run a command', 'wants to open a web page', 'wants to delete a file', 'wants to move a file']) {
    assert.equal(requestAnswer({ about: `Grok Build ${kind}`, paths: ['calc.js'], text: 'node test.js', folder: repo, named: ours }), 'decline', kind);
    assert.equal(requestAnswer({ about: `Grok Build ${kind}`, paths: [], text: 'node test.js', folder: repo, named: ours }), 'decline', kind);
  }
});

test('a request that names no file by its path is allowed only when its words name one of the run\'s files', () => {
  assert.equal(requestAnswer({ about: edit, paths: [], text: 'Edit calc.js', folder: repo, named: ours }), 'allow');
  assert.equal(requestAnswer({ about: edit, paths: [], text: 'Edit notes.txt', folder: repo, named: ours }), 'decline');
  assert.equal(requestAnswer({ about: edit, paths: [], text: 'Edit calc.js', folder: repo }), 'decline');
});

test('a code read off a picture: letter for letter, or with one character taken for another', () => {
  assert.deepEqual(codeRead('OKKRPAE9', 'OKKRPAE9'), { read: 'exact', seen: 'OKKRPAE9' });
  assert.deepEqual(codeRead('OKKRPAE9', 'The code is okkrpae9.'), { read: 'exact', seen: 'OKKRPAE9' });
  // What Grok Build 2.0.21 answered on the development Mac: one K read as an X.
  assert.deepEqual(codeRead('OKKRPAE9', "I'll add multiply to calc.js. FINISHED\nOKXRPAE9"), { read: 'near', seen: 'OKXRPAE9' });
  assert.deepEqual(codeRead('OKKRPAE9', 'The code is `OKKRPAF9`'), { read: 'near', seen: 'OKKRPAF9' });
});

test('a code read off a picture: two characters wrong, one missing, or only the part the question gave is not a reading', () => {
  assert.equal(codeRead('OKKRPAE9', 'OKXRPAF9').read, 'no');
  assert.equal(codeRead('OKKRPAE9', 'OKKRPAE').read, 'no');
  assert.equal(codeRead('OKKRPAE9', 'OKK RPAE9').read, 'no');
  assert.equal(codeRead('OKKRPAE9', 'A code that starts with OKK is printed in it. I cannot see any picture.').read, 'no');
  assert.equal(codeRead('OKKRPAE9', '').read, 'no');
  assert.equal(codeRead('OKKRPAE9', null).read, 'no');
  // A short code is never read "nearly": one character of three is no evidence.
  assert.equal(codeRead('OKK', 'OKX').read, 'no');
  assert.equal(codeRead('', 'anything').read, 'no');
});
