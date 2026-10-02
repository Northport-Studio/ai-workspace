#!/bin/sh
# Starts the box's virtual display if it is not already running and prints its
# name. Programs that open windows need it:
#
#   export DISPLAY=$(horus-display)
#   ./my-game &
#   horus-shot screen -o shot.png
#
# On a runner that shares the machine's own display, DISPLAY is already set
# and nothing is started.
set -eu
TARGET="${HORUS_DISPLAY:-:99}"
SCREEN="${HORUS_SCREEN:-1920x1080x24}"

if [ -n "${DISPLAY:-}" ] && [ "${DISPLAY}" != "$TARGET" ] && xdpyinfo -display "$DISPLAY" >/dev/null 2>&1; then
	echo "$DISPLAY"
	exit 0
fi

if ! xdpyinfo -display "$TARGET" >/dev/null 2>&1; then
	nohup Xvfb "$TARGET" -screen 0 "$SCREEN" -nolisten tcp >/tmp/horus-xvfb.log 2>&1 &
	i=0
	while ! xdpyinfo -display "$TARGET" >/dev/null 2>&1; do
		i=$((i + 1))
		if [ "$i" -gt 50 ]; then
			echo "horus-display: the virtual display did not start (see /tmp/horus-xvfb.log)" >&2
			exit 1
		fi
		sleep 0.1
	done
fi
echo "$TARGET"
