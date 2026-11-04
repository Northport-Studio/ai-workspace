#!/usr/bin/env python3
"""Runs one git command that carries a token, after checking the repository's config, in the same process.

The runner calls `python3 /opt/yard/yard-git-auth.py git <args>` for every git command with `YARD_GIT_TOKEN` in its
environment. The box owns `.git/config` (and anything it includes), so before git starts this reads the config git will
read (`git config -z --name-only --get-regexp .`, includes followed, the same discovery as the command) and refuses
when a key matches `YARD_GIT_REDIRECT_KEYS` (the runner's `REDIRECT_KEYS`): a URL rewrite, a proxy, a TLS override, a
remote helper. It then replaces itself with git. Checking here rather than in an exec of its own leaves the box no
second process boundary to swap the config across, and the output is read whole: nothing is cut off unchecked.

It fails closed: a config git cannot read, output past LIMIT, or no pattern refuses the call. Exit 97 with a line
starting `yard-git-auth:` on stderr is a refusal (`run.ts` maps it to `git_config_redirect`).
"""

import os
import re
import subprocess
import sys

REFUSED = 97
LIMIT = 16 * 1024 * 1024


def refuse(message: str) -> None:
    sys.stderr.write(f"yard-git-auth: {message}\n")
    sys.exit(REFUSED)


def main() -> None:
    argv = sys.argv[1:]
    if not argv or argv[0] != "git":
        refuse("unreadable: expected a git command")
    pattern = os.environ.get("YARD_GIT_REDIRECT_KEYS")
    if not pattern:
        refuse("unreadable: no pattern")
    keys = re.compile(pattern)
    # Not a repository (a clone's parent directory): git reads no repository config there, so there is nothing to check.
    inside = subprocess.run(["git", "rev-parse", "--git-dir"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if inside.returncode == 0:
        res = subprocess.run(["git", "config", "-z", "--name-only", "--get-regexp", "."], capture_output=True)
        # 1: no keys at all.
        if res.returncode not in (0, 1):
            lines = res.stderr.decode("utf-8", "replace").strip().splitlines()
            refuse("unreadable: " + (lines[-1] if lines else "git config failed"))
        if len(res.stdout) > LIMIT:
            refuse("unreadable: the config is too large to check")
        found = sorted({name.lower() for name in res.stdout.decode("utf-8", "replace").split("\0") if name and keys.fullmatch(name.lower())})
        if found:
            refuse("refused: " + ", ".join(found))
    if os.name == "nt":
        # Windows (direct mode) has no exec: execvp would start git as a new process and exit at once, and the runner
        # would lose git's exit code and output. Wait for it instead.
        sys.exit(subprocess.run(argv).returncode)
    os.execvp("git", argv)


if __name__ == "__main__":
    main()
