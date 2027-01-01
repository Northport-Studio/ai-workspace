import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import { recordSyncMoves, SyncEngine, type SyncDeps } from "./engine.ts";
import { diffManifest, type Manifest, movedPath, validMove } from "./manifest.ts";

let base: string;
let home: string;
let stateDir: string;

beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "yard-sync-v2-"));
	home = join(base, "home");
	stateDir = join(base, "state");
	mkdirSync(join(home, ".yard/docs"), { recursive: true });
	mkdirSync(stateDir);
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const put = (rel: string, data: string) => {
	mkdirSync(join(home, rel, ".."), { recursive: true });
	writeFileSync(join(home, rel), data);
};

describe("manifest v2", () => {
	it("follows moved paths, files and whole directories", () => {
		const moves = [
			{ from: "docs/a.md", to: ".yard/docs/a.ydoc/index.md" },
			{ from: "docs/img", to: ".yard/docs/a.ydoc/assets" },
		];
		expect(movedPath("docs/a.md", moves)).toBe(".yard/docs/a.ydoc/index.md");
		expect(movedPath("docs/img/x.png", moves)).toBe(".yard/docs/a.ydoc/assets/x.png");
		expect(movedPath("docs/imgs/x.png", moves)).toBe("docs/imgs/x.png");
		expect(validMove({ from: "../x", to: "y" })).toBe(false);
		expect(validMove({ from: "a/./b", to: "y" })).toBe(false);
		expect(validMove({ from: "a\0", to: "y" })).toBe(false);
	});

	it("a moved file with the same size and mtime is a move, not a change", async () => {
		put(".yard/old.md", "hello");
		const first = await diffManifest(home, [".yard"], null, "ws_1");
		renameSync(join(home, ".yard/old.md"), join(home, ".yard/docs/new.md"));
		const next = await diffManifest(home, [".yard"], first.manifest, "ws_1", [{ from: ".yard/old.md", to: ".yard/docs/new.md" }]);
		expect(next.manifest.version).toBe(2);
		expect(next.manifest.moves).toEqual([{ from: ".yard/old.md", to: ".yard/docs/new.md" }]);
		expect(next.changed).toEqual([]);
		expect(next.moved.map((m) => [m.from, m.entry.path])).toEqual([[".yard/old.md", ".yard/docs/new.md"]]);
	});
});

describe("SyncEngine moves", () => {
	const account = () => ({ workspaceId: "ws_1", home, uid: process.getuid?.() ?? 0, gid: process.getgid?.() ?? 0 }) as unknown as WorkspaceAccount;

	function engine(extra: Partial<SyncDeps> = {}) {
		const puts: string[] = [];
		const deps: SyncDeps = {
			stateDir,
			sign: async (_ws, items) => ({ configured: true, urls: items.map((i) => ({ path: i.path, url: `http://bucket/${i.path}` })) }),
			fetch: (async (url: string) => {
				const key = String(url).replace("http://bucket/", "");
				puts.push(key);
				return new Response(null, { status: 200 });
			}) as unknown as typeof fetch,
			...extra,
		};
		return { sync: new SyncEngine(deps), puts };
	}

	it("copies moved files in the bucket, writes the moves, and deletes the old keys after the manifest", async () => {
		put(".yard/old.md", "hello");
		const order: string[] = [];
		const { sync, puts } = engine({
			copy: async (_ws, items) => (order.push(...items.map((i) => `copy ${i.from} ${i.to}`)), items.map((i) => i.to)),
			remove: async (_ws, keys) => void order.push(...keys.map((k) => `remove ${k}`)),
		});
		await sync.sync(account());
		puts.length = 0;
		renameSync(join(home, ".yard/old.md"), join(home, ".yard/docs/new.md"));
		recordSyncMoves(stateDir, "ws_1", [{ from: ".yard/old.md", to: ".yard/docs/new.md" }]);
		await sync.sync(account());
		expect(puts).toEqual(["manifest.json"]);
		expect(order).toEqual(["copy files/.yard/old.md files/.yard/docs/new.md", "remove files/.yard/old.md"]);
		const saved = JSON.parse(await Bun.file(join(stateDir, "sync/ws_1.json")).text()) as Manifest;
		expect(saved.version).toBe(2);
		expect(saved.moves).toEqual([{ from: ".yard/old.md", to: ".yard/docs/new.md" }]);
		expect(existsSync(join(stateDir, "sync/ws_1.moves.json"))).toBe(false);
	});

	it("without a bucket copy, a moved file is uploaded and nothing is deleted", async () => {
		put(".yard/old.md", "hello");
		const { sync, puts } = engine();
		await sync.sync(account());
		puts.length = 0;
		renameSync(join(home, ".yard/old.md"), join(home, ".yard/docs/new.md"));
		sync.recordMoves("ws_1", [{ from: ".yard/old.md", to: ".yard/docs/new.md" }]);
		await sync.sync(account());
		expect(puts).toEqual(["files/.yard/docs/new.md", "manifest.json"]);
	});
});
