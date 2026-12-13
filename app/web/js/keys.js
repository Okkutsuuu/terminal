// Shortcuts are written "shift+cmd+p", "cmd+\\", "alt+cmd+left". The same form is used by the
// native menu bar (Sources/OkkutsuCore/Settings.swift, KeyCombo), which is what handles them.

const ORDER = ['ctrl', 'alt', 'shift', 'cmd'];
const NAMED = new Set(['left', 'right', 'up', 'down', 'return', 'tab', 'space', 'escape', 'delete', 'home', 'end', 'pageup', 'pagedown']);

export function parse(text) {
  if (!text) return null;
  let t = text, key;
  if (t.endsWith('++')) { key = '+'; t = t.slice(0, -2); } else {
    const i = t.lastIndexOf('+');
    key = i < 0 ? t : t.slice(i + 1);
    t = i < 0 ? '' : t.slice(0, i);
  }
  const mods = t ? t.split('+') : [];
  if (!mods.every((m) => ORDER.includes(m))) return null;
  if (key.length !== 1 && !NAMED.has(key.toLowerCase())) return null;
  if (!mods.includes('cmd')) return null;
  return { mods: ORDER.filter((m) => mods.includes(m)), key: key.toLowerCase() };
}

export function format(combo) {
  return combo ? [...combo.mods, combo.key].join('+') : '';
}

/// Keys for a key cap, in the order macOS menus show them.
export function capKeys(text) {
  const c = parse(text);
  if (!c) return [];
  const key = c.key === '=' ? '+' : c.key;
  return [...c.mods, key];
}

const CODES = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Enter: 'return', Tab: 'tab',
  ' ': 'space', Escape: 'escape', Backspace: 'delete', Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown' };

/// The combo a key event types, or null for a lone modifier. Shifted symbols are read from the
/// physical key, so shift+cmd+] is "shift+cmd+]", not "cmd+}".
export function fromEvent(e) {
  if (['Meta', 'Shift', 'Alt', 'Control'].includes(e.key)) return null;
  let key = CODES[e.key];
  if (!key) {
    const m = /^Key([A-Z])$/.exec(e.code) || /^Digit([0-9])$/.exec(e.code);
    if (m) key = m[1].toLowerCase();
    else {
      const sym = { BracketLeft: '[', BracketRight: ']', Backslash: '\\', Equal: '=', Minus: '-', Comma: ',', Period: '.',
        Slash: '/', Semicolon: ';', Quote: "'", Backquote: '`' }[e.code];
      key = sym || (e.key.length === 1 ? e.key.toLowerCase() : null);
    }
  }
  if (!key) return null;
  const mods = [];
  if (e.ctrlKey) mods.push('ctrl');
  if (e.altKey) mods.push('alt');
  if (e.shiftKey) mods.push('shift');
  if (e.metaKey) mods.push('cmd');
  return format({ mods, key });
}
