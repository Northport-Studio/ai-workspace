import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestApp, type TestApp } from "../testing/harness.ts";
import { installCommands, installPs1, installSh, REPO_COMPOSE_API, RUNNER_COMPOSE_VERSION, runnerCompose } from "./install-scripts.ts";

const sha = "a".repeat(64);
let t: TestApp;
let dist: string;

beforeAll(async () => {
	dist = mkdtempSync(join(tmpdir(), "yard-dist-"));
	for (const version of ["0.1.0", "0.2.0"]) {
		mkdirSync(join(dist, version));
		writeFileSync(join(dist, version, "yard-runner-darwin-arm64.tar.gz"), `archive ${version}`);
		writeFileSync(
			join(dist, version, "manifest.json"),
			JSON.stringify({ version, builtAt: "2026-10-02T00:00:00Z", files: [{ name: "yard-runner-darwin-arm64.tar.gz", os: "darwin", arch: "arm64", size: 13, sha256: sha }] }),
		);
	}
	// Something next to the builds that must never be served.
	writeFileSync(join(dist, "secret.txt"), "not for download");
	t = await createTestApp({ RUNNER_DIST_DIR: dist, PUBLIC_API_URL: "https://api.example.com" });
});
afterAll(() => t.close());

describe("runner downloads", () => {
	test("the newest build is offered with absolute download URLs and the install scripts", async () => {
		const body = (await (await t.request("/v1/runner/releases")).json()) as { latest: { version: string; files: { url: string }[] }; installScript: { sh: string }; composeVersion: number };
		expect(body.latest.version).toBe("0.2.0");
		expect(body.composeVersion).toBe(RUNNER_COMPOSE_VERSION);
		expect(body.latest.files[0]!.url).toBe("https://api.example.com/v1/runner/releases/0.2.0/yard-runner-darwin-arm64.tar.gz");
		expect(body.installScript.sh).toBe("https://api.example.com/install.sh");
	});

	test("archives download as attachments, `latest` resolves, and the checksum sidecar matches the manifest", async () => {
		const latest = await t.request("/v1/runner/releases/latest/yard-runner-darwin-arm64.tar.gz");
		expect(latest.status).toBe(200);
		expect(latest.headers.get("content-disposition")).toContain("yard-runner-darwin-arm64.tar.gz");
		expect(await latest.text()).toBe("archive 0.2.0");
		const pinned = await t.request("/v1/runner/releases/0.1.0/yard-runner-darwin-arm64.tar.gz");
		expect(await pinned.text()).toBe("archive 0.1.0");
		expect(pinned.headers.get("cache-control")).toContain("immutable");
		const sum = await t.request("/v1/runner/releases/latest/yard-runner-darwin-arm64.tar.gz.sha256");
		expect(await sum.text()).toBe(`${sha}  yard-runner-darwin-arm64.tar.gz\n`);
	});

	test("only files named in a manifest are served; anything else under or beside the directory is not found", async () => {
		for (const path of [
			"/v1/runner/releases/latest/manifest.json",
			"/v1/runner/releases/latest/yard-runner-linux-x64.tar.gz",
			"/v1/runner/releases/0.3.0/yard-runner-darwin-arm64.tar.gz",
			"/v1/runner/releases/..%2F/secret.txt",
			"/v1/runner/releases/latest/..%2F..%2Fsecret.txt",
		]) {
			const res = await t.request(path);
			expect(`${path} ${res.status}`).toBe(`${path} 404`);
		}
	});

	test("the install scripts come from the API origin and point back at it", async () => {
		const sh = await t.request("/install.sh");
		expect(sh.status).toBe(200);
		expect(await sh.text()).toContain('API="${YARD_SERVER:-https://api.example.com}"');
		const ps1 = await (await t.request("/install.ps1")).text();
		expect(ps1).toContain('"https://api.example.com"');
		expect(ps1).toContain("yard-windows-$Arch.zip");
	});

	test("the install one-liners carry no token; only the compose variables of a Runners page's registration do", () => {
		const bare = installCommands("https://api.example.com/");
		expect(bare.sh).toBe("curl -fsSL https://api.example.com/install.sh | sh");
		expect(bare.ps1).toBe("irm https://api.example.com/install.ps1 | iex");
		expect(bare.composeEnv).toBe("YARD_SERVER=https://api.example.com");
		const registered = installCommands("https://api.example.com", "yrn_secret");
		expect(`${registered.sh}\n${registered.ps1}`).not.toContain("yrn_");
		expect(registered.composeEnv).toContain("RUNNER_TOKEN=yrn_secret");
	});

	test("the compose file runs the same installer in a container, needs no token, and passes `connect` and runner commands on", async () => {
		const res = await t.request("/runner-compose.yml");
		expect(res.status).toBe(200);
		const text = await res.text();
		const compose = Bun.YAML.parse(text) as { services: Record<string, { environment: Record<string, string>; volumes: string[]; entrypoint: string[]; command: string[] }> };
		// `yard-runner`, as in every compose file before: a redeploy replaces the container instead of adding a second one.
		const service = compose.services["yard-runner"]!;
		// RUNNER_API_URL is what deployments of the files before version 5 set: it still names the server.
		expect(service.environment.YARD_SERVER).toBe("${YARD_SERVER:-${RUNNER_API_URL:-https://api.example.com}}");
		expect(service.environment.RUNNER_TOKEN).toBe("${RUNNER_TOKEN:-}");
		expect(text).toContain("docker compose -f runner-compose.yml run --rm yard-runner connect");
		// Workspace containers mount the data directory by host path, so it is the same on both sides.
		expect(service.volumes).toContain("/var/lib/yard:/var/lib/yard");
		// Coolify refuses a variable in a volume's target, so the mount is fixed; a second runner on the server (another
		// organization) points RUNNER_DATA_DIR at a folder of its own under it.
		expect(service.volumes.join("\n")).not.toContain("$");
		expect(service.environment.RUNNER_DATA_DIR).toBe("${RUNNER_DATA_DIR:-/var/lib/yard}");
		// Right next to the variable: it is optional and must stay inside the one folder mounted.
		const comment = text.split("\n").slice(text.split("\n").findIndex((l) => l.includes("RUNNER_DATA_DIR: ${")) - 2).slice(0, 2).join("\n");
		expect(comment).toContain("Optional");
		expect(comment).toContain("Must be /var/lib/yard or a folder inside it");
		// The header says what a further runner on the same server needs.
		expect(text).toContain("docker compose -p yard-runner-2 -f runner-compose.yml up -d");
		expect(text).toContain("never a sibling such as /var/lib/yard-2");
		const script = service.entrypoint[2]!;
		expect(service.entrypoint.slice(0, 2)).toEqual(["/bin/sh", "-c"]);
		expect(service.command).toEqual(["up"]);
		expect(script).toContain('curl -fsSL "$$YARD_SERVER/install.sh"');
		expect(script).toContain('CONNECT="yard connect --runner-only --no-start --no-browser"');
		expect(script).toContain("exec yard runner up");
		expect(script).toContain('*) exec yard runner "$$@"');
		// The runner reports the file's version, so the Runners page can say when a newer file is out.
		expect(service.environment.RUNNER_COMPOSE_VERSION).toBe(String(RUNNER_COMPOSE_VERSION));
		// No token is ever written into the file.
		expect(text).not.toMatch(/yrn_/);
	});

	test("the compose script connects, then starts the runner, and hands other words to yard runner", async () => {
		// The script as the container's shell sees it: compose turns `$$` into `$`.
		const compose = Bun.YAML.parse(runnerCompose("https://api.example.com")) as { services: { "yard-runner": { entrypoint: string[] } } };
		const body = compose.services["yard-runner"]!.entrypoint[2]!.replaceAll("$$", "$");
		const from = body.indexOf('CONNECT="');
		const work = mkdtempSync(join(tmpdir(), "yard-compose-"));
		// A yard that records its calls; `runner status` says whether a runner is enrolled.
		writeFileSync(join(work, "yard"), `#!/bin/sh\necho "$*" >> "${work}/calls"\nif [ "$1 $2" = "runner status" ]; then echo "{ \\"enrolled\\": $ENROLLED }"; fi\n`, { mode: 0o755 });
		const run = async (args: string[], env: Record<string, string>) => {
			Bun.spawnSync(["rm", "-f", join(work, "calls")]);
			const proc = Bun.spawnSync(["sh", "-c", body.slice(from), "runner", ...args], { env: { PATH: `${work}:/usr/bin:/bin`, ...env } });
			expect(proc.exitCode).toBe(0);
			return (await Bun.file(join(work, "calls")).text()).trim().split("\n");
		};
		expect(await run(["connect"], { ENROLLED: "false" })).toEqual(["connect --runner-only --no-start --no-browser"]);
		expect(await run(["up"], { ENROLLED: "false" })).toEqual(["runner status", "connect --runner-only --no-start --no-browser", "runner up"]);
		expect(await run(["up"], { ENROLLED: "true" })).toEqual(["runner status", "runner up"]);
		expect(await run(["up"], { ENROLLED: "false", RUNNER_TOKEN: "yrn_x" })).toEqual(["runner up"]);
		expect(await run(["add-org", "org_1", "yrs_x"], { ENROLLED: "true" })).toEqual(["runner add-org org_1 yrs_x"]);
	});

	test("a changed compose file comes with a new RUNNER_COMPOSE_VERSION", () => {
		// The file as it was at each version. Changed it? Bump RUNNER_COMPOSE_VERSION when running deployments should
		// redeploy it (the Runners page then tells them to), and record the new file's hash under that version here.
		const HASHES: Record<number, string> = {
			2: "498033b55ff31384b4273591cbfa20c94897359549e8bbdd6f528876a577b5d3",
			3: "bc81d4385225e7507062b94c0cf20e7d1e178975a1f77fe0bfa6a5014f12229c",
			4: "385ef96226cc2dd601dd955d07434ff24e47f4398de27f5694ba761ab3c317d7",
			5: "e1670fe50813bc0b5060a0d390abf77300234ed4c3e1fd804695528d9d0b37d5",
		};
		const hash = new Bun.CryptoHasher("sha256").update(runnerCompose("https://api.example.com")).digest("hex");
		expect(HASHES[RUNNER_COMPOSE_VERSION]).toBe(hash);
	});
});

