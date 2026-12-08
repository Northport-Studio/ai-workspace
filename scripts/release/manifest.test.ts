import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { verifyRelease } from "../../packages/shared/src/release-signing.ts";
import { writeUpdaterManifest } from "./manifest.ts";
import { releaseFiles } from "./publish.ts";
import { writeRunnerManifest } from "./runner.ts";

let work: string;
beforeAll(() => {
	work = mkdtempSync(join(tmpdir(), "yard-release-manifest-"));
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

describe("the runner's manifest.json", () => {
	test("lists every archive in target order with a .sha256 next to each, signed with the release key", () => {
		const dir = join(work, "runner");
		mkdirSync(dir);
		writeFileSync(join(dir, "yard-windows-x64.zip"), "w");
		writeFileSync(join(dir, "yard-linux-x64.tar.gz"), "l");
		writeFileSync(join(dir, "notes.txt"), "not an archive");
		const { privateKey, publicKey } = generateKeyPairSync("ed25519");
		const before = process.env.YARD_RELEASE_SIGNING_KEY;
		process.env.YARD_RELEASE_SIGNING_KEY = privateKey.export({ type: "pkcs8", format: "der" }).toString("base64");
		try {
			const m = writeRunnerManifest(dir, "0.70.0", { sign: true, builtAt: "2026-12-01T00:00:00Z" });
			expect(m.files.map((f) => f.name)).toEqual(["yard-linux-x64.tar.gz", "yard-windows-x64.zip"]);
			const pub = publicKey.export({ type: "spki", format: "der" }).toString("base64");
			for (const f of m.files) {
				expect(verifyRelease(f, [pub])).toBe(true);
				expect(readFileSync(join(dir, `${f.name}.sha256`), "utf8")).toBe(`${f.sha256}  ${f.name}\n`);
			}
			expect(JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"))).toEqual(m);
		} finally {
			if (before === undefined) delete process.env.YARD_RELEASE_SIGNING_KEY;
			else process.env.YARD_RELEASE_SIGNING_KEY = before;
		}
		// Written again without the key: the signatures of unchanged archives stay.
		const again = writeRunnerManifest(dir, "0.70.0", { sign: false });
		expect(again.files.every((f) => f.signature)).toBe(true);
		writeFileSync(join(dir, "yard-linux-x64.tar.gz"), "changed");
		expect(writeRunnerManifest(dir, "0.70.0", { sign: false }).files[0]!.signature).toBeUndefined();
	});
});

describe("the desktop updater's latest.json", () => {
	test("one platform per desktop build, with its signature and link", () => {
		const dir = join(work, "desktop");
		mkdirSync(dir);
		writeFileSync(join(dir, "Yard-linux-x64.AppImage"), "app");
		writeFileSync(join(dir, "Yard-linux-x64.AppImage.sig"), "sig-linux\n");
		writeFileSync(join(dir, "desktop-linux-x64.json"), JSON.stringify({ version: "0.70.0", platform: "linux-x86_64", update: "Yard-linux-x64.AppImage", sha: "abc" }));
		const m = writeUpdaterManifest(dir, "0.70.0", "https://github.com/o/r/releases/download/v0.70.0/", new Date("2026-12-01T00:00:00Z"));
		expect(m).toEqual({
			version: "0.70.0",
			notes: "Yard for desktop 0.70.0",
			pub_date: "2026-12-01T00:00:00.000Z",
			platforms: { "linux-x86_64": { signature: "sig-linux", url: "https://github.com/o/r/releases/download/v0.70.0/Yard-linux-x64.AppImage" } },
		});
		expect(() => writeUpdaterManifest(dir, "0.71.0", undefined)).toThrow("not 0.71.0");
	});

	test("no desktop builds, no latest.json", () => {
		expect(writeUpdaterManifest(join(work, "none"), "0.70.0", undefined)).toBeNull();
	});
});

describe("what a release publishes", () => {
	test("runner and desktop files side by side, the build notes left out and the manifests last", () => {
		const dist = join(work, "dist");
		mkdirSync(join(dist, "runner", "0.70.0"), { recursive: true });
		mkdirSync(join(dist, "desktop", "0.70.0"), { recursive: true });
		for (const name of ["manifest.json", "yard-linux-x64.tar.gz"]) writeFileSync(join(dist, "runner", "0.70.0", name), "x");
		for (const name of ["latest.json", "Yard-linux-x64.AppImage", "desktop-linux-x64.json"]) writeFileSync(join(dist, "desktop", "0.70.0", name), "x");
		const names = releaseFiles(dist, "0.70.0").map((f) => f.split(/[\\/]/).pop());
		expect(names).toEqual(["yard-linux-x64.tar.gz", "Yard-linux-x64.AppImage", "manifest.json", "latest.json"]);
		expect(() => releaseFiles(dist, "0.71.0")).toThrow("nothing to publish");
	});
});
