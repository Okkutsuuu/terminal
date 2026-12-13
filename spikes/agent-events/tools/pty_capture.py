#!/usr/bin/env python3
"""Run a TUI agent in a real PTY, act like a minimal terminal, and log what it emits.

It answers the few queries a real terminal would (DA1, cursor position, OSC 10/11
colors, and optionally the OSC 7501 Program Status feature query), follows a small
script of keystrokes, and writes:
  <out>.jsonl  one line per OSC sequence, bare BEL, query, reply and keystroke sent
  <out>.raw    every byte the program wrote

Script steps (JSON list), each waits for its trigger and then sends `send`:
  {"after": 5, "send": "\\u0003"}                 wait N seconds after the previous step
  {"until": "state=blocked", "timeout": 60, "send": "..."}   wait for a regex in the output
  {"after": 2, "note": "..."}                      wait without sending

Usage: pty_capture.py --out PREFIX [--answer-7501] [--steps JSON] [--cwd DIR] -- cmd args...
"""
import argparse, fcntl, json, os, pty, re, select, signal, struct, sys, termios, time

ap = argparse.ArgumentParser()
ap.add_argument("--out", required=True)
ap.add_argument("--answer-7501", action="store_true")
ap.add_argument("--steps", default="[]")
ap.add_argument("--cwd", default=".")
ap.add_argument("cmd", nargs=argparse.REMAINDER)
a = ap.parse_args()
cmd = a.cmd[1:] if a.cmd and a.cmd[0] == "--" else a.cmd
steps = json.loads(a.steps)

log = open(a.out + ".jsonl", "w")
raw = open(a.out + ".raw", "wb")
t0 = time.time()

def emit(**kw):
    kw["t"] = round(time.time() - t0, 2)
    log.write(json.dumps(kw) + "\n"); log.flush()

pid, fd = pty.fork()
if pid == 0:
    os.chdir(a.cwd)
    os.execvp(cmd[0], cmd)
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 120, 0, 0))

OSC = re.compile(rb"\x1b\](\d+);?(.*?)(\x07|\x1b\\)", re.S)
QUERIES = [  # (regex, reply, name)
    (re.compile(rb"\x1b\[0?c"), b"\x1b[?1;2c", "DA1"),
    (re.compile(rb"\x1b\[6n"), b"\x1b[1;1R", "DSR-cursor"),
]
buf = b""        # unparsed tail for OSC matching
text = ""        # everything seen, for `until` regexes
scanned = 0

def reply(data, why):
    os.write(fd, data)
    emit(kind="reply", to=why, data=data.decode("latin-1"))

def handle(chunk):
    global buf, text
    raw.write(chunk); raw.flush()
    text += chunk.decode("utf-8", "replace")
    buf += chunk
    # OSC sequences
    last = 0
    for m in OSC.finditer(buf):
        num, body, term = int(m.group(1)), m.group(2).decode("utf-8", "replace"), m.group(3)
        emit(kind="osc", num=num, body=body, term="BEL" if term == b"\x07" else "ST")
        if num == 7501 and body == "?" and a.answer_7501:
            reply(b"\x1b]7501;?" + term, "OSC 7501 query")
        if num in (10, 11) and body == "?":
            reply(b"\x1b]%d;rgb:ffff/ffff/ffff" % num + term if num == 10 else
                  b"\x1b]11;rgb:1e1e/1e1e/1e1e" + term, "OSC %d color query" % num)
        last = m.end()
    rest = buf[last:]
    # bare BEL outside any OSC
    stripped = OSC.sub(b"", buf[:last]) + (rest if b"\x1b]" not in rest else rest[:rest.index(b"\x1b]")])
    for _ in range(stripped.count(b"\x07")):
        emit(kind="bel")
    for rx, ans, name in QUERIES:
        for _ in rx.finditer(stripped):
            emit(kind="query", name=name); reply(ans, name)
    for m in re.finditer(rb"\x1b\[\?(1004|2004|1049|2026|9001)([hl])", stripped):
        emit(kind="mode", mode=int(m.group(1)), set=m.group(2) == b"h")
    # keep an unterminated OSC for the next read
    buf = rest[rest.index(b"\x1b]"):] if b"\x1b]" in rest else b""

def pump(seconds):
    end = time.time() + seconds
    while time.time() < end:
        r, _, _ = select.select([fd], [], [], min(0.2, max(0, end - time.time())))
        if r:
            try:
                chunk = os.read(fd, 65536)
            except OSError:
                return False
            if not chunk:
                return False
            handle(chunk)
    return True

alive = True
mark = 0
for st in steps:
    if not alive:
        break
    if "until" in st:
        deadline = time.time() + st.get("timeout", 60)
        rx = re.compile(st["until"])
        while alive and not rx.search(text, mark) and time.time() < deadline:
            alive = pump(0.2)
        emit(kind="step", until=st["until"], matched=bool(rx.search(text, mark)), note=st.get("note"))
        m = rx.search(text, mark)
        mark = m.end() if m else len(text)
    else:
        alive = pump(st.get("after", 0))
        emit(kind="step", after=st.get("after", 0), note=st.get("note"))
    if "send" in st and alive:
        for part in st["send"] if isinstance(st["send"], list) else [st["send"]]:
            try:
                os.write(fd, part.encode())
            except OSError:  # program already exited
                alive = False
                break
            emit(kind="sent", data=part)
            alive = pump(0.4)

if alive:
    pump(3)
try:
    os.kill(pid, signal.SIGHUP)
except ProcessLookupError:
    pass
pump(1)
try:
    _, status = os.waitpid(pid, os.WNOHANG)
except ChildProcessError:
    status = None
emit(kind="end", alive_at_end=alive, wait_status=status)
