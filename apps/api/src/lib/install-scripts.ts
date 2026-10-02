/**
 * The public install scripts (`GET /install.sh`, `GET /install.ps1`). They
 * download the newest runner build from this API, verify its checksum, put
 * it in place and hand over to `yard-runner up`, which does the rest
 * (Docker check, box image, enrolment, service). The API URL is baked in,
 * so the one-liner needs nothing but the token.
 */

const safeUrl = (url: string) => url.replace(/[^A-Za-z0-9:/._-]/g, "");

export function installSh(apiUrl: string): string {
	const api = safeUrl(apiUrl.replace(/\/$/, ""));
	return `#!/bin/sh
# Yard runner installer for macOS and Linux.
#
#   curl -fsSL ${api}/install.sh | sh -s -- --token <token>
#
# Options:
#   --token <token>   from Yard -> Runners -> Register runner (or YARD_TOKEN)
#   --api <url>       another API than the one this script came from
#   --dir <path>      where to put the executable (default: /usr/local/bin as root, ~/.yard/bin otherwise)
#   --no-service      run in the foreground instead of installing a launchd/systemd service
#   --insecure        allow a plain-http API URL
set -eu

API="\${YARD_API:-${api}}"
TOKEN="\${YARD_TOKEN:-}"
DIR=""
SERVICE=1
EXTRA=""
while [ $# -gt 0 ]; do
	case "$1" in
		--token) TOKEN="$2"; shift 2 ;;
		--api) API="$2"; shift 2 ;;
		--dir) DIR="$2"; shift 2 ;;
		--no-service) SERVICE=0; shift ;;
		--insecure) EXTRA="$EXTRA --insecure"; shift ;;
		*) echo "unknown option: $1" >&2; exit 1 ;;
	esac
done
API="\${API%/}"

case "$(uname -s)" in
	Darwin) OS=darwin ;;
	Linux) OS=linux ;;
	*) echo "unsupported operating system: $(uname -s)" >&2; exit 1 ;;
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

FILE="yard-runner-$OS-$ARCH.tar.gz"
URL="$API/v1/runner/releases/latest/$FILE"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "Downloading $URL"
curl -fsSL "$URL" -o "$TMP/$FILE"
EXPECTED="$(curl -fsSL "$URL.sha256" 2>/dev/null | cut -d' ' -f1 || true)"
if [ -n "$EXPECTED" ]; then
	if command -v sha256sum >/dev/null 2>&1; then ACTUAL="$(sha256sum "$TMP/$FILE" | cut -d' ' -f1)"; else ACTUAL="$(shasum -a 256 "$TMP/$FILE" | cut -d' ' -f1)"; fi
	if [ "$ACTUAL" != "$EXPECTED" ]; then echo "checksum mismatch for $FILE" >&2; exit 1; fi
fi
tar -xzf "$TMP/$FILE" -C "$TMP"
mkdir -p "$DIR"
cp "$TMP/yard-runner" "$DIR/yard-runner.new"
chmod 755 "$DIR/yard-runner.new"
mv -f "$DIR/yard-runner.new" "$DIR/yard-runner"
echo "Installed $DIR/yard-runner ($("$DIR/yard-runner" version))"

if [ -z "$TOKEN" ]; then
	echo "Next: $DIR/yard-runner up --api $API --token <token>   (the token is in Yard -> Runners -> Register runner)"
	exit 0
fi
if [ "$SERVICE" -eq 1 ]; then
	exec "$DIR/yard-runner" up --api "$API" --token "$TOKEN" --service $EXTRA
else
	exec "$DIR/yard-runner" up --api "$API" --token "$TOKEN" $EXTRA
fi
`;
}

export function installPs1(apiUrl: string): string {
	const api = safeUrl(apiUrl.replace(/\/$/, ""));
	return `# Yard runner installer for Windows (experimental: boxes are Linux containers under Docker Desktop).
#
#   $env:YARD_TOKEN = "<token>"; irm ${api}/install.ps1 | iex
#
# Variables: YARD_TOKEN (required to connect), YARD_API (another API), YARD_DIR (install directory).
$ErrorActionPreference = "Stop"
$Api = if ($env:YARD_API) { $env:YARD_API.TrimEnd("/") } else { "${api}" }
$Token = $env:YARD_TOKEN
$Dir = if ($env:YARD_DIR) { $env:YARD_DIR } else { Join-Path $env:LOCALAPPDATA "Yard\\bin" }
$Arch = if ([System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture -eq "Arm64") { "arm64" } else { "x64" }
if ($Arch -ne "x64") { throw "only x64 Windows builds exist today" }

$File = "yard-runner-windows-$Arch.zip"
$Url = "$Api/v1/runner/releases/latest/$File"
$Tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("yard-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $Tmp | Out-Null
try {
	Write-Host "Downloading $Url"
	Invoke-WebRequest -Uri $Url -OutFile (Join-Path $Tmp $File) -UseBasicParsing
	$Expected = $null
	try { $Expected = ((Invoke-RestMethod -Uri "$Url.sha256" -UseBasicParsing) -split " ")[0] } catch {}
	if ($Expected) {
		$Actual = (Get-FileHash (Join-Path $Tmp $File) -Algorithm SHA256).Hash.ToLower()
		if ($Actual -ne $Expected.ToLower()) { throw "checksum mismatch for $File" }
	}
	Expand-Archive -Path (Join-Path $Tmp $File) -DestinationPath $Tmp -Force
	New-Item -ItemType Directory -Path $Dir -Force | Out-Null
	Copy-Item (Join-Path $Tmp "yard-runner.exe") (Join-Path $Dir "yard-runner.exe") -Force
} finally {
	Remove-Item $Tmp -Recurse -Force -ErrorAction SilentlyContinue
}
$Exe = Join-Path $Dir "yard-runner.exe"
$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
if (-not ($UserPath -split ";" | Where-Object { $_ -eq $Dir })) {
	[Environment]::SetEnvironmentVariable("Path", "$UserPath;$Dir", "User")
}
Write-Host "Installed $Exe ($(& $Exe version))"
if (-not $Token) {
	Write-Host "Next: & \\"$Exe\\" up --api $Api --token <token>   (the token is in Yard -> Runners -> Register runner)"
	return
}
& $Exe up --api $Api --token $Token
`;
}

/** The one-liners shown next to a new runner's token. */
export function installCommands(apiUrl: string, token: string): { sh: string; ps1: string } {
	const api = apiUrl.replace(/\/$/, "");
	return {
		sh: `curl -fsSL ${api}/install.sh | sh -s -- --token ${token}`,
		ps1: `$env:YARD_TOKEN = "${token}"; irm ${api}/install.ps1 | iex`,
	};
}
