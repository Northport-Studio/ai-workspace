// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import { FeedbackNavCardState, feedbackCardRows } from "./nav-card.svelte.ts";

/*
 * The Feedback rail entry's hover card: New and Open with their counts and latest entries, read on hover for the
 * project in view, and kept for 30 seconds.
 */

const entry = (id: string, status: "new" | "seen" | "done") => ({ id, title: `Entry ${id}`, kind: "bug" as const, status });

describe("the Feedback hover card", () => {
	test("New is the unseen entries, Open everything not done; each shows its latest few", () => {
		const rows = feedbackCardRows([entry("a", "new"), entry("b", "seen"), entry("c", "new"), entry("d", "done"), entry("e", "new"), entry("f", "new")], 3);
		expect(rows.map((r) => [r.id, r.count, r.entries.map((e) => e.id), r.state])).toEqual([
			["new", 4, ["a", "c", "e"], "new"],
			["open", 5, ["a", "b", "c"], "all"],
		]);
	});

	test("with no project in view it asks for one and reads nothing", async () => {
		let asked = 0;
		const card = new FeedbackNavCardState({ project: () => null, list: async () => (asked++, []) });
		await card.load();
		expect(card.noProject).toBe(true);
		expect(asked).toBe(0);
	});

	test("a second hover within 30 seconds keeps what was read; later, or for another project, it reads again", async () => {
		let project = "ws_1";
		const asked: string[] = [];
		const card = new FeedbackNavCardState({ project: () => project, list: async (ws) => (asked.push(ws), [entry("a", "new")]) });
		await card.load(1_000);
		await card.load(20_000);
		expect(asked).toEqual(["ws_1"]);
		expect(card.rows[0]!.count).toBe(1);
		await card.load(40_000);
		project = "ws_2";
		await card.load(41_000);
		expect(asked).toEqual(["ws_1", "ws_1", "ws_2"]);
	});

	test("a failed read leaves the card as it was", async () => {
		const card = new FeedbackNavCardState({ project: () => "ws_1", list: async () => Promise.reject(new Error("offline")) });
		await card.load();
		expect(card.rows).toEqual([]);
		expect(card.loading).toBe(false);
	});
});
