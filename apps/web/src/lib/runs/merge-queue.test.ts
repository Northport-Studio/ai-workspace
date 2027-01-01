// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { MergeQueue, MergeQueueItem } from "@yard/shared/contract";
import { MergeQueues, reordered, type MergeQueueApi } from "./merge-queue.svelte.ts";

const item = (containerId: string, state: MergeQueueItem["state"], position: number | null): MergeQueueItem =>
	({ id: `mqi_${containerId}`, containerId, slug: containerId, title: containerId, state, position, method: "squash", closeAfter: true, into: null, attempts: 0, error: null, queuedBy: { id: "u", name: "Alex" }, createdAt: "", updatedAt: "", finishedAt: null }) as MergeQueueItem;
const queue = (): MergeQueue => ({ items: [item("w", "merging", 1), item("a", "queued", 2), item("b", "queued", 3), item("c", "queued", 4), item("f", "failed", null)], waitForChecks: false, paused: null });

function fake(over: Partial<MergeQueueApi> = {}): MergeQueueApi & { orders: string[][]; toasts: string[] } {
	const orders: string[][] = [];
	const toasts: string[] = [];
	return {
		orders,
		toasts,
		load: async () => queue(),
		order: async (_p, ids) => (orders.push(ids), reordered(queue(), ids)),
		retry: async () => queue(),
		remove: async () => {},
		pause: async () => queue(),
		resume: async () => queue(),
		follow: () => () => {},
		toast: (text) => void toasts.push(text),
		...over,
	};
}

const slugs = (q: MergeQueue | undefined) => (q?.items ?? []).map((i) => `${i.slug}${i.position ?? "-"}`);

describe("MergeQueues", () => {
	test("a drop puts the item before the row it lands on; the one being merged keeps its place", async () => {
		const api = fake();
		const queues = new MergeQueues(api, () => ({ projects: [{ id: "p", key: "P", name: "P" }] }));
		await queues.load();
		await queues.move("p", "c", "a");
		expect(api.orders).toEqual([["c", "a", "b"]]);
		expect(slugs(queues.queues.p)).toEqual(["w1", "c2", "a3", "b4", "f-"]);
	});

	test("Alt+arrow steps one place, and nothing is sent when the order does not change", async () => {
		const api = fake();
		const queues = new MergeQueues(api, () => ({ projects: [{ id: "p", key: "P", name: "P" }] }));
		await queues.load();
		await queues.step("p", "a", -1);
		await queues.move("p", "b", "c");
		await queues.step("p", "b", 1);
		// "a" is first already, and "b" is before "c" already: only the last step moves something.
		expect(api.orders).toEqual([["a", "c", "b"]]);
	});

	test("a refused move is put back, with the API's words", async () => {
		const api = fake({ order: async () => Promise.reject(new Error("Only projects still waiting in the merge queue can be moved.")) });
		const queues = new MergeQueues(api, () => ({ projects: [{ id: "p", key: "P", name: "P" }] }));
		await queues.load();
		await queues.move("p", "c", null);
		await queues.move("p", "a", null);
		expect(slugs(queues.queues.p)).toEqual(["w1", "a2", "b3", "c4", "f-"]);
		expect(api.toasts[0]).toContain("still waiting");
	});
});
