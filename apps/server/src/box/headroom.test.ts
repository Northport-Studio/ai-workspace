import { describe, expect, test } from "bun:test";
import type { BoxDriver, BoxSpec } from "./driver.ts";
import { MemoryHeadroom } from "./headroom.ts";

const GB = 1024 ** 3;
const spec = { id: "ws-ws_1", limits: { memory: "4096m" } } as BoxSpec;

/** A Docker-like driver that records each limit it was asked to set. */
function setup(options: { available?: number | null; loadOk?: boolean; capMs?: number } = {}) {
	const set: string[] = [];
	const driver = { name: "docker", running: async () => true, setMemory: async (_spec: BoxSpec, memory: string) => (set.push(memory), true) } as unknown as BoxDriver;
	const state = { available: options.available === undefined ? 64 * GB : options.available, loadOk: options.loadOk ?? true };
	const headroom = new MemoryHeadroom({ driver, available: () => state.available, loadOk: () => state.loadOk, capMs: options.capMs });
	return { headroom, set, state };
}

describe("memory a check run borrows", () => {
	test("raised in place while any raise holds, back to the workspace's limit when the last is released", async () => {
		const { headroom, set } = setup();
		expect(await headroom.raise(spec, 8192)).toMatchObject({ applied: true, memoryMb: 8192 });
		// A second run asking for less shares the raise.
		expect(await headroom.raise(spec, 6144)).toMatchObject({ applied: true, memoryMb: 8192 });
		await headroom.release(spec.id);
		expect(set).toEqual(["8192m"]);
		await headroom.release(spec.id);
		expect(set).toEqual(["8192m", "4096m"]);
		expect(headroom.current(spec.id)).toBeNull();
	});

	test("only when the machine has the extra plus a 1 GB margin, and its load is normal", async () => {
		// 4 GB more needs 5 GB free.
		const tight = setup({ available: 4.5 * GB });
		expect(await tight.headroom.raise(spec, 8192)).toMatchObject({ applied: false, reason: "no_headroom", memoryMb: 4096, message: expect.stringContaining("runs at the normal 4 GB limit") });
		expect(tight.set).toEqual([]);
		const busy = setup({ loadOk: false });
		expect(await busy.headroom.raise(spec, 8192)).toMatchObject({ applied: false, reason: "no_headroom", message: expect.stringContaining("heavy load") });
		expect(await setup({ available: 5.5 * GB }).headroom.raise(spec, 8192)).toMatchObject({ applied: true });
	});

	test("without a workspace limit there is nothing to raise; a stopped box or an hour gives the memory back", async () => {
		expect(await setup().headroom.raise({ ...spec, limits: {} }, 8192)).toMatchObject({ applied: false, reason: "no_limit" });
		const stopped = setup();
		await stopped.headroom.raise(spec, 8192);
		await stopped.headroom.stopped(spec.id);
		expect(stopped.set).toEqual(["8192m", "4096m"]);
		const capped = setup({ capMs: 20 });
		await capped.headroom.raise(spec, 8192);
		await Bun.sleep(60);
		expect(capped.set).toEqual(["8192m", "4096m"]);
		// A release after the cap changes nothing more.
		await capped.headroom.release(spec.id);
		expect(capped.set).toEqual(["8192m", "4096m"]);
	});
});
