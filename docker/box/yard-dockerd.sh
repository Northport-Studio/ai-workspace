#!/bin/sh
# Starts dockerd in a workspace's Docker sidecar (docker/box/Dockerfile.docker). It listens only on the socket in the
# directory shared with the workspace's boxes, owned by the workspace's group (`YARD_SOCKET_GID`) with mode 0660, so
# the workspace's own user reaches it and nobody else does. Never on TCP.
set -eu
sock_dir=/run/yard/docker
gid="${YARD_SOCKET_GID:?the workspace group id}"
mkdir -p "$sock_dir"
# A group by that id, so dockerd can hand the socket to it.
getent group "$gid" >/dev/null 2>&1 || groupadd -g "$gid" yard-workspace
chgrp "$gid" "$sock_dir"
chmod 0750 "$sock_dir"
rm -f "$sock_dir/docker.sock"
exec dockerd --host "unix://$sock_dir/docker.sock" --group "$gid" --pidfile /run/dockerd.pid
