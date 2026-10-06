#!/usr/bin/env bash
# Checks on a real runner host that the boxes leave a share of the machine to the host (docs/runner.md, "Limits,
# usage and processes"). Run it as root on the machine whose Docker the runner uses, after the runner has started
# and created at least one box:
#
#   sudo ./deploy/verify-runner-limits.sh            settings: box limits and priority, yard.slice, runner container
#   sudo ./deploy/verify-runner-limits.sh --load     also: a full CPU load in 3 containers under yard.slice, while a
#                                                    service outside Yard is timed and yard.slice's CPU is measured
#   --url http://127.0.0.1:8080/   time this service instead of a throwaway nginx container
#   --seconds 30                   how long the load runs (default 20)
#
# The reserve is read from RUNNER_HOST_RESERVE_CPUS / RUNNER_HOST_RESERVE_MEMORY_MB when set, the runner's defaults
# otherwise. Prints PASS / FAIL / SKIP per check and exits 1 when any check fails.
set -uo pipefail

LOAD=0
URL=""
SECONDS_LOAD=20
while [ $# -gt 0 ]; do
	case "$1" in
		--load) LOAD=1; shift ;;
		--url) URL="$2"; shift 2 ;;
		--seconds) SECONDS_LOAD="$2"; shift 2 ;;
		*) echo "unknown option: $1" >&2; exit 2 ;;
	esac
done

FAILED=0
pass() { printf 'PASS  %s\n' "$1"; }
fail() { printf 'FAIL  %s\n' "$1"; FAILED=1; }
skip() { printf 'SKIP  %s\n' "$1"; }
check() { if [ "$2" = "$3" ]; then pass "$1 = $3"; else fail "$1 is $2, expected $3"; fi; }

command -v docker > /dev/null || { echo "docker is not installed" >&2; exit 2; }

# --- the machine and the budget, as the runner works them out (apps/runner/src/box/slice.ts) ---------------------
IFS='|' read -r NCPU MEMTOTAL DRIVER CGVER < <(docker info --format '{{.NCPU}}|{{.MemTotal}}|{{.CgroupDriver}}|{{.CgroupVersion}}')
MEM_MB=$((MEMTOTAL / 1024 / 1024))
RES_CPUS=${RUNNER_HOST_RESERVE_CPUS:-$(awk -v c="$NCPU" 'BEGIN { r = int(c * 0.15 + 0.5); print (r < 1 ? 1 : r) }')}
RES_MB=${RUNNER_HOST_RESERVE_MEMORY_MB:-$(awk -v m="$MEM_MB" 'BEGIN { r = int(m * 0.15 + 0.5); print (r < 1024 ? 1024 : r) }')}
BUDGET_CPUS=$(awk -v c="$NCPU" -v r="$RES_CPUS" 'BEGIN { b = c - r; print (b < 1 ? 1 : b) }')
BUDGET_MB=$((MEM_MB - RES_MB)); [ "$BUDGET_MB" -lt 512 ] && BUDGET_MB=512
echo "host: $NCPU cores (nproc: $(nproc)), $MEM_MB MB (free: $(free -m | awk '/^Mem:/ { print $2 }') MB), cgroup driver $DRIVER, cgroup v$CGVER"
echo "reserve: $RES_CPUS cores, $RES_MB MB -> box budget: $BUDGET_CPUS cores, $BUDGET_MB MB"
[ "$NCPU" = "$(nproc)" ] && pass "Docker sees the host's cores" || fail "Docker sees $NCPU cores, nproc says $(nproc)"

SLICE_EXPECTED=0
[ "$DRIVER" = systemd ] && [ "$CGVER" = 2 ] && [ -d /run/systemd/system ] && SLICE_EXPECTED=1

