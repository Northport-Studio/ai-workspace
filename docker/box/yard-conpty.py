#!/usr/bin/env python3
"""yard-pty.py for a Windows runner (direct mode): a command on a ConPTY pseudo-console, relayed over stdin/stdout.

Bytes from our stdin go to the console, what the console shows goes to our stdout. Window sizes arrive as a
"COLS ROWS" line in the file named by YARD_PTY_RESIZE_FIFO (a plain file here: Windows has no FIFOs), which is
read whenever it changes. ConPTY comes from the pywinpty package, which `yard runner up` installs into
<data dir>/pylib; without it the terminal says so and ends, and agents still run.
"""
import codecs
import os
import sys
import threading
import time

PYLIB = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "pylib")


def main():
    args = sys.argv[1:]
    if args and args[0] == "--":
        args = args[1:]
    if not args:
        args = ["bash", "-l"]
    sys.path.insert(0, PYLIB)
    try:
        from winpty import PtyProcess
    except ImportError:
        sys.stdout.write(
            "\r\nyard: terminals on this Windows runner need the pywinpty package, which the runner's setup could not install.\r\n"
            "On the PC, run:\r\n  python -m pip install --target \"%s\" pywinpty\r\n"
            "then open the terminal again. Agents run without it.\r\n" % PYLIB
        )
        sys.stdout.flush()
        return 3

    cols = int(os.environ.get("YARD_PTY_COLS", "80"))
    rows = int(os.environ.get("YARD_PTY_ROWS", "24"))
    resize_path = os.environ.get("YARD_PTY_RESIZE_FIFO")
    try:
        proc = PtyProcess.spawn(args, cwd=os.getcwd(), env=dict(os.environ), dimensions=(rows, cols))
    except Exception as exc:  # noqa: BLE001 — anything pywinpty raises means the shell did not start
        sys.stdout.write("\r\nyard: could not start %s: %s\r\n" % (args[0], exc))
        sys.stdout.flush()
        return 127

    out = sys.stdout.buffer

    def pump_out():
        while True:
            try:
                data = proc.read(65536)
            except EOFError:
                break
            except Exception:  # noqa: BLE001 — the console closed under us
                break
            if not data:
                if not proc.isalive():
                    break
                time.sleep(0.01)
                continue
            out.write(data.encode("utf-8", "replace"))
            out.flush()

    def pump_in():
        decoder = codecs.getincrementaldecoder("utf-8")("replace")
        fd = sys.stdin.fileno()
        while True:
            try:
                data = os.read(fd, 65536)
            except OSError:
                data = b""
            if not data:
                # The runner went away: end the shell, as a hang-up does.
                try:
                    proc.terminate(force=True)
                except Exception:  # noqa: BLE001
                    pass
                return
            text = decoder.decode(data)
            if text:
                proc.write(text)

    def watch_resize():
        last = None
        while proc.isalive():
            try:
                with open(resize_path, "r", encoding="ascii", errors="ignore") as f:
                    line = f.read().strip()
            except OSError:
                line = None
            if line and line != last:
                last = line
                parts = line.split()
                if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
                    try:
                        proc.setwinsize(max(1, min(1000, int(parts[1]))), max(1, min(1000, int(parts[0]))))
                    except Exception:  # noqa: BLE001
                        pass
            time.sleep(0.2)

    reader = threading.Thread(target=pump_out, daemon=True)
    reader.start()
    threading.Thread(target=pump_in, daemon=True).start()
    if resize_path:
        threading.Thread(target=watch_resize, daemon=True).start()
    reader.join()
    while proc.isalive():
        time.sleep(0.05)
    if resize_path:
        try:
            os.unlink(resize_path)
        except OSError:
            pass
    code = proc.exitstatus
    return code if isinstance(code, int) else 0


if __name__ == "__main__":
    sys.exit(main())
