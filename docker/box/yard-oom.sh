# Names a memory kill in the output of the command it happened in.
#
# Sourced by every non-interactive bash in the box (`BASH_ENV`) and by login
# shells (/etc/profile.d), so the commands agent CLIs run (`bash -c`, `bash
# -lc`) carry it. Only the outermost such shell watches: it exports
# YARD_OOM_SHELL, and the shells its command starts leave it alone.
#
# At the start it reads the box's `oom_kill` count; on exit it reads it
# again. When it went up, the kernel ended a process in the box because the
# box reached its memory limit: one line on stderr says which command, the
# limit and the peak, and a record goes to /run/yard/oom/ for the runner,
# which tells the chat. An exit 137 without a kill (`kill -9`) says nothing.
#
# YARD_OOM_CGROUP and YARD_OOM_RECORDS point it at other directories (tests and
# fixtures only).

# /etc/profile sources this from sh too: the rest is bash.
[ -n "${BASH_VERSION:-}" ] || return 0 2>/dev/null

if [ -z "${YARD_OOM_SHELL:-}" ] && [[ $- != *i* ]] && [ -r "${YARD_OOM_CGROUP:-/sys/fs/cgroup}/memory.events" ]; then
	export YARD_OOM_SHELL=$$

	# Sets __yard_oom_kills from memory.events, with builtins only: no process per shell.
	__yard_oom_count() {
		local key value
		__yard_oom_kills=0
		while read -r key value; do
			if [ "$key" = oom_kill ]; then
				__yard_oom_kills=$value
				return 0
			fi
		done <"${YARD_OOM_CGROUP:-/sys/fs/cgroup}/memory.events"
		return 0
	}

	# "4 GB", "4.5 GB", "256 MB": the units people pick limits in.
	__yard_oom_size() {
		local bytes=$1 tenths
		if ((bytes >= 1073741824)); then
			tenths=$(((bytes * 10 + 536870912) / 1073741824))
			if [ "$2" = exact ] && ((tenths % 10 == 0)); then
				printf '%d GB' $((tenths / 10))
			else
				printf '%d.%d GB' $((tenths / 10)) $((tenths % 10))
			fi
		else
			printf '%d MB' $(((bytes + 524288) / 1048576))
		fi
	}

	__yard_oom_exit() {
		local status=$? before=$__yard_oom_kills dir command limit="" peak="" what at records
		__yard_oom_count 2>/dev/null || return "$status"
		((__yard_oom_kills > before)) || return "$status"
		dir=${YARD_OOM_CGROUP:-/sys/fs/cgroup}
		[ -r "$dir/memory.max" ] && read -r limit <"$dir/memory.max"
		[ -r "$dir/memory.peak" ] && read -r peak <"$dir/memory.peak"
		[[ $limit =~ ^[0-9]+$ ]] || limit=""
		[[ $peak =~ ^[0-9]+$ ]] || peak=""
		# Claude Code runs `… && eval '<command>' < /dev/null && pwd -P >| …` (unquoted when the command needs no
		# quotes): the command is what eval was given.
		command=${BASH_EXECUTION_STRING:-$0}
		if [[ $command == *"&& eval "*" < /dev/null"* ]]; then
			command=${command#*&& eval }
			command=${command% < /dev/null*}
			if [[ $command == \'*\' ]]; then
				command=${command:1:${#command}-2}
				command=${command//\'\\\'\'/\'}
			fi
		fi
		command=${command//$'\n'/ }
		((${#command} > 300)) && command="${command:0:299}…"
		if [ -n "$limit" ]; then what="the box hit its $(__yard_oom_size "$limit" exact) memory limit"; else what="the machine ran out of memory"; fi
		[ -n "$peak" ] && what="$what (peak $(__yard_oom_size "$peak"))"
		printf 'yard: `%s` was killed: %s. Run the tests in smaller batches or one file at a time.\n' "$command" "$what" >&2
		# For the runner: it tells the chat which command it was. JSON by hand, as there may be no jq.
		records=${YARD_OOM_RECORDS:-/run/yard/oom}
		if [ -d "${records%/*}" ] && { [ -d "$records" ] || mkdir -p "$records" 2>/dev/null; }; then
			TZ=UTC printf -v at '%(%Y-%m-%dT%H:%M:%S)T' -1
			command=${command//\\/\\\\}
			command=${command//\"/\\\"}
			command=${command//$'\t'/ }
			command=${command//$'\r'/ }
			printf '{"at":"%sZ","command":"%s","pid":%d,"exit":%d,"limitBytes":%s,"peakBytes":%s,"kills":%d}\n' \
				"$at" "$command" "$$" "$status" "${limit:-null}" "${peak:-null}" $((__yard_oom_kills - before)) \
				>"$records/$(printf '%(%s)T' -1)-$$.json" 2>/dev/null
		fi
		return "$status"
	}

	__yard_oom_count 2>/dev/null
	trap __yard_oom_exit EXIT
fi
