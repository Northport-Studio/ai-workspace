#!/bin/sh
# `bun` in the box (/opt/yard/bin/bun, and /usr/local/bin/bun for login shells). Bun creates node_modules, .bun, .bin
# and every package directory 0755 whatever the umask, so after one member's install no other member can add or
# replace an entry there and their `bun install` fails with EACCES. After an install-type command, the directories the
# caller owns under the project's node_modules roots get g+w (the box's umask 002 already intends that). Every other
# command is bun itself (`exec`). Exit code, stdout and stderr are bun's; errors of the chmod pass are ignored.
BUN=/opt/bun/bin/bun

cwd=
cmd=
prev=
for arg in "$@"; do
	case "$prev" in --cwd) cwd=$arg; prev=; continue ;; esac
	case "$arg" in
		--cwd) prev=--cwd ;;
		--cwd=*) cwd=${arg#--cwd=} ;;
		-*) ;;
		*) cmd=$arg; break ;;
	esac
done

case "$cmd" in
	install | i | add | a | remove | rm | update | link | ci | pm) ;;
	*) exec "$BUN" "$@" ;;
esac

# Ctrl-C reaches bun; this shell stays to finish the pass (a trapped signal is reset in bun, not ignored).
trap : INT TERM HUP
"$BUN" "$@"
code=$?

(
	cd "${cwd:-.}" 2>/dev/null || exit 0
	# The project: the nearest directory up from here with a bun lockfile, else here.
	root=$PWD
	dir=$PWD
	while [ "$dir" != / ]; do
		if [ -f "$dir/bun.lock" ] || [ -f "$dir/bun.lockb" ]; then root=$dir; break; fi
		dir=$(dirname "$dir")
	done
	uid=$(id -u)
	# Its node_modules roots, as the runner finds them (deps-cache.ts): never inside another one or .git.
	find "$root" -mindepth 1 -maxdepth 4 -name .git -prune -o -type d -name node_modules -prune -print 2>/dev/null |
		while IFS= read -r modules; do
			find "$modules" -type d -user "$uid" ! -perm -g+w -exec chmod g+w {} + 2>/dev/null
		done
) </dev/null >/dev/null 2>&1

exit "$code"
