#!/bin/sh
# GIT_ASKPASS helper. Git calls it once for the username and once for the
# password; the token arrives in the environment of that one git command and
# is never written to disk.
#
# Git names the remote in its prompt: "Username for 'https://github.com': ",
# "Password for 'https://x-access-token@github.com': ". The token goes only to
# YARD_GIT_HOST over https, and only when the prompt names exactly
# https://<host> or https://<username>@<host>: no path, no port the host does
# not have, no other user, nothing percent-encoded. A remote the box rewrote
# (an insteadOf, a pushurl, a new origin, a username that decodes to
# "github.com/") gets an empty answer.
host=$YARD_GIT_HOST
user=${YARD_GIT_USERNAME:-x-access-token}
case "$host" in
	"" | *[!A-Za-z0-9.:-]*) exit 1 ;;
esac
case "$user" in
	"" | *[!A-Za-z0-9._-]*) exit 1 ;;
esac
url=$(printf '%s' "$1" | sed -n "s/^\(Username\|Password\) for '\(.*\)': *$/\2/p")
case "$url" in
	"https://$host" | "https://$user@$host") ;;
	*) exit 1 ;;
esac
case "$1" in
	Username*)
		printf '%s\n' "$user"
		;;
	*)
		printf '%s\n' "$YARD_GIT_TOKEN"
		;;
esac
