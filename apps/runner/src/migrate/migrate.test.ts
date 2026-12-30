import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MigrationError, type MigrationPlan, readJournal, rollbackMigration, runMigration, type MigrationSpec } from "./index.ts";
import { fileMarker, type Marker } from "./marker.ts";

let base: string;
let root: string;
let backupDir: string;

beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "yard-migrate-"));
	root = join(base, "root");
	backupDir = join(base, "backup");
	mkdirSync(root);
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const put = (rel: string, data: string) => {
	mkdirSync(join(root, rel, ".."), { recursive: true });
	writeFileSync(join(root, rel), data);
};
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const marker = (): Marker => fileMarker(root, ".done", () => "1");

const spec = (plan: () => MigrationPlan, m: Marker = marker()): MigrationSpec => ({ name: "test", root, backupDir, marker: m, plan });

describe("runMigration", () => {
	it("moves, writes, records moved.json, and skips when the marker is there", () => {
		put("a/one.txt", "one");
		put("b.txt", "bee");
		let planned = 0;
		const plan = () => {
			planned++;
			return { backup: ["a", "b.txt"], ops: [{ op: "move" as const, from: "a", to: "x/y/a" }, { op: "write" as const, path: "b.txt", data: "new" }] };
		};
		const first = runMigration(spec(plan));
		expect(first).toMatchObject({ migrated: true, resumed: false, moved: { a: "x/y/a" } });
		expect(read("x/y/a/one.txt")).toBe("one");
		expect(read("b.txt")).toBe("new");
		expect(existsSync(join(root, "a"))).toBe(false);
		expect(JSON.parse(readFileSync(join(backupDir, "moved.json"), "utf8")).moves).toEqual([{ from: "a", to: "x/y/a" }]);
		const again = runMigration(spec(plan));
		expect(again.migrated).toBe(false);
		expect(again.moved).toEqual({ a: "x/y/a" });
		expect(planned).toBe(1);
	});

	it("a crash between the renames and the marker is finished by the next run, from the saved plan", () => {
		put("a/one.txt", "one");
		put("c.txt", "see");
		const m = marker();
		let fail = true;
		const crashing: Marker = { ...m, write: () => (fail ? (() => { throw new Error("crash"); })() : m.write()) };
		const plan = () => ({ backup: [], ops: [{ op: "move" as const, from: "a", to: "n/a" }, { op: "move" as const, from: "c.txt", to: "n/c.txt" }] });
		expect(() => runMigration(spec(plan, crashing))).toThrow("crash");
		expect(m.exists()).toBe(false);
		expect(read("n/c.txt")).toBe("see");
		fail = false;
		// A plan made now would see a half-moved tree; the saved one is used instead.
		const result = runMigration(spec(() => ({ backup: [], ops: [] }), crashing));
		expect(result).toMatchObject({ migrated: true, resumed: true, moved: { a: "n/a", "c.txt": "n/c.txt" } });
		expect(m.exists()).toBe(true);
		expect(readJournal(backupDir)?.state).toBe("done");
	});

	it("a crash in the middle of the ops resumes at the next op; a move done already is not redone", () => {
		put("a.txt", "a");
		put("b.txt", "b");
		put("blocker", "file");
		const plan = () => ({ backup: [], ops: [{ op: "move" as const, from: "a.txt", to: "n/a.txt" }, { op: "move" as const, from: "b.txt", to: "blocker/b.txt" }] });
		expect(() => runMigration(spec(plan))).toThrow(MigrationError);
		expect(read("n/a.txt")).toBe("a");
		expect(readJournal(backupDir)).toMatchObject({ state: "applying", next: 1 });
		rmSync(join(root, "blocker"));
		expect(runMigration(spec(plan)).resumed).toBe(true);
		expect(read("blocker/b.txt")).toBe("b");
	});

	it("merges a directory into one that is there, and refuses a file in the way", () => {
		put("old/one.txt", "1");
		put("old/sub/two.txt", "2");
		put("new/keep.txt", "k");
		runMigration(spec(() => ({ backup: [], ops: [{ op: "move", from: "old", to: "new" }] })));
		expect([read("new/one.txt"), read("new/sub/two.txt"), read("new/keep.txt")]).toEqual(["1", "2", "k"]);
		expect(existsSync(join(root, "old"))).toBe(false);
		rollbackMigration({ backupDir, marker: marker() });
		expect([read("old/one.txt"), read("old/sub/two.txt"), read("new/keep.txt")]).toEqual(["1", "2", "k"]);
		expect(existsSync(join(root, "new/one.txt"))).toBe(false);
	});

	it("never moves through a link planted on the way", () => {
		const outside = join(base, "outside");
		mkdirSync(outside);
		put("a.txt", "a");
		symlinkSync(outside, join(root, "trap"));
		expect(() => runMigration(spec(() => ({ backup: [], ops: [{ op: "move", from: "a.txt", to: "trap/a.txt" }] })))).toThrow(MigrationError);
		expect(existsSync(join(outside, "a.txt"))).toBe(false);
		expect(read("a.txt")).toBe("a");
	});

	it("refuses paths that leave the root", () => {
		for (const bad of ["../x", "/etc/passwd", "a/../../x", "a\0b", ""]) {
			rmSync(backupDir, { recursive: true, force: true });
			expect(() => runMigration(spec(() => ({ backup: [], ops: [{ op: "move", from: "a", to: bad }] })))).toThrow(MigrationError);
		}
	});
});

