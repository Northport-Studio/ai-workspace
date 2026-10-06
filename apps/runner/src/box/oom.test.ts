import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "bun:test";
import { killedMessage } from "../agent/turn.ts";
import type { BoxDriver, BoxMemory, BoxSpec } from "./driver.ts";
import { type BoxOom, OomWatcher, parseCgroupMemory, parseOomEvent, takeRecords } from "./oom.ts";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function box(): BoxSpec {
	const runDir = mkdtempSync(join(tmpdir(), "yard-oom-run-"));
	dirs.push(runDir);
	return { id: "ctr-ws_1-app", kind: "container", workspaceId: "ws_1", container: "app", user: "u", group: "g", uid: 1, gid: 1, home: runDir, workdir: runDir, runDir, gpu: false, env: {}, limits: {} };
}

function record(spec: BoxSpec, name: string, body: Record<string, unknown>) {
	mkdirSync(join(spec.runDir, "oom"), { recursive: true });
	writeFileSync(join(spec.runDir, "oom", name), JSON.stringify(body));
}

const GB4 = 4 * 1024 ** 3;

describe("reading a box's cgroup", () => {
	test("memory.events, memory.max and memory.peak; no limit is null", () => {
		expect(parseCgroupMemory("low 0\nhigh 0\nmax 12\noom 3\noom_kill 2\noom_group_kill 0\n---\n4294967296\n---\n4294963200\n")).toEqual({ oomKills: 2, limitBytes: GB4, peakBytes: 4294963200 });
		expect(parseCgroupMemory("oom_kill 0\n---\nmax\n---\n")).toEqual({ oomKills: 0, limitBytes: null, peakBytes: null });
		expect(parseCgroupMemory("cat: /sys/fs/cgroup/memory.events: No such file")).toBeNull();
	});

	test("a Docker oom event names its box by label; anything else is ignored", () => {
		const event = { status: "oom", id: "4f1c", from: "yard-box:latest", Type: "container", Action: "oom", Actor: { ID: "4f1c", Attributes: { image: "yard-box:latest", name: "yard-ctr-ws_1-app", "yard.box": "ctr-ws_1-app" } }, scope: "local", time: 1791259723, timeNano: 1791259723000000000 };
		expect(parseOomEvent(JSON.stringify(event))).toBe("ctr-ws_1-app");
		expect(parseOomEvent(JSON.stringify({ ...event, status: "die", Action: "die" }))).toBeNull();
		expect(parseOomEvent("not json")).toBeNull();
	});
});

describe("the box's kill records", () => {
	test("are taken oldest first and removed; files that are not records, and old ones, are dropped", () => {
		const spec = box();
		const now = Date.parse("2026-10-06T10:00:00Z");
		record(spec, "1791280000-12.json", { at: "2026-10-06T09:59:58Z", command: "bun run check", limitBytes: GB4, peakBytes: GB4, kills: 1 });
		record(spec, "1791279000-11.json", { at: "2026-10-06T09:59:00Z", command: "bun test", limitBytes: GB4, peakBytes: GB4, kills: 1 });
		record(spec, "1791200000-10.json", { at: "2026-10-05T09:00:00Z", command: "old", kills: 1 });
		writeFileSync(join(spec.runDir, "oom", "1791280001-13.json"), "{ not json");
		writeFileSync(join(spec.runDir, "oom", "notes.txt"), "x");
		expect(takeRecords(spec, now).map((r) => r.command)).toEqual(["bun test", "bun run check"]);
		expect(takeRecords(spec, now)).toEqual([]);
	});
});

/** A driver whose box's kill count the test sets. */
function driver(memory: { current: BoxMemory | null }): BoxDriver {
	return { name: "process", memory: async () => memory.current } as unknown as BoxDriver;
}

describe("the watcher", () => {
	test("a kill with a record is reported once, with its command and the turn in the box", async () => {
		const spec = box();
		const memory = { current: { oomKills: 0, limitBytes: GB4, peakBytes: 1e9 } as BoxMemory | null };
		const seen: BoxOom[] = [];
		const watcher = new OomWatcher({ driver: driver(memory), specs: () => [spec], busy: () => true, turnIn: () => "turn_1", emit: (e) => seen.push(e), settleMs: 1 });
		await watcher.check(spec, { read: true });
		expect(seen).toEqual([]);
		memory.current = { oomKills: 1, limitBytes: GB4, peakBytes: GB4 };
		record(spec, `${Math.floor(Date.now() / 1000)}-7.json`, { at: new Date().toISOString(), command: "bun run check", limitBytes: GB4, peakBytes: GB4, kills: 1 });
		await watcher.check(spec, { read: true });
		await watcher.check(spec, { read: true });
		expect(seen).toEqual([{ workspaceId: "ws_1", container: "app", at: expect.any(String), command: "bun run check", limitBytes: GB4, peakBytes: GB4, turnId: "turn_1" }]);
	});

	test("a rise in the count without a record is a process outside any bash command; a kill the turn reported is not repeated", async () => {
		const spec = box();
		const memory = { current: { oomKills: 3, limitBytes: GB4, peakBytes: GB4 } as BoxMemory | null };
		const seen: BoxOom[] = [];
		const watcher = new OomWatcher({ driver: driver(memory), specs: () => [spec], busy: () => true, turnIn: () => null, emit: (e) => seen.push(e), settleMs: 1 });
		// The first look only learns where the count is: kills before the runner was watching are not news.
		await watcher.check(spec, { read: true });
		memory.current = { oomKills: 4, limitBytes: GB4, peakBytes: GB4 };
		await watcher.check(spec, { read: true });
		expect(seen.map((e) => e.command)).toEqual([null]);
		memory.current = { oomKills: 5, limitBytes: GB4, peakBytes: GB4 };
		watcher.seen(spec.id, 5);
		await watcher.check(spec, { read: true });
		expect(seen).toHaveLength(1);
	});

	test("without a cgroup to read (the process driver), records alone are reported", async () => {
		const spec = box();
		const seen: BoxOom[] = [];
		const watcher = new OomWatcher({ driver: driver({ current: null }), specs: () => [spec], busy: () => false, turnIn: () => null, emit: (e) => seen.push(e) });
		record(spec, `${Math.floor(Date.now() / 1000)}-8.json`, { at: new Date().toISOString(), command: "make", limitBytes: 268435456, peakBytes: 268435456, kills: 1 });
		await watcher.check(spec);
		expect(seen).toEqual([expect.objectContaining({ command: "make", limitBytes: 268435456, peakBytes: 268435456, turnId: null })]);
	});
});

describe("an agent CLI that exits 137", () => {
	test("is said to be killed for memory only when the box's kill count rose during the turn", () => {
		expect(killedMessage({ oomKills: 0, limitBytes: GB4, peakBytes: 1e9 }, { oomKills: 1, limitBytes: GB4, peakBytes: GB4 })).toBe("The agent was killed: the box hit its 4 GB memory limit (peak 4.0 GB).");
		expect(killedMessage({ oomKills: 1, limitBytes: GB4, peakBytes: GB4 }, { oomKills: 1, limitBytes: GB4, peakBytes: GB4 })).toBe("The agent was stopped or killed (exit 137), not for lack of memory.");
		expect(killedMessage(null, null)).not.toContain("memory");
	});
});
