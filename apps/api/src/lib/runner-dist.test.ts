import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestApp, type TestApp } from "../testing/harness.ts";
import { installSh } from "./install-scripts.ts";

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
		const body = (await (await t.request("/v1/runner/releases")).json()) as { latest: { version: string; files: { url: string }[] }; installScript: { sh: string } };
		expect(body.latest.version).toBe("0.2.0");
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
		expect(await sh.text()).toContain('API="${YARD_API:-https://api.example.com}"');
		const ps1 = await (await t.request("/install.ps1")).text();
		expect(ps1).toContain('"https://api.example.com"');
		expect(ps1).toContain("yard-windows-$Arch.zip");
	});

	test("the compose file runs the same installer in a container, configured by two variables", async () => {
		const res = await t.request("/runner-compose.yml");
		expect(res.status).toBe(200);
		const text = await res.text();
		const compose = Bun.YAML.parse(text) as { services: Record<string, { environment: Record<string, string>; volumes: string[]; command: string[] }> };
		const service = compose.services["yard-runner"]!;
		expect(service.environment.RUNNER_API_URL).toBe("${RUNNER_API_URL:-https://api.example.com}");
		expect(service.environment.RUNNER_TOKEN).toStartWith("${RUNNER_TOKEN:?");
		// Workspace containers mount the data directory by host path, so it is the same on both sides.
		expect(service.volumes).toContain("/var/lib/yard:/var/lib/yard");
		// Coolify refuses a variable in a volume's target, so the mount is fixed; a second runner on the server (another
		// organization) points RUNNER_DATA_DIR at a folder of its own under it.
		expect(service.volumes.join("\n")).not.toContain("$");
		expect(service.environment.RUNNER_DATA_DIR).toBe("${RUNNER_DATA_DIR:-/var/lib/yard}");
		expect(service.command[0]).toContain('curl -fsSL "$$RUNNER_API_URL/install.sh"');
		expect(service.command[0]).toContain("exec yard runner up");
		// No token is ever written into the file.
		expect(text).not.toMatch(/yrn_/);
		// The copy in the repository (what docs/runner.md points at) is this file, for the example API.
		expect(await Bun.file(join(import.meta.dir, "..", "..", "..", "..", "deploy", "runner-compose.yml")).text()).toBe(text);
	});
});

describe("install.sh", () => {
	/**
	 * Runs the script against a stand-in for the API that serves a `yard` which records how it was called: what the
	 * script hands over to `yard runner up`, and that its exit code is the script's.
	 */
	async function install(args: string[], env: Record<string, string> = {}) {
		const work = mkdtempSync(join(tmpdir(), "yard-install-"));
		const pkg = join(work, "pkg");
		mkdirSync(pkg);
		writeFileSync(join(pkg, "yard"), `#!/bin/sh\nif [ "$1" = version ]; then echo 0.0.0-test; exit 0; fi\nfor a in "$@"; do printf '%s\\n' "$a"; done > "${work}/args"\nexit 3\n`, { mode: 0o755 });
		const tarball = Bun.spawnSync(["tar", "-czf", "-", "-C", pkg, "yard"]).stdout;
		const server = Bun.serve({ port: 0, fetch: (req) => (new URL(req.url).pathname.endsWith(".tar.gz") ? new Response(tarball) : new Response("", { status: 404 })) });
		try {
			const proc = Bun.spawn(["sh", "-s", "--", "--dir", join(work, "bin"), ...args], { stdin: new Blob([installSh(`http://127.0.0.1:${server.port}`)]), stdout: "pipe", stderr: "pipe", env: { PATH: process.env.PATH!, HOME: work, ...env } });
			const [stdout, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
			const file = Bun.file(join(work, "args"));
			return { code, stdout, args: (await file.exists()) ? (await file.text()).trim().split("\n") : null };
		} finally {
			server.stop(true);
		}
	}

	test("hands over to the guided setup with the data directory and the Docker choice, and exits with its code", async () => {
		const run = await install(["--token", "yrn_test", "--data-dir", "/srv/yard a", "--install-docker", "--wait", "30"]);
		expect(run.code).toBe(3);
		expect(run.args).toEqual(["runner", "up", "--api", expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/), "--token", "yrn_test", "--data-dir", "/srv/yard a", "--service", "--install-docker", "--wait", "30"]);
		// Handed over: no "Next:" hint after it.
		expect(run.stdout).not.toContain("Next:");
	});

	test("YARD_DATA_DIR, --no-service and --no-install-docker are passed on too; without a token it only installs", async () => {
		const run = await install(["--token", "yrn_test", "--no-service", "--no-install-docker", "--replace"], { YARD_DATA_DIR: "/srv/yard-b" });
		expect(run.args).toEqual(["runner", "up", "--api", expect.any(String), "--token", "yrn_test", "--data-dir", "/srv/yard-b", "--no-service", "--no-install-docker", "--replace"]);
		const bare = await install([]);
		expect(bare.code).toBe(0);
		expect(bare.args).toBeNull();
		expect(bare.stdout).toContain("Next:");
		expect((await install(["--wait", "soon"])).code).toBe(1);
	});
});
