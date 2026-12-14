// Pasted text, made safe for a program that reads it in bracketed paste mode.
//
// In that mode the terminal wraps a paste in ESC[200~ … ESC[201~ and the program treats what is
// between them as text, not as typing. Text that itself contains the closing marker would end the
// paste early, and whatever followed it would arrive as if typed: a command and its Return key.
// So the marker is taken out of the text. Nothing else in it is changed.
const END = /\x1b\[201~|\u009b201~/g;

export function sanitizePaste(text, bracketed) {
  if (!bracketed || typeof text !== 'string') return text;
  let out = text;
  // Repeated, so that removing one marker cannot join the pieces around it into another.
  for (let before = null; before !== out;) { before = out; out = out.replace(END, ''); }
  return out;
}
