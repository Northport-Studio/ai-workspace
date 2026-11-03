import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "bun:test";
import type { BoxSpec } from "./driver.ts";
import { KILL_RECORD_MAX_AGE_MS, KILLS_DIR, readKills, recordKill } from "./kills.ts";

const HOOK = join(import.meta.dir, "..", "..", "..", "..", "docker", "box", "yard-oom.sh");
const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function box(): Pick<BoxSpec, "id" | "runDir"> {
	const runDir = mkdtempSync(join(tmpdir(), "yard-kills-"));
	dirs.push(runDir);
	return { id: "ctr-ws_1-app", runDir };
}

describe("the kill ledger", () => {
	test("a record is written before the signal and read back; old ones and files that are not records go", () => {
		const spec = box();
		const now = Date.parse("2026-11-03T10:00:00Z");
		recordKill(spec, { reason: "leftovers_stopped", by: "Yard", turnId: "evc_a", pids: [42, 43], box: false }, now - KILL_RECORD_MAX_AGE_MS - 1_000);
		recordKill(spec, { reason: "idle_stop", by: "Yard", turnId: null, pids: [], box: true }, now - 60_000);
		mkdirSync(join(spec.runDir, KILLS_DIR), { recursive: true });
		writeFileSync(join(spec.runDir, KILLS_DIR, "1793700000-1.json"), "{ not json");
		writeFileSync(join(spec.runDir, KILLS_DIR, "notes.txt"), "planted by the box");
		expect(readKills(spec, now)).toEqual([{ at: new Date(now - 60_000).toISOString(), reason: "idle_stop", by: "Yard", turnId: null, pids: [], box: true }]);
		// The old record, the broken one and the planted file are gone; the one that still counts stays.
		expect(readdirSync(join(spec.runDir, KILLS_DIR))).toHaveLength(1);
	});

	test("a run directory that cannot be written does not stop the stop", () => {
		expect(() => recordKill({ id: "gone", runDir: "/nonexistent/yard/run" }, { reason: "box_removed", by: "Yard", turnId: null, pids: [], box: true })).not.toThrow();
	});
});

/** A bash command with the box's hook, against a stand-in cgroup and ledger. */
function hooked(spec: Pick<BoxSpec, "runDir">, script: string, env: Record<string, string> = {}) {
	const cgroup = join(spec.runDir, "cgroup");
	const res = Bun.spawnSync(["bash", "-c", script], {
		env: { PATH: process.env.PATH ?? "", BASH_ENV: HOOK, YARD_OOM_CGROUP: cgroup, YARD_OOM_RECORDS: join(spec.runDir, "oom"), YARD_KILLS: join(spec.runDir, KILLS_DIR), ...env },
		stdout: "pipe",
		stderr: "pipe",
	});
	return { code: res.exitCode, stderr: res.stderr.toString() };
}

function cgroup(spec: Pick<BoxSpec, "runDir">, max: string) {
	const dir = join(spec.runDir, "cgroup");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "memory.events"), "oom 0\noom_kill 0\n");
	writeFileSync(join(dir, "memory.max"), `${max}\n`);
	writeFileSync(join(dir, "memory.peak"), "268431360\n");
	writeFileSync(join(dir, "pids.events"), "max 0\n");
	writeFileSync(join(dir, "pids.max"), "8192\n");
	return dir;
}

describe("the box's hook names what ended a command", () => {
	test("a memory kill, as before", () => {
		const spec = box();
		const dir = cgroup(spec, "268435456");
		const res = hooked(spec, `printf 'oom 1\\noom_kill 1\\n' > ${dir}/memory.events; exit 137`);
		expect(res.code).toBe(137);
		expect(res.stderr).toContain("was killed: the box hit its 256 MB memory limit (peak 256 MB). Run the tests in smaller batches or one file at a time.");
		expect(res.stderr).not.toContain("not memory");
	});

	test("the box's task limit: a failure while it refused a fork names it, and is not a memory kill", () => {
		const spec = box();
		const dir = cgroup(spec, "max");
		const res = hooked(spec, `printf 'max 2\\n' > ${dir}/pids.events; exit 1`);
		expect(res.code).toBe(1);
		expect(res.stderr).toMatch(/^yard: `.*` failed: the box reached its limit of 8192 processes and threads, so some could not start\. Run fewer test files at once\.\n$/);
		// It worked even though the limit was hit: nothing to say.
		cgroup(spec, "max");
		expect(hooked(spec, `printf 'max 2\\n' > ${dir}/pids.events; exit 0`).stderr).toBe("");
	});

	test("a stop by Yard: a record for this shell, written after it started, says why", () => {
		const spec = box();
		cgroup(spec, "max");
		// What the runner writes (`recordKill`) before it signals; here the shell writes it for itself, by its own pid.
		const runner = join(import.meta.dir, "kills.ts");
		const script = `bun -e 'import { recordKill } from "${runner}"; recordKill({ id: "b", runDir: process.argv[1] }, { reason: "leftovers_stopped", by: "Yard", turnId: null, pids: [Number(process.argv[2])], box: false })' ${spec.runDir} $$; sleep 30 & p=$!; kill -TERM $p; wait $p`;
		const res = hooked(spec, script);
		expect(res.code).toBe(143);
		expect(res.stderr).toContain("was stopped by Yard: an earlier session left it running, and a new turn started in this box.");
	});

	test("a record of the shell's turn or the whole box counts too; one from before the command started does not", () => {
		const spec = box();
		cgroup(spec, "max");
		recordKill(spec, { reason: "user_stopped", by: "Alex Kim", turnId: "evc_mine", pids: [], box: false });
		const turn = hooked(spec, "sleep 30 & kill -TERM $!; wait $!", { YARD_TURN: "evc_mine" });
		expect(turn.stderr).toContain("was stopped by Yard: Alex Kim stopped it.");
		expect(hooked(spec, "sleep 30 & kill -TERM $!; wait $!", { YARD_TURN: "evc_other" }).stderr).toBe("");

		const old = box();
		cgroup(old, "max");
		recordKill(old, { reason: "idle_stop", by: "Yard", turnId: null, pids: [], box: true }, Date.now() - 5_000);
		expect(hooked(old, "sleep 30 & kill -KILL $!; wait $!").stderr).toContain("was killed by a signal from inside the box (not memory, not Yard)");
	});

	test("an exit 137 nothing explains: a SIGKILL from inside the box, not memory and not Yard; a plain failure says nothing", () => {
		const spec = box();
		cgroup(spec, "max");
		const res = hooked(spec, "sleep 30 & kill -9 $!; wait $!");
		expect(res.code).toBe(137);
		expect(res.stderr).toContain("was killed by a signal from inside the box (not memory, not Yard)");
		expect(res.stderr).not.toContain("memory limit");
		expect(hooked(spec, "exit 3")).toEqual({ code: 3, stderr: "" });
		// SIGTERM without a record is not called a kill.
		expect(hooked(spec, "sleep 30 & kill -TERM $!; wait $!").stderr).toBe("");
	});
});