describe("install.ps1", () => {
	const script = installPs1("https://api.example.com");
	test("moves a running yard.exe aside before copying the new one over it", () => {
		const rename = script.indexOf("Rename-Item -Path $Target");
		const copy = script.indexOf('Copy-Item (Join-Path $Tmp "yard.exe") $Target');
		expect(rename).toBeGreaterThan(0);
		expect(copy).toBeGreaterThan(rename);
		expect(script).not.toContain('Copy-Item (Join-Path $Tmp "yard.exe") (Join-Path $Dir "yard.exe")');
	});
	test("without a token it restarts the runners' scheduled tasks on the new build", () => {
		const restart = script.slice(script.indexOf("if (-not $Token)"));
		expect(restart).toContain('Get-ScheduledTask -TaskPath "\\Yard\\"');
		expect(restart.indexOf("Stop-ScheduledTask")).toBeLessThan(restart.indexOf("Stop-Process"));
		expect(restart.indexOf("Stop-Process")).toBeLessThan(restart.indexOf("Start-ScheduledTask"));
	});
	test("passes YARD_DATA_DIR on to the guided setup", () => {
		expect(script).toContain("$DataDir = $env:YARD_DATA_DIR");
		expect(script).toContain("runner up --server $Api --token $Token @DataDirArgs");
	});
	test("asks for no token, reads YARD_SERVER, and ends a new install with Next: yard connect", () => {
		expect(script).toContain("irm https://api.example.com/install.ps1 | iex");
		expect(script).not.toContain("$env:YARD_TOKEN = ");
		expect(script).toContain("$env:YARD_SERVER");
		expect(script).toContain('Write-Host "Next: yard connect$ServerArgs$DataDirText');
	});
});

