// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { queueEntries, type MergeQueuePlace } from "./merge-queue.ts";

const project = (id: string, title: string, mergeQueue: MergeQueuePlace | null) => ({ id, slug: id, title, mergeQueue });
const place = (state: MergeQueuePlace["state"], position: number, paused = false): MergeQueuePlace => ({ state, position, error: state === "failed" ? "conflicts" : null, paused });

describe("queueEntries", () => {
	test("lists the active projects by their place in the queue, not in the order given", () => {
		const list = [project("c", "Gamma", place("queued", 3)), project("a", "Alpha", place("merging", 1)), project("b", "Beta", place("queued", 2))];
		const entries = queueEntries(list);
		expect(entries.map((entry) => entry.container.id)).toEqual(["a", "b", "c"]);
		expect(entries.map((entry) => entry.position)).toEqual([1, 2, 3]);
		expect(entries.map((entry) => entry.caption?.label)).toEqual(["Merging", "Queued #2", "Queued #3"]);
	});

	test("puts the failed ones last, by title, without a place", () => {
		const list = [project("f2", "Zeta", place("failed", 0)), project("q", "Queued", place("queued", 1)), project("f1", "Eta", place("failed", 0))];
		const entries = queueEntries(list);
		expect(entries.map((entry) => entry.container.id)).toEqual(["q", "f1", "f2"]);
		expect(entries.slice(1).every((entry) => entry.failed && entry.position === null && entry.caption?.label === "Merge failed" && entry.caption.tone === "red")).toBe(true);
	});

	test("leaves out projects not in the queue, merged or removed", () => {
		const list = [project("n", "None", null), project("m", "Merged", place("merged", 0)), project("r", "Removed", place("removed", 0)), project("q", "Queued", place("checks", 1))];
		expect(queueEntries(list).map((entry) => entry.container.id)).toEqual(["q"]);
		expect(queueEntries([])).toEqual([]);
	});

	test("says when the queue is paused", () => {
		const entries = queueEntries([project("q", "Queued", place("queued", 1, true))]);
		expect(entries[0]?.paused).toBe(true);
		expect(entries[0]?.caption?.label).toBe("Queue paused");
	});
});
