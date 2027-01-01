import { describe, expect, test } from "bun:test";
import { diagnose } from "./diagnose.ts";

const box = { id: "rnr_box", name: "box-eu-2", kind: "box" as const, online: false };
const mac = { id: "rnr_mac", name: "studio-mac", kind: "computer" as const, online: true };

describe("diagnose (W42): rule-based causes", () => {
	test("machine offline: wake the box, or retry on another machine", () => {
		const d = diagnose({ machine: box, others: [mac], canWake: true });
		expect(d?.cause).toBe("machine_offline");
		expect(d?.fixes).toEqual([
			{ kind: "wake", machineId: "rnr_box" },
			{ kind: "retry_on", machineId: "rnr_mac" },
		]);
		expect(d?.text).toContain("box-eu-2");
	});

	test("machine offline: no wake when the org does not wake boxes, nor for a computer", () => {
		expect(diagnose({ machine: box, others: [], canWake: false })?.fixes).toEqual([]);
		expect(diagnose({ machine: { ...mac, online: false }, others: [], canWake: true })?.fixes).toEqual([]);
	});

	test("runner_offline error with no machine known is still the machine", () => {
		expect(diagnose({ errorCode: "runner_offline" })?.cause).toBe("machine_offline");
	});

	test("box OOM kill: names the command and the memory", () => {
		const d = diagnose({ machine: mac, oom: { command: "bun test", peakBytes: 4 * 1_048_576 * 1024, limitBytes: 4 * 1_048_576 * 1024 } });
		expect(d?.cause).toBe("box_oom");
		expect(d?.text).toContain("`bun test`");
		expect(d?.text).toContain("4096 MB");
		expect(d?.fixes).toEqual([{ kind: "retry" }]);
	});

	test("usage limit: says when it comes back", () => {
		const d = diagnose({ usageLimit: { resetsAt: new Date("2026-03-04T15:00:00Z") } });
		expect(d?.cause).toBe("usage_limit");
		expect(d?.text).toContain("15:00");
	});

	test("tests failing on base too (criterion_block)", () => {
		const d = diagnose({ failsOnBase: [{ criterion: "Login works", failures: 2 }] });
		expect(d?.cause).toBe("fails_on_base");
		expect(d?.text).toContain("2 failing tests fail on the base branch too");
	});

	test("timeout", () => {
		expect(diagnose({ timedOut: true })?.cause).toBe("timeout");
	});

	test("nothing known: no diagnosis", () => {
		expect(diagnose({ machine: mac })).toBeNull();
	});

	test("order: an offline machine explains more than its OOM", () => {
		expect(diagnose({ machine: box, oom: { command: null, peakBytes: null, limitBytes: null } })?.cause).toBe("machine_offline");
	});
});
