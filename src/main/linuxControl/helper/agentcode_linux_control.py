#!/usr/bin/env python3
"""Agent Code Linux control helper (KDE Plasma Wayland), the Linux counterpart of Program.cs.

Run as `python3 -I agentcode_linux_control.py --state-dir <dir>`: NDJSON requests on stdin,
one NDJSON response per line on stdout. Requests are handled one at a time, in order.
"""
import argparse
import io
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import protocol  # noqa: E402  (needs the sys.path entry above under -I)


def main():
    parser = argparse.ArgumentParser(description="Agent Code Linux control helper")
    parser.add_argument("--state-dir", required=True)
    options = parser.parse_args()
    os.makedirs(options.state_dir, mode=0o700, exist_ok=True)

    import dispatch  # noqa: E402  (imports gi/dbus; after argument checks)

    dispatcher = dispatch.Dispatcher(options.state_dir)
    stdin = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8", errors="replace")
    stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", newline="\n", write_through=True)
    for line in stdin:
        response = protocol.handle_line(line, dispatcher.execute)
        if response is not None:
            stdout.write(response + "\n")
            stdout.flush()
    return 0


if __name__ == "__main__":
    sys.exit(main())
