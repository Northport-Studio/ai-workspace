import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readManifest } from "./manifest.ts";
import { applyEviction, isProtected, planEviction, wantedFiles } from "./policy.ts";
import { evictProject, pullProject } from "./pull.ts";

const f = (path: string, size: number, mtimeMs: number) => ({ path, size, mtimeMs });
const DAY = 86_400_000;

describe("readManifest", () => {
	it("reads a v1 manifest as a v2 one with no moves and no keep list", () => {
		const v1 = { version: 1, workspaceId: "ws_1", updatedAt: "2026-01-01T00:00:00Z", files: [{ path: "docs/a.md", size: 3, mtimeMs: 1, sha256: "x" }] };
		const m = readManifest(v1);
		expect(m).toEqual({ version: 1, workspaceId: "ws_1", updatedAt: "2026-01-01T00:00:00Z", files: v1.files, moves: [], keep: [] });
	});

	it("keeps a v2 keep list and drops paths that leave the home", () => {
		const m = readManifest({
			version: 2,
			workspaceId: "ws_1",
			updatedAt: "",
			files: [
				{ path: "../etc/passwd", size: 1, mtimeMs: 1, sha256: "x" },
				{ path: "/abs", size: 1, mtimeMs: 1, sha256: "x" },
				{ path: "ok.md", size: 1, mtimeMs: 1, sha256: "x" },
			],
			keep: ["designs", "../out", 4],
			moves: [{ from: "a", to: "b" }, { from: "../x", to: "y" }],
		});
		expect(m?.files.map((x) => x.path)).toEqual(["ok.md"]);
		expect(m?.keep).toEqual(["designs"]);
		expect(m?.moves).toEqual([{ from: "a", to: "b" }]);
	});

	it("is null for something that is not a manifest", () => {
		expect(readManifest(null)).toBeNull();
		expect(readManifest({ version: 3, workspaceId: "ws", files: [] })).toBeNull();
		expect(readManifest({ version: 1, files: [] })).toBeNull();
	});
});

describe("storage policy", () => {
	const files = [f(".yard/project.json", 10, 1), f("old.psd", 100, 1), f("mid.psd", 100, 2), f("new.psd", 100, 3), f("designs/keep.psd", 100, 0)];

	it("never evicts .yard/ or kept paths, in any mode", () => {
		expect(isProtected(".yard/x", [])).toBe(true);
		expect(isProtected(".yardish/x", [])).toBe(false);
		expect(isProtected("designs/keep.psd", ["designs"])).toBe(true);
		for (const mode of ["full", "newest", "on_demand", "runner_only"] as const) {
			const evict = planEviction(files, { mode, keep: ["designs"], budgetBytes: 0, openedAt: null }).map((x) => x.path);
			expect(evict).not.toContain(".yard/project.json");
			expect(evict).not.toContain("designs/keep.psd");
		}
	});

	it("full keeps everything; runner_only lets everything else go", () => {
		expect(planEviction(files, { mode: "full", keep: [] })).toEqual([]);
		expect(planEviction(files, { mode: "runner_only", keep: [] }).map((x) => x.path)).toEqual(["old.psd", "mid.psd", "new.psd", "designs/keep.psd"]);
	});

	it("newest holds the newest files that fit the budget", () => {
		const want = wantedFiles(files, { mode: "newest", keep: [], budgetBytes: 210 }).map((x) => x.path);
		expect(want).toEqual([".yard/project.json", "new.psd", "mid.psd"]);
		expect(planEviction(files, { mode: "newest", keep: [], budgetBytes: 210 }).map((x) => x.path)).toEqual(["old.psd", "designs/keep.psd"]);
	});

	it("on_demand evicts only after the keep days, and takes everything when opened", () => {
		const now = 100 * DAY;
		expect(planEviction(files, { mode: "on_demand", keep: [], openedAt: now - 3 * DAY, keepDays: 7, now })).toEqual([]);
		expect(planEviction(files, { mode: "on_demand", keep: [], openedAt: now - 8 * DAY, keepDays: 7, now }).length).toBe(4);
		expect(wantedFiles(files, { mode: "on_demand", keep: [] }, true).length).toBe(files.length);
		expect(wantedFiles(files, { mode: "on_demand", keep: [] }).map((x) => x.path)).toEqual([".yard/project.json"]);
	});
});

