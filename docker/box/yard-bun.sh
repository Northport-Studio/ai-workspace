#!/bin/sh
# `bun` in a box (/opt/yard/bin/bun, and /usr/local/bin/bun for login shells). Bun creates node_modules directories
# 0755 whatever the umask, so what one member (or the workspace user) installs could not be installed over by anyone
# else: `bun install` then fails with "EACCES: failed to symlink dependencies for package: …@workspace:…". After a
# command that installs, the directories the caller owns in the project's node_modules trees get group write, as
# everything else in the workspace has (umask 002, setgid dirs). Every other command is bun itself (`exec`). Exit
# code, stdout and stderr are bun's; errors of the chmod pass are ignored.
real=/opt/bun/bin/bun

# The subcommand is the first argument that is not a flag (`bun -v`, `bun --silent install`); `--cwd` may come
# anywhere (`bun install --cwd app`).
cwd=
cmd=
prev=
for arg in "$@"; do
	case "$prev" in --cwd) cwd=$arg; prev=; continue ;; esac
	case "$arg" in
		--cwd) prev=--cwd ;;
		--cwd=*) cwd=${arg#--cwd=} ;;
		-*) ;;
		*) [ -n "$cmd" ] || cmd=$arg ;;
	esac
done

case "$cmd" in
	install | i | add | a | remove | rm | update | upgrade | link | unlink | patch | patch-commit | ci | pm) ;;
	*) exec "$real" "$@" ;;
esac

# Ctrl-C reaches bun; this shell stays to finish the pass (a trapped signal is reset in bun, not ignored).
trap : INT TERM HUP
"$real" "$@"
code=$?

(
	cd "${cwd:-.}" 2>/dev/null || exit 0
	# The project root: the outermost directory with node_modules, up to the checkout (the directory holding .git).
	dir=$PWD
	root=""
	while [ -n "$dir" ] && [ "$dir" != / ]; do
		[ -d "$dir/node_modules" ] && root=$dir
		[ -e "$dir/.git" ] && break
		dir=$(dirname "$dir")
	done
	[ -n "$root" ] || exit 0
	uid=$(id -u)
	# The top node_modules and those of workspace packages (not those inside them), as the runner's deps cache finds them.
	(cd "$root" && find . -mindepth 1 -maxdepth 4 -name .git -prune -o -type d -name node_modules -prune -print) | while IFS= read -r d; do
		find "$root/$d" -xdev -type d -user "$uid" ! -perm -g=w -exec chmod g+w {} +
	done
) </dev/null >/dev/null 2>&1

exit "$code"
