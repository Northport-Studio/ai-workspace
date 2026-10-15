#!/bin/sh
# GIT_ASKPASS helper. Git calls it once for the username and once for the
# password; the token arrives in the environment of that one git command and
# is never written to disk.
#
# Git names the remote in its prompt: "Username for 'https://github.com': ",
# "Password for 'https://x-access-token@github.com': ". The token goes only to
# YARD_GIT_HOST over https. A remote the box rewrote (an insteadOf, a pushurl,
# a new origin) to any other host gets an empty answer.
url=$(printf '%s' "$1" | sed -n "s/^[A-Za-z]* for '\(.*\)': *$/\1/p")
rest=${url#https://}
host=${rest%%/*}
host=${host##*@}
if [ -z "$YARD_GIT_HOST" ] || [ "$rest" = "$url" ] || [ "$host" != "$YARD_GIT_HOST" ]; then
	exit 1
fi
case "$1" in
	Username*)
		if [ -n "$YARD_GIT_USERNAME" ]; then
			printf '%s\n' "$YARD_GIT_USERNAME"
		else
			printf '%s\n' "x-access-token"
		fi
		;;
	*)
		printf '%s\n' "$YARD_GIT_TOKEN"
		;;
esac
