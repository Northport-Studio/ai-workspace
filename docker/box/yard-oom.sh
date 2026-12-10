# Names the cause when a command ends by a kill, in the output of that command.
#
# Sourced by every non-interactive bash in the box (`BASH_ENV`) and by login
# shells (/etc/profile.d), so the commands agent CLIs run (`bash -c`, `bash
# -lc`) carry it. Only the outermost such shell watches: it exports
# YARD_OOM_SHELL, and the shells its command starts leave it alone.
#
# At the start it reads the box's `oom_kill` count and its task-limit count
# (`pids.events` max); on exit it reads them again, and says the first that
# explains how the command ended:
#
# - `oom_kill` went up: the kernel ended a process in the box because the box
#   reached its memory limit (or the machine ran out). One line says which
#   command, the limit and the peak, and a record goes to /run/yard/oom/ for
#   the runner, which tells the chat.
# - the command failed and `pids.events` max went up: the box reached its limit
#   of processes and threads, so something could not start (Chromium's tabs
#   crash, a test runner aborts).
# - it ended by a signal and the runner wrote a kill record (/run/yard/kills/,
#   `apps/server/src/box/kills.ts`) after it started, for this shell, its turn
#   or the whole box: Yard stopped it, and the record says why.
# - exit 137 with none of the above: a SIGKILL from inside the box (a tool's
#   own time-out, `kill -9`), not memory and not Yard.
#
# YARD_OOM_CGROUP, YARD_OOM_RECORDS and YARD_KILLS point it at other
# directories (tests and fixtures only).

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

	# Sets __yard_oom_tasks from pids.events (`max N`: how often the task limit refused a fork); empty without one.
	__yard_oom_tasks_count() {
		local key value file=${YARD_OOM_CGROUP:-/sys/fs/cgroup}/pids.events
		__yard_oom_tasks=""
		[ -r "$file" ] || return 0
		while read -r key value; do
			if [ "$key" = max ]; then
				__yard_oom_tasks=$value
				return 0
			fi
		done <"$file"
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

	# Sets __yard_oom_command: the command this shell ran, on one line, at most 300 characters.
	__yard_oom_name() {
		local command=${BASH_EXECUTION_STRING:-$0}
		# Claude Code runs `… && eval '<command>' < /dev/null && pwd -P >| …` (unquoted when the command needs no
		# quotes): the command is what eval was given.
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
		__yard_oom_command=$command
	}

	# Sets __yard_oom_why to the reason of the newest kill record that covers this shell, written since it started.
	__yard_oom_stopped() {
		local dir=${YARD_KILLS:-/run/yard/kills} file line epoch best=-1 pids why turn
		__yard_oom_why=""
		[ -d "$dir" ] || return 1
		for file in "$dir"/*.json; do
			[ -f "$file" ] || continue
			line=""
			read -r line <"$file" 2>/dev/null
			[[ $line =~ \"atEpoch\":([0-9]+) ]] || continue
			epoch=${BASH_REMATCH[1]}
			# Written before this command started: about something else.
			((epoch + 1 >= __yard_oom_start && epoch > best)) || continue
			why=""
			[[ $line =~ \"why\":\"([^\"]*)\" ]] && why=${BASH_REMATCH[1]}
			[ -n "$why" ] || continue
			pids=""
			[[ $line =~ \"pids\":\[([0-9,]*)\] ]] && pids=",${BASH_REMATCH[1]},"
			turn=""
			[[ $line =~ \"turnId\":\"([^\"]*)\" ]] && turn=${BASH_REMATCH[1]}
			if [[ $line == *'"box":true'* ]] || [[ $pids == *",$$,"* ]] || { [ -n "$turn" ] && [ "$turn" = "${YARD_TURN:-}" ]; }; then
				best=$epoch
				__yard_oom_why=$why
			fi
		done
		[ -n "$__yard_oom_why" ]
	}

	__yard_oom_exit() {
		local status=$? before=$__yard_oom_kills tasks_before=$__yard_oom_tasks dir limit="" peak="" what at records command max=""
		__yard_oom_count 2>/dev/null || return "$status"
		dir=${YARD_OOM_CGROUP:-/sys/fs/cgroup}
		if ((__yard_oom_kills > before)); then
			[ -r "$dir/memory.max" ] && read -r limit <"$dir/memory.max"
			[ -r "$dir/memory.peak" ] && read -r peak <"$dir/memory.peak"
			[[ $limit =~ ^[0-9]+$ ]] || limit=""
			[[ $peak =~ ^[0-9]+$ ]] || peak=""
			__yard_oom_name
			command=$__yard_oom_command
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
		fi
		((status != 0)) || return "$status"
		__yard_oom_tasks_count 2>/dev/null
		if [ -n "$tasks_before" ] && [ -n "$__yard_oom_tasks" ] && ((__yard_oom_tasks > tasks_before)); then
			[ -r "$dir/pids.max" ] && read -r max <"$dir/pids.max"
			[[ $max =~ ^[0-9]+$ ]] || max=""
			__yard_oom_name
			printf 'yard: `%s` failed: the box reached its limit of %s processes and threads, so some could not start. Run fewer test files at once.\n' "$__yard_oom_command" "${max:-its}" >&2
			return "$status"
		fi
		# 128 + 9 (SIGKILL), 128 + 15 (SIGTERM), 128 + 1 (SIGHUP), or a bare 9 from tools that report the signal number.
		case $status in
		137 | 143 | 129 | 9) ;;
		*) return "$status" ;;
		esac
		if __yard_oom_stopped 2>/dev/null; then
			__yard_oom_name
			printf 'yard: `%s` was stopped by Yard: %s.\n' "$__yard_oom_command" "$__yard_oom_why" >&2
		elif ((status == 137)); then
			__yard_oom_name
			printf 'yard: `%s` was killed by a signal from inside the box (not memory, not Yard): exit 137 is SIGKILL, as a tool'"'"'s own time-out or `kill -9` sends it.\n' "$__yard_oom_command" >&2
		fi
		return "$status"
	}

	__yard_oom_count 2>/dev/null
	__yard_oom_tasks_count 2>/dev/null
	printf -v __yard_oom_start '%(%s)T' -1
	trap __yard_oom_exit EXIT
fi
