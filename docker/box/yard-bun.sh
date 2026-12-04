#!/bin/sh
# `bun` in a box. Bun creates node_modules directories 0755 whatever the umask, so what one member (or the workspace
# user) installs could not be installed over by anyone else: `bun install` then fails with "EACCES: failed to symlink
# dependencies for package: …@workspace:…". After a command that installs, the directories the caller owns in the
# project's node_modules trees get group write, as everything else in the workspace has (umask 002, setgid dirs).
real=/opt/bun/bin/bun
case "${1:-}" in
	install | i | add | a | remove | rm | update | upgrade | link | unlink | patch | patch-commit) ;;
	*) exec "$real" "$@" ;;
esac
"$real" "$@"
code=$?
# The project root: the outermost directory with node_modules, up to the checkout (the directory holding .git).
dir=$PWD
root=""
while [ -n "$dir" ] && [ "$dir" != / ]; do
	[ -d "$dir/node_modules" ] && root=$dir
	[ -e "$dir/.git" ] && break
	dir=$(dirname "$dir")
done
if [ -n "$root" ]; then
	uid=$(id -u)
	# The top node_modules and those of workspace packages (not those inside them), as the runner's deps cache finds them.
	(cd "$root" && find . -mindepth 1 -maxdepth 4 -name .git -prune -o -type d -name node_modules -prune -print) | while IFS= read -r d; do
		find "$root/$d" -xdev -type d -user "$uid" ! -perm -g=w -exec chmod g+w {} + 2>/dev/null
	done
fi
exit "$code"
