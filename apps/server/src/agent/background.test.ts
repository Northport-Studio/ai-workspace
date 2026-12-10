import { describe, expect, test } from "bun:test";
import { roots, type TaggedProcess, yardRunWork } from "./background.ts";

const p = (pid: number, ppid: number, args: string): TaggedProcess => ({ pid, ppid, pgid: pid, turn: "evc_t", box: "ws-1", startedAt: 1, cwd: "/w", args });

describe("what a turn left, as the chat lists it", () => {
	test("a check through `yard run` is one row: its supervisor, not the `yard run` that follows it nor the shell above that", () => {
		const left = [
			p(10, 1, "sh -c bun /opt/yard/yard.ts run -- sh e2e.sh"),
			p(11, 10, "bun /opt/yard/yard.ts run -- sh e2e.sh"),
			// Started by `sh` and orphaned at once: its parent is the box's init.
			p(20, 1, "/usr/local/bin/bun /opt/yard/yard.ts run --supervise /run/yard/runs/a-1 --follower 11 -- sh e2e.sh"),
			p(21, 20, "sh e2e.sh"),
			p(30, 1, "bunx vite dev --port 5173"),
		];
		expect(roots(left).map((r) => r.pid)).toEqual([20, 30]);
		// Once the follower is gone (its shell was ended), the supervisor is the row all the same.
		expect(roots(left.filter((r) => r.pid !== 10 && r.pid !== 11)).map((r) => r.pid)).toEqual([20, 30]);
		// All of it is the check's: never stopped as a leftover.
		expect(yardRunWork(left, null).map((r) => r.pid).sort()).toEqual([10, 11, 20, 21]);
	});
});