describe("install.sh", () => {
	/**
	 * Runs the script against a stand-in for the API that serves a `yard` which records how it was called: what the
	 * script hands over to `yard runner up`, and that its exit code is the script's.
	 */
	async function install(args: string[], env: Record<string, string> = {}, home?: string) {
		const work = home ?? mkdtempSync(join(tmpdir(), "yard-install-"));
		const pkg = join(work, "pkg");
		mkdirSync(pkg, { recursive: true });
		// Like a real build: `version` prints a PATH notice on stderr, and `version --json` names a yard that comes first on PATH.
		const json = JSON.stringify({ version: "0.0.0-test", warning: env.SHADOW ? `Another yard (0.12.1) at ${env.SHADOW} comes first on PATH. Remove it: rm ${env.SHADOW}` : null });
		writeFileSync(
			join(pkg, "yard"),
			`#!/bin/sh\nif [ "$1" = version ]; then\n  if [ "$2" = --json ]; then echo '${json}'; else echo 0.0.0-test; echo "${work}/bin is not on your PATH" >&2; fi\n  exit 0\nfi\necho "$YARD_INSTALLER" > "${work}/installer"\nfor a in "$@"; do printf '%s\\n' "$a"; done > "${work}/args"\nexit 3\n`,
			{ mode: 0o755 },
		);
		const tarball = Bun.spawnSync(["tar", "-czf", "-", "-C", pkg, "yard"]).stdout;
		const server = Bun.serve({ port: 0, fetch: (req) => (new URL(req.url).pathname.endsWith(".tar.gz") ? new Response(tarball) : new Response("", { status: 404 })) });
		try {
			const proc = Bun.spawn(["sh", "-s", "--", "--dir", join(work, "bin"), ...args], { stdin: new Blob([installSh(`http://127.0.0.1:${server.port}`)]), stdout: "pipe", stderr: "pipe", env: { PATH: process.env.PATH!, HOME: work, SHELL: "/bin/bash", ...env } });
			const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
			const file = Bun.file(join(work, "args"));
			const installer = Bun.file(join(work, "installer"));
			const bashrc = Bun.file(join(work, ".bashrc"));
			return {
				code,
				stdout,
				stderr,
				work,
				args: (await file.exists()) ? (await file.text()).trim().split("\n") : null,
				installer: (await installer.exists()) ? (await installer.text()).trim() : null,
				bashrc: (await bashrc.exists()) ? await bashrc.text() : null,
			};
		} finally {
			server.stop(true);
		}
	}

	test("hands over to the guided setup with the data directory and the Docker choice, and exits with its code", async () => {
		const run = await install(["--token", "yrn_test", "--data-dir", "/srv/yard a", "--install-docker", "--wait", "30"]);
		expect(run.code).toBe(3);
		expect(run.args).toEqual(["runner", "up", "--server", expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/), "--token", "yrn_test", "--data-dir", "/srv/yard a", "--service", "--install-docker", "--wait", "30"]);
		// Handed over: no "Next:" hint after it.
		expect(run.stdout).not.toContain("Next:");
	});

	test("YARD_DATA_DIR, --no-service and --no-install-docker are passed on too; without a token it only installs", async () => {
		const run = await install(["--token", "yrn_test", "--no-service", "--no-install-docker", "--replace"], { YARD_DATA_DIR: "/srv/yard-b" });
		expect(run.args).toEqual(["runner", "up", "--server", expect.any(String), "--token", "yrn_test", "--data-dir", "/srv/yard-b", "--no-service", "--no-install-docker", "--replace"]);
		expect((await install(["--wait", "soon"])).code).toBe(1);
	});

	test("without a token it only installs and ends with Next: yard connect, naming a server other than the official one", async () => {
		const bare = await install([]);
		expect(bare.code).toBe(0);
		expect(bare.args).toBeNull();
		expect(bare.stdout.trim().split("\n").at(-1)).toMatch(/^Next: yard connect --server http:\/\/127\.0\.0\.1:\d+ {3}\(shows a code/);
		const dir = await install([], { YARD_DATA_DIR: "/srv/yard" });
		expect(dir.stdout).toContain(" --data-dir /srv/yard   (shows a code");
		// The official server needs no --server (another server would be downloaded from, so this reads the script).
		const script = installSh("https://api.example.com");
		expect(script).toContain('if [ "$API" != "https://api.useyard.app" ]; then SERVER_FLAG=" --server $API"; fi');
		expect(script).toContain('*) API="https://$API" ;;');
	});

	test("two lines before the hand-over, the PATH notice at most once, and the setup told not to repeat it", async () => {
		const run = await install(["--token", "yrn_test"]);
		const out = run.stdout + run.stderr;
		expect(out.split("is not on your PATH")).toHaveLength(2);
		expect(run.stdout).toMatch(/^Downloading yard( \S+)? for (linux|darwin)-(x64|arm64)…\nInstalled ~\/bin\/yard\n/);
		expect(run.installer).toBe("1");
		// Without a terminal and without --yes, no profile is edited.
		expect(run.bashrc).toBeNull();
	});

	test("--yes adds the folder to the shell's profile, once", async () => {
		const run = await install(["--token", "yrn_test", "--yes"]);
		expect(run.bashrc).toContain(`export PATH="${run.work}/bin:$PATH"`);
		expect(run.stdout).not.toContain("is not on your PATH");
		expect(run.stdout).toContain("Added to ~/.bashrc");
		// Run again in the same home: the line is not added twice.
		const again = await install(["--token", "yrn_test", "--yes"], {}, run.work);
		expect(again.bashrc).toBe(run.bashrc);
	});

	test("another yard earlier on PATH is named once, with its version and the rm", async () => {
		const run = await install(["--token", "yrn_test"], { SHADOW: "/usr/local/bin/yard" });
		expect(run.stdout.split("Another yard (0.12.1) at /usr/local/bin/yard comes first on PATH. Remove it: rm /usr/local/bin/yard")).toHaveLength(2);
	});

	test("in Git Bash (MINGW64) it hands over to PowerShell's installer with the token, and never says unsupported", async () => {
		const work = mkdtempSync(join(tmpdir(), "yard-mingw-"));
		const fake = join(work, "fakebin");
		mkdirSync(fake);
		writeFileSync(join(fake, "uname"), `#!/bin/sh\nif [ "$1" = -s ]; then echo MINGW64_NT-10.0-26200; else echo x86_64; fi\n`, { mode: 0o755 });
		writeFileSync(join(fake, "powershell.exe"), `#!/bin/sh\necho "$YARD_TOKEN|$YARD_SERVER|$YARD_DATA_DIR" > "${work}/ps-env"\nfor a in "$@"; do printf '%s\\n' "$a"; done > "${work}/ps-args"\nexit 4\n`, { mode: 0o755 });
		const run = await install(["--token", "yrn_test", "--data-dir", "C:/yard-data"], { PATH: `${fake}:${process.env.PATH}` }, work);
		expect(run.code).toBe(4);
		expect(run.stderr).not.toContain("unsupported operating system");
		expect((await Bun.file(join(work, "ps-env")).text()).trim()).toMatch(/^yrn_test\|http:\/\/127\.0\.0\.1:\d+\|C:\/yard-data$/);
		const args = (await Bun.file(join(work, "ps-args")).text()).trim().split("\n");
		expect(args.slice(0, 4)).toEqual(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command"]);
		expect(args[4]).toMatch(/^irm http:\/\/127\.0\.0\.1:\d+\/install\.ps1 \| iex$/);
	});

	test("in Git Bash without powershell.exe it prints the PowerShell command and exits 1", async () => {
		const work = mkdtempSync(join(tmpdir(), "yard-mingw-"));
		const fake = join(work, "fakebin");
		mkdirSync(fake);
		writeFileSync(join(fake, "uname"), `#!/bin/sh\nif [ "$1" = -s ]; then echo MINGW64_NT-10.0-26200; else echo x86_64; fi\n`, { mode: 0o755 });
		// A PATH with the fake uname and the tools sh needs, but no powershell.exe.
		const run = await install([], { PATH: `${fake}:/usr/bin:/bin` }, work);
		expect(run.code).toBe(1);
		expect(run.stderr).not.toContain("unsupported operating system");
		expect(run.stderr).toMatch(/irm http:\/\/127\.0\.0\.1:\d+\/install\.ps1 \| iex/);
	});

	test("no variable runs into a non-ASCII character: macOS's bash 3.2 would read its bytes as part of the name", () => {
		// `$ARCH…` failed there with "ARCH?: unbound variable" (set -u).
		expect(installSh("https://api.example.com").match(/\$[A-Za-z_][A-Za-z0-9_]*[^\x00-\x7F]/g)).toBeNull();
	});

	test("no apostrophe inside a ${...} expansion: bash 3.2 reads it as an opening quote", () => {
		// `${PROFILE:-your shell's config}` failed there with "unexpected EOF while looking for matching `''".
		expect(installSh("https://api.example.com").match(/\$\{[^}\n]*'[^}\n]*\}/g)).toBeNull();
	});
});

// Coolify and Portainer deployments point at deploy/runner-compose.yml in the repository: it must stay the served file,
// with the service name every older file had, so a redeploy replaces the runner's container instead of adding one.
test("deploy/runner-compose.yml is runnerCompose()'s output and keeps the service name yard-runner", () => {
	const file = readFileSync(join(import.meta.dir, "../../../../deploy/runner-compose.yml"), "utf8");
	// To bring it up to date: bun run release:env
	expect(file).toBe(runnerCompose(REPO_COMPOSE_API));
	const compose = Bun.YAML.parse(file) as { services: Record<string, { environment: Record<string, string> }> };
	expect(Object.keys(compose.services)).toEqual(["yard-runner"]);
	// A deployment made with a token keeps working: the token and the API still come from the environment.
	expect(compose.services["yard-runner"]!.environment.RUNNER_TOKEN).toBe("${RUNNER_TOKEN:-}");
	expect(compose.services["yard-runner"]!.environment.YARD_SERVER).toBe("${YARD_SERVER:-${RUNNER_API_URL:-https://api.useyard.app}}");
});