describe("on disk", () => {
	let home: string;
	let outside: string;
	beforeEach(() => {
		home = mkdtempSync(join(tmpdir(), "yard-policy-"));
		outside = mkdtempSync(join(tmpdir(), "yard-policy-out-"));
	});
	afterEach(() => {
		rmSync(home, { recursive: true, force: true });
		rmSync(outside, { recursive: true, force: true });
	});

	it("applyEviction refuses .yard/ and kept paths even when asked, and never follows a link out", () => {
		mkdirSync(join(home, ".yard"));
		writeFileSync(join(home, ".yard/state.json"), "{}");
		writeFileSync(join(home, "a.txt"), "a");
		writeFileSync(join(outside, "secret"), "s");
		mkdirSync(join(home, "linked"));
		symlinkSync(outside, join(home, "linked/out"));
		const r = applyEviction(home, [f(".yard/state.json", 2, 0), f("a.txt", 1, 0), f("linked/out/secret", 1, 0)], []);
		expect(existsSync(join(home, ".yard/state.json"))).toBe(true);
		expect(existsSync(join(home, "a.txt"))).toBe(false);
		expect(existsSync(join(outside, "secret"))).toBe(true);
		expect(r.evicted).toBeGreaterThanOrEqual(1);
	});

	const bucket = (manifest: unknown, objects: Record<string, string>) => ({
		sign: async (_ws: string, items: { op: "get"; path: string }[]) => ({ configured: true, urls: items.map((i) => ({ path: i.path, url: `mem://${i.path}` })) }),
		fetch: (async (url: string) => {
			const key = String(url).slice("mem://".length);
			if (key === "manifest.json") return new Response(JSON.stringify(manifest));
			const body = objects[key];
			return body === undefined ? new Response("no", { status: 404 }) : new Response(body);
		}) as unknown as typeof fetch,
	});

	it("pulls what the mode wants through the jail, and skips a path that leaves the home", async () => {
		const manifest = {
			version: 1,
			workspaceId: "ws_1",
			updatedAt: "",
			files: [
				{ path: "docs/a.md", size: 5, mtimeMs: 1, sha256: "x" },
				{ path: "../escape.txt", size: 1, mtimeMs: 1, sha256: "x" },
			],
		};
		const r = await pullProject(bucket(manifest, { "files/docs/a.md": "hello", "files/../escape.txt": "x" }), home, "ws_1", { mode: "full", keep: [] });
		expect(r.pulled).toBe(1);
		expect(Bun.file(join(home, "docs/a.md")).size).toBe(5);
		expect(existsSync(join(home, "../escape.txt"))).toBe(false);
	});

	it("evicts only files the bucket holds as they are here", async () => {
		writeFileSync(join(home, "synced.bin"), "12345");
		writeFileSync(join(home, "changed.bin"), "123456789");
		utimesSync(join(home, "synced.bin"), 1, 1);
		const manifest = {
			version: 2,
			workspaceId: "ws_1",
			updatedAt: "",
			files: [
				{ path: "synced.bin", size: 5, mtimeMs: 1000, sha256: "x" },
				{ path: "changed.bin", size: 3, mtimeMs: 1000, sha256: "x" },
			],
		};
		const r = await evictProject(bucket(manifest, {}), home, "ws_1", { mode: "runner_only", keep: [] });
		expect(r.evicted).toBe(1);
		expect(existsSync(join(home, "synced.bin"))).toBe(false);
		expect(existsSync(join(home, "changed.bin"))).toBe(true);
	});
});
