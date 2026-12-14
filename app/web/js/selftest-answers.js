// For the acceptance run only (selftest.js, D-044): reading an agent's own question off its
// terminal screen, and deciding the one key that brings its pointer nearer the plain "yes".
// Kept apart so it can be tested without an agent: the run presses real keys in a real agent.

/// The lines of choice on a screen, top to bottom, and which one the agent's pointer is on.
/// Claude Code has drawn these with numbers and without, in a box and not, and with either
/// answer first, so nothing is assumed about the order.
export function choicesOn(screen) {
  const found = [];
  for (const line of String(screen || '').split('\n')) {
    const m = /^[\s│┃|]*([❯>›▶→]?)\s*(?:\d[.)]\s*)?((?:Yes|No)\b[^│┃|]*)/.exec(line);
    if (m) found.push({ on: !!m[1], text: m[2].trim() });
  }
  return found;
}

/// What to press next: 'return' when the pointer is on the plain yes (with the line it is on),
/// 'down' or 'up' to move towards it, or nothing when there is no pointer or no plain yes.
/// "Plain" leaves out every answer that allows more than was asked: all edits, always, for the
/// session, do not ask again.
export function towardsYes(choices) {
  const on = choices.findIndex((c) => c.on);
  const yes = choices.findIndex((c) => /^Yes\b/.test(c.text) && !/\ball\b|always|don.t ask|session/i.test(c.text));
  if (on < 0 || yes < 0 || choices.filter((c) => c.on).length !== 1) return { press: null };
  return on === yes ? { press: 'return', text: choices[yes].text } : { press: on < yes ? 'down' : 'up' };
}

/// What the acceptance run does with a request an agent makes in a conversation (D-044):
/// 'allow' or 'decline'. A request for a command, a web page, deleting or moving is never
/// allowed, whatever it names. Any other is allowed only when every file it names is inside
/// `folder`, or, where the agent names no file by its path, when its words name one of the
/// run's own files. `about` is the interface's word for the kind of request ("... wants to
/// run a command"), `paths` the files it names (those inside the conversation's folder come
/// without the folder), `text` what the request says, `named` the run's own files.
export function requestAnswer({ about = '', paths = [], text = '', folder = '', named = null }) {
  if (/wants to (run a command|open a web page|delete a file|move a file)/.test(about)) return 'decline';
  const real = (p) => p.replace(/^\/private(?=\/(var|tmp)\/)/, '');
  const root = real(String(folder)).replace(/\/+$/, '');
  const climbs = (p) => /(^|\/)\.\.(\/|$)/.test(p);
  const inside = (p) => !!p && !climbs(p) && (p.startsWith('/') ? !!root && real(p).startsWith(`${root}/`) : !p.startsWith('~'));
  if (paths.length) return paths.every(inside) ? 'allow' : 'decline';
  return !!named && named.test(text) ? 'allow' : 'decline';
}

/// Whether an agent's reply holds the code that was printed in a picture it was sent (the
/// acceptance run's part "picture"). 'exact' when the code is in it letter for letter; 'near'
/// when a run of letters and digits in it is the code with one character read as another (an
/// agent reading small terminal letters off a screenshot gets one wrong now and then, and the
/// code's random characters cannot be guessed that closely); 'no' otherwise. `seen` is what
/// was taken for the code. Never 'near' for a code shorter than eight characters.
export function codeRead(code, reply) {
  const want = String(code || '').toUpperCase();
  const text = String(reply || '').toUpperCase();
  if (!want) return { read: 'no', seen: '' };
  if (text.includes(want)) return { read: 'exact', seen: want };
  if (want.length >= 8) {
    for (const word of text.match(/[A-Z0-9]+/g) || []) {
      for (let i = 0; i + want.length <= word.length; i++) {
        let off = 0;
        for (let k = 0; k < want.length && off < 2; k++) if (word[i + k] !== want[k]) off++;
        if (off === 1) return { read: 'near', seen: word.slice(i, i + want.length) };
      }
    }
  }
  return { read: 'no', seen: '' };
}
