import { describe, expect, test } from "bun:test";
import { JITTER, Scheduler } from "./scheduler.ts";

/** A lock like `Cluster.leader`: only the process that holds `name` runs the job. */
const lockOn = (held: Set<string>, mine: boolean) => async (name: string, job: () => Promise<void>) => {
	if (!mine || held.has(name)) return;
	held.add(name);
	try {
		await job();
	} finally {
		held.delete(name);
	}
};

describe("Scheduler", () => {
	test("a leader job runs on the process that holds its lock only; a per-process job runs on every process", async () => {
		const runs: string[] = [];
		const held = new Set<string>();
		const a = new Scheduler(lockOn(held, true));
		const b = new Scheduler(lockOn(held, false));
		for (const [who, s] of [["a", a], ["b", b]] as const) {
			s.every("sweep", 10, () => void runs.push(`${who}:sweep`));
			s.every("local", 10, () => void runs.push(`${who}:local`), { leader: false });
		}
		await Bun.sleep(60);
		a.stop();
		b.stop();
		expect(runs).toContain("a:sweep");
		expect(runs).not.toContain("b:sweep");
		expect(runs).toContain("a:local");
		expect(runs).toContain("b:local");
	});

	test("waits stay within ±10 % of the period", () => {
		const low = new Scheduler(async (_n, job) => job(), () => 0);
		const high = new Scheduler(async (_n, job) => job(), () => 1);
		expect(low.jittered(60_000)).toBe(60_000 * (1 - JITTER));
		expect(high.jittered(60_000)).toBe(60_000 * (1 + JITTER));
	});

	test("a failing job is logged and runs again; nothing runs after stop or cancel", async () => {
		let failing = 0;
		let cancelled = 0;
		const s = new Scheduler(async (_n, job) => job());
		const error = console.error;
		console.error = () => {};
		try {
			s.every("fails", 5, () => {
				failing++;
				throw new Error("boom");
			});
			const cancel = s.every("cancelled", 5, () => void cancelled++, { firstMs: 30 });
			cancel();
			await Bun.sleep(40);
			expect(failing).toBeGreaterThan(1);
			s.stop();
			const after = failing;
			await Bun.sleep(30);
			expect(failing).toBe(after);
			expect(cancelled).toBe(0);
		} finally {
			console.error = error;
		}
	});
});
