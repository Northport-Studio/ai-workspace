#!/bin/sh
# Lists the processes agent turns started in a box: every process whose environment carries YARD_TURN, and, when a
# box id is given, YARD_BOX equal to it (the runner's `process` driver runs this on the host, where that keeps each
# test box to its own processes). One JSON line per process:
#
#   {"pid":42,"ppid":1,"pgid":42,"turn":"evc_…","box":"ctr-…","startedAt":1791259200000,"cwd":"/home/…","args":"bun run e2e"}
#
# `startedAt` is milliseconds since the epoch, from the process's start time and the machine's boot time. Zombies
# are left out: they are over. A process that clears its own environment is not found; that is the documented limit.
#
# Usage: yard-procs.sh [box-id]
box="${1:-}"
hz=$(getconf CLK_TCK 2>/dev/null || echo 100)
btime=$(sed -n 's/^btime //p' /proc/stat)

# Text as a JSON string body: control characters go, backslashes and quotes are escaped.
esc() { printf '%s' "$1" | tr '\n\t' '  ' | tr -d '\000-\037' | sed 's/\\/\\\\/g; s/"/\\"/g'; }

# One grep over every environment, entries split on NUL: only the matching processes are looked at more closely.
if [ -n "$box" ]; then
	files=$(grep -lsazFx "YARD_BOX=$box" /proc/[0-9]*/environ 2>/dev/null)
else
	files=$(grep -lsaz '^YARD_TURN=' /proc/[0-9]*/environ 2>/dev/null)
fi

for file in $files; do
	dir=${file%/environ}
	pid=${dir#/proc/}
	turn=$(tr '\0' '\n' < "$file" 2>/dev/null | sed -n 's/^YARD_TURN=//p' | head -n 1)
	[ -n "$turn" ] || continue
	own=$(tr '\0' '\n' < "$file" 2>/dev/null | sed -n 's/^YARD_BOX=//p' | head -n 1)
	stat=$(cat "$dir/stat" 2>/dev/null) || continue
	# The command name in parentheses may hold spaces: the fields that matter come after its closing one.
	set -- ${stat##*) }
	# state ppid pgrp session tty tpgid flags minflt cminflt majflt cmajflt utime stime cutime cstime priority nice threads itreal starttime
	[ "$1" = "Z" ] && continue
	ppid=$2
	pgid=$3
	start=${20}
	args=$(tr '\0' ' ' < "$dir/cmdline" 2>/dev/null)
	[ -n "$args" ] || continue
	cwd=$(readlink "$dir/cwd" 2>/dev/null)
	ms=$((btime * 1000 + start * 1000 / hz))
	printf '{"pid":%s,"ppid":%s,"pgid":%s,"turn":"%s","box":"%s","startedAt":%s,"cwd":"%s","args":"%s"}\n' "$pid" "$ppid" "$pgid" "$(esc "$turn")" "$(esc "$own")" "$ms" "$(esc "$cwd")" "$(esc "${args% }")"
done
exit 0