# --- yard.slice ----------------------------------------------------------------------------------------------------
if [ "$SLICE_EXPECTED" = 1 ]; then
	if [ -f /etc/systemd/system/yard.slice ]; then
		pass "/etc/systemd/system/yard.slice exists"
		QUOTA=$(sed -n 's/^CPUQuota=//p' /etc/systemd/system/yard.slice)
		check "yard.slice CPUQuota" "$QUOTA" "$(awk -v b="$BUDGET_CPUS" 'BEGIN { printf "%d%%", b * 100 + 0.5 }')"
		HIGH=$(sed -n 's/^MemoryHigh=//p' /etc/systemd/system/yard.slice)
		check "yard.slice MemoryHigh" "$HIGH" "${BUDGET_MB}M"
		grep -q '^MemoryMax=' /etc/systemd/system/yard.slice && pass "yard.slice has MemoryMax" || fail "yard.slice has no MemoryMax"
	else
		fail "/etc/systemd/system/yard.slice is missing (look for box_slice_unavailable in the runner log)"
	fi
else
	skip "yard.slice: needs systemd, the systemd cgroup driver and cgroup v2 (the runner logs box_slice_unavailable)"
fi

# --- the boxes -----------------------------------------------------------------------------------------------------
BOXES=$(docker ps --filter label=yard.box --format '{{.Names}}')
if [ -z "$BOXES" ]; then
	fail "no running box (label yard.box): open a project in Yard first"
fi
for box in $BOXES; do
	IFS='|' read -r NANO MEM SHARES BLKIO OOM PARENT < <(docker inspect -f '{{.HostConfig.NanoCpus}}|{{.HostConfig.Memory}}|{{.HostConfig.CpuShares}}|{{.HostConfig.BlkioWeight}}|{{.HostConfig.OomScoreAdj}}|{{.HostConfig.CgroupParent}}' "$box")
	MAX_NANO=$(awk -v b="$BUDGET_CPUS" 'BEGIN { printf "%.0f", b * 1e9 }')
	if [ "$NANO" -gt 0 ] && [ "$NANO" -le "$MAX_NANO" ]; then pass "$box NanoCpus $NANO <= $MAX_NANO"; else fail "$box NanoCpus is $NANO, expected 1..$MAX_NANO"; fi
	if [ "$MEM" -gt 0 ] && [ "$MEM" -le $((BUDGET_MB * 1024 * 1024)) ]; then pass "$box memory limit $((MEM / 1024 / 1024)) MB"; else fail "$box memory limit is $MEM, expected 1..$((BUDGET_MB * 1024 * 1024))"; fi
	check "$box CpuShares" "$SHARES" 512
	check "$box BlkioWeight" "$BLKIO" 300
	check "$box OomScoreAdj" "$OOM" 500
	if [ "$SLICE_EXPECTED" = 1 ]; then check "$box CgroupParent" "$PARENT" yard.slice; fi
done

# --- the runner ----------------------------------------------------------------------------------------------------
RUNNER=$(docker ps --format '{{.Names}} {{.Image}}' | awk '$2 ~ /yard-runner/ { print $1; exit }')
if [ -n "$RUNNER" ]; then
	IFS='|' read -r SHARES BLKIO OOM < <(docker inspect -f '{{.HostConfig.CpuShares}}|{{.HostConfig.BlkioWeight}}|{{.HostConfig.OomScoreAdj}}' "$RUNNER")
	check "runner container CpuShares" "$SHARES" 2048
	check "runner container BlkioWeight" "$BLKIO" 1000
	check "runner container OomScoreAdj" "$OOM" -500
elif systemctl cat yard-runner > /dev/null 2>&1; then
	UNIT=$(systemctl cat yard-runner)
	grep -q '^CPUWeight=200' <<< "$UNIT" && pass "yard-runner.service CPUWeight=200" || fail "yard-runner.service has no CPUWeight=200"
	grep -q '^IOWeight=200' <<< "$UNIT" && pass "yard-runner.service IOWeight=200" || fail "yard-runner.service has no IOWeight=200"
else
	skip "runner: neither a yard-runner container nor a yard-runner service found"
fi

