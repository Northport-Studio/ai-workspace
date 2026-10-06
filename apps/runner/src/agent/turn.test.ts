import { describe, expect, test } from "bun:test";
import { agentArgv } from "./turn.ts";

describe("agent priority", () => {
	test("in a box the agent CLI runs under nice 10 and best-effort ionice 7", () => {
		expect(agentArgv({ name: "docker" }, ["claude", "-p"])).toEqual(["nice", "-n", "10", "ionice", "-c", "2", "-n", "7", "claude", "-p"]);
	});

	test.skipIf(process.platform !== "linux" || !Bun.which("nice") || !Bun.which("ionice"))("what the agent starts inherits the lower priority", () => {
		const niceOf = (argv: string[]) => Bun.spawnSync(argv).stdout.toString().trim();
		const base = Number(niceOf(["sh", "-c", "ps -o ni= -p $$"]));
		// A shell the agent starts, and a child of that shell, as a build or a test would be.
		expect(Number(niceOf(agentArgv({ name: "process" }, ["sh", "-c", "sh -c 'ps -o ni= -p $$'"])))).toBe(Math.min(19, base + 10));
		expect(Bun.spawnSync(agentArgv({ name: "process" }, ["sh", "-c", "ionice -p $$"])).stdout.toString()).toMatch(/best-effort: prio 7/);
	});
});
