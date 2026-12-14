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
