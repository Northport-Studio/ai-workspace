/* Follow-ups back into the item's conversation: a report's follow-up as a child item the thread links, a failed run card as a draft for the agent. */
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Item } from "@yard/shared/contract";
import { followUpNote, ItemFollowUps, runFollowUp, type FollowUpDeps } from "./follow-up.svelte.ts";

function harness(fail = false) {
	const calls = { created: [] as unknown[], notes: [] as string[], drafts: [] as string[], toasts: [] as string[] };
	const deps: FollowUpDeps = {
		create: async (project, body) => {
			if (fail) throw new Error("No room");
			calls.created.push({ project, ...body });
			return { id: "itm_2", key: "SHED-9", title: body.title } as Item;
		},
		note: async (text) => (calls.notes.push(text), true),
		draft: (text) => void calls.drafts.push(text),
		toast: (text) => void calls.toasts.push(text),
		href: (key) => `/acme/SHED/items/${key}`,
	};
	return { calls, f: new ItemFollowUps(deps, () => ({ id: "itm_1", projectId: "ws_1", key: "SHED-4" })) };
}

describe("item follow-ups", () => {
	test("a report's follow-up becomes a child item, and the thread links it", async () => {
		const { calls, f } = harness();
		const made = await f.fromReport("  Cache the thumbnails ", "They are made on every load.");
		expect(made?.key).toBe("SHED-9");
		expect(calls.created).toEqual([{ project: "ws_1", title: "Cache the thumbnails", parentId: "itm_1", kind: "task" }]);
		expect(calls.notes).toEqual(["Follow-up [SHED-9 Cache the thumbnails](/acme/SHED/items/SHED-9) made from the report.\n\nThey are made on every load."]);
		expect(calls.toasts[0]).toContain("SHED-9");
		expect(f.busy).toBeNull();
	});

	test("one that cannot be made says why and posts nothing", async () => {
		const { calls, f } = harness(true);
		expect(await f.fromReport("Cache", "")).toBeNull();
		expect(calls.notes).toEqual([]);
		expect(calls.toasts).toEqual(["No room"]);
	});

	test("a failed run card drafts what to do next; a good one drafts nothing", () => {
		const { calls, f } = harness();
		expect(f.fromRun({ status: "done", error: null, tests: null })).toBe(false);
		expect(f.fromRun({ status: "failed", error: "bun: command not found", tests: { passed: 3, failed: 2, skipped: 0, command: "bun test" } })).toBe(true);
		expect(calls.drafts[0]).toBe("The last turn stopped: bun: command not found 2 tests failed in `bun test`.\nLook into why, fix it, and run the checks again.");
		expect(runFollowUp({ status: "failed", error: null, tests: null })).toContain("did not finish");
		expect(followUpNote({ key: "A-1", title: "T" }, "/x", "")).toBe("Follow-up [A-1 T](/x) made from the report.");
	});
});
