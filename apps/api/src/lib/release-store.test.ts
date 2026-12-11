import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestApp, type TestApp } from "../testing/harness.ts";
import { DESKTOP_INSTALLERS } from "./desktop-releases.ts";

// What `bun run release build` and `manifest` leave in dist/ for one version: the runner's archive with its .sha256
// and manifest.json, and the desktop app's installers, updater file, signature, latest.json and the build note
// (desktop-<target>.json) that must not be published.
const version = "0.70.0";
const archive = "yard-linux-x64.tar.gz";
const repoRoot = resolve(import.meta.dir, "..", "..", "..", "..");
let work: string;
let store: string;
let t: TestApp;

function fixture(distDir: string): void {
	const runner = join(distDir, "runner", version);
	const desktop = join(distDir, "desktop", version);
	mkdirSync(runner, { recursive: true });
	mkdirSync(desktop, { recursive: true });
	const data = `the ${archive} of ${version}`;
	const sha256 = new Bun.CryptoHasher("sha256").update(data).digest("hex");
	writeFileSync(join(runner, archive), data);
	writeFileSync(join(runner, `${archive}.sha256`), `${sha256}  ${archive}\n`);
	writeFileSync(join(runner, "manifest.json"), JSON.stringify({ version, builtAt: "2026-12-01T00:00:00Z", files: [{ name: archive, os: "linux", arch: "x64", size: data.length, sha256, signature: "c2ln" }] }));
	for (const name of DESKTOP_INSTALLERS) writeFileSync(join(desktop, name), `installer ${name}`);
	writeFileSync(join(desktop, "Yard-macos-arm64.app.tar.gz"), "update");
	writeFileSync(join(desktop, "Yard-macos-arm64.app.tar.gz.sig"), "sig");
	writeFileSync(join(desktop, "desktop-darwin-arm64.json"), "{}");
	writeFileSync(
		join(desktop, "latest.json"),
		JSON.stringify({ version, notes: `Yard for desktop ${version}`, pub_date: "2026-12-01T00:00:00Z", platforms: { "darwin-aarch64": { signature: "sig", url: "Yard-macos-arm64.app.tar.gz" } } }),
	);
}

beforeAll(async () => {
	work = mkdtempSync(join(tmpdir(), "yard-release-store-"));
	store = join(work, "store");
	fixture(join(work, "dist"));
	const proc = Bun.spawnSync(["bun", "scripts/release.ts", "publish", "--to", "dir", store, "--dist", join(work, "dist"), "--version", version], { cwd: repoRoot, stdout: "pipe", stderr: "pipe" });
	if (proc.exitCode !== 0) throw new Error(`release publish failed: ${proc.stderr.toString()}`);
	t = await createTestApp({ PUBLIC_API_URL: "https://api.example.com", RELEASE_STORE: `dir:${store}` });
});
afterAll(async () => {
	await t?.close();
	rmSync(work, { recursive: true, force: true });
});

describe("a release published to a directory, served with RELEASE_STORE=dir:<path>", () => {
	test("publish lays one version's files side by side, without the build notes", () => {
		const files = new Bun.Glob("*").scanSync({ cwd: join(store, version) });
		expect([...files].sort()).toEqual(
			[archive, `${archive}.sha256`, "manifest.json", ...DESKTOP_INSTALLERS, "Yard-macos-arm64.app.tar.gz", "Yard-macos-arm64.app.tar.gz.sig", "latest.json"].sort(),
		);
	});

	test("publishing the same version again is refused unless asked to replace it", () => {
		const again = Bun.spawnSync(["bun", "scripts/release.ts", "publish", "--to", "dir", store, "--dist", join(work, "dist"), "--version", version], { cwd: repoRoot, stdout: "pipe", stderr: "pipe" });
		expect(again.exitCode).toBe(1);
		expect(again.stderr.toString()).toContain("already exists");
	});

	test("the runner's download and its checksum", async () => {
		const body = (await (await t.request("/v1/runner/releases")).json()) as { latest: { version: string; files: { name: string; url: string; sha256: string; signature?: string }[] }; desktop: Record<string, string> | null };
		expect(body.latest.version).toBe(version);
		expect(body.latest.files.map((f) => [f.name, f.url, f.signature])).toEqual([[archive, `https://api.example.com/v1/runner/releases/${version}/${archive}?sha256=${body.latest.files[0]!.sha256}`, "c2ln"]]);
		const file = await t.request(`/v1/runner/releases/latest/${archive}`);
		expect(file.status).toBe(200);
		expect(await file.text()).toBe(readFileSync(join(store, version, archive), "utf8"));
		const sum = await t.request(`/v1/runner/releases/${version}/${archive}.sha256`);
		expect(await sum.text()).toBe(readFileSync(join(store, version, `${archive}.sha256`), "utf8"));
		// The same store holds the desktop app, so the dialog links to it.
		expect(body.desktop?.linux).toBe("https://api.example.com/v1/desktop/latest/Yard-linux-x64.AppImage");
	});

	test("the desktop app's update check and downloads, with no GitHub", async () => {
		const res = await t.request("/v1/desktop/latest/latest.json");
		expect(res.status).toBe(200);
		const manifest = (await res.json()) as { version: string; platforms: Record<string, { url: string; signature: string }> };
		expect(manifest.version).toBe(version);
		expect(manifest.platforms["darwin-aarch64"]).toEqual({ signature: "sig", url: `https://api.example.com/v1/desktop/releases/v${version}/Yard-macos-arm64.app.tar.gz` });
		const update = await t.request(`/v1/desktop/releases/v${version}/Yard-macos-arm64.app.tar.gz`);
		expect(update.status).toBe(200);
		expect(await update.text()).toBe("update");
		const latest = await t.request("/v1/desktop/latest/Yard-windows-x64.exe", { redirect: "manual" });
		expect(latest.status).toBe(302);
		expect(latest.headers.get("location")).toBe(`https://api.example.com/v1/desktop/releases/v${version}/Yard-windows-x64.exe`);
		expect(latest.headers.get("x-yard-version")).toBe(version);
		const installer = await t.request(`/v1/desktop/releases/v${version}/Yard-windows-x64.exe`);
		expect(installer.status).toBe(200);
		expect(await installer.text()).toBe("installer Yard-windows-x64.exe");
		expect((await (await t.request("/v1/desktop/latest")).json()) as { version: string; publishedAt: string | null }).toMatchObject({ version, publishedAt: "2026-12-01T00:00:00.000Z" });
		expect((await t.request("/v1/desktop/latest/desktop-darwin-arm64.json")).status).toBe(404);
	});
});