describe("rollbackMigration", () => {
	it("restores the bytes, links as links, removes what was written, and removes the marker", () => {
		put("docs/a.md", "# A\n\nbody");
		put("idx.json", "[1]");
		symlinkSync("a.md", join(root, "docs", "link.md"));
		const m = marker();
		runMigration(spec(() => ({ backup: ["docs", "idx.json"], ops: [{ op: "move", from: "docs/a.md", to: "b/a.ydoc/index.md" }, { op: "write", path: "b/a.ydoc/index.md", data: "changed" }, { op: "write", path: "idx.json", data: "[2]" }, { op: "write", path: "fresh/new.json", data: "{}" }] }), m));
		expect(read("b/a.ydoc/index.md")).toBe("changed");
		const result = rollbackMigration({ backupDir, marker: m });
		expect(result.reversed).toBe(1);
		expect(read("docs/a.md")).toBe("# A\n\nbody");
		expect(read("idx.json")).toBe("[1]");
		expect(lstatSync(join(root, "docs", "link.md")).isSymbolicLink()).toBe(true);
		expect(readlinkSync(join(root, "docs", "link.md"))).toBe("a.md");
		expect(existsSync(join(root, "b"))).toBe(false);
		expect(existsSync(join(root, "fresh"))).toBe(false);
		expect(m.exists()).toBe(false);
		expect(readJournal(backupDir)?.state).toBe("rolled-back");
	});

	it("after a rollback, a new run starts afresh and keeps the old backup aside", () => {
		put("a.txt", "a");
		const plan = () => ({ backup: ["a.txt"], ops: [{ op: "move" as const, from: "a.txt", to: "n/a.txt" }] });
		runMigration(spec(plan));
		rollbackMigration({ backupDir, marker: marker() });
		expect(read("a.txt")).toBe("a");
		expect(runMigration(spec(plan)).migrated).toBe(true);
		expect(read("n/a.txt")).toBe("a");
		expect(readJournal(backupDir)?.state).toBe("done");
	});

	it("a crash while backing up rolls back to nothing changed", () => {
		put("a.txt", "a");
		mkdirSync(backupDir, { recursive: true });
		writeFileSync(join(backupDir, "migration.json"), JSON.stringify({ name: "t", root, state: "planned", startedAt: "", plan: { backup: ["a.txt"], ops: [] }, replaced: [], applied: [], next: 0 }));
		mkdirSync(join(backupDir, "files"));
		writeFileSync(join(backupDir, "files", "a.txt"), "partial");
		rollbackMigration({ backupDir, marker: marker() });
		expect(read("a.txt")).toBe("a");
	});

	it("without a backup, says so", () => {
		expect(() => rollbackMigration({ backupDir, marker: marker() })).toThrow(MigrationError);
	});
});
