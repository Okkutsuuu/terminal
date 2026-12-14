#!/usr/bin/env python3
"""Turns compiler and test failures in build logs into GitHub annotations.

Used by the CI workflow when a step fails, so the reason is on the pull request itself and
not only in the job's log. GitHub shows ten annotations of each level per step, so the first
ten failures are errors, the next ten warnings and the next ten notices.
"""
import os
import re
import sys

ROOT = os.environ.get("GITHUB_WORKSPACE", "")
LOCATED = re.compile(r"^(/[^:\n]+\.(?:swift|c|h|m)):(\d+)(?::\d+)?: (?:fatal )?error: (.*)$")
PLAIN = re.compile(r"^(?:.*\b)?(?:error|fatal error): (.*)$")
NODE = re.compile(r"^not ok \d+ - (.*)$")


def main(paths):
    seen, found = set(), []
    for path in paths:
        try:
            lines = open(path, errors="replace").read().splitlines()
        except OSError:
            continue
        for line in lines:
            line = line.strip()
            m = LOCATED.match(line)
            if m:
                file = m.group(1)
                if ROOT and file.startswith(ROOT + "/"):
                    file = file[len(ROOT) + 1:]
                item = (f"file={file},line={m.group(2)}", m.group(3))
            else:
                m = PLAIN.match(line) or NODE.match(line)
                if not m:
                    continue
                item = ("", m.group(1))
            if item not in seen:
                seen.add(item)
                found.append(item)
    for i, (where, message) in enumerate(found[:30]):
        level = ("error", "warning", "notice")[i // 10]
        message = message.replace("%", "%25").replace("\r", "").replace("\n", "%0A")[:400]
        print(f"::{level} {where + ',' if where else ''}title={os.path.basename(paths[0])}::{message}")
    if not found:
        print("no compiler or test failure lines found in the logs")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
