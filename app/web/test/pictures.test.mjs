import test from 'node:test';
import assert from 'node:assert/strict';
import { bytes, describe, takes, pasteTarget, SAVED } from '../js/pictures.js';

const talk = (disabled = false) => ({ id: 7, kind: 'unified', view: { input: { disabled } } });
const shell = (exited = null) => ({ id: 3, kind: 'terminal', exited });

test('sizes are said the way Finder says them', () => {
  assert.equal(bytes(0), '0 bytes');
  assert.equal(bytes(999), '999 bytes');
  assert.equal(bytes(1000), '1 KB');
  assert.equal(bytes(412345), '412 KB');
  assert.equal(bytes(999499), '999 KB');
  assert.equal(bytes(999500), '1.0 MB');
  assert.equal(bytes(3_750_000), '3.8 MB');
  assert.equal(bytes(undefined), '');
});

test('a picture is described by its size, weight and kind, and by what was done to it', () => {
  assert.equal(describe({ width: 1280, height: 800, bytes: 412345, kind: 'PNG' }), '1280 × 800 · 412 KB · PNG.');
  assert.equal(describe({ width: 1280, height: 800, bytes: 412345, kind: 'PNG', sourceWidth: 1280, sourceHeight: 800 }), '1280 × 800 · 412 KB · PNG.');
  assert.equal(describe({ width: 3072, height: 1728, bytes: 2_100_000, kind: 'JPEG', sourceWidth: 5120, sourceHeight: 2880 }), '3072 × 1728 · 2.1 MB · JPEG. Made smaller from 5120 × 2880.');
});

test('a session takes pictures only while it can be typed into', () => {
  assert.equal(takes(talk()), true);
  assert.equal(takes(talk(true)), false);          // asleep, starting, stopped, or asking for a sign-in
  assert.equal(takes(shell()), true);
  assert.equal(takes(shell(1)), false);            // its program has ended
  assert.equal(takes({ ...shell(), held: true }), false);   // running out of sight during a switch
  assert.equal(takes(null), false);
});

test('a paste is the session\'s only when the clipboard holds more than text and the session has the keyboard', () => {
  const base = { session: talk(), field: false, own: false, overlay: false };
  assert.equal(pasteTarget({ ...base, kind: 'picture' }), 7);
  assert.equal(pasteTarget({ ...base, kind: 'files' }), 7);
  assert.equal(pasteTarget({ ...base, kind: '' }), null);                                    // text: an ordinary paste
  assert.equal(pasteTarget({ ...base, kind: 'picture', field: true, own: true }), 7);       // its own message field
  assert.equal(pasteTarget({ ...base, kind: 'picture', field: true }), null);               // Find, a Settings field
  assert.equal(pasteTarget({ ...base, kind: 'picture', overlay: true }), null);             // a panel is open
  assert.equal(pasteTarget({ ...base, kind: 'picture', session: null }), null);             // the Launchpad
  assert.equal(pasteTarget({ ...base, kind: 'picture', session: talk(true) }), null);
  assert.equal(pasteTarget({ ...base, kind: 'picture', session: shell() }), 3);
  assert.equal(pasteTarget({ ...base, kind: 'picture', session: shell(0) }), null);
});

test('a terminal is never told a picture was attached', () => {
  assert.match(SAVED, /private file/);
  assert.doesNotMatch(SAVED, /attach/i);
});
