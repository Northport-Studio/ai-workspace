import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestApp, type TestApp } from "../testing/harness.ts";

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
		expect(ps1).toContain("yard-runner-windows-$Arch.zip");
	});
});
