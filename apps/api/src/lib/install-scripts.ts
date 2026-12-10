/**
 * The public install scripts (`GET /install.sh`, `GET /install.ps1`). They
 * only install: download the newest `yard` build from this API, verify its
 * checksum, put it in place, and end with "Next: yard server connect" (a code
 * confirmed in the browser; docs/runner.md → Install). They ask for no token
 * and no account. The API URL is baked in. `--token` / `YARD_TOKEN` still hand
 * over to `yard server up` (older Runners pages and scripts), undocumented.
 */

const safeUrl = (url: string) => url.replace(/[^A-Za-z0-9:/._-]/g, "");

/** The official Yard: `yard server connect` needs no --server for it. */
const OFFICIAL_API = "https://api.useyard.app";
/** The API deploy/runner-compose.yml (the repository's copy of `runnerCompose()`) defaults to. */
export const REPO_COMPOSE_API = OFFICIAL_API;

export function installSh(apiUrl: string): string {
	const api = safeUrl(apiUrl.replace(/\/$/, ""));
	return `#!/bin/sh
# Yard CLI installer for macOS and Linux. It installs "yard" and nothing else: no token, no account.
#
#   curl -fsSL ${api}/install.sh | sh
#
# Then connect the machine: yard server connect (it shows a code; confirm it in the browser, and choose what this machine may
# do: use Yard from its terminal, and run workspaces if you want).
#
# Options:
#   --server <url>    another Yard than the one this script came from (or YARD_SERVER)
#   --dir <path>      where to put the executable (default: /usr/local/bin as root, ~/.yard/bin otherwise)
#   --data-dir <path> where a runner here keeps its data (or YARD_DATA_DIR); passed on to "yard server connect"
#   --yes             add the folder to PATH in the shell's profile without asking
#
# The executable's folder is added to PATH in the shell's profile when you say yes (Enter), or with --yes; another
# yard that comes first on PATH is named, with how to remove it. Run it again to update yard.
set -eu

API="\${YARD_SERVER:-${api}}"
TOKEN="\${YARD_TOKEN:-}"
DIR=""
DATA_DIR="\${YARD_DATA_DIR:-}"
SERVICE=1
EXTRA=""
while [ $# -gt 0 ]; do
	case "$1" in
		--token) TOKEN="$2"; shift 2 ;;
		--server) API="$2"; shift 2 ;;
		--dir) DIR="$2"; shift 2 ;;
		--data-dir) DATA_DIR="$2"; shift 2 ;;
		--no-service) SERVICE=0; shift ;;
		--mode) case "$2" in docker|direct) EXTRA="$EXTRA --mode $2" ;; *) echo "unknown mode: $2 (docker or direct)" >&2; exit 1 ;; esac; shift 2 ;;
		--yes) EXTRA="$EXTRA --yes"; shift ;;
		--install-docker) EXTRA="$EXTRA --install-docker"; shift ;;
		--no-install-docker) EXTRA="$EXTRA --no-install-docker"; shift ;;
		--replace) EXTRA="$EXTRA --replace"; shift ;;
		--wait) case "$2" in *[!0-9]*|"") echo "--wait takes a number of seconds" >&2; exit 1 ;; *) EXTRA="$EXTRA --wait $2" ;; esac; shift 2 ;;
		--insecure) EXTRA="$EXTRA --insecure"; shift ;;
		*) echo "unknown option: $1" >&2; exit 1 ;;
	esac
done
API="\${API%/}"
# A bare host, as people type it: the server is https.
case "$API" in http://*|https://*) ;; *) API="https://$API" ;; esac

case "$(uname -s)" in
	Darwin) OS=darwin ;;
	Linux) OS=linux ;;
	MINGW*|MSYS*|CYGWIN*)
		# Git Bash, MSYS2 or Cygwin on Windows: yard installs there with PowerShell, which this hands over to.
		PS_CMD="irm $API/install.ps1 | iex"
		if command -v powershell.exe >/dev/null 2>&1; then
			echo "This is Windows ($(uname -s)): handing over to PowerShell's installer ($PS_CMD)"
			YARD_TOKEN="$TOKEN" YARD_SERVER="$API" YARD_DATA_DIR="$DATA_DIR" exec powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$PS_CMD"
		fi
		echo "This is Windows ($(uname -s)), where yard installs with PowerShell, and powershell.exe was not found here." >&2
		echo "Open PowerShell and run:" >&2
		if [ -n "$TOKEN" ]; then echo '  $env:YARD_TOKEN = "<token>"; '"$PS_CMD" >&2; else echo "  $PS_CMD" >&2; fi
		exit 1 ;;
	*) echo "unsupported operating system: $(uname -s) (yard runs on macOS, Linux and Windows)" >&2; exit 1 ;;
esac
case "$(uname -m)" in
	x86_64|amd64) ARCH=x64 ;;
	arm64|aarch64) ARCH=arm64 ;;
	*) echo "unsupported CPU: $(uname -m)" >&2; exit 1 ;;
esac
for tool in curl tar; do
	command -v "$tool" >/dev/null 2>&1 || { echo "$tool is required" >&2; exit 1; }
done
if [ -z "$DIR" ]; then
	if [ "$(id -u)" -eq 0 ]; then DIR=/usr/local/bin; else DIR="$HOME/.yard/bin"; fi
fi

FILE="yard-$OS-$ARCH.tar.gz"
URL="$API/v1/runner/releases/latest/$FILE"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# The version, for the first line only: a build without it installs the same.
VERSION="$(curl -fsSL "$API/v1/runner/releases" 2>/dev/null | grep -o '"version":"[^"]*"' | head -n 1 | cut -d'"' -f4 || true)"
# Braces around every variable that touches text: bash 3.2 (macOS's sh) in a non-UTF-8 locale reads a byte of "…" as
# part of the name ("ARCH?: unbound variable").
echo "Downloading yard\${VERSION:+ $VERSION} for \${OS}-\${ARCH}…"
curl -fsSL "$URL" -o "$TMP/$FILE"
EXPECTED="$(curl -fsSL "$URL.sha256" 2>/dev/null | cut -d' ' -f1 || true)"
if [ -n "$EXPECTED" ]; then
	if command -v sha256sum >/dev/null 2>&1; then ACTUAL="$(sha256sum "$TMP/$FILE" | cut -d' ' -f1)"; else ACTUAL="$(shasum -a 256 "$TMP/$FILE" | cut -d' ' -f1)"; fi
	if [ "$ACTUAL" != "$EXPECTED" ]; then echo "checksum mismatch for $FILE" >&2; exit 1; fi
fi
tar -xzf "$TMP/$FILE" -C "$TMP"
mkdir -p "$DIR"
cp "$TMP/yard" "$DIR/yard.new"
chmod 755 "$DIR/yard.new"
mv -f "$DIR/yard.new" "$DIR/yard"
# The old name keeps working for scripts and services made before the CLI was called yard.
ln -sf yard "$DIR/yard-runner"
# Its stderr is silenced: an older build prints a PATH notice there, and this script says that once, below.
"$DIR/yard" version >/dev/null 2>&1 || { echo "the downloaded yard does not run on this machine" >&2; exit 1; }
BIN="$(cd "$DIR" && pwd)"
tilde() { case "$1" in "$HOME"/*) printf '~%s' "\${1#"$HOME"}" ;; *) printf '%s' "$1" ;; esac; }
echo "Installed $(tilde "$BIN")/yard"

# A person can be asked: a terminal, also behind "curl … | sh" (stdin is the pipe, /dev/tty is still there).
can_ask() { [ -t 1 ] && { : </dev/tty; } 2>/dev/null; }

# Not on PATH: offer to add it to the shell's profile (Enter is yes; --yes does it without asking), else say how.
case ":$PATH:" in
	*":$BIN:"*) ;;
	*)
		LINE="export PATH=\\"$BIN:\\$PATH\\""
		case "\${SHELL:-}" in
			*/fish) PROFILE=""; LINE="fish_add_path \\"$BIN\\"" ;;
			*/zsh) PROFILE="$HOME/.zshrc" ;;
			*/bash) if [ "$OS" = darwin ]; then PROFILE="$HOME/.bash_profile"; else PROFILE="$HOME/.bashrc"; fi ;;
			*) PROFILE="$HOME/.profile" ;;
		esac
		ADD=0
		if [ -n "$PROFILE" ]; then
			case " $EXTRA " in
				*" --yes "*) ADD=1 ;;
				*)
					if can_ask; then
						printf 'Add %s to PATH in %s? (Enter for yes, n for no): ' "$(tilde "$BIN")" "$(tilde "$PROFILE")"
						read -r ANSWER </dev/tty || ANSWER=n
						case "$ANSWER" in ""|y|Y|yes|YES) ADD=1 ;; esac
					fi
					;;
			esac
		fi
		if [ "$ADD" -eq 1 ]; then
			# Once: a line that is there already is not added again.
			grep -qsF "$LINE" "$PROFILE" || printf '\\n# yard\\n%s\\n' "$LINE" >> "$PROFILE"
			echo "Added to $(tilde "$PROFILE"). New shells find yard; in this one run: $LINE"
		else
			# No apostrophe inside a \${...} word: bash 3.2 (macOS's sh) reads it as an opening quote ("unexpected EOF").
			if [ -n "$PROFILE" ]; then WHERE="$(tilde "$PROFILE")"; else WHERE="your shell config"; fi
			echo "$(tilde "$BIN") is not on your PATH. Add this line to $WHERE, and run it here to use yard in this terminal:"
			echo "  $LINE"
		fi
		;;
esac

# Another yard the shell finds before this one (an older install in /usr/local/bin, say): one warning, with the rm.
WARNING="$("$DIR/yard" version --json 2>/dev/null | grep -o '"warning":"[^"]*"' | cut -d'"' -f4 || true)"
if [ -n "$WARNING" ]; then echo "! $WARNING"; fi
# The setup below runs this yard, whatever the shell finds.
PATH="$BIN:$PATH"
export PATH

if [ -z "$TOKEN" ]; then
	SERVER_FLAG=""
	if [ "$API" != "${OFFICIAL_API}" ]; then SERVER_FLAG=" --server $API"; fi
	echo "Next: yard server connect$SERVER_FLAG\${DATA_DIR:+ --data-dir $DATA_DIR}   (shows a code: confirm it in the browser where you use Yard)"
	exit 0
fi
if [ "$SERVICE" -eq 1 ]; then EXTRA="--service $EXTRA"; else EXTRA="--no-service $EXTRA"; fi
# Handed over: the setup's exit code is this script's, so a failed setup fails "curl … | sh" visibly. The setup does
# not repeat the PATH notice or the warning above.
YARD_INSTALLER=1
export YARD_INSTALLER
if [ -n "$DATA_DIR" ]; then
	exec "$DIR/yard" server up --server "$API" --token "$TOKEN" --data-dir "$DATA_DIR" $EXTRA
fi
exec "$DIR/yard" server up --server "$API" --token "$TOKEN" $EXTRA
`;
}

