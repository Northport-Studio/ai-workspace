#!/usr/bin/env bash
# Installs a Yard runner on this machine as a systemd service.
#
#   sudo ./deploy/install-runner.sh --api https://api.example.com --token <token>
#
# Run it from a checkout of this repository. It needs Docker and root.
set -euo pipefail

API=""
TOKEN=""
PREFIX=/opt/yard-runner
while [ $# -gt 0 ]; do
	case "$1" in
		--api) API="$2"; shift 2 ;;
		--token) TOKEN="$2"; shift 2 ;;
		--prefix) PREFIX="$2"; shift 2 ;;
		*) echo "unknown option: $1" >&2; exit 1 ;;
	esac
done

if [ "$(id -u)" -ne 0 ]; then echo "run as root (sudo)" >&2; exit 1; fi
if [ -z "$API" ] || [ -z "$TOKEN" ]; then echo "usage: $0 --api <url> --token <token>" >&2; exit 1; fi
command -v docker >/dev/null || { echo "Docker is required: https://docs.docker.com/engine/install/" >&2; exit 1; }
for tool in useradd groupadd getent; do
	command -v "$tool" >/dev/null || { echo "$tool is required (Debian/Ubuntu: apt install passwd libc-bin)" >&2; exit 1; }
done

if ! command -v bun >/dev/null && [ ! -x /usr/local/bin/bun ]; then
	echo "Installing bun…"
	curl -fsSL https://bun.sh/install | BUN_INSTALL=/usr/local bash
fi
BUN="$(command -v bun || echo /usr/local/bin/bun)"

REPO="$(cd "$(dirname "$0")/.." && pwd)"
echo "Copying the runner to $PREFIX…"
mkdir -p "$PREFIX"
cp -a "$REPO/package.json" "$REPO/bun.lock" "$REPO/tsconfig.base.json" "$PREFIX/"
mkdir -p "$PREFIX/apps" "$PREFIX/packages" "$PREFIX/docker"
cp -a "$REPO/apps/runner" "$PREFIX/apps/"
mkdir -p "$PREFIX/apps/api" "$PREFIX/apps/web"
cp -a "$REPO/apps/api/package.json" "$PREFIX/apps/api/"
cp -a "$REPO/apps/web/package.json" "$PREFIX/apps/web/"
cp -a "$REPO/packages/shared" "$PREFIX/packages/"
cp -a "$REPO/docker/box" "$PREFIX/docker/"
(cd "$PREFIX" && "$BUN" install --frozen-lockfile --production)

echo "Building the box image (this takes a few minutes the first time)…"
docker build -t yard-box:latest "$PREFIX/docker/box"

# With an NVIDIA GPU that Docker can hand to containers, boxes use the GPU image.
BOX_IMAGE=yard-box:latest
if command -v nvidia-smi >/dev/null && docker info --format '{{json .Runtimes}}' 2>/dev/null | grep -q nvidia; then
	echo "GPU found: building the GPU box image…"
	docker build -t yard-box:gpu -f "$PREFIX/docker/box/Dockerfile.gpu" "$PREFIX/docker/box"
	BOX_IMAGE=yard-box:gpu
fi

# With Sysbox, workspaces can turn on "Docker inside containers": each gets a Docker sidecar from this image.
if docker info --format '{{json .Runtimes}}' 2>/dev/null | grep -q sysbox-runc; then
	echo "Sysbox found: building the Docker sidecar image…"
	docker build -t yard-docker:latest -f "$PREFIX/docker/box/Dockerfile.docker" "$PREFIX/docker/box"
fi

mkdir -p /var/lib/yard
echo "Enrolling…"
RUNNER_DATA_DIR=/var/lib/yard RUNNER_POSIX_MODE=host "$BUN" "$PREFIX/apps/runner/src/cli.ts" enroll --api "$API" --token "$TOKEN"

sed "s#/usr/local/bin/bun#$BUN#; s#/opt/yard-runner#$PREFIX#; s#RUNNER_BOX_IMAGE=yard-box:latest#RUNNER_BOX_IMAGE=$BOX_IMAGE#" "$REPO/deploy/yard-runner.service" > /etc/systemd/system/yard-runner.service
systemctl daemon-reload
systemctl enable --now yard-runner
echo "Done. Follow the logs with: journalctl -u yard-runner -f"
