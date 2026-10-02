#!/bin/sh
# GIT_ASKPASS helper. Git calls it once for the username and once for the
# password; the token arrives in the environment of that one git command and
# is never written to disk.
case "$1" in
	Username*)
		if [ -n "$HORUS_GIT_USERNAME" ]; then
			printf '%s\n' "$HORUS_GIT_USERNAME"
		else
			printf '%s\n' "x-access-token"
		fi
		;;
	*)
		printf '%s\n' "$HORUS_GIT_TOKEN"
		;;
esac