export function installPs1(apiUrl: string): string {
	const api = safeUrl(apiUrl.replace(/\/$/, ""));
	return `# Yard CLI installer for Windows. It installs yard.exe and nothing else: no token, no account.
#
#   irm ${api}/install.ps1 | iex
#
# Then connect the machine: yard server connect (it shows a code; confirm it in the browser, and choose what this machine may
# do: use Yard from its terminal, and run workspaces if you want; boxes are Linux containers under Docker Desktop,
# experimental on Windows).
#
# Variables: YARD_SERVER (another Yard), YARD_DIR (install directory), YARD_DATA_DIR (a runner's data directory, passed
# on to yard server connect). The install directory is added to the user Path; the line that adds it to the running session
# is printed.
#
# Run again, it updates yard.exe in place and restarts the runner's scheduled task: the way to update a runner that
# cannot update itself (Windows builds before 0.50.2 take themselves for a checkout).
$ErrorActionPreference = "Stop"
$Api = if ($env:YARD_SERVER) { $env:YARD_SERVER.TrimEnd("/") } else { "${api}" }
if ($Api -notmatch "^https?://") { $Api = "https://$Api" }
$Token = $env:YARD_TOKEN
$DataDir = $env:YARD_DATA_DIR
$Dir = if ($env:YARD_DIR) { $env:YARD_DIR } else { Join-Path $env:LOCALAPPDATA "Yard\\bin" }
$Arch = if ([System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture -eq "Arm64") { "arm64" } else { "x64" }
if ($Arch -ne "x64") { throw "only x64 Windows builds exist today" }

$File = "yard-windows-$Arch.zip"
$Url = "$Api/v1/runner/releases/latest/$File"
$Tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("yard-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $Tmp | Out-Null
try {
	Write-Host "Downloading yard for windows-$Arch…"
	Invoke-WebRequest -Uri $Url -OutFile (Join-Path $Tmp $File) -UseBasicParsing
	$Expected = $null
	try { $Expected = ((Invoke-RestMethod -Uri "$Url.sha256" -UseBasicParsing) -split " ")[0] } catch {}
	if ($Expected) {
		$Actual = (Get-FileHash (Join-Path $Tmp $File) -Algorithm SHA256).Hash.ToLower()
		if ($Actual -ne $Expected.ToLower()) { throw "checksum mismatch for $File" }
	}
	Expand-Archive -Path (Join-Path $Tmp $File) -DestinationPath $Tmp -Force
	New-Item -ItemType Directory -Path $Dir -Force | Out-Null
	$Target = Join-Path $Dir "yard.exe"
	# A running yard.exe cannot be overwritten, but it can be renamed: move it aside first. Earlier copies set aside
	# are removed when nothing runs them any more.
	Get-ChildItem -Path $Dir -Filter "yard.exe.old*" -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
	$Updating = Test-Path $Target
	if ($Updating) { Rename-Item -Path $Target -NewName ("yard.exe.old-" + [guid]::NewGuid().ToString("N").Substring(0, 8)) -Force }
	Copy-Item (Join-Path $Tmp "yard.exe") $Target -Force
} finally {
	Remove-Item $Tmp -Recurse -Force -ErrorAction SilentlyContinue
}
$Exe = Join-Path $Dir "yard.exe"
$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
if (-not ($UserPath -split ";" | Where-Object { $_ -eq $Dir })) {
	[Environment]::SetEnvironmentVariable("Path", "$UserPath;$Dir", "User")
}
$null = & $Exe version 2>$null
Write-Host "Installed $Exe"
# The user Path set above only reaches terminals opened from now on; the running one needs the line below.
if (-not ($env:Path -split ";" | Where-Object { $_ -eq $Dir })) {
	Write-Host "$Dir is on your Path in new terminals. To use yard in this one, run:"
	Write-Host ('  $env:Path += ";' + $Dir + '"')
}
$DataDirArgs = if ($DataDir) { @("--data-dir", $DataDir) } else { @() }
if (-not $Token) {
	# An update: the runners' scheduled tasks (\\Yard\\…) start the new yard.exe once the old one has stopped.
	$Tasks = @(Get-ScheduledTask -TaskPath "\\Yard\\" -ErrorAction SilentlyContinue)
	if ($Updating -and $Tasks.Count -gt 0) {
		Write-Host "Restarting the runner on the new build…"
		foreach ($Task in $Tasks) { Stop-ScheduledTask -InputObject $Task -ErrorAction SilentlyContinue }
		# Ending the task ends its launcher, not always the runner it started: stop those too.
		Get-Process -Name yard -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($Dir, [System.StringComparison]::OrdinalIgnoreCase) } | Stop-Process -Force -ErrorAction SilentlyContinue
		foreach ($Task in $Tasks) { Start-ScheduledTask -InputObject $Task }
		Write-Host "Restarted: $(($Tasks | ForEach-Object { $_.TaskName }) -join ', '). Check it with: yard server service status"
		return
	}
	if ($Updating) {
		Write-Host "Updated. Restart Yard to use it (stop the running one, then: yard server start)"
		return
	}
	$ServerArgs = if ($Api -ne "${OFFICIAL_API}") { " --server $Api" } else { "" }
	$DataDirText = if ($DataDir) { " --data-dir $DataDir" } else { "" }
	Write-Host "Next: yard server connect$ServerArgs$DataDirText   (shows a code: confirm it in the browser where you use Yard)"
	return
}
& $Exe server up --server $Api --token $Token @DataDirArgs
`;
}

