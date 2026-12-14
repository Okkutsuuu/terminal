#!/usr/bin/env python3
"""Reads a self-test's results.json, prints what passed and failed, and exits 1 on any failure.

A check is an entry of the interface's results that is true or false, or has an "ok" field.
Besides the checks, a run fails on: a step that threw, an error in the interface, a message the
host rejected, or a run that did not finish.
"""
import json
import os
import sys


def main(path):
    try:
        with open(path) as f:
            r = json.load(f)
    except (OSError, ValueError) as e:
        return fail([f"no results: {e}"], 0, 0)

    checks, failed, failures = 0, 0, []
    for group in ("interface_before_crash", "interface"):
        for name, value in sorted((r.get(group) or {}).items()):
            if name.endswith("_exception"):
                failures.append(f"{name}: {str(value).splitlines()[0][:200]}")
            elif isinstance(value, bool) or (isinstance(value, dict) and isinstance(value.get("ok"), bool)):
                checks += 1
                ok = value if isinstance(value, bool) else value["ok"]
                if not ok:
                    failed += 1
                    detail = "" if isinstance(value, bool) else f" ({json.dumps(value.get('detail'))[:200]})"
                    failures.append(f"{name}{detail}")
    if r.get("fatal"):
        failures.append(f"fatal: {r['fatal']}")
    if r.get("interrupted"):
        failures.append(f"interrupted: {r['interrupted']} The checks above are those it had made until then.")
    if "interface" not in r:
        failures.append("the interface reported nothing")
    for e in r.get("interface_errors") or []:
        failures.append(f"interface error: {str(e)[:200]}")
    if r.get("rejected_messages"):
        failures.append(f"rejected messages: {r['rejected_messages']}")
    hidden = [k for k, v in (r.get("snapshots_window_visible") or {}).items() if not v]
    if hidden:
        failures.append(f"snapshots taken while the window was covered: {', '.join(hidden)}")

    i = r.get("interface") or {}
    facts = []
    for label, key in (("keystroke echo ms", "keystroke_echo_ms"), ("throughput", "throughput"), ("flood", "flood"),
                       ("window", "window"), ("grid", "grid"), ("not checked", "not_checked")):
        if key in i:
            facts.append(f"{label}: {json.dumps(i[key])}")
    # Orbital Motion's measurements (TESTING.md A-2, "Motion"), each on a line of its own.
    for label, key in (("display frames per s", "display_frames_per_s"), ("orbit left alone", "orbit_left_alone"),
                       ("orbit answering the pointer", "orbit_answering_the_pointer"),
                       ("load, one shell idle", "load_one_shell_idle"), ("load, an agent's working arc", "load_one_agent_working_arc"),
                       ("echo ms while the layout eases", "keystroke_echo_while_the_layout_eases_ms"),
                       ("echo ms while the layout cuts", "keystroke_echo_while_the_layout_cuts_ms")):
        if key in i:
            facts.append(f"{label}: {json.dumps(i[key])}")
    if "ms_to_interface_boot" in r:
        facts.append(f"interface boot: {r['ms_to_interface_boot']} ms")
    print("\n".join(facts))
    if os.environ.get("GITHUB_ACTIONS"):
        # The numbers, where a pull request shows them.
        print(f"::notice title=Self-test {os.path.basename(os.path.dirname(os.path.abspath(path)))}::"
              f"{checks - failed} of {checks} checks passed. " + "; ".join(facts).replace("\n", " "))
    return fail(failures, checks - failed, checks) if failures else done(checks)


def done(checks):
    print(f"self-test: {checks} of {checks} checks passed")
    return 0


def fail(failures, passed, checks):
    print(f"self-test: {passed} of {checks} checks passed")
    for f in failures:
        print(f"  FAILED {f}")
        if os.environ.get("GITHUB_ACTIONS"):
            print(f"::error title=Self-test::{f}")
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "results/run/results.json"))