# --- under load ----------------------------------------------------------------------------------------------------
if [ "$LOAD" = 1 ]; then
	IMAGE=$(docker inspect -f '{{.Config.Image}}' "$(head -n1 <<< "$BOXES")" 2> /dev/null || echo yard-box:latest)
	CLEANUP=()
	trap 'docker rm -f "${CLEANUP[@]}" > /dev/null 2>&1' EXIT
	if [ -z "$URL" ]; then
		docker run -d --name yard-verify-web -p 127.0.0.1:18080:80 nginx:alpine > /dev/null && CLEANUP+=(yard-verify-web)
		URL=http://127.0.0.1:18080/
		sleep 2
	fi
	p95() { for _ in $(seq 200); do curl -s -o /dev/null -w '%{time_total}\n' "$URL"; done | sort -n | awk '{ a[NR] = $1 } END { print a[int(NR * 0.95)] }'; }
	IDLE=$(p95)
	echo "service outside Yard ($URL): idle p95 ${IDLE}s"

	# Three containers like boxes (same priority, same parent, same per-box cap), each spinning every core.
	PARENT_ARGS=(); [ "$SLICE_EXPECTED" = 1 ] && PARENT_ARGS=(--cgroup-parent yard.slice)
	for i in 1 2 3; do
		docker run -d --name "yard-verify-load-$i" --cpus "$BUDGET_CPUS" --cpu-shares 512 --blkio-weight 300 --oom-score-adj 500 "${PARENT_ARGS[@]}" \
			--entrypoint sh "$IMAGE" -c "for c in \$(seq $NCPU); do (while :; do :; done) & done; wait" > /dev/null && CLEANUP+=("yard-verify-load-$i")
	done
	sleep 3

	if [ "$SLICE_EXPECTED" = 1 ] && [ -f /sys/fs/cgroup/yard.slice/cpu.stat ]; then
		U0=$(awk '/^usage_usec/ { print $2 }' /sys/fs/cgroup/yard.slice/cpu.stat)
	fi
	T0=$(date +%s%N)
	LOADED=$(p95)
	E0=$(date +%s%N); docker exec "$(head -n1 <<< "$BOXES")" true; EXEC_S=$(awk -v n="$(($(date +%s%N) - E0))" 'BEGIN { printf "%.2f", n / 1e9 }')
	sleep "$SECONDS_LOAD"
	if [ -n "${U0:-}" ]; then
		U1=$(awk '/^usage_usec/ { print $2 }' /sys/fs/cgroup/yard.slice/cpu.stat)
		T1=$(date +%s%N)
		USED=$(awk -v u="$((U1 - U0))" -v t="$(((T1 - T0) / 1000))" 'BEGIN { printf "%.0f", u / t * 100 }')
		LIMIT=$(awk -v b="$BUDGET_CPUS" 'BEGIN { printf "%.0f", b * 100 }')
		# 5% of one core of slack for the kernel's accounting period.
		if [ "$USED" -le $((LIMIT + 5)) ]; then pass "yard.slice used ${USED}% CPU under load, budget ${LIMIT}%"; else fail "yard.slice used ${USED}% CPU under load, budget ${LIMIT}%"; fi
	else
		skip "yard.slice CPU under load: no yard.slice cgroup"
	fi
	echo "service outside Yard: p95 under load ${LOADED}s"
	if awk -v l="$LOADED" -v i="$IDLE" 'BEGIN { exit !(l <= 2 * i || l < 0.005) }'; then pass "p95 under load is within 2x of idle"; else fail "p95 under load ${LOADED}s is more than 2x idle ${IDLE}s"; fi
	if awk -v s="$EXEC_S" 'BEGIN { exit !(s < 2) }'; then pass "a box still answers docker exec under load (${EXEC_S}s)"; else fail "docker exec into a box took ${EXEC_S}s under load"; fi
	if [ -n "$RUNNER" ]; then
		RECENT=$(docker logs --since "$((SECONDS_LOAD + 10))s" "$RUNNER" 2>&1 | grep -c '"link_closed"\|"link_silent"' || true)
		[ "$RECENT" = 0 ] && pass "the runner kept its link during the load" || fail "the runner logged $RECENT link drops during the load"
	fi
fi

exit "$FAILED"
