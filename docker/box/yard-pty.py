#!/usr/bin/env python3
"""Runs a command on a pseudo-terminal and relays it over stdin/stdout.

The runner starts this inside a box (`docker exec -i … python3 yard-pty.py -- bash -l`)
because a plain pipe gives programs no terminal. Bytes from our stdin go to
the terminal, bytes from the terminal go to our stdout. Window size changes
arrive as "COLS ROWS\n" lines on the FIFO named by YARD_PTY_RESIZE_FIFO.
"""
import os
import sys

if os.name == "nt":
    # A Windows runner (direct mode) has no pty module: the same relay over ConPTY.
    import runpy

    runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "yard-conpty.py"), run_name="__main__")
    sys.exit(0)

import errno
import fcntl
import pty
import select
import signal
import struct
import termios


def set_size(fd, cols, rows):
    try:
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
    except OSError:
        pass


def main():
    args = sys.argv[1:]
    if args and args[0] == "--":
        args = args[1:]
    if not args:
        args = [os.environ.get("SHELL", "/bin/sh")]

    cols = int(os.environ.get("YARD_PTY_COLS", "80"))
    rows = int(os.environ.get("YARD_PTY_ROWS", "24"))
    fifo_path = os.environ.get("YARD_PTY_RESIZE_FIFO")

    pid, master = pty.fork()
    if pid == 0:
        os.environ.setdefault("TERM", "xterm-256color")
        try:
            os.execvp(args[0], args)
        except OSError as exc:
            sys.stderr.write("could not start %s: %s\n" % (args[0], exc))
            os._exit(127)

    set_size(master, cols, rows)

    fifo = None
    if fifo_path:
        try:
            if not os.path.exists(fifo_path):
                os.mkfifo(fifo_path, 0o600)
            # O_RDWR keeps the FIFO open with no writer, so reads never see EOF.
            fifo = os.open(fifo_path, os.O_RDWR | os.O_NONBLOCK)
        except OSError:
            fifo = None

    stdin_fd = sys.stdin.fileno()
    stdout_fd = sys.stdout.fileno()
    watch = [master, stdin_fd] + ([fifo] if fifo is not None else [])
    pending = b""

    def write_all(fd, data):
        while data:
            try:
                written = os.write(fd, data)
                data = data[written:]
            except OSError as exc:
                if exc.errno == errno.EAGAIN:
                    select.select([], [fd], [], 1)
                    continue
                raise

    try:
        while True:
            try:
                ready, _, _ = select.select(watch, [], [])
            except InterruptedError:
                continue
            if master in ready:
                try:
                    data = os.read(master, 65536)
                except OSError:
                    data = b""
                if not data:
                    break
                write_all(stdout_fd, data)
            if stdin_fd in ready:
                data = os.read(stdin_fd, 65536)
                if not data:
                    # The runner went away: hang up the terminal so the shell exits.
                    watch.remove(stdin_fd)
                    try:
                        os.kill(pid, signal.SIGHUP)
                    except OSError:
                        pass
                else:
                    write_all(master, data)
            if fifo is not None and fifo in ready:
                try:
                    pending += os.read(fifo, 4096)
                except OSError:
                    pass
                while b"\n" in pending:
                    line, pending = pending.split(b"\n", 1)
                    parts = line.split()
                    if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
                        set_size(master, max(1, min(1000, int(parts[0]))), max(1, min(1000, int(parts[1]))))
    finally:
        if fifo is not None:
            os.close(fifo)
            try:
                os.unlink(fifo_path)
            except OSError:
                pass

    try:
        _, status = os.waitpid(pid, 0)
        code = os.waitstatus_to_exitcode(status)
    except (OSError, ChildProcessError):
        code = 0
    sys.exit(code if code >= 0 else 128 - code)


if __name__ == "__main__":
    main()