/**
 * The version of `runner-compose.yml`. Bump it by hand whenever the file below changes in a way a running deployment
 * should pick up: the file sets it as RUNNER_COMPOSE_VERSION, the runner reports it, and the Runners page tells the
 * person to redeploy the file when theirs is older than this. Files from before it was versioned count as 1.
 * 4: the service (still `yard-runner`) takes `connect` and other runner commands, and needs no token.
 * 5: the server is YARD_SERVER, as everywhere else; RUNNER_API_URL, set by the older files' deployments, is its fallback.
 */
export const RUNNER_COMPOSE_VERSION = 6;

/**
 * `GET /runner-compose.yml`: the runner as one container, for hosts that deploy a compose file (Coolify, Portainer,
 * plain `docker compose`). This function is the file's only source: deploy/runner-compose.yml in the repository is its
 * output for the official API (`REPO_COMPOSE_API`), kept for deployments that point at that path, and `bun run check:env`
 * fails when the two differ (scripts/release/env.ts). It needs no token: `docker compose run --rm yard-runner connect` prints a code to confirm in the
 * browser (so does the first start without one, in the log), and the runner keeps what it gets in /var/lib/yard.
 * RUNNER_TOKEN still works for deployments made with one. RUNNER_DATA_DIR is only for a further runner on the same
 * server, and must stay inside the one folder mounted, /var/lib/yard.
 *
 * The container is a plain Debian image that fetches the Docker CLI and the newest runner build from this API when it
 * starts, so there is no image to publish or keep in step, and restarting it is how it updates.
 */
