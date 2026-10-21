import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import type { HostExec } from "./exec.ts";
import { runtimeStatusPath } from "./instance-lock.ts";
import { LoopLag } from "./loop-lag.ts";
import { readPreviousExit } from "./previous-exit.ts";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const dataDir = () => {
	const dir = mkdtempSync(join(tmpdir(), "yard-previous-exit-"));
	dirs.push(dir);
	return dir;
};
const logged = (spy: { mock: { calls: unknown[][] } }, tag: string): Record<string, unknown>[] => spy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>).filter((l) => l.tag === tag);

describe("how the previous runner process ended", () => {
	test("a clean stop leaves no status behind: nothing to say", async () => {
		const exec: HostExec = async () => ({ code: 1, stdout: "", stderr: "" });
		expect(await readPreviousExit(dataDir(), exec, { inContainer: true })).toBeNull();
	});

	test("a status left behind means the process died; in a container Docker says whether memory killed it and how often it restarted", async () => {
		const dir = dataDir();
		writeFileSync(runtimeStatusPath(dir), JSON.stringify({ pid: 1, startedAt: "2026-10-21T10:00:00.000Z" }));
		const calls: string[][] = [];
		// Docker cleared OOMKilled when it started the container again; its events still have the kill.
		const exec: HostExec = async (argv) => {
			calls.push(argv);
			return argv[1] === "inspect" ? { code: 0, stdout: "false|4\n", stderr: "" } : { code: 0, stdout: "oom\n", stderr: "" };
		};
		const spy = spyOn(console, "log").mockImplementation(() => {});
		try {
			expect(await readPreviousExit(dir, exec, { inContainer: true, container: "runner-1" })).toEqual({ startedAt: "2026-10-21T10:00:00.000Z", oomKilled: true, restartCount: 4 });
			expect(logged(spy, "runner_previous_exit")).toEqual([expect.objectContaining({ cleanly: false, oomKilled: true, restartCount: 4 })]);
		} finally {
			spy.mockRestore();
		}
		expect(calls[1]).toEqual(expect.arrayContaining(["events", "--since", "2026-10-21T10:00:00.000Z", "container=runner-1", "event=oom"]));
	});

	test("outside a container only the start time is known", async () => {
		const dir = dataDir();
		writeFileSync(runtimeStatusPath(dir), JSON.stringify({ pid: 1, startedAt: "2026-10-21T10:00:00.000Z" }));
		const spy = spyOn(console, "log").mockImplementation(() => {});
		try {
			expect(await readPreviousExit(dir, async () => ({ code: 127, stdout: "", stderr: "" }), { inContainer: false })).toEqual({ startedAt: "2026-10-21T10:00:00.000Z", oomKilled: null, restartCount: null });
		} finally {
			spy.mockRestore();
		}
	});
});

describe("event-loop lag", () => {
	test("a tick more than 2 s late is logged; the worst lag of the last minute is what the pongs carry", () => {
		let now = 0;
		const lag = new LoopLag({ everyMs: 500, now: () => now });
		const spy = spyOn(console, "log").mockImplementation(() => {});
		try {
			lag.start();
			lag.stop();
			now = 600;
			lag.tick();
			expect(lag.worst()).toBe(100);
			now = 600 + 500 + 3_000;
			lag.tick();
			expect(lag.worst()).toBe(3_000);
			expect(logged(spy, "event_loop_stalled")).toEqual([expect.objectContaining({ lagMs: 3_000 })]);
			// A minute on, it is forgotten.
			expect(lag.worst(now + 61_000)).toBe(0);
		} finally {
			spy.mockRestore();
		}
	});
});
