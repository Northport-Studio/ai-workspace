import { describe, expect, test } from "bun:test";
import { agentsAtOnceNote, agentsThatFit, belowMinimum, MINIMUM, RECOMMENDED, SIZES, sizeFor } from "./sizing.ts";

const GIB = 1024 ** 3;

describe("sizing", () => {
	test("the table: minimum, Solo, team of 5 and team of 10", () => {
		expect(SIZES.map((s) => [s.id, s.agentsAtOnce, s.cpus, s.memoryGb, s.diskGb])).toEqual([
			["minimum", 1, 2, 4, 20],
			["solo", 2, 4, 8, 40],
			["team5", 4, 8, 16, 80],
			["team10", 8, 16, 32, 160],
		]);
		expect(MINIMUM).toMatchObject({ cpus: 2, memoryGb: 4 });
		expect(RECOMMENDED).toMatchObject({ cpus: 4, memoryGb: 8 });
		expect(sizeFor({ agentsAtOnce: 0 })).toEqual(sizeFor({ agentsAtOnce: 1 }));
	});

	test("how many agents a machine's memory fits, a little short of the sold size included", () => {
		expect(agentsThatFit(2 * GIB)).toBe(0);
		expect(agentsThatFit(3.8 * GIB)).toBe(1);
		expect(agentsThatFit(15.6 * GIB)).toBe(4);
		expect(agentsThatFit(32 * GIB)).toBe(8);
	});

	test("below the minimum: a warning in words; nothing for a machine that fits", () => {
		expect(belowMinimum({ cpus: 4, memBytes: 2 * GIB })).toBe("This computer has 2 GB of memory; agents need at least 4 GB.");
		expect(belowMinimum({ cpus: 1, memBytes: 8 * GIB })).toBe("This computer has 1 CPU; agents need at least 2.");
		expect(belowMinimum({ cpus: 2, memBytes: 3.8 * GIB })).toBeNull();
		expect(belowMinimum({})).toBeNull();
	});

	test("agents at once above what the memory fits gets a note with the number", () => {
		expect(agentsAtOnceNote(4, 8 * GIB)).toBe("This machine has 8 GB of memory, which fits 2 agents at once. More still run, but slower.");
		expect(agentsAtOnceNote(2, 8 * GIB)).toBeNull();
		expect(agentsAtOnceNote(1, 2 * GIB)).toBeNull();
		expect(agentsAtOnceNote(4, null)).toBeNull();
	});
});