export function runnerCompose(apiUrl: string): string {
	const api = safeUrl(apiUrl.replace(/\/$/, ""));
	return `# Yard runner as a container (Coolify, Portainer, or plain docker compose).
#
# Connect it once, with a code confirmed in the browser (no token to copy), then start it:
#   docker compose -f runner-compose.yml run --rm yard-runner connect
#   docker compose -f runner-compose.yml up -d
# On a host without a terminal (Coolify, Portainer), just deploy it: the first start prints the code in the log.
#
# Optional settings, where you deploy it:
#   YARD_SERVER      the Yard to connect to (default: ${api}; RUNNER_API_URL, its older name, still works)
#   RUNNER_DATA_DIR  leave it unset for the first runner on a server
#                    (it then uses /var/lib/yard). If set, it must be /var/lib/yard
#                    or a folder inside it, e.g. /var/lib/yard/runner-2: only
#                    /var/lib/yard is mounted, and anything else (e.g. /var/lib/yard-2)
#                    breaks every workspace on this runner.
#
# Other runner commands run the same way: docker compose -f runner-compose.yml run --rm yard-runner status
#
# Workspaces still run one container each: the runner starts them as
# siblings through the host's Docker socket, which is why the socket is
# mounted here (into the runner only, never into a workspace container).
# Workspace files live in RUNNER_DATA_DIR on the host, under /var/lib/yard. That
# path has to be the same inside and outside this container, because the
# workspace containers mount it by its host path. For a Linux host with Docker Engine.

#
# More than one runner on this server: each one needs
#   - its own connection (connect it as above),
#   - its own deployment: another Coolify / Portainer resource, or with plain
#     compose its own project name: docker compose -p yard-runner-2 -f runner-compose.yml up -d
#     (without -p, "up" in the same folder replaces the first runner's container),
#   - its own RUNNER_DATA_DIR inside /var/lib/yard, e.g. /var/lib/yard/runner-2,
#     never a sibling such as /var/lib/yard-2.
# Nothing else in this file changes: every runner keeps the same volumes.
services:
  yard-runner:
    image: buildpack-deps:bookworm-curl
    restart: unless-stopped
    # When the server runs out of memory, the kernel ends a build or a test in a workspace container first, not the
    # runner: the runner going down cuts off every agent at work on it. Workspace containers get +500.
    oom_score_adj: -500
    environment:
      # A deployment of an older file set RUNNER_API_URL: it still counts when YARD_SERVER is not set.
      YARD_SERVER: \${YARD_SERVER:-\${RUNNER_API_URL:-${api}}}
      # Only for deployments made with a token: a runner connected with a code keeps its token in /var/lib/yard.
      RUNNER_TOKEN: \${RUNNER_TOKEN:-}
      # Optional: unset means /var/lib/yard. Must be /var/lib/yard or a folder inside it
      # (e.g. /var/lib/yard/runner-2 for a second runner): only /var/lib/yard is mounted below.
      RUNNER_DATA_DIR: \${RUNNER_DATA_DIR:-/var/lib/yard}
      RUNNER_MODE: docker
      # Workspace files are owned by per-workspace numeric ids; no accounts are created on the host.
      RUNNER_POSIX_MODE: numeric
      # Installs a newer runner build by itself, between jobs. Restarting the container also fetches the newest one.
      RUNNER_AUTO_UPDATE: "1"
      # The version of this file. Yard shows "New compose file" on the Runners page once a newer one is out: redeploy
      # with the newest runner-compose.yml then. Leave it as it is.
      RUNNER_COMPOSE_VERSION: "${RUNNER_COMPOSE_VERSION}"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      # The same for every runner on this server: same path on both sides, and fixed (Coolify refuses a variable here).
      - /var/lib/yard:/var/lib/yard
      # The host's machine id, so the runner stays pinned to this machine when its container is recreated.
      - /etc/machine-id:/etc/machine-id:ro
    # The words after the service name ("run --rm yard-runner connect") arrive as "$$@"; none means "up".
    entrypoint:
      - /bin/sh
      - -c
      - |
        set -e
        # The Docker CLI and its build plugin; the daemon is the host's, through the socket.
        if ! command -v docker >/dev/null 2>&1; then
          case "$$(uname -m)" in x86_64) ARCH=amd64 ;; *) ARCH=arm64 ;; esac
          curl -fsSL "https://download.docker.com/linux/static/stable/$$(uname -m)/docker-27.5.1.tgz" | tar -xz -C /usr/local/bin --strip-components=1 docker/docker
          mkdir -p /usr/local/lib/docker/cli-plugins
          curl -fsSL "https://github.com/docker/buildx/releases/download/v0.19.3/buildx-v0.19.3.linux-$$ARCH" -o /usr/local/lib/docker/cli-plugins/docker-buildx
          chmod 755 /usr/local/lib/docker/cli-plugins/docker-buildx
        fi
        curl -fsSL "$$YARD_SERVER/install.sh" | sh -s -- --dir /usr/local/bin
        # Runners only, no CLI key: nothing in this container would use one. Kept in /var/lib/yard, started by "up".
        CONNECT="yard server connect --runner-only --no-start --no-browser"
        case "$\${1:-up}" in
          connect) shift; exec $$CONNECT "$$@" ;;
          up)
            if [ -z "$\${RUNNER_TOKEN:-}" ] && ! yard server status 2>/dev/null | grep -q '"enrolled": true'; then $$CONNECT; fi
            exec yard server up ;;
          *) exec yard server "$$@" ;;
        esac
      - runner
    command: ["up"]
`;
}

/**
 * The install one-liners (no token: they only install; the machine connects with `yard server connect`), and what a compose
 * deployment needs. `token`: a Runners page's registration token, for the compose variables only.
 */
export function installCommands(apiUrl: string, token?: string): { sh: string; ps1: string; composeUrl: string; composeEnv: string } {
	const api = apiUrl.replace(/\/$/, "");
	return {
		sh: `curl -fsSL ${api}/install.sh | sh`,
		ps1: `irm ${api}/install.ps1 | iex`,
		composeUrl: `${api}/runner-compose.yml`,
		composeEnv: token ? `YARD_SERVER=${api}\nRUNNER_TOKEN=${token}` : `YARD_SERVER=${api}`,
	};
}
