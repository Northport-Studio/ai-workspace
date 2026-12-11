// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { queueEntries, queueRowStatus, type MergeQueuePlace } from "./merge-queue.ts";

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

describe("queueRowStatus", () => {
	test("a project out of the queue keeps its own state word", () => {
		expect(queueRowStatus({ mergeQueue: null })).toBeNull();
		expect(queueRowStatus({ mergeQueue: place("merged", 0) })).toBeNull();
	});

	test("its place in the queue replaces Ready to merge in the sidebar", () => {
		expect(queueRowStatus({ mergeQueue: place("queued", 2) })).toEqual({ label: "Queued #2", tone: "neutral", spin: false, title: "Merge queue: Queued #2" });
		expect(queueRowStatus({ mergeQueue: place("merging", 1) })).toMatchObject({ label: "Merging", tone: "info", spin: true });
		expect(queueRowStatus({ mergeQueue: place("resolving", 1) })).toMatchObject({ label: "Resolving conflicts", tone: "warn", spin: true });
		expect(queueRowStatus({ mergeQueue: place("queued", 1, true) })).toMatchObject({ label: "Queue paused", tone: "warn", spin: false });
		expect(queueRowStatus({ mergeQueue: place("failed", 0) })).toEqual({ label: "Merge failed", tone: "danger", spin: false, title: "Merge failed: conflicts" });
	});
});
