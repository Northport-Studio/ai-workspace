import { afterAll, beforeAll, expect, test } from "bun:test";
import type { ContainerRow } from "./containers.ts";
import { createTestApp, type TestApp } from "../testing/harness.ts";

/**
 * Refreshes of one project take turns (`Containers.refresh`). Two that overlapped used to store their measures in the
 * order they finished: a merge read as half done just before its commit could be stored after the clean one, and the
 * page kept saying the merge was half done.
 */
let t: TestApp;
beforeAll(async () => {
	t = await createTestApp();
}, 60_000);
afterAll(() => t.close());

test("a refresh asked while another runs measures after it, so the newer measure is the one kept", async () => {
	const containers = t.deps.containers as unknown as { measure: (row: ContainerRow) => Promise<ContainerRow>; refresh: (row: ContainerRow) => Promise<ContainerRow> };
	const order: string[] = [];
	let release!: () => void;
	const slow = new Promise<void>((resolve) => (release = resolve));
	let calls = 0;
	containers.measure = async (row) => {
		const n = ++calls;
		order.push(`start ${n}`);
		// The first measure is the one taken while the merge was open, and its answer is slow to come.
		if (n === 1) await slow;
		order.push(`end ${n}`);
		return row;
	};
	const row = { id: "ctr_refresh_order", title: "Merge" } as ContainerRow;
	const first = containers.refresh(row);
	const second = containers.refresh(row);
	await Bun.sleep(20);
	expect(order).toEqual(["start 1"]);
	release();
	await Promise.all([first, second]);
	expect(order).toEqual(["start 1", "end 1", "start 2", "end 2"]);
});

test("a refresh that fails does not hold up the next one", async () => {
	const containers = t.deps.containers as unknown as { measure: (row: ContainerRow) => Promise<ContainerRow>; refresh: (row: ContainerRow) => Promise<ContainerRow> };
	let calls = 0;
	containers.measure = async (row) => {
		if (++calls === 1) throw new Error("runner went away");
		return row;
	};
	const row = { id: "ctr_refresh_fail" } as ContainerRow;
	const failed = containers.refresh(row);
	const next = containers.refresh(row);
	await expect(failed).rejects.toThrow("runner went away");
	expect((await next).id).toBe(row.id);
});
